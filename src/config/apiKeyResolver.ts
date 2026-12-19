import { hostname, networkInterfaces } from 'os';

const MAX_API_KEY_BINDINGS = 32;

export interface ApiKeyBinding {
  host: string;
  key: string;
}

export interface ApiKeySelection {
  key: string;
  matchedHost: string | null;
  keys: string[];
}

/**
 * Parse OSTICKET_API_KEYS.
 *
 * JSON object: {"192.0.2.10":"KEY1","laptop":"KEY2","*":"FALLBACK"}
 * Pairs: 192.0.2.10=KEY1;laptop=KEY2;*=FALLBACK
 */
export function parseApiKeyMap(raw: string): ApiKeyBinding[] {
  const trimmed = raw.trim();
  if (!trimmed) {
    return [];
  }

  if (trimmed.startsWith('{')) {
    return parseJsonMap(trimmed);
  }

  return parsePairMap(trimmed);
}

function assertValidKey(key: string, host: string): string {
  const value = key.trim();
  if (!value) {
    throw new Error(`API key for host "${host}" cannot be empty`);
  }
  if (/[\r\n]/.test(value)) {
    throw new Error(`API key for host "${host}" must not contain newline characters`);
  }
  return value;
}

function parseJsonMap(raw: string): ApiKeyBinding[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('OSTICKET_API_KEYS must be valid JSON object or host=key;host=key pairs');
  }

  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('OSTICKET_API_KEYS JSON must be an object of host-or-IP to API key');
  }

  const bindings: ApiKeyBinding[] = [];
  for (const [hostRaw, keyRaw] of Object.entries(parsed as Record<string, unknown>)) {
    const host = hostRaw.trim();
    if (!host) {
      continue;
    }
    if (typeof keyRaw !== 'string') {
      throw new Error(`OSTICKET_API_KEYS value for "${host}" must be a string`);
    }
    bindings.push({ host, key: assertValidKey(keyRaw, host) });
  }

  return limitBindings(bindings);
}

function parsePairMap(raw: string): ApiKeyBinding[] {
  const bindings: ApiKeyBinding[] = [];
  const parts = raw.split(/[;\n]+/).map((part) => part.trim()).filter(Boolean);

  for (const part of parts) {
    const separator = part.indexOf('=');
    if (separator <= 0) {
      throw new Error(`Invalid OSTICKET_API_KEYS pair "${part}". Expected host=KEY`);
    }
    const host = part.slice(0, separator).trim();
    const key = part.slice(separator + 1);
    if (!host) {
      throw new Error('OSTICKET_API_KEYS host cannot be empty');
    }
    bindings.push({ host, key: assertValidKey(key, host) });
  }

  return limitBindings(bindings);
}

function limitBindings(bindings: ApiKeyBinding[]): ApiKeyBinding[] {
  if (bindings.length > MAX_API_KEY_BINDINGS) {
    throw new Error(`OSTICKET_API_KEYS supports at most ${MAX_API_KEY_BINDINGS} entries`);
  }
  return bindings;
}

/**
 * Local identities osTicket might associate with this MCP process:
 * hostname, short hostname, and non-loopback interface addresses.
 */
export function getLocalHostIdentifiers(): string[] {
  const ids = new Set<string>();
  const host = hostname().trim();
  if (host) {
    ids.add(host);
    const shortName = host.split('.')[0];
    if (shortName) {
      ids.add(shortName);
    }
  }

  for (const addrs of Object.values(networkInterfaces())) {
    for (const addr of addrs ?? []) {
      if (addr.internal) {
        continue;
      }
      const value = addr.address.split('%')[0];
      if (value) {
        ids.add(value);
      }
    }
  }

  return [...ids];
}

export function uniqueApiKeys(bindings: ApiKeyBinding[], fallback?: string): string[] {
  const keys: string[] = [];
  const seen = new Set<string>();
  for (const binding of bindings) {
    if (!seen.has(binding.key)) {
      seen.add(binding.key);
      keys.push(binding.key);
    }
  }
  const extra = fallback?.trim();
  if (extra && !seen.has(extra)) {
    keys.push(extra);
  }
  return keys;
}

export function selectApiKey(
  bindings: ApiKeyBinding[],
  localIds: string[],
  fallback?: string
): ApiKeySelection {
  const locals = new Set(localIds.map((id) => id.toLowerCase()));
  const keys = uniqueApiKeys(bindings, fallback);

  for (const binding of bindings) {
    if (binding.host === '*') {
      continue;
    }
    if (locals.has(binding.host.toLowerCase())) {
      return { key: binding.key, matchedHost: binding.host, keys };
    }
  }

  const wildcard = bindings.find((binding) => binding.host === '*');
  if (wildcard) {
    return { key: wildcard.key, matchedHost: '*', keys };
  }

  const fallbackKey = fallback?.trim();
  if (fallbackKey) {
    return { key: fallbackKey, matchedHost: null, keys };
  }

  if (keys.length > 0) {
    return { key: keys[0], matchedHost: null, keys };
  }

  return { key: '', matchedHost: null, keys: [] };
}
