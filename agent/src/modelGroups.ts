import type { ModelFamilyOption } from './protocol.js';

export const VENDOR_IDS = ['auto', 'anthropic', 'openai', 'google', 'cursor', 'other'] as const;
export type VendorId = (typeof VENDOR_IDS)[number];

export const PRESET_IDS = ['newest', 'large', 'small', 'fast', 'claude', 'gpt', 'gemini', 'cursor'] as const;
export type PresetId = (typeof PRESET_IDS)[number];

const VENDOR_LABEL_KEY: Record<VendorId, string> = {
  auto: 'setting.groupAuto',
  anthropic: 'setting.groupAnthropic',
  openai: 'setting.groupOpenai',
  google: 'setting.groupGoogle',
  cursor: 'setting.groupCursor',
  other: 'setting.groupOther'
};

const PRESET_LABEL_KEY: Record<PresetId, string> = {
  newest: 'setting.presetNewest',
  large: 'setting.presetLarge',
  small: 'setting.presetSmall',
  fast: 'setting.presetFast',
  claude: 'setting.presetClaude',
  gpt: 'setting.presetGpt',
  gemini: 'setting.presetGemini',
  cursor: 'setting.presetCursor'
};

export function vendorLabelKey(id: VendorId): string {
  return VENDOR_LABEL_KEY[id];
}

export function presetLabelKey(id: PresetId): string {
  return PRESET_LABEL_KEY[id];
}

function haystack(family: ModelFamilyOption): string {
  return `${family.id} ${family.name}`.toLowerCase();
}

export function familyVendor(family: ModelFamilyOption): VendorId {
  const text = haystack(family);
  if (family.id === 'auto' || text.startsWith('auto ')) {
    return 'auto';
  }
  if (/\b(claude|anthropic|opus|sonnet|haiku|fable)\b/.test(text)) {
    return 'anthropic';
  }
  if (/\b(gpt|codex|openai)\b/.test(text)) {
    return 'openai';
  }
  if (/\b(gemini|gemma|google)\b/.test(text)) {
    return 'google';
  }
  if (/\b(composer|cursor|grok)\b/.test(text)) {
    return 'cursor';
  }
  return 'other';
}

function productLine(family: ModelFamilyOption): string {
  const text = haystack(family);
  if (family.id === 'auto') {
    return 'auto';
  }
  if (text.includes('composer')) {
    return 'composer';
  }
  if (text.includes('grok')) {
    return 'grok';
  }
  if (text.includes('codex')) {
    return 'codex';
  }
  if (text.includes('fable')) {
    return 'fable';
  }
  if (text.includes('opus')) {
    return 'opus';
  }
  if (text.includes('sonnet')) {
    return 'sonnet';
  }
  if (text.includes('haiku')) {
    return 'haiku';
  }
  if (/\bnano\b/.test(text)) {
    return 'gpt-nano';
  }
  if (/\bmini\b/.test(text)) {
    return 'gpt-mini';
  }
  if (/\bgpt\b/.test(text)) {
    return 'gpt';
  }
  if (text.includes('gemini') && text.includes('pro')) {
    return 'gemini-pro';
  }
  if (text.includes('gemini')) {
    return 'gemini-flash';
  }
  if (text.includes('glm')) {
    return 'glm';
  }
  if (text.includes('kimi')) {
    return 'kimi';
  }
  if (text.includes('muse')) {
    return 'muse';
  }
  return family.id;
}

function versionParts(family: ModelFamilyOption): number[] {
  const matches = family.id.match(/\d+(?:\.\d+)*/g) ?? [];
  const parts: number[] = [];
  for (const match of matches) {
    for (const token of match.split('.')) {
      const n = Number(token);
      if (Number.isFinite(n)) {
        parts.push(n);
      }
    }
  }
  return parts;
}

function cmpVersion(left: number[], right: number[]): number {
  const len = Math.max(left.length, right.length);
  for (let i = 0; i < len; i += 1) {
    const delta = (right[i] ?? 0) - (left[i] ?? 0);
    if (delta) {
      return delta;
    }
  }
  return 0;
}

export function isLargeContext(family: ModelFamilyOption): boolean {
  const text = haystack(family);
  if (/\b1m\b/.test(text)) {
    return true;
  }
  return familyVendor(family) === 'google' && text.includes('pro');
}

export function isSmallContext(family: ModelFamilyOption): boolean {
  if (isLargeContext(family)) {
    return false;
  }
  const text = haystack(family);
  return /\b(mini|nano|flash|composer)\b/.test(text);
}

