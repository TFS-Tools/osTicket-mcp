export type AgentRole = {
  slug: string;
  name: string;
  default?: boolean;
};

export type RolesErrorCode = 'token_invalid' | 'forbidden' | 'http' | 'unexpected';

export class AgentRolesError extends Error {
  readonly status: number;
  readonly code: RolesErrorCode;

  constructor(code: RolesErrorCode, status = 0) {
    super(code);
    this.name = 'AgentRolesError';
    this.code = code;
    this.status = status;
  }
}

export function parseRolesPayload(body: unknown): AgentRole[] {
  if (!body || typeof body !== 'object') {
    return [];
  }
  const roles = (body as { roles?: unknown }).roles;
  if (!Array.isArray(roles)) {
    return [];
  }
  const out: AgentRole[] = [];
  const seen = new Set<string>();
  for (const item of roles) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const rec = item as Record<string, unknown>;
    if (typeof rec.slug !== 'string' || typeof rec.name !== 'string') {
      continue;
    }
    const slug = rec.slug.trim();
    if (!slug || seen.has(slug)) {
      continue;
    }
    seen.add(slug);
    out.push({ slug, name: rec.name.trim() || slug, default: Boolean(rec.default) });
  }
  return out;
}

/** Prefer the saved slug when it is still allowed; otherwise the server default, then the first allowed role. */
export function pickRoleSlug(roles: AgentRole[], preferred = ''): string {
  const want = preferred.trim();
  if (want && roles.some((role) => role.slug === want)) {
    return want;
  }
  const def = roles.find((role) => role.default);
  if (def) {
    return def.slug;
  }
  return roles[0]?.slug ?? '';
}

export function rolesListUrl(baseUrl: string): string {
  return new URL('/v1/roles', `${baseUrl.replace(/\/$/, '')}/`).toString();
}

export async function fetchAllowedRoles(baseUrl: string, token: string): Promise<AgentRole[]> {
  const res = await fetch(rolesListUrl(baseUrl), {
    headers: { Authorization: `Bearer ${token}` }
  });
  if (res.status === 401) {
    throw new AgentRolesError('token_invalid', 401);
  }
  if (res.status === 403) {
    throw new AgentRolesError('forbidden', 403);
  }
  if (!res.ok) {
    throw new AgentRolesError('http', res.status);
  }
  const body: unknown = await res.json();
  if (!body || typeof body !== 'object' || !Array.isArray((body as { roles?: unknown }).roles)) {
    throw new AgentRolesError('unexpected');
  }
  return parseRolesPayload(body);
}
