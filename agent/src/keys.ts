import { existsSync, readFileSync } from 'node:fs';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export function tokensEqual(provided: string, expected: string): boolean {
  const a = createHash('sha256').update(provided).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

export interface AgentKey {
  id: string;
  secret: string;
  label: string;
  enabled: boolean;
  allowAllRoles: boolean;
  roleSlugs: string[];
}

export function generateApiSecret(): string {
  return randomBytes(32).toString('base64url');
}

export function keyMayUseRole(key: AgentKey, roleSlug: string): boolean {
  if (!key.enabled) {
    return false;
  }
  if (key.allowAllRoles) {
    return true;
  }
  return key.roleSlugs.includes(roleSlug);
}

export function maskApiSecret(secret: string): string {
  if (!secret) {
    return '—';
  }
  if (secret.length <= 6) {
    return '••••';
  }
  return `••••${secret.slice(-4)}`;
}

interface KeysFile {
  keys?: Array<{ id?: string; secret?: string; label?: string }>;
}

export function parseKeysJson(raw: string): AgentKey[] {
  if (!raw.trim()) {
    return [];
  }
  try {
    const parsed = JSON.parse(raw) as KeysFile;
    const keys = Array.isArray(parsed.keys) ? parsed.keys : [];
    return keys
      .map((entry, index) => ({
        id: (entry.id ?? `key-${index + 1}`).trim(),
        secret: (entry.secret ?? '').trim(),
        label: (entry.label ?? entry.id ?? `key-${index + 1}`).trim(),
        enabled: true,
        allowAllRoles: true,
        roleSlugs: [] as string[]
      }))
      .filter((entry) => entry.id && entry.secret);
  } catch {
    return [];
  }
}

export function keysToJson(keys: AgentKey[]): string {
  return `${JSON.stringify({ keys }, null, 2)}\n`;
}

export function loadKeysFile(path: string): AgentKey[] {
  if (!path || !existsSync(path)) {
    return [];
  }
  try {
    return parseKeysJson(readFileSync(path, 'utf8'));
  } catch {
    return [];
  }
}

export function mergeKeys(fileKeys: AgentKey[], fallbackToken: string): AgentKey[] {
  const keys = [...fileKeys];
  const extra = fallbackToken.trim();
  if (extra && !keys.some((key) => tokensEqual(extra, key.secret))) {
    keys.push({
      id: 'legacy',
      secret: extra,
      label: 'legacy',
      enabled: true,
      allowAllRoles: true,
      roleSlugs: []
    });
  }
  return keys;
}

/** Compare against every secret so validity is not tied to client IP. */
export function matchKey(offered: string, keys: AgentKey[]): AgentKey | null {
  const token = offered.trim();
  if (!token || keys.length === 0) {
    return null;
  }
  let found: AgentKey | null = null;
  for (const key of keys) {
    if (key.enabled && tokensEqual(token, key.secret)) {
      found = key;
    }
  }
  return found;
}
