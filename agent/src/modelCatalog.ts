import { listCursorModels } from './cursorCli.js';
import type { RuntimeConfig } from './db/types.js';
import type { ModelCatalogPayload, ModelEffortOption, ModelFamilyOption } from './protocol.js';

const CACHE_MS = 60 * 60 * 1000;
const LIST_TIMEOUT_MS = 20_000;

const EFFORT_TOKENS = new Set([
  'thinking',
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
  'fast'
]);

const LEVEL_RANK = [
  'none',
  'minimal',
  'low',
  'medium',
  '',
  'high',
  'xhigh',
  'extra-high',
  'max',
  'thinking'
];

export interface CatalogEntry {
  slug: string;
  name: string;
  family: string;
  effort: string;
}

export interface LoadedCatalog {
  source: 'cursor_cli' | 'llm';
  families: ModelFamilyOption[];
  error?: string;
  fetchedAt: number;
}

type CacheSlot = { key: string; at: number; catalog: LoadedCatalog };

let cache: CacheSlot | null = null;

export function splitModelSlug(slug: string): { family: string; effort: string } {
  const parts = slug.split('-').filter(Boolean);
  const effort: string[] = [];
  while (parts.length > 1) {
    const last = parts[parts.length - 1] ?? '';
    if (!EFFORT_TOKENS.has(last)) {
      break;
    }
    parts.pop();
    if (last === 'high' && parts[parts.length - 1] === 'extra') {
      parts.pop();
      effort.unshift('extra-high');
      continue;
    }
    effort.unshift(last);
  }
  return { family: parts.join('-'), effort: effort.join('-') };
}

