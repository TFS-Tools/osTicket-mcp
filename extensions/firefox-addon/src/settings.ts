import { DEFAULT_LOCALE, parseLocale, type Locale } from './i18n.ts';

export interface Settings {
  agentBaseUrl: string;
  agentToken: string;
  osTicketOrigin: string;
  osTicketPathPrefix: string;
  autoApply: boolean;
  /** Allowed role slug from GET /v1/roles. Empty falls back to `/v1/session` on older agents. */
  roleSlug: string;
  /** UI language for options and sidebar. Default English. */
  uiLang: Locale;
}

export const DEFAULT_SETTINGS: Settings = {
  agentBaseUrl: 'http://127.0.0.1:8788',
  agentToken: '',
  osTicketOrigin: '',
  osTicketPathPrefix: '/scp',
  autoApply: false,
  roleSlug: '',
  uiLang: DEFAULT_LOCALE
};

function sanitizeRoleSlug(raw: string): string {
  const slug = raw.trim().toLowerCase();
  return /^[a-z0-9][a-z0-9-]{0,62}$/u.test(slug) ? slug : '';
}

export async function loadSettings(): Promise<Settings> {
  const stored = await browser.storage.local.get(DEFAULT_SETTINGS);
  return {
    agentBaseUrl: String(stored.agentBaseUrl ?? DEFAULT_SETTINGS.agentBaseUrl),
    agentToken: String(stored.agentToken ?? ''),
    osTicketOrigin: String(stored.osTicketOrigin ?? ''),
    osTicketPathPrefix: String(stored.osTicketPathPrefix ?? '/scp'),
    autoApply: Boolean(stored.autoApply),
    roleSlug: sanitizeRoleSlug(String(stored.roleSlug ?? '')),
    uiLang: parseLocale(String(stored.uiLang ?? DEFAULT_LOCALE))
  };
}

export async function saveSettings(settings: Settings): Promise<void> {
  await browser.storage.local.set({
    ...settings,
    roleSlug: sanitizeRoleSlug(settings.roleSlug),
    uiLang: parseLocale(settings.uiLang)
  });
}

export async function saveUiLang(lang: Locale): Promise<void> {
  await browser.storage.local.set({ uiLang: parseLocale(lang) });
}

export function originPattern(rawUrl: string): string | null {
  try {
    const url = new URL(rawUrl);
    return `${url.protocol}//${url.host}/*`;
  } catch {
    return null;
  }
}

export function toWebSocketUrl(baseUrl: string, token: string, roleSlug = ''): string {
  const url = new URL(baseUrl);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  const slug = sanitizeRoleSlug(roleSlug);
  let basePath = url.pathname.replace(/\/$/, '');
  if (slug) {
    basePath = `/v1/roles/${slug}/session`;
  } else if (!basePath.endsWith('/session')) {
    if (/\/v1\/roles\/[^/]+$/u.test(basePath)) {
      basePath = `${basePath}/session`;
    } else {
      basePath = `${basePath}/v1/session`;
    }
  }
  url.pathname = basePath;
  url.search = '';
  url.hash = '';
  url.searchParams.set('token', token);
  return url.toString();
}
