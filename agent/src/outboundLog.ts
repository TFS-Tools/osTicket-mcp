import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { PlaceholderEntry } from './anonymize.js';

export function writePlaceholderFile(path: string, entries: PlaceholderEntry[]): void {
  if (!path) {
    return;
  }
  const map: Record<string, string> = {};
  for (const entry of entries) {
    map[entry.placeholder] = entry.value;
  }
  const dir = dirname(path);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  writeFileSync(path, `${JSON.stringify(map, null, 2)}\n`, 'utf8');
}

export function placeholdersForLog(
  entries: PlaceholderEntry[]
): Array<{ placeholder: string; kind: string }> {
  return entries.map((entry) => ({ placeholder: entry.placeholder, kind: entry.kind }));
}