const ANSI_RE = /\u001b\[[0-9;]*[A-Za-z]/gu;

export function stripAnsi(text: string): string {
  return text.replace(ANSI_RE, '');
}

export function parseCursorModelList(text: string): CatalogEntry[] {
  const entries: CatalogEntry[] = [];
  const seen = new Set<string>();
  for (const rawLine of stripAnsi(text).split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (!line || line === 'Available models' || /^tip:/iu.test(line)) {
      continue;
    }
    const match = /^([a-z0-9][a-z0-9._-]*)(?:\s+-\s+(.+))?$/iu.exec(line);
    if (!match) {
      continue;
    }
    const slug = match[1].trim();
    const name = (match[2] ?? slug).replace(/\s*\((?:current|default)(?:,\s*(?:current|default))?\)\s*/giu, '').trim();
    if (!slug || seen.has(slug)) {
      continue;
    }
    seen.add(slug);
    const split = splitModelSlug(slug);
    entries.push({ slug, name: name || slug, family: split.family || slug, effort: split.effort });
  }
  return entries;
}

export function parseProviderModelIds(ids: string[]): CatalogEntry[] {
  const entries: CatalogEntry[] = [];
  const seen = new Set<string>();
  for (const raw of ids) {
    const slug = raw.trim();
    if (!slug || seen.has(slug)) {
      continue;
    }
    seen.add(slug);
    const split = splitModelSlug(slug);
    entries.push({
      slug,
      name: slug,
      family: split.family || slug,
      effort: split.effort
    });
  }
  return entries;
}

function stripEffortWords(name: string): string {
  return name
    .replace(/\s*\(current, default\)\s*/giu, '')
    .replace(/\b(Extra High|Thinking|Minimal|None|Low|Medium|High|Max|Fast)\b/giu, '')
    .replace(/\s{2,}/gu, ' ')
    .trim();
}

function titleEffort(effort: string): string {
  if (!effort) {
    return 'Standard';
  }
  return effort
    .split('-')
    .map((token) => {
      if (token === 'xhigh') {
        return 'Extra High';
      }
      if (token === 'extra') {
        return 'Extra';
      }
      return token.charAt(0).toUpperCase() + token.slice(1);
    })
    .join(' ');
}

function effortRank(effort: string): [number, number, string] {
  const fast = effort === 'fast' || effort.endsWith('-fast') ? 1 : 0;
  const core = effort === 'fast' ? '' : effort.replace(/-fast$/u, '');
  const thinking = core === 'thinking' || core.startsWith('thinking-') ? 1 : 0;
  const level = core.replace(/^thinking-?/u, '');
  const idx = LEVEL_RANK.indexOf(level);
  return [thinking, idx === -1 ? 50 : idx, `${fast}-${effort}`];
}

export function groupCatalog(entries: CatalogEntry[]): ModelFamilyOption[] {
  const byFamily = new Map<string, CatalogEntry[]>();
  for (const entry of entries) {
    const list = byFamily.get(entry.family) ?? [];
    list.push(entry);
    byFamily.set(entry.family, list);
  }
  const families: ModelFamilyOption[] = [];
  for (const [id, list] of byFamily) {
    const preferred =
      list.find((item) => item.effort === '') ??
      list.find((item) => item.effort === 'high') ??
      list.find((item) => item.effort === 'medium') ??
      list[0];
    const name = stripEffortWords(preferred?.name ?? id) || id;
    const efforts: ModelEffortOption[] = list
      .slice()
      .sort((a, b) => {
        const left = effortRank(a.effort);
        const right = effortRank(b.effort);
        return left[0] - right[0] || left[1] - right[1] || left[2].localeCompare(right[2]);
      })
      .map((item) => ({
        id: item.effort,
        slug: item.slug,
        label: titleEffort(item.effort)
      }));
    families.push({ id, name, efforts });
  }
  families.sort((a, b) => {
    if (a.id === 'auto') {
      return -1;
    }
    if (b.id === 'auto') {
      return 1;
    }
    return a.name.localeCompare(b.name, 'en');
  });
  return families;
}

export function catalogHasSlug(families: ModelFamilyOption[], slug: string): boolean {
  return families.some((family) => family.efforts.some((effort) => effort.slug === slug));
}

export function ensureCatalogSlug(families: ModelFamilyOption[], slug: string): ModelFamilyOption[] {
  const trimmed = slug.trim();
  if (!trimmed || catalogHasSlug(families, trimmed)) {
    return families;
  }
  const split = splitModelSlug(trimmed);
  const familyId = split.family || trimmed;
  const existing = families.find((family) => family.id === familyId);
  const option: ModelEffortOption = {
    id: split.effort,
    slug: trimmed,
    label: `${titleEffort(split.effort)} (${trimmed})`
  };
  if (existing) {
    return families.map((family) =>
      family.id === familyId ? { ...family, efforts: [...family.efforts, option] } : family
    );
  }
  return [
    ...families,
    { id: familyId, name: familyId, efforts: [option] }
  ];
}

export function resolveCatalogSlug(
  families: ModelFamilyOption[],
  familyId: string,
  effortId: string
): string {
  const family = families.find((item) => item.id === familyId);
  if (!family) {
    return '';
  }
  const exact = family.efforts.find((item) => item.id === effortId);
  if (exact) {
    return exact.slug;
  }
  return family.efforts[0]?.slug ?? '';
}

export function selectionFromSlug(
  families: ModelFamilyOption[],
  slug: string
): { family: string; effort: string } {
  for (const family of families) {
    const effort = family.efforts.find((item) => item.slug === slug);
    if (effort) {
      return { family: family.id, effort: effort.id };
    }
  }
  const split = splitModelSlug(slug);
  return { family: split.family || slug, effort: split.effort };
}

function cacheKey(runtime: RuntimeConfig): string {
  return [
    runtime.runtime,
    runtime.cursorBin,
    runtime.llmProvider,
    runtime.llmBaseUrl,
    runtime.cursorApiKey ? 'cursor-key' : '',
    runtime.llmApiKey ? 'llm-key' : ''
  ].join('|');
}

function abortAfter(ms: number): AbortSignal {
  const controller = new AbortController();
  setTimeout(() => controller.abort(), ms);
  return controller.signal;
}

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

async function listOpenAiCompatibleModels(baseUrl: string, apiKey: string): Promise<string[]> {
  const url = `${baseUrl.replace(/\/$/u, '')}/models`;
  const headers: Record<string, string> = {};
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  const response = await fetch(url, { headers, signal: abortAfter(LIST_TIMEOUT_MS) });
  if (!response.ok) {
    throw new Error(`models ${response.status}`);
  }
  const parsed = (await response.json()) as { data?: unknown };
  if (!Array.isArray(parsed.data)) {
    return [];
  }
  const ids: string[] = [];
  for (const item of parsed.data) {
    if (item && typeof item === 'object' && 'id' in item && typeof item.id === 'string') {
      ids.push(item.id);
    }
  }
  return ids;
}

async function listAnthropicModels(baseUrl: string, apiKey: string): Promise<string[]> {
  const url = `${baseUrl.replace(/\/$/u, '')}/v1/models`;
  const response = await fetch(url, {
    headers: {
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01'
    },
    signal: abortAfter(LIST_TIMEOUT_MS)
  });
  if (!response.ok) {
    throw new Error(`models ${response.status}`);
  }
  const parsed = (await response.json()) as { data?: unknown };
  if (!Array.isArray(parsed.data)) {
    return [];
  }
  const ids: string[] = [];
  for (const item of parsed.data) {
    if (item && typeof item === 'object' && 'id' in item && typeof item.id === 'string') {
      ids.push(item.id);
    }
  }
  return ids;
}

async function fetchCatalog(runtime: RuntimeConfig): Promise<LoadedCatalog> {
  if (runtime.runtime === 'cursor_cli') {
    const extraEnv: Record<string, string> = runtime.cursorApiKey
      ? { CURSOR_API_KEY: runtime.cursorApiKey }
      : {};
    try {
      const text = await withTimeout(listCursorModels(runtime.cursorBin, extraEnv), LIST_TIMEOUT_MS);
      const families = groupCatalog(parseCursorModelList(text));
      if (families.length === 0) {
        return {
          source: 'cursor_cli',
          families: [],
          error: 'empty',
          fetchedAt: Date.now()
        };
      }
      return { source: 'cursor_cli', families, fetchedAt: Date.now() };
    } catch (error) {
      return {
        source: 'cursor_cli',
        families: [],
        error: error instanceof Error ? error.message : 'list_failed',
        fetchedAt: Date.now()
      };
    }
  }
  try {
    const ids =
      runtime.llmProvider === 'anthropic'
        ? await listAnthropicModels(runtime.llmBaseUrl, runtime.llmApiKey)
        : await listOpenAiCompatibleModels(runtime.llmBaseUrl, runtime.llmApiKey);
    return {
      source: 'llm',
      families: groupCatalog(parseProviderModelIds(ids)),
      fetchedAt: Date.now()
    };
  } catch (error) {
    return {
      source: 'llm',
      families: [],
      error: error instanceof Error ? error.message : 'list_failed',
      fetchedAt: Date.now()
    };
  }
}

export function cachedModelCatalog(runtime: RuntimeConfig): LoadedCatalog {
  const key = cacheKey(runtime);
  if (cache && cache.key === key) {
    return cache.catalog;
  }
  return {
    source: runtime.runtime === 'cursor_cli' ? 'cursor_cli' : 'llm',
    families: [],
    error: 'not_loaded',
    fetchedAt: 0
  };
}

export function modelCatalogCacheInfo(): { ageMs: number; ttlMs: number } | null {
  if (!cache) {
    return null;
  }
  return { ageMs: Date.now() - cache.at, ttlMs: CACHE_MS };
}

/** Admin-only Cursor/LLM list. Staff must use `cachedModelCatalog`. */
export async function loadModelCatalog(
  runtime: RuntimeConfig,
  options?: { refresh?: boolean }
): Promise<LoadedCatalog> {
  const key = cacheKey(runtime);
  if (!options?.refresh && cache && cache.key === key && Date.now() - cache.at < CACHE_MS) {
    return cache.catalog;
  }
  const catalog = await fetchCatalog(runtime);
  if (catalog.families.length === 0) {
    if (cache && cache.key === key && cache.catalog.families.length > 0) {
      return { ...cache.catalog, error: catalog.error };
    }
    return catalog;
  }
  cache = { key, at: Date.now(), catalog };
  return catalog;
}

export function parseAllowedFamilyIds(raw: string): string[] | null {
  const text = raw.trim();
  if (!text || text === '*' || text.toLowerCase() === 'all') {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(text);
    if (!Array.isArray(parsed)) {
      return null;
    }
    const ids = parsed
      .filter((item): item is string => typeof item === 'string')
      .map((item) => item.trim())
      .filter(Boolean);
    return [...new Set(ids)];
  } catch {
    const ids = text
      .split(/[,;\s]+/u)
      .map((item) => item.trim())
      .filter(Boolean);
    return ids.length > 0 ? [...new Set(ids)] : null;
  }
}

export function encodeAllowedFamilyIds(ids: string[] | null): string {
  if (!ids) {
    return '';
  }
  return JSON.stringify(ids);
}

export function staffFamilies(
  families: ModelFamilyOption[],
  allowedIds: string[] | null,
  keepSlugs: string[]
): ModelFamilyOption[] {
  if (allowedIds === null) {
    return families;
  }
  const keep = new Set(allowedIds);
  for (const slug of keepSlugs) {
    const selected = selectionFromSlug(families, slug);
    if (selected.family) {
      keep.add(selected.family);
    }
  }
  return families.filter((family) => keep.has(family.id));
}

export function resolveCliModel(families: ModelFamilyOption[], requested: string): string | undefined {
  const slug = requested.trim();
  if (slug && catalogHasSlug(families, slug)) {
    return slug;
  }
  if (catalogHasSlug(families, 'auto')) {
    return 'auto';
  }
  return undefined;
}

export function toCatalogPayload(
  catalog: LoadedCatalog,
  selectedSlug: string,
  allowOverride: boolean
): ModelCatalogPayload {
  const families = ensureCatalogSlug(catalog.families, selectedSlug);
  return {
    source: catalog.source,
    families,
    selectedSlug,
    allowOverride,
    ...(catalog.error ? { error: catalog.error } : {})
  };
}
