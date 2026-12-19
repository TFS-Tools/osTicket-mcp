import type { QuickAction } from './protocol.ts';

const KEY = 'actionPrefs';
const MAX_CUSTOM = 30;
const MAX_LABEL = 60;
const MAX_PROMPT = 4000;

export type ActionPrefs = {
  hiddenIds: string[];
  custom: QuickAction[];
};

const EMPTY: ActionPrefs = { hiddenIds: [], custom: [] };

function asAction(raw: unknown): QuickAction | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const rec = raw as Record<string, unknown>;
  const id = typeof rec.id === 'string' ? rec.id.trim() : '';
  const label = typeof rec.label === 'string' ? rec.label.trim() : '';
  const prompt = typeof rec.prompt === 'string' ? rec.prompt.trim() : '';
  if (!id || !label || !prompt) {
    return null;
  }
  return {
    id: id.slice(0, 80),
    label: label.slice(0, MAX_LABEL),
    prompt: prompt.slice(0, MAX_PROMPT),
    includeTabContext: rec.includeTabContext !== false
  };
}

export async function loadActionPrefs(): Promise<ActionPrefs> {
  const stored = await browser.storage.local.get(KEY);
  const raw = stored[KEY];
  if (!raw || typeof raw !== 'object') {
    return { hiddenIds: [], custom: [] };
  }
  const rec = raw as { hiddenIds?: unknown; custom?: unknown };
  const hiddenIds = Array.isArray(rec.hiddenIds)
    ? rec.hiddenIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
    : [];
  const custom = Array.isArray(rec.custom)
    ? rec.custom.map(asAction).filter((action): action is QuickAction => action !== null).slice(0, MAX_CUSTOM)
    : [];
  return { hiddenIds: [...new Set(hiddenIds)], custom };
}

export async function saveActionPrefs(prefs: ActionPrefs): Promise<void> {
  await browser.storage.local.set({ [KEY]: prefs });
}

export function mergeActions(server: QuickAction[], prefs: ActionPrefs): QuickAction[] {
  const hidden = new Set(prefs.hiddenIds);
  const seen = new Set<string>();
  const out: QuickAction[] = [];
  for (const action of [...server, ...prefs.custom]) {
    if (!action.id || hidden.has(action.id) || seen.has(action.id)) {
      continue;
    }
    seen.add(action.id);
    out.push(action);
  }
  return out;
}

export function newCustomId(): string {
  return `custom-${crypto.randomUUID()}`;
}

export function sanitizeNewAction(label: string, prompt: string, includeTabContext: boolean): QuickAction | null {
  const cleanLabel = label.trim().slice(0, MAX_LABEL);
  const cleanPrompt = prompt.trim().slice(0, MAX_PROMPT);
  if (!cleanLabel || !cleanPrompt) {
    return null;
  }
  return {
    id: newCustomId(),
    label: cleanLabel,
    prompt: cleanPrompt,
    includeTabContext
  };
}

export { EMPTY as EMPTY_ACTION_PREFS, MAX_CUSTOM };
