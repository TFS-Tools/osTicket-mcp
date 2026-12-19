import { existsSync, readFileSync } from 'fs';

function placeholderFile(): string {
  return (process.env.AGENT_PLACEHOLDER_FILE ?? '').trim();
}

/** Replace {{IP_1}} etc. with the values from the current agent turn (local file). */
export function restorePlaceholders(text: string): string {
  const file = placeholderFile();
  if (!file || !existsSync(file) || !text) {
    return text;
  }
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
    let out = text;
    const keys = Object.keys(parsed).sort((a, b) => b.length - a.length);
    for (const key of keys) {
      const value = parsed[key];
      if (typeof value === 'string' && key.startsWith('{{') && key.endsWith('}}')) {
        out = out.split(key).join(value);
      }
    }
    return out;
  } catch {
    return text;
  }
}
