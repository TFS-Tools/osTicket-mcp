export function roleSessionPath(slug: string): string {
  return `/v1/roles/${slug}/session`;
}

export function roleActionsPath(slug: string): string {
  return `/v1/roles/${slug}/actions`;
}

export function parseSessionPath(pathname: string): { roleSlug: string | null } | null {
  const path = pathname.replace(/\/+$/u, '') || '/';
  if (path === '/v1/session') {
    return { roleSlug: null };
  }
  const match = /^\/v1\/roles\/([^/]+)\/session$/u.exec(path);
  if (!match?.[1]) {
    return null;
  }
  return { roleSlug: match[1] };
}

export function parseActionsPath(pathname: string): { roleSlug: string | null } | null {
  const path = pathname.replace(/\/+$/u, '') || '/';
  if (path === '/v1/actions') {
    return { roleSlug: null };
  }
  const match = /^\/v1\/roles\/([^/]+)\/actions$/u.exec(path);
  if (!match?.[1]) {
    return null;
  }
  return { roleSlug: match[1] };
}

export function parseModelsPath(pathname: string): boolean {
  const path = pathname.replace(/\/+$/u, '') || '/';
  return path === '/v1/models';
}

export function parseRolesListPath(pathname: string): boolean {
  const path = pathname.replace(/\/+$/u, '') || '/';
  return path === '/v1/roles';
}
