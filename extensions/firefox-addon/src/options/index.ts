import { fetchAllowedRoles, pickRoleSlug, type AgentRole } from '../roles.ts';
import {
  applyDom,
  fillLocaleSelect,
  makeT,
  parseLocale,
  translateRolesError,
  type Locale,
  type Translator
} from '../i18n.ts';
import { loadSettings, originPattern, saveSettings, saveUiLang, type Settings } from '../settings.ts';

const form = document.getElementById('form') as HTMLFormElement;
const statusEl = document.getElementById('status') as HTMLParagraphElement;
const agentBaseUrl = document.getElementById('agentBaseUrl') as HTMLInputElement;
const agentToken = document.getElementById('agentToken') as HTMLInputElement;
const roleSlug = document.getElementById('roleSlug') as HTMLSelectElement;
const loadRolesBtn = document.getElementById('loadRoles') as HTMLButtonElement;
const osTicketOrigin = document.getElementById('osTicketOrigin') as HTMLInputElement;
const osTicketPathPrefix = document.getElementById('osTicketPathPrefix') as HTMLInputElement;
const autoApply = document.getElementById('autoApply') as HTMLInputElement;
const uiLangEl = document.getElementById('uiLang') as HTMLSelectElement;

let t: Translator = makeT('en');
let loadTimer: ReturnType<typeof setTimeout> | null = null;
let lastLoadedKey = '';
let lastRoles: AgentRole[] = [];

function applyLanguage(lang: Locale): void {
  t = makeT(lang);
  document.documentElement.lang = lang;
  document.title = t('options.title');
  applyDom(document, t);
  fillLocaleSelect(uiLangEl, lang);
  if (lastRoles.length > 0) {
    fillRoleSelect(lastRoles, roleSlug.value);
  } else if (roleSlug.disabled) {
    setPlaceholder(t('options.roleNeedCreds'));
  }
}

function show(text: string, err = false): void {
  statusEl.textContent = text;
  statusEl.className = err ? 'status err' : 'status';
}

function setPlaceholder(label: string): void {
  roleSlug.replaceChildren();
  const option = document.createElement('option');
  option.value = '';
  option.textContent = label;
  roleSlug.append(option);
  roleSlug.value = '';
  roleSlug.disabled = true;
}

function fillRoleSelect(roles: AgentRole[], preferred: string): void {
  lastRoles = roles;
  if (roles.length === 0) {
    setPlaceholder(t('options.noRolesForKey'));
    return;
  }
  const selected = pickRoleSlug(roles, preferred);
  roleSlug.replaceChildren();
  for (const role of roles) {
    const option = document.createElement('option');
    option.value = role.slug;
    option.textContent = role.default ? t('options.roleDefault', { name: role.name }) : role.name;
    roleSlug.append(option);
  }
  roleSlug.disabled = false;
  roleSlug.value = selected;
}

async function ensureAgentOrigin(baseUrl: string): Promise<boolean> {
  const origin = originPattern(baseUrl);
  if (!origin) {
    return false;
  }
  try {
    if (await browser.permissions.contains({ origins: [origin] })) {
      return true;
    }
    return await browser.permissions.request({ origins: [origin] });
  } catch {
    return false;
  }
}

async function loadRoles(quiet = false, preferred?: string): Promise<AgentRole[]> {
  const base = agentBaseUrl.value.trim().replace(/\/$/, '');
  const token = agentToken.value;
  const keep = preferred ?? roleSlug.value;
  if (!base || !token) {
    lastLoadedKey = '';
    lastRoles = [];
    setPlaceholder(t('options.roleNeedCreds'));
    if (!quiet) {
      show(t('options.needCreds'), true);
    }
    return [];
  }
  loadRolesBtn.disabled = true;
  setPlaceholder(t('options.loadingRoles'));
  try {
    const granted = await ensureAgentOrigin(base);
    if (!granted) {
      lastLoadedKey = '';
      lastRoles = [];
      setPlaceholder(t('options.rolesLoadFailed'));
      if (!quiet) {
        show(t('options.hostDenied'), true);
      }
      return [];
    }
    const roles = await fetchAllowedRoles(base, token);
    lastLoadedKey = `${base}\n${token}`;
    fillRoleSelect(roles, keep);
    if (!quiet) {
      show(roles.length === 0 ? t('options.noRoles') : t('options.rolesLoaded', { n: roles.length }));
    }
    return roles;
  } catch (error) {
    lastLoadedKey = '';
    lastRoles = [];
    setPlaceholder(t('options.rolesLoadFailed'));
    if (!quiet) {
      show(translateRolesError(t, error), true);
    }
    return [];
  } finally {
    loadRolesBtn.disabled = false;
  }
}