export function isFastModel(family: ModelFamilyOption): boolean {
  const text = haystack(family);
  return /\b(mini|nano|flash|composer|fast)\b/.test(text);
}

export type FamilyVersionGroup = {
  version: string;
  families: ModelFamilyOption[];
};

export type FamilyVendorGroup = {
  vendor: VendorId;
  versions: FamilyVersionGroup[];
};

function versionLabel(family: ModelFamilyOption): string {
  const parts = versionParts(family);
  if (parts.length === 0) {
    return '';
  }
  if (parts.length === 1) {
    return String(parts[0]);
  }
  return `${parts[0]}.${parts[1]}`;
}

function parseVersionLabel(label: string): number[] {
  if (!label) {
    return [];
  }
  return label.split('.').map((token) => Number(token)).filter((n) => Number.isFinite(n));
}

function sizeRank(family: ModelFamilyOption): number {
  const text = haystack(family);
  if (/\bnano\b/.test(text)) {
    return 0;
  }
  if (/\bmini\b/.test(text)) {
    return 1;
  }
  if (/\bflash\b/.test(text) || text.includes('composer')) {
    return 2;
  }
  if (isLargeContext(family) || /\b(opus|pro)\b/.test(text)) {
    return 4;
  }
  return 3;
}

function sortFamilies(list: ModelFamilyOption[]): ModelFamilyOption[] {
  return list.slice().sort((left, right) => {
    const version = -cmpVersion(versionParts(left), versionParts(right));
    if (version) {
      return version;
    }
    const size = sizeRank(left) - sizeRank(right);
    if (size) {
      return size;
    }
    return left.name.localeCompare(right.name, 'en');
  });
}

function groupByVersion(list: ModelFamilyOption[]): FamilyVersionGroup[] {
  const buckets = new Map<string, ModelFamilyOption[]>();
  for (const family of list) {
    const key = versionLabel(family);
    const bucket = buckets.get(key) ?? [];
    bucket.push(family);
    buckets.set(key, bucket);
  }
  return [...buckets.keys()]
    .sort((left, right) => {
      if (!left && right) {
        return 1;
      }
      if (left && !right) {
        return -1;
      }
      return -cmpVersion(parseVersionLabel(left), parseVersionLabel(right));
    })
    .map((version) => ({
      version,
      families: sortFamilies(buckets.get(version) ?? [])
    }));
}

export function groupedFamilies(families: ModelFamilyOption[]): FamilyVendorGroup[] {
  const buckets = new Map<VendorId, ModelFamilyOption[]>();
  for (const family of families) {
    const vendor = familyVendor(family);
    const list = buckets.get(vendor) ?? [];
    list.push(family);
    buckets.set(vendor, list);
  }
  return VENDOR_IDS.filter((id) => (buckets.get(id) ?? []).length > 0).map((vendor) => ({
    vendor,
    versions: groupByVersion(buckets.get(vendor) ?? [])
  }));
}

export function presetFamilyIds(families: ModelFamilyOption[], preset: PresetId): string[] {
  if (preset === 'claude') {
    return families.filter((item) => familyVendor(item) === 'anthropic').map((item) => item.id);
  }
  if (preset === 'gpt') {
    return families.filter((item) => familyVendor(item) === 'openai').map((item) => item.id);
  }
  if (preset === 'gemini') {
    return families.filter((item) => familyVendor(item) === 'google').map((item) => item.id);
  }
  if (preset === 'cursor') {
    return families.filter((item) => familyVendor(item) === 'cursor').map((item) => item.id);
  }
  if (preset === 'large') {
    return families.filter(isLargeContext).map((item) => item.id);
  }
  if (preset === 'small') {
    return families.filter(isSmallContext).map((item) => item.id);
  }
  if (preset === 'fast') {
    return families.filter(isFastModel).map((item) => item.id);
  }
  const best = new Map<string, { version: number[]; families: ModelFamilyOption[] }>();
  for (const family of families) {
    const line = productLine(family);
    const version = versionParts(family);
    const current = best.get(line);
    if (!current) {
      best.set(line, { version, families: [family] });
      continue;
    }
    const cmp = cmpVersion(current.version, version);
    if (cmp > 0) {
      best.set(line, { version, families: [family] });
    } else if (cmp === 0) {
      current.families.push(family);
    }
  }
  return [...best.values()].flatMap((entry) => entry.families.map((item) => item.id));
}