function scheduleLoadRoles(): void {
  if (loadTimer) {
    clearTimeout(loadTimer);
  }
  loadTimer = setTimeout(() => {
    loadTimer = null;
    const base = agentBaseUrl.value.trim().replace(/\/$/, '');
    const token = agentToken.value;
    const key = `${base}\n${token}`;
    if (!base || !token) {
      lastLoadedKey = '';
      setPlaceholder(t('options.roleNeedCreds'));
      return;
    }
    if (key === lastLoadedKey) {
      return;
    }
    void loadRoles(true);
  }, 400);
}

function readForm(): Settings {
  return {
    agentBaseUrl: agentBaseUrl.value.trim().replace(/\/$/, ''),
    agentToken: agentToken.value,
    roleSlug: roleSlug.value.trim(),
    osTicketOrigin: osTicketOrigin.value.trim().replace(/\/$/, ''),
    osTicketPathPrefix: osTicketPathPrefix.value.trim() || '/scp',
    autoApply: autoApply.checked,
    uiLang: parseLocale(uiLangEl.value)
  };
}

async function fill(): Promise<void> {
  const settings = await loadSettings();
  applyLanguage(settings.uiLang);
  agentBaseUrl.value = settings.agentBaseUrl;
  agentToken.value = settings.agentToken;
  setPlaceholder(settings.roleSlug ? t('options.loadingRoles') : t('options.roleNeedCreds'));
  osTicketOrigin.value = settings.osTicketOrigin;
  osTicketPathPrefix.value = settings.osTicketPathPrefix;
  autoApply.checked = settings.autoApply;
  if (settings.agentBaseUrl && settings.agentToken) {
    await loadRoles(true, settings.roleSlug);
  }
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const origins: string[] = [];
  const agentOrigin = originPattern(agentBaseUrl.value.trim());
  if (agentOrigin) {
    origins.push(agentOrigin);
  }
  const staffOrigin = originPattern(osTicketOrigin.value.trim());
  if (staffOrigin) {
    origins.push(staffOrigin);
  }

  if (origins.length > 0) {
    try {
      const granted = await browser.permissions.request({ origins });
      if (!granted) {
        show(t('options.permMissing'), true);
        return;
      }
    } catch (error) {
      show(error instanceof Error ? error.message : t('options.permFailed'), true);
      return;
    }
  }

  const roles = await loadRoles(false, roleSlug.value);
  if (roles.length === 0 || !roleSlug.value.trim()) {
    if (!statusEl.textContent) {
      show(t('options.pickRole'), true);
    }
    return;
  }
  const settings = readForm();

  await saveSettings(settings);
  show(t('options.saved'));
});

loadRolesBtn.addEventListener('click', () => {
  void loadRoles(false);
});

agentBaseUrl.addEventListener('change', () => {
  void loadRoles(true);
});
agentToken.addEventListener('change', () => {
  void loadRoles(true);
});
agentBaseUrl.addEventListener('input', scheduleLoadRoles);
agentToken.addEventListener('input', scheduleLoadRoles);

uiLangEl.addEventListener('change', () => {
  const lang = parseLocale(uiLangEl.value);
  applyLanguage(lang);
  void saveUiLang(lang);
});

browser.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes.uiLang) {
    return;
  }
  const lang = parseLocale(String(changes.uiLang.newValue ?? ''));
  if (lang !== parseLocale(uiLangEl.value)) {
    applyLanguage(lang);
  }
});

void fill();
