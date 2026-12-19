import { existsSync, readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AgentStore } from '../db/index.js';
import { resetFactoryActions, resetFactoryResource, resetFactoryRole } from '../db/index.js';
import { maskSecret, SECRET_DEF_BY_KEY, SETTING_DEFS } from '../db/catalog.js';
import type { NamedDoc } from '../db/types.js';
import { loadModelCatalog, cachedModelCatalog, resolveCatalogSlug, selectionFromSlug, catalogHasSlug, ensureCatalogSlug, encodeAllowedFamilyIds, parseAllowedFamilyIds, modelCatalogCacheInfo, type LoadedCatalog } from '../modelCatalog.js';
import type { ModelFamilyOption } from '../protocol.js';
import {
  groupedFamilies,
  presetFamilyIds,
  PRESET_IDS,
  presetLabelKey,
  vendorLabelKey
} from '../modelGroups.js';
import {
  configFromForm,
  parseHttpCheckConfig,
  parseMcpHttpConfig,
  parseMcpStdioConfig,
  parseResourceKind,
  RESOURCE_KINDS
} from '../resources/kinds.js';
import { probeResource } from '../resources/probe.js';
import { roleActionsPath, roleSessionPath } from '../roleApi.js';
import {
  checkBasicAuth,
  csrfOk,
  escapeHtml,
  readForm,
  redirect,
  slugOk,
  unauthorizedAdmin
} from './form.js';
import { csrfField, flashHtml, page, revisionTable, setPageI18n } from './html.js';
import { localeCookie, localeFromCookie, makeT, parseLocale, parseTheme, themeCookie, themeFromCookie, type Locale, type Theme, type Translator } from './i18n.js';
import { formatTokenCount } from '../tokenUsage.js';

const agentRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const publicDir = join(agentRoot, 'admin', 'public');
const easymdeDir = join(agentRoot, 'node_modules', 'easymde', 'dist');

export interface AdminContext {
  store: AgentStore;
  csrfToken: string;
  onMcpRestart: () => Promise<void>;
  onListenRestart: () => void;
  lang?: Locale;
  theme?: Theme;
  t?: Translator;
}

function serveStatic(res: ServerResponse, filePath: string, contentType: string): boolean {
  if (!existsSync(filePath)) {
    return false;
  }
  res.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': 'no-cache, must-revalidate'
  });
  res.end(readFileSync(filePath));
  return true;
}

function adminReturnPath(req: IncomingMessage): string {
  try {
    const referer = new URL(req.headers.referer ?? '', `http://${req.headers.host ?? 'localhost'}`);
    if (referer.pathname.startsWith('/admin')) {
      return `${referer.pathname}${referer.search}`;
    }
  } catch {
    /* keep /admin */
  }
  return '/admin';
}

function html(res: ServerResponse, status: number, body: string): void {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(body);
}

function matchPath(pathname: string, pattern: string): Record<string, string> | null {
  const pathParts = pathname.replace(/\/+$/u, '').split('/');
  const patParts = pattern.replace(/\/+$/u, '').split('/');
  if (pathParts.length !== patParts.length) {
    return null;
  }
  const out: Record<string, string> = {};
  for (let i = 0; i < patParts.length; i += 1) {
    const part = patParts[i] ?? '';
    if (part.startsWith(':')) {
      try {
        out[part.slice(1)] = decodeURIComponent(pathParts[i] ?? '');
      } catch {
        return null;
      }
    } else if (part !== pathParts[i]) {
      return null;
    }
  }
  return out;
}

function intParam(raw: string | undefined): number | null {
  const n = Number.parseInt(raw ?? '', 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

const FLASH_ERR: Record<string, string> = {
  'bad-slug': 'common.invalidSlug',
  'Ungültiger Slug': 'common.invalidSlug',
  'missing-name': 'common.missingName',
  'Name fehlt': 'common.missingName',
  'need-role': 'common.needRole',
  'Mindestens eine Rolle oder Alle Rollen': 'common.needRole',
  'id-taken': 'common.idTaken',
  'ID bereits vergeben': 'common.idTaken',
  'no-factory': 'common.noFactory',
  'Keine Werkseinstellung': 'common.noFactory',
  'missing-rev': 'common.missingRev',
  'Revision fehlt': 'common.missingRev',
  'last-role': 'common.lastRole'
};

const FLASH_SAVED: Record<string, string> = {
  '1': 'common.saved',
  restored: 'common.restored',
  deleted: 'common.deleted',
  factory: 'common.factoryShort',
  Gelöscht: 'common.deleted',
  Werkseinstellung: 'common.factoryShort',
  tested: 'resources.tested',
  reloaded: 'setting.modelsReloaded'
};

function flashFromUrl(url: URL, t: Translator): string {
  const saved = url.searchParams.get('saved');
  const warn = url.searchParams.get('warn');
  const err = url.searchParams.get('err');
  if (err) {
    return flashHtml(t(FLASH_ERR[err] ?? err), 'err');
  }
  if (warn === 'restart') {
    return flashHtml(t('flash.restart'), 'warn');
  }
  if (warn === 'restored-restart') {
    return flashHtml(t('flash.restoredRestart'), 'warn');
  }
  if (warn) {
    return flashHtml(warn, 'warn');
  }
  if (saved) {
    const key = FLASH_SAVED[saved];
    return flashHtml(key ? t(key) : saved);
  }
  return '';
}

function tx(ctx: AdminContext): Translator {
  return ctx.t ?? makeT('de');
}

function csrfFail(res: ServerResponse, path: string, t: Translator): void {
  html(res, 403, page(t('common.error'), path, `<p>${escapeHtml(t('common.csrf'))}</p>`));
}

function notFoundPage(res: ServerResponse, path: string, t: Translator): void {
  html(res, 404, page(t('common.notFound'), path, `<p>${escapeHtml(t('common.notFoundBody'))}</p>`));
}

function jsConfirm(t: Translator, key: string): string {
  return escapeHtml(`return confirm(${JSON.stringify(t(key))})`);
}

function deleteForm(
  action: string,
  csrf: string,
  t: Translator,
  confirmKey = 'common.confirmDelete'
): string {
  return `<form method="post" action="${escapeHtml(action)}" onsubmit="${jsConfirm(t, confirmKey)}">${csrfField(csrf)}<button class="btn danger" type="submit">${escapeHtml(t('common.delete'))}</button></form>`;
}

function catalogLabel(t: Translator, prefix: 'secret' | 'setting', key: string, fallback: string): string {
  const lookup = `${prefix}.${key}`;
  const value = t(lookup);
  return value === lookup ? fallback : value;
}

function checked(on: boolean): string {
  return on ? 'checked' : '';
}

function optionList(
  items: Array<{ value: string; label: string }>,
  selected: string
): string {
  return items
    .map(
      (item) =>
        `<option value="${escapeHtml(item.value)}"${item.value === selected ? ' selected' : ''}>${escapeHtml(item.label)}</option>`
    )
    .join('');
}

function groupedOptionList(
  groups: Array<{ label: string; items: Array<{ value: string; label: string }> }>,
  selected: string,
  leading?: Array<{ value: string; label: string }>
): string {
  const lead = leading?.map(
    (item) =>
      `<option value="${escapeHtml(item.value)}"${item.value === selected ? ' selected' : ''}>${escapeHtml(item.label)}</option>`
  );
  const body = groups
    .map((group) => {
      if (group.items.length === 0) {
        return '';
      }
      return `<optgroup label="${escapeHtml(group.label)}">${optionList(group.items, selected)}</optgroup>`;
    })
    .join('');
  return `${lead?.join('') ?? ''}${body}`;
}

function modelPickerFields(
  t: Translator,
  families: ModelFamilyOption[],
  selectedSlug: string,
  options: { optional: boolean }
): string {
  const selected = selectionFromSlug(families, selectedSlug);
  const familyId = options.optional && !selectedSlug ? '' : selected.family;
  const family = families.find((item) => item.id === familyId);
  const effortId = family ? selected.effort : '';
  const groups = groupedFamilies(families).flatMap((group) => {
    const vendor = t(vendorLabelKey(group.vendor));
    return group.versions.map((entry) => ({
      label: entry.version ? `${vendor} ${entry.version}` : vendor,
      items: entry.families.map((item) => ({ value: item.id, label: item.name }))
    }));
  });
  const familyOptionsHtml = groupedOptionList(
    groups,
    familyId,
    options.optional ? [{ value: '', label: t('roles.useGlobalModel') }] : undefined
  );
  const effortOptions = (family?.efforts ?? []).map((item) => ({
    value: item.id,
    label: item.label
  }));
  const catalogJson = escapeHtml(JSON.stringify(families));
  return `<div class="model-pick" data-model-picker data-optional="${options.optional ? 'true' : 'false'}" data-catalog="${catalogJson}">
      <label>${escapeHtml(t('setting.llm_model'))}
        <select name="llm_model_family" data-model-family>${familyOptionsHtml}</select>
      </label>
      <label>${escapeHtml(t('setting.llm_effort'))}
        <select name="llm_effort" data-model-effort ${family ? '' : 'disabled'}>${optionList(effortOptions, effortId)}</select>
      </label>
      <input type="hidden" name="llm_model" value="${escapeHtml(options.optional && !selectedSlug ? '' : selectedSlug)}" data-model-slug>
    </div>
    <script src="/admin/static/model-picker.js?v=ver"></script>`;
}

function allowedModelsFields(
  t: Translator,
  families: ModelFamilyOption[],
  allowedRaw: string,
  defaultSlug: string
): string {
  const allowed = parseAllowedFamilyIds(allowedRaw);
  const all = allowed === null;
  const defaultFamily = selectionFromSlug(families, defaultSlug).family;
  const groups = groupedFamilies(families)
    .map((group) => {
      const versions = group.versions
        .map((entry) => {
          const boxes = entry.families
            .map((family) => {
              const isDefault = family.id === defaultFamily;
              const on = all || (allowed?.includes(family.id) ?? false) || isDefault;
              const note = isDefault ? ` <span class="muted">(${escapeHtml(t('setting.allowedDefault'))})</span>` : '';
              return `<label class="check"><input type="checkbox" name="llm_allowed_family" value="${escapeHtml(family.id)}" ${checked(on)}${isDefault ? ' data-allowed-default disabled' : ''}> ${escapeHtml(family.name)}${note}</label>`;
            })
            .join('');
          const heading = entry.version ? `<h4>${escapeHtml(entry.version)}</h4>` : '';
          return `<div class="model-allow-version">${heading}<div class="model-allow">${boxes}</div></div>`;
        })
        .join('');
      return `<section class="model-allow-group">
        <h3>${escapeHtml(t(vendorLabelKey(group.vendor)))}</h3>
        <div class="model-allow-versions">${versions}</div>
      </section>`;
    })
    .join('');
  const presetButtons = PRESET_IDS.map((preset) => {
    const ids = presetFamilyIds(families, preset).join(',');
    return `<button type="button" class="btn secondary" data-allowed-preset="${preset}" data-ids="${escapeHtml(ids)}">${escapeHtml(t(presetLabelKey(preset)))}</button>`;
  }).join('');
  return `<fieldset class="model-allow-wrap" data-allowed-models>
      <legend>${escapeHtml(t('setting.allowedModels'))}</legend>
      <p class="muted">${escapeHtml(t('setting.allowedModelsHelp'))}</p>
      <label class="check"><input type="checkbox" name="llm_allowed_all" id="llm-allowed-all" value="1" ${checked(all)}> ${escapeHtml(t('setting.allowedAll'))}</label>
      <div class="model-allow-actions">
        <button type="button" class="btn secondary" data-allowed-all>${escapeHtml(t('setting.allowedSelectAll'))}</button>
        <button type="button" class="btn secondary" data-allowed-none>${escapeHtml(t('setting.allowedNone'))}</button>
        ${presetButtons}
      </div>
      <div class="model-allow-groups">${groups || `<p class="muted">${escapeHtml(t('setting.modelsUnavailable'))}</p>`}</div>
    </fieldset>`;
}

function allowedModelsFromForm(form: URLSearchParams, families: ModelFamilyOption[], defaultSlug: string): string {
  if (form.get('llm_allowed_all') === '1') {
    return '';
  }
  const known = new Set(families.map((item) => item.id));
  const ids = form
    .getAll('llm_allowed_family')
    .map((item) => item.trim())
    .filter((item) => known.has(item));
  const defaultFamily = selectionFromSlug(families, defaultSlug).family;
  if (defaultFamily && !ids.includes(defaultFamily)) {
    ids.push(defaultFamily);
  }
  return encodeAllowedFamilyIds(ids);
}

function modelSlugFromForm(form: URLSearchParams, families: ModelFamilyOption[]): string {
  const family = (form.get('llm_model_family') ?? '').trim();
  const effort = (form.get('llm_effort') ?? '').trim();
  const combined = resolveCatalogSlug(families, family, effort);
  if (combined) {
    return combined;
  }
  return (form.get('llm_model') ?? '').trim();
}

async function requireCsrf(req: IncomingMessage, expected: string): Promise<URLSearchParams | null> {
  const form = await readForm(req);
  if (!csrfOk(form.get('_csrf') ?? '', expected)) {
    return null;
  }
  return form;
}

export async function handleAdmin(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  ctx: AdminContext
): Promise<boolean> {
  const path = url.pathname.replace(/\/+$/u, '') || '/';
  if (path !== '/admin' && !path.startsWith('/admin/')) {
    return false;
  }
  if (!ctx.store.adminEnabled()) {
    return false;
  }
  if (!checkBasicAuth(req, ctx.store.adminUser(), ctx.store.adminPassword())) {
    unauthorizedAdmin(res);
    return true;
  }

  ctx.lang = localeFromCookie(req.headers.cookie);
  ctx.theme = themeFromCookie(req.headers.cookie);
  ctx.t = makeT(ctx.lang);
  const t = ctx.t;
  setPageI18n({ lang: ctx.lang, t, csrf: ctx.csrfToken, theme: ctx.theme ?? 'dark' });

  try {
    if (req.method === 'POST' && path === '/admin/locale') {
      const form = await requireCsrf(req, ctx.csrfToken);
      if (!form) {
        html(res, 403, page(t('common.error'), path, `<p>${escapeHtml(t('common.csrf'))}</p>`));
        return true;
      }
      res.writeHead(303, {
        Location: adminReturnPath(req),
        'Set-Cookie': localeCookie(parseLocale(form.get('lang')))
      });
      res.end();
      return true;
    }
    if (req.method === 'POST' && path === '/admin/theme') {
      const form = await requireCsrf(req, ctx.csrfToken);
      if (!form) {
        html(res, 403, page(t('common.error'), path, `<p>${escapeHtml(t('common.csrf'))}</p>`));
        return true;
      }
      res.writeHead(303, {
        Location: adminReturnPath(req),
        'Set-Cookie': themeCookie(parseTheme(form.get('theme')))
      });
      res.end();
      return true;
    }
    if (req.method === 'GET' && path === '/admin/static/admin.css') {
      if (serveStatic(res, join(publicDir, 'admin.css'), 'text/css; charset=utf-8')) {
        return true;
      }
      res.writeHead(404);
      res.end();
      return true;
    }
    if (req.method === 'GET' && path === '/admin/static/markdown-editor.js') {
      if (serveStatic(res, join(publicDir, 'markdown-editor.js'), 'text/javascript; charset=utf-8')) {
        return true;
      }
      res.writeHead(404);
      res.end();
      return true;
    }
    if (req.method === 'GET' && path === '/admin/static/resource-form.js') {
      if (serveStatic(res, join(publicDir, 'resource-form.js'), 'text/javascript; charset=utf-8')) {
        return true;
      }
      res.writeHead(404);
      res.end();
      return true;
    }
    if (req.method === 'GET' && path === '/admin/static/model-picker.js') {
      if (serveStatic(res, join(publicDir, 'model-picker.js'), 'text/javascript; charset=utf-8')) {
        return true;
      }
      res.writeHead(404);
      res.end();
      return true;
    }
    if (req.method === 'GET' && path === '/admin/static/easymde.min.css') {
      if (serveStatic(res, join(easymdeDir, 'easymde.min.css'), 'text/css; charset=utf-8')) {
        return true;
      }
      res.writeHead(404);
      res.end();
      return true;
    }
    if (req.method === 'GET' && path === '/admin/static/easymde.min.js') {
      if (serveStatic(res, join(easymdeDir, 'easymde.min.js'), 'text/javascript; charset=utf-8')) {
        return true;
      }
      res.writeHead(404);
      res.end();
      return true;
    }

    if (req.method === 'GET' && path === '/admin') {
      html(res, 200, dashboard(ctx, path, flashFromUrl(url, ctx.t ?? makeT('de'))));
      return true;
    }

    if (await routeRoles(req, res, url, path, ctx)) {
      return true;
    }
    if (await routeKeys(req, res, url, path, ctx)) {
      return true;
    }
    if (path === '/admin/fragments' || path.startsWith('/admin/fragments/')) {
      redirect(res, '/admin/resources');
      return true;
    }
    if (await routeResources(req, res, url, path, ctx)) {
      return true;
    }
    if (await routeActions(req, res, url, path, ctx)) {
      return true;
    }
    if (await routeSettings(req, res, url, path, ctx)) {
      return true;
    }
    if (await routeSecrets(req, res, url, path, ctx)) {
      return true;
    }
    if (await routeLogs(req, res, url, path, ctx)) {
      return true;
    }
    if (await routeUsage(req, res, url, path, ctx)) {
      return true;
    }

    html(res, 404, page(t('common.notFound'), path, `<p>${escapeHtml(t('common.notFoundBody'))}</p>`));
  } catch (error) {
    if (res.headersSent) {
      return true;
    }
    const message = error instanceof Error ? error.message : 'error';
    const shown =
      message === 'body_too_large'
        ? t('common.bodyTooLarge')
        : message === 'id_taken' || /UNIQUE constraint/iu.test(message)
          ? t('common.idTaken')
          : message === 'last_role'
            ? t('common.lastRole')
            : t('common.error');
    html(res, 400, page(t('common.error'), path, `<p>${escapeHtml(shown)}</p>`));
  }
  return true;
}

function dashboard(ctx: AdminContext, path: string, flash: string): string {
  const t = tx(ctx);
  const runtime = ctx.store.getRuntime();
  const role = ctx.store.getDefaultRole();
  const logs = ctx.store.listOutboundLogs({ limit: 8 });
  const logRows = logs.rows
    .map(
      (row) =>
        `<tr><td><a href="/admin/logs/${row.id}">${escapeHtml(row.createdAt)}</a></td><td>${escapeHtml(row.ticket)}</td><td>${escapeHtml(row.dest)}</td><td>${formatTokenCount(row.totalTokens)}</td></tr>`
    )
    .join('');
  return page(
    t('dash.title'),
    path,
    `<h2>${escapeHtml(t('dash.title'))}</h2>
    <p class="muted">${escapeHtml(t('dash.intro'))}</p>
    <table>
      <tr><th>${escapeHtml(t('roles.sidebar'))}</th><td>${escapeHtml(role ? `${role.name} (${role.slug})` : '—')}</td></tr>
      <tr><th>${escapeHtml(t('dash.sessionApi'))}</th><td><code>/v1/session</code>${role ? ` · <code>${escapeHtml(`/v1/roles/${role.slug}/session`)}</code>` : ''}</td></tr>
      <tr><th>${escapeHtml(t('nav.keys'))}</th><td><a href="/admin/keys">${ctx.store.listApiKeys().length}</a></td></tr>
      <tr><th>${escapeHtml(t('dash.runtime'))}</th><td>${escapeHtml(runtime.runtime)}</td></tr>
      <tr><th>${escapeHtml(t('dash.model'))}</th><td>${escapeHtml(runtime.llmModel || '—')}</td></tr>
      ${
        runtime.runtime === 'llm'
          ? `<tr><th>${escapeHtml(t('dash.providerModel'))}</th><td>${escapeHtml(runtime.llmProvider)} / ${escapeHtml(runtime.llmModel)}</td></tr>
      <tr><th>${escapeHtml(t('dash.llmUrl'))}</th><td>${escapeHtml(runtime.llmBaseUrl)}</td></tr>`
          : ''
      }
    </table>
    <h3>${escapeHtml(t('logs.title'))}</h3>
    <table><thead><tr><th>${escapeHtml(t('common.time'))}</th><th>${escapeHtml(t('logs.ticket'))}</th><th>${escapeHtml(t('logs.dest'))}</th><th>${escapeHtml(t('logs.tokens'))}</th></tr></thead><tbody>${logRows || `<tr><td colspan="4">${escapeHtml(t('logs.empty'))}</td></tr>`}</tbody></table>`,
    flash
  );
}

async function routeRoles(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  path: string,
  ctx: AdminContext
): Promise<boolean> {
  if (req.method === 'GET' && path === '/admin/roles') {
    const t = tx(ctx);
    const roles = ctx.store.listRoles();
    const canDelete = roles.length > 1;
    const rows = roles
      .map(
        (role) => `<tr>
          <td><a href="/admin/roles/${role.id}">${escapeHtml(role.name)}</a></td>
          <td>${escapeHtml(role.slug)}</td>
          <td>${role.isDefault ? escapeHtml(t('common.yesFull')) : ''}</td>
          <td>${role.enabled ? escapeHtml(t('common.yes')) : escapeHtml(t('common.no'))}</td>
          <td>rev ${role.revision}</td>
          <td>${canDelete ? deleteForm(`/admin/roles/${role.id}/delete`, ctx.csrfToken, t, 'common.confirmDeleteRole') : ''}</td>
        </tr>`
      )
      .join('');
    html(
      res,
      200,
      page(
        t('roles.title'),
        path,
        `<h2>${escapeHtml(t('roles.title'))}</h2>
        <p><a class="btn" href="/admin/roles/new">${escapeHtml(t('roles.new'))}</a></p>
        <table><thead><tr><th>${escapeHtml(t('common.name'))}</th><th>${escapeHtml(t('common.slug'))}</th><th>${escapeHtml(t('common.active'))}</th><th>${escapeHtml(t('common.status'))}</th><th>${escapeHtml(t('common.rev'))}</th><th></th></tr></thead>
        <tbody>${rows}</tbody></table>`,
        flashFromUrl(url, t)
      )
    );
    return true;
  }

  if (req.method === 'GET' && path === '/admin/roles/new') {
    const catalog = cachedModelCatalog(ctx.store.getRuntime());
    html(res, 200, page(tx(ctx)('roles.new'), path, roleForm(ctx, null, catalog), flashFromUrl(url, tx(ctx))));
    return true;
  }

  const create = matchPath(path, '/admin/roles');
  if (req.method === 'POST' && create && path === '/admin/roles') {
    const form = await requireCsrf(req, ctx.csrfToken);
    if (!form) {
      csrfFail(res, path, tx(ctx));
      return true;
    }
    const slug = (form.get('slug') ?? '').trim();
    if (!slugOk(slug)) {
      redirect(res, '/admin/roles/new?err=bad-slug');
      return true;
    }
    const resourceSlugs = form.getAll('resource_slug').filter((slug) => slugOk(slug));
    const catalog = cachedModelCatalog(ctx.store.getRuntime());
    const family = (form.get('llm_model_family') ?? '').trim();
    const llmModel = family ? modelSlugFromForm(form, catalog.families) : '';
    let id: number;
    try {
      id = ctx.store.createRole({
      slug,
      name: (form.get('name') ?? '').trim() || slug,
      description: (form.get('description') ?? '').trim(),
      systemPrompt: form.get('system_prompt') ?? '',
      includeMcpRules: resourceSlugs.includes('osticket-mcp'),
      resourceSlugs,
      llmProvider: (form.get('llm_provider') ?? '').trim(),
      llmModel,
      isDefault: form.get('is_default') === '1',
      createdBy: ctx.store.adminUser(),
      note: (form.get('note') ?? '').trim() || 'angelegt'
      });
    } catch (error) {
      if (error instanceof Error && error.message === 'id_taken') {
        redirect(res, '/admin/roles/new?err=id-taken');
        return true;
      }
      throw error;
    }
    redirect(res, `/admin/roles/${id}?saved=1`);
    return true;
  }

  const one = matchPath(path, '/admin/roles/:id');
  const id = one ? intParam(one.id) : null;
  if (req.method === 'GET' && one && id && path === `/admin/roles/${id}`) {
    const role = ctx.store.getRole(id);
    if (!role) {
      notFoundPage(res, path, tx(ctx));
      return true;
    }
    const catalog = cachedModelCatalog(ctx.store.getRuntime());
    html(res, 200, page(role.name, path, roleForm(ctx, role, catalog), flashFromUrl(url, ctx.t ?? makeT('de'))));
    return true;
  }

  if (req.method === 'POST' && one && id && path === `/admin/roles/${id}`) {
    const form = await requireCsrf(req, ctx.csrfToken);
    if (!form) {
      csrfFail(res, path, tx(ctx));
      return true;
    }
    const role = ctx.store.getRole(id);
    if (!role) {
      notFoundPage(res, path, tx(ctx));
      return true;
    }
    const resourceSlugs = form.getAll('resource_slug').filter((slug) => slugOk(slug));
    const catalog = cachedModelCatalog(ctx.store.getRuntime());
    const family = (form.get('llm_model_family') ?? '').trim();
    const llmModel = family ? modelSlugFromForm(form, catalog.families) : '';
    ctx.store.updateRole(id, {
      name: (form.get('name') ?? '').trim() || role.name,
      description: (form.get('description') ?? '').trim(),
      enabled: form.get('enabled') === '1',
      isDefault: form.get('is_default') === '1',
      systemPrompt: form.get('system_prompt') ?? '',
      includeMcpRules: resourceSlugs.includes('osticket-mcp'),
      resourceSlugs,
      llmProvider: (form.get('llm_provider') ?? '').trim(),
      llmModel,
      note: (form.get('note') ?? '').trim() || 'Änderung',
      createdBy: ctx.store.adminUser()
    });
    redirect(res, `/admin/roles/${id}?saved=1`);
    return true;
  }

  const restore = matchPath(path, '/admin/roles/:id/restore');
  const restoreId = restore ? intParam(restore.id) : null;
  if (req.method === 'POST' && restore && restoreId) {
    const form = await requireCsrf(req, ctx.csrfToken);
    if (!form) {
      csrfFail(res, path, tx(ctx));
      return true;
    }
    const revision = intParam(form.get('revision') ?? '');
    if (!revision) {
      redirect(res, `/admin/roles/${restoreId}?err=missing-rev`);
      return true;
    }
    ctx.store.restoreRole(restoreId, revision, ctx.store.adminUser());
    redirect(res, `/admin/roles/${restoreId}?saved=restored`);
    return true;
  }

  const factory = matchPath(path, '/admin/roles/:id/factory');
  const factoryId = factory ? intParam(factory.id) : null;
  if (req.method === 'POST' && factory && factoryId) {
    const form = await requireCsrf(req, ctx.csrfToken);
    if (!form) {
      csrfFail(res, path, tx(ctx));
      return true;
    }
    const role = ctx.store.getRole(factoryId);
    if (!role || !resetFactoryRole(ctx.store, role.slug, ctx.store.adminUser())) {
      redirect(res, `/admin/roles/${factoryId}?err=no-factory`);
      return true;
    }
    redirect(res, `/admin/roles/${factoryId}?saved=factory`);
    return true;
  }

  const del = matchPath(path, '/admin/roles/:id/delete');
  const delId = del ? intParam(del.id) : null;
  if (req.method === 'POST' && del && delId) {
    const form = await requireCsrf(req, ctx.csrfToken);
    if (!form) {
      csrfFail(res, path, tx(ctx));
      return true;
    }
    try {
      ctx.store.deleteRole(delId);
    } catch (error) {
      if (error instanceof Error && error.message === 'last_role') {
        redirect(res, '/admin/roles?err=last-role');
        return true;
      }
      throw error;
    }
    redirect(res, '/admin/roles?saved=deleted');
    return true;
  }

  return false;
}

function roleForm(ctx: AdminContext, role: ReturnType<AgentStore['getRole']>, catalog: LoadedCatalog): string {
  const t = tx(ctx);
  const resources = ctx.store.listResources();
  const selected = new Set(role?.resourceSlugs ?? []);
  const resourceBoxes = resources
    .map(
      (item) =>
        `<label class="check"><input type="checkbox" name="resource_slug" value="${escapeHtml(item.slug)}" ${checked(selected.has(item.slug))}> ${escapeHtml(item.name)}</label>`
    )
    .join('');
  const history = role
    ? revisionTable(
        ctx.store.listRoleRevisions(role.id).map((item) => ({
          revision: item.revision,
          createdAt: item.createdAt,
          createdBy: item.createdBy,
          note: item.note
        })),
        `/admin/roles/${role.id}/restore`,
        ctx.csrfToken,
        t
      )
    : '';
  const factory = role
    ? `<form method="post" action="/admin/roles/${role.id}/factory">${csrfField(ctx.csrfToken)}<button class="btn secondary" type="submit">${escapeHtml(t('common.factory'))}</button></form>`
    : '';
  const del =
    role && ctx.store.listRoles().length > 1
      ? deleteForm(`/admin/roles/${role.id}/delete`, ctx.csrfToken, t, 'common.confirmDeleteRole')
      : '';
  return `<h2>${role ? escapeHtml(role.name) : escapeHtml(t('roles.new'))}</h2>
    <form class="stack" method="post" action="${role ? `/admin/roles/${role.id}` : '/admin/roles'}">
      ${csrfField(ctx.csrfToken)}
      <label>${escapeHtml(t('common.name'))} <input type="text" name="name" required value="${escapeHtml(role?.name ?? '')}"></label>
      <label>${escapeHtml(t('common.slug'))} <input type="text" name="slug" ${role ? 'readonly' : 'required'} value="${escapeHtml(role?.slug ?? '')}"></label>
      ${
        role
          ? `<div class="panel">
      <h3>${escapeHtml(t('roles.endpoints'))}</h3>
      <p>${escapeHtml(t('roles.websocket'))}: <code>${escapeHtml(roleSessionPath(role.slug))}</code></p>
      <p>${escapeHtml(t('roles.actionsPath'))}: <code>${escapeHtml(roleActionsPath(role.slug))}</code></p>
      <p class="muted">${escapeHtml(t('roles.endpointsHelp'))}</p>
    </div>`
          : ''
      }
      <label>${escapeHtml(t('roles.description'))} <input type="text" name="description" value="${escapeHtml(role?.description ?? '')}"></label>
      <label>${escapeHtml(t('roles.systemPrompt'))} <textarea class="tall markdown" name="system_prompt">${escapeHtml(role?.systemPrompt ?? '')}</textarea></label>
      <fieldset><legend>${escapeHtml(t('nav.resources'))}</legend>
        <p class="muted">${escapeHtml(t('roles.resourcesHelp'))}</p>
        ${resourceBoxes || `<p class="muted">${escapeHtml(t('roles.noResources'))}</p>`}
      </fieldset>
      <label>${escapeHtml(t('roles.modelOverride'))}</label>
      ${
        catalog.families.length > 0
          ? modelPickerFields(t, ensureCatalogSlug(catalog.families, role?.llmModel ?? ''), role?.llmModel ?? '', { optional: true })
          : `<label><input type="text" name="llm_model" value="${escapeHtml(role?.llmModel ?? '')}" placeholder="${escapeHtml(t('roles.useGlobalModel'))}"></label>`
      }
      ${catalog.error ? `<p class="muted">${escapeHtml(t('setting.modelsUnavailable'))}: ${escapeHtml(catalog.error)}</p>` : ''}
      <label>${escapeHtml(t('roles.providerOverride'))} <input type="text" name="llm_provider" value="${escapeHtml(role?.llmProvider ?? '')}"></label>
      ${
        role
          ? `<label class="check"><input type="checkbox" name="enabled" value="1" ${checked(role.enabled)}> ${escapeHtml(t('common.enabled'))}</label>`
          : ''
      }
      <label class="check"><input type="checkbox" name="is_default" value="1" ${checked(role?.isDefault ?? false)}> ${escapeHtml(t('roles.sidebar'))}</label>
      <p class="muted">${escapeHtml(t('roles.sidebarHelp'))}</p>
      <label>${escapeHtml(t('common.changeNote'))} <input type="text" name="note" value=""></label>
      <div class="row"><button class="btn" type="submit">${escapeHtml(t('common.save'))}</button></div>
    </form>
    <div class="row">${factory} ${del}</div>
    ${history}`;
}

function uniqueKeySlug(store: AgentStore, raw: string): string {
  const base = raw.toLowerCase().replace(/[^a-z0-9]+/gu, '-').replace(/^-+|-+$/gu, '').slice(0, 62);
  const start = slugOk(base) ? base : 'key';
  const taken = new Set(store.listApiKeys().map((item) => item.slug));
  if (!taken.has(start)) {
    return start;
  }
  for (let i = 2; i < 100; i += 1) {
    const candidate = `${start.slice(0, 58)}-${i}`;
    if (slugOk(candidate) && !taken.has(candidate)) {
      return candidate;
    }
  }
  throw new Error('slug_taken');
}

function parseRoleIds(form: URLSearchParams): number[] {
  return form
    .getAll('role_id')
    .map((value) => Number.parseInt(value, 10))
    .filter((id) => Number.isFinite(id) && id > 0);
}

function secretOnceBox(t: Translator, secret: string, title: string): string {
  return `<div class="secret-once">
    <p><strong>${escapeHtml(title)}</strong> ${escapeHtml(t('common.copyOnce'))}</p>
    <p><code>${escapeHtml(secret)}</code></p>
    <p><a class="btn" href="/admin/keys">${escapeHtml(t('common.backToKeys'))}</a></p>
  </div>`;
}

function keyRoleBoxes(
  ctx: AdminContext,
  selectedIds: number[],
  allowAll: boolean
): string {
  const t = tx(ctx);
  const selected = new Set(selectedIds);
  const boxes = ctx.store
    .listRoles()
    .map(
      (role) =>
        `<label class="check"><input type="checkbox" name="role_id" value="${role.id}" ${checked(selected.has(role.id))}> ${escapeHtml(role.name)} <span class="muted">(${escapeHtml(role.slug)})</span></label>`
    )
    .join('');
  return `<fieldset>
    <legend>${escapeHtml(t('keys.permissions'))}</legend>
    <label class="check"><input type="checkbox" name="allow_all_roles" value="1" ${checked(allowAll)}> ${escapeHtml(t('common.allRoles'))}</label>
    ${boxes || `<p class="muted">${escapeHtml(t('keys.noRoles'))}</p>`}
  </fieldset>`;
}

async function routeKeys(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  path: string,
  ctx: AdminContext
): Promise<boolean> {
  if (req.method === 'GET' && path === '/admin/keys') {
    const t = tx(ctx);
    const rows = ctx.store
      .listApiKeys()
      .map((key) => {
        const roles = key.allowAllRoles ? t('common.allRoles') : key.roleNames.join(', ') || '—';
        return `<tr>
          <td><a href="/admin/keys/${key.id}">${escapeHtml(key.label)}</a></td>
          <td><code>${escapeHtml(key.slug)}</code></td>
          <td class="secret-mask">${escapeHtml(key.masked)}</td>
          <td>${escapeHtml(roles)}</td>
          <td>${key.enabled ? escapeHtml(t('common.yes')) : escapeHtml(t('common.no'))}</td>
          <td>${deleteForm(`/admin/keys/${key.id}/delete`, ctx.csrfToken, t, 'common.confirmDeleteKey')}</td>
        </tr>`;
      })
      .join('');
    html(
      res,
      200,
      page(
        t('keys.title'),
        path,
        `<h2>${escapeHtml(t('keys.title'))}</h2>
        <p class="muted">${escapeHtml(t('keys.intro'))}</p>
        <p><a class="btn" href="/admin/keys/new">${escapeHtml(t('keys.new'))}</a></p>
        <table><thead><tr><th>${escapeHtml(t('common.name'))}</th><th>ID</th><th>${escapeHtml(t('keys.secret'))}</th><th>${escapeHtml(t('nav.roles'))}</th><th></th><th></th></tr></thead><tbody>${rows || `<tr><td colspan="6">${escapeHtml(t('keys.empty'))}</td></tr>`}</tbody></table>`,
        flashFromUrl(url, t)
      )
    );
    return true;
  }

  if (req.method === 'GET' && path === '/admin/keys/new') {
    const t = tx(ctx);
    const defaultRole = ctx.store.getDefaultRole();
    html(
      res,
      200,
      page(
        t('keys.newTitle'),
        path,
        `<h2>${escapeHtml(t('keys.newTitle'))}</h2>
        <form class="stack" method="post" action="/admin/keys">
          ${csrfField(ctx.csrfToken)}
          <label>${escapeHtml(t('common.name'))} <input type="text" name="label" required></label>
          <label>ID / ${escapeHtml(t('common.slug'))} <input type="text" name="slug" placeholder="${escapeHtml(t('keys.slugPlaceholder'))}"></label>
          ${keyRoleBoxes(ctx, defaultRole ? [defaultRole.id] : [], false)}
          <label>${escapeHtml(t('common.note'))} <input type="text" name="note"></label>
          <button class="btn" type="submit">${escapeHtml(t('common.create'))}</button>
        </form>`,
        flashFromUrl(url, t)
      )
    );
    return true;
  }

  if (req.method === 'POST' && path === '/admin/keys') {
    const form = await requireCsrf(req, ctx.csrfToken);
    if (!form) {
      csrfFail(res, path, tx(ctx));
      return true;
    }
    const label = (form.get('label') ?? '').trim();
    if (!label) {
      redirect(res, '/admin/keys/new?err=missing-name');
      return true;
    }
    const allowAll = form.get('allow_all_roles') === '1';
    const roleIds = parseRoleIds(form);
    if (!allowAll && roleIds.length === 0) {
      redirect(res, '/admin/keys/new?err=need-role');
      return true;
    }
    let created: { id: number; secret: string };
    try {
      created = ctx.store.createApiKey({
        slug: uniqueKeySlug(ctx.store, (form.get('slug') ?? '').trim() || label),
        label,
        allowAllRoles: allowAll,
        roleIds,
        createdBy: ctx.store.adminUser(),
        note: (form.get('note') ?? '').trim() || 'angelegt'
      });
    } catch {
      redirect(res, '/admin/keys/new?err=id-taken');
      return true;
    }
    html(
      res,
      200,
      page(
        tx(ctx)('keys.created'),
        path,
        `${secretOnceBox(tx(ctx), created.secret, tx(ctx)('keys.createdBox'))}
        <p class="muted">ID: <code>${escapeHtml(ctx.store.getApiKey(created.id)?.slug ?? '')}</code></p>`
      )
    );
    return true;
  }

  const one = matchPath(path, '/admin/keys/:id');
  const id = one ? intParam(one.id) : null;
  if (req.method === 'GET' && one && id && path === `/admin/keys/${id}`) {
    const key = ctx.store.getApiKey(id);
    if (!key) {
      notFoundPage(res, path, tx(ctx));
      return true;
    }
    const t = tx(ctx);
    html(
      res,
      200,
      page(
        key.label,
        path,
        `<h2>${escapeHtml(key.label)}</h2>
        <p class="muted">ID <code>${escapeHtml(key.slug)}</code> · ${escapeHtml(t('keys.secret'))} ${escapeHtml(key.masked)}</p>
        <form class="stack" method="post" action="/admin/keys/${key.id}">
          ${csrfField(ctx.csrfToken)}
          <label>${escapeHtml(t('common.name'))} <input type="text" name="label" required value="${escapeHtml(key.label)}"></label>
          ${keyRoleBoxes(ctx, key.roleIds, key.allowAllRoles)}
          <label class="check"><input type="checkbox" name="enabled" value="1" ${checked(key.enabled)}> ${escapeHtml(t('common.active'))}</label>
          <label>${escapeHtml(t('common.note'))} <input type="text" name="note" value="${escapeHtml(key.note)}"></label>
          <div class="row"><button class="btn" type="submit">${escapeHtml(t('common.save'))}</button></div>
        </form>
        <div class="row">
          <form method="post" action="/admin/keys/${key.id}/rotate" onsubmit="${jsConfirm(t, 'common.confirmRotate')}">${csrfField(ctx.csrfToken)}<button class="btn secondary" type="submit">${escapeHtml(t('keys.rotate'))}</button></form>
          <form method="post" action="/admin/keys/${key.id}/delete" onsubmit="${jsConfirm(t, 'common.confirmDeleteKey')}">${csrfField(ctx.csrfToken)}<button class="btn danger" type="submit">${escapeHtml(t('common.delete'))}</button></form>
        </div>`,
        flashFromUrl(url, t)
      )
    );
    return true;
  }

  if (req.method === 'POST' && one && id && path === `/admin/keys/${id}`) {
    const form = await requireCsrf(req, ctx.csrfToken);
    if (!form) {
      csrfFail(res, path, tx(ctx));
      return true;
    }
    const key = ctx.store.getApiKey(id);
    if (!key) {
      notFoundPage(res, path, tx(ctx));
      return true;
    }
    const allowAll = form.get('allow_all_roles') === '1';
    const roleIds = parseRoleIds(form);
    if (!allowAll && roleIds.length === 0) {
      redirect(res, `/admin/keys/${id}?err=need-role`);
      return true;
    }
    ctx.store.updateApiKey(id, {
      label: (form.get('label') ?? '').trim() || key.label,
      enabled: form.get('enabled') === '1',
      allowAllRoles: allowAll,
      roleIds,
      note: (form.get('note') ?? '').trim()
    });
    redirect(res, `/admin/keys/${id}?saved=1`);
    return true;
  }

  const rotate = matchPath(path, '/admin/keys/:id/rotate');
  const rotateId = rotate ? intParam(rotate.id) : null;
  if (req.method === 'POST' && rotate && rotateId) {
    const form = await requireCsrf(req, ctx.csrfToken);
    if (!form) {
      csrfFail(res, path, tx(ctx));
      return true;
    }
    const secret = ctx.store.rotateApiKeySecret(rotateId);
    html(
      res,
      200,
      page(tx(ctx)('keys.rotated'), path, secretOnceBox(tx(ctx), secret, tx(ctx)('keys.rotatedBox')))
    );
    return true;
  }

  const del = matchPath(path, '/admin/keys/:id/delete');
  const delId = del ? intParam(del.id) : null;
  if (req.method === 'POST' && del && delId) {
    const form = await requireCsrf(req, ctx.csrfToken);
    if (!form) {
      csrfFail(res, path, tx(ctx));
      return true;
    }
    ctx.store.deleteApiKey(delId);
    redirect(res, '/admin/keys?saved=deleted');
    return true;
  }

  return false;
}

function resourceStatusCell(doc: NamedDoc, t: Translator): string {
  if (doc.lastCheckOk === true) {
    return `<span class="status-ok">${escapeHtml(t('resources.statusOk'))}</span>`;
  }
  if (doc.lastCheckOk === false) {
    return `<span class="status-fail">${escapeHtml(t('resources.statusFail'))}</span>`;
  }
  return `<span class="status-unknown">${escapeHtml(t('resources.statusUnknown'))}</span>`;
}

function resourceKindSelect(selected: string, t: Translator): string {
  const options = RESOURCE_KINDS.map(
    (kind) =>
      `<option value="${kind}" ${kind === selected ? 'selected' : ''}>${escapeHtml(t(`resources.kind.${kind}`))}</option>`
  ).join('');
  return `<label>${escapeHtml(t('resources.kind'))} <select id="resource-kind" name="kind">${options}</select></label>`;
}

function resourceConfigFields(kind: string, configJson: string, t: Translator): string {
  const stdio = parseMcpStdioConfig(configJson);
  const http = parseMcpHttpConfig(configJson);
  const check = parseHttpCheckConfig(configJson);
  const headerSecrets = http.headersFromSecrets.map((item) => item.secret).join(', ');
  const url = kind === 'mcp_http' ? http.url : check.url;
  return `
    <div data-kinds="mcp_stdio">
      <p class="muted">${escapeHtml(t('resources.mcpStdioHelp'))}</p>
      <label>${escapeHtml(t('resources.command'))} <input type="text" name="mcp_command" value="${escapeHtml(stdio.command)}" placeholder="node"></label>
      <label>${escapeHtml(t('resources.args'))} <textarea name="mcp_args" rows="3" placeholder="/opt/osticket-mcp/dist/index.js">${escapeHtml(stdio.args.join('\n'))}</textarea></label>
      <label>${escapeHtml(t('resources.envSecrets'))} <input type="text" name="mcp_env_secrets" value="${escapeHtml(stdio.envFromSecrets.join(', '))}"></label>
    </div>
    <div data-kinds="mcp_http">
      <p class="muted">${escapeHtml(t('resources.mcpHttpHelp'))}</p>
      <label>${escapeHtml(t('resources.url'))} <input type="url" name="http_url" value="${escapeHtml(kind === 'mcp_http' ? url : '')}"></label>
      <label>${escapeHtml(t('resources.headersSecrets'))} <input type="text" name="http_header_secrets" value="${escapeHtml(headerSecrets)}"></label>
    </div>
    <div data-kinds="http_check webhook">
      <p class="muted">${escapeHtml(t('resources.httpHelp'))}</p>
      <label>${escapeHtml(t('resources.url'))} <input type="url" name="http_url" value="${escapeHtml(kind === 'mcp_http' ? '' : url)}"></label>
      <label>${escapeHtml(t('resources.method'))} <input type="text" name="http_method" value="${escapeHtml(check.method)}" placeholder="GET"></label>
    </div>`;
}

function resourceEditor(
  ctx: AdminContext,
  action: string,
  restoreAction: string | null,
  factoryAction: string | null,
  doc: NamedDoc | null,
  revisions: Array<{ revision: number; createdAt: string; createdBy: string; note: string }>,
  deleteAction: string | null
): string {
  const t = tx(ctx);
  const kind = doc?.kind ?? 'prompt';
  const factory = factoryAction
    ? `<form method="post" action="${factoryAction}">${csrfField(ctx.csrfToken)}<button class="btn secondary" type="submit">${escapeHtml(t('common.factory'))}</button></form>`
    : '';
  const del = deleteAction ? deleteForm(deleteAction, ctx.csrfToken, t) : '';
  const test = doc
    ? `<form method="post" action="/admin/resources/${doc.id}/check">${csrfField(ctx.csrfToken)}<button class="btn secondary" type="submit">${escapeHtml(t('resources.test'))}</button></form>`
    : '';
  const status = doc
    ? `<p>${resourceStatusCell(doc, t)}${doc.lastCheckAt ? ` <span class="check-detail">${escapeHtml(doc.lastCheckAt)} — ${escapeHtml(doc.lastCheckDetail)}</span>` : ''}</p>`
    : '';
  const history = restoreAction ? revisionTable(revisions, restoreAction, ctx.csrfToken, t) : '';
  return `<h2>${escapeHtml(doc?.name ?? t('resources.new'))}</h2>
    ${doc ? `<p class="muted">${escapeHtml(t('common.slug'))}: ${escapeHtml(doc.slug)}</p>` : ''}
    ${status}
    <form class="stack" method="post" action="${action}">
      ${csrfField(ctx.csrfToken)}
      <label>${escapeHtml(t('common.name'))} <input type="text" name="name" value="${escapeHtml(doc?.name ?? '')}" required></label>
      ${doc ? '' : `<label>${escapeHtml(t('common.slug'))} <input type="text" name="slug" required></label>`}
      ${resourceKindSelect(kind, t)}
      ${resourceConfigFields(kind, doc?.configJson ?? '{}', t)}
      <label data-kinds="prompt inventory mcp_stdio mcp_http">${escapeHtml(t('common.content'))} <textarea class="tall markdown" name="body">${escapeHtml(doc?.body ?? '')}</textarea></label>
      <label>${escapeHtml(t(doc ? 'common.changeNote' : 'common.note'))} <input type="text" name="note"></label>
      <div class="row"><button class="btn" type="submit">${escapeHtml(t(doc ? 'common.save' : 'common.create'))}</button></div>
    </form>
    <div class="row">${test} ${factory} ${del}</div>
    ${history}
    <script src="/admin/static/resource-form.js"></script>`;
}

async function routeResources(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  path: string,
  ctx: AdminContext
): Promise<boolean> {
  if (req.method === 'GET' && path === '/admin/resources') {
    const t = tx(ctx);
    const rows = ctx.store
      .listResources()
      .map(
        (doc) =>
          `<tr>
            <td><a href="/admin/resources/${doc.id}">${escapeHtml(doc.name)}</a></td>
            <td>${escapeHtml(doc.slug)}</td>
            <td>${escapeHtml(t(`resources.kind.${doc.kind}`))}</td>
            <td>${resourceStatusCell(doc, t)}</td>
            <td class="check-detail">${escapeHtml(doc.lastCheckDetail)}</td>
            <td>rev ${doc.revision}</td>
            <td>${deleteForm(`/admin/resources/${doc.id}/delete`, ctx.csrfToken, t)}</td>
          </tr>`
      )
      .join('');
    html(
      res,
      200,
      page(
        t('nav.resources'),
        path,
        `<h2>${escapeHtml(t('nav.resources'))}</h2>
        <p class="muted">${escapeHtml(t('resources.intro'))}</p>
        <p><a class="btn" href="/admin/resources/new">${escapeHtml(t('resources.new'))}</a></p>
        <table><thead><tr><th>${escapeHtml(t('common.name'))}</th><th>${escapeHtml(t('common.slug'))}</th><th>${escapeHtml(t('resources.kind'))}</th><th>${escapeHtml(t('common.status'))}</th><th>${escapeHtml(t('resources.lastCheck'))}</th><th>${escapeHtml(t('common.rev'))}</th><th></th></tr></thead><tbody>${rows}</tbody></table>`,
        flashFromUrl(url, t)
      )
    );
    return true;
  }
  if (req.method === 'GET' && path === '/admin/resources/new') {
    html(
      res,
      200,
      page(
        tx(ctx)('resources.new'),
        path,
        resourceEditor(ctx, '/admin/resources', null, null, null, [], null),
        flashFromUrl(url, tx(ctx))
      )
    );
    return true;
  }
  if (req.method === 'POST' && path === '/admin/resources') {
    const form = await requireCsrf(req, ctx.csrfToken);
    if (!form) {
      csrfFail(res, path, tx(ctx));
      return true;
    }
    const slug = (form.get('slug') ?? '').trim();
    if (!slugOk(slug)) {
      redirect(res, '/admin/resources/new?err=bad-slug');
      return true;
    }
    const kind = parseResourceKind(form.get('kind'));
    try {
      const id = ctx.store.createResource(
        slug,
        (form.get('name') ?? '').trim() || slug,
        form.get('body') ?? '',
        ctx.store.adminUser(),
        (form.get('note') ?? '').trim() || 'angelegt',
        { kind, configJson: configFromForm(kind, form) }
      );
      redirect(res, `/admin/resources/${id}?saved=1`);
    } catch (error) {
      if (error instanceof Error && error.message === 'id_taken') {
        redirect(res, '/admin/resources/new?err=id-taken');
        return true;
      }
      throw error;
    }
    return true;
  }
  const one = matchPath(path, '/admin/resources/:id');
  const id = one ? intParam(one.id) : null;
  if (req.method === 'GET' && one && id && path === `/admin/resources/${id}`) {
    const doc = ctx.store.getResource(id);
    if (!doc) {
      notFoundPage(res, path, tx(ctx));
      return true;
    }
    html(
      res,
      200,
      page(
        doc.name,
        path,
        resourceEditor(
          ctx,
          `/admin/resources/${id}`,
          `/admin/resources/${id}/restore`,
          `/admin/resources/${id}/factory`,
          doc,
          ctx.store.listResourceRevisions(id),
          `/admin/resources/${id}/delete`
        ),
        flashFromUrl(url, tx(ctx))
      )
    );
    return true;
  }
  if (req.method === 'POST' && one && id && path === `/admin/resources/${id}`) {
    const form = await requireCsrf(req, ctx.csrfToken);
    if (!form) {
      csrfFail(res, path, tx(ctx));
      return true;
    }
    const doc = ctx.store.getResource(id);
    if (!doc) {
      notFoundPage(res, path, tx(ctx));
      return true;
    }
    const kind = parseResourceKind(form.get('kind') || doc.kind);
    ctx.store.updateResource(
      id,
      (form.get('name') ?? '').trim() || doc.name,
      form.get('body') ?? '',
      (form.get('note') ?? '').trim() || 'Änderung',
      ctx.store.adminUser(),
      { kind, configJson: configFromForm(kind, form) }
    );
    if (kind === 'mcp_stdio' || kind === 'mcp_http' || doc.kind === 'mcp_stdio' || doc.kind === 'mcp_http') {
      void ctx.onMcpRestart();
    }
    redirect(res, `/admin/resources/${id}?saved=1`);
    return true;
  }
  const check = matchPath(path, '/admin/resources/:id/check');
  const checkId = check ? intParam(check.id) : null;
  if (req.method === 'POST' && check && checkId) {
    const form = await requireCsrf(req, ctx.csrfToken);
    if (!form) {
      csrfFail(res, path, tx(ctx));
      return true;
    }
    const doc = ctx.store.getResource(checkId);
    if (!doc) {
      notFoundPage(res, path, tx(ctx));
      return true;
    }
    const runtime = ctx.store.getRuntime();
    const result = await probeResource(doc, {
      mcpServerPath: runtime.mcpServerPath,
      env: ctx.store.mcpChildEnv()
    });
    ctx.store.recordResourceCheck(checkId, result.ok, result.detail);
    redirect(res, `/admin/resources/${checkId}?saved=tested`);
    return true;
  }
  const restore = matchPath(path, '/admin/resources/:id/restore');
  const restoreId = restore ? intParam(restore.id) : null;
  if (req.method === 'POST' && restore && restoreId) {
    const form = await requireCsrf(req, ctx.csrfToken);
    if (!form) {
      csrfFail(res, path, tx(ctx));
      return true;
    }
    const revision = intParam(form.get('revision') ?? '');
    if (revision) {
      ctx.store.restoreResource(restoreId, revision, ctx.store.adminUser());
    }
    redirect(res, `/admin/resources/${restoreId}?saved=restored`);
    return true;
  }
  const factory = matchPath(path, '/admin/resources/:id/factory');
  const factoryId = factory ? intParam(factory.id) : null;
  if (req.method === 'POST' && factory && factoryId) {
    const form = await requireCsrf(req, ctx.csrfToken);
    if (!form) {
      csrfFail(res, path, tx(ctx));
      return true;
    }
    const doc = ctx.store.getResource(factoryId);
    if (!doc || !resetFactoryResource(ctx.store, doc.slug, ctx.store.adminUser())) {
      redirect(res, `/admin/resources/${factoryId}?err=no-factory`);
      return true;
    }
    redirect(res, `/admin/resources/${factoryId}?saved=factory`);
    return true;
  }
  const del = matchPath(path, '/admin/resources/:id/delete');
  const delId = del ? intParam(del.id) : null;
  if (req.method === 'POST' && del && delId) {
    const form = await requireCsrf(req, ctx.csrfToken);
    if (!form) {
      csrfFail(res, path, tx(ctx));
      return true;
    }
    ctx.store.deleteResource(delId);
    redirect(res, '/admin/resources?saved=deleted');
    return true;
  }
  return false;
}

async function routeActions(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  path: string,
  ctx: AdminContext
): Promise<boolean> {
  if (req.method === 'GET' && path === '/admin/actions') {
    const t = tx(ctx);
    const rows = ctx.store
      .listActions()
      .map(
        (action) =>
          `<tr>
            <td><a href="/admin/actions/${action.id}">${escapeHtml(action.label)}</a></td>
            <td>${escapeHtml(action.slug)}</td>
            <td>${action.enabled ? escapeHtml(t('common.yes')) : escapeHtml(t('common.no'))}</td>
            <td>rev ${action.revision}</td>
            <td>${deleteForm(`/admin/actions/${action.id}/delete`, ctx.csrfToken, t)}</td>
          </tr>`
      )
      .join('');
    html(
      res,
      200,
      page(
        t('nav.actions'),
        path,
        `<h2>${escapeHtml(t('actions.title'))}</h2>
        <div class="row">
          <a class="btn" href="/admin/actions/new">${escapeHtml(t('actions.new'))}</a>
          <form method="post" action="/admin/actions/factory">${csrfField(ctx.csrfToken)}<button class="btn secondary" type="submit">${escapeHtml(t('common.factoryShort'))}</button></form>
        </div>
        <table><thead><tr><th>${escapeHtml(t('common.label'))}</th><th>${escapeHtml(t('common.slug'))}</th><th>${escapeHtml(t('common.status'))}</th><th>${escapeHtml(t('common.rev'))}</th><th></th></tr></thead><tbody>${rows}</tbody></table>`,
        flashFromUrl(url, t)
      )
    );
    return true;
  }
  if (req.method === 'POST' && path === '/admin/actions/factory') {
    const form = await requireCsrf(req, ctx.csrfToken);
    if (!form) {
      csrfFail(res, path, tx(ctx));
      return true;
    }
    resetFactoryActions(ctx.store, ctx.store.adminUser());
    redirect(res, '/admin/actions?saved=factory');
    return true;
  }
  if (req.method === 'GET' && path === '/admin/actions/new') {
    const t = tx(ctx);
    html(
      res,
      200,
      page(
        t('actions.new'),
        path,
        `<h2>${escapeHtml(t('actions.new'))}</h2>
        <form class="stack" method="post" action="/admin/actions">
          ${csrfField(ctx.csrfToken)}
          <label>${escapeHtml(t('common.label'))} <input type="text" name="label" required></label>
          <label>${escapeHtml(t('common.slug'))} <input type="text" name="slug" required></label>
          <label>${escapeHtml(t('common.prompt'))} <textarea class="markdown" name="prompt"></textarea></label>
          <label class="check"><input type="checkbox" name="include_tab_context" value="1" checked> ${escapeHtml(t('actions.tabContext'))}</label>
          <label>${escapeHtml(t('actions.sort'))} <input type="number" name="sort_order" value="0"></label>
          <button class="btn" type="submit">${escapeHtml(t('common.create'))}</button>
        </form>`,
        flashFromUrl(url, t)
      )
    );
    return true;
  }
  if (req.method === 'POST' && path === '/admin/actions') {
    const form = await requireCsrf(req, ctx.csrfToken);
    if (!form) {
      csrfFail(res, path, tx(ctx));
      return true;
    }
    const slug = (form.get('slug') ?? '').trim();
    if (!slugOk(slug)) {
      redirect(res, '/admin/actions/new?err=bad-slug');
      return true;
    }
    try {
      const id = ctx.store.createAction({
      slug,
      label: (form.get('label') ?? '').trim() || slug,
      prompt: form.get('prompt') ?? '',
      includeTabContext: form.get('include_tab_context') === '1',
      sortOrder: Number.parseInt(form.get('sort_order') ?? '0', 10) || 0,
      createdBy: ctx.store.adminUser()
      });
      redirect(res, `/admin/actions/${id}?saved=1`);
    } catch (error) {
      if (error instanceof Error && error.message === 'id_taken') {
        redirect(res, '/admin/actions/new?err=id-taken');
        return true;
      }
      throw error;
    }
    return true;
  }
  const one = matchPath(path, '/admin/actions/:id');
  const id = one ? intParam(one.id) : null;
  if (req.method === 'GET' && one && id && path === `/admin/actions/${id}`) {
    const action = ctx.store.getAction(id);
    if (!action) {
      notFoundPage(res, path, tx(ctx));
      return true;
    }
    const t = tx(ctx);
    html(
      res,
      200,
      page(
        action.label,
        path,
        `<h2>${escapeHtml(action.label)}</h2>
        <form class="stack" method="post" action="/admin/actions/${action.id}">
          ${csrfField(ctx.csrfToken)}
          <label>${escapeHtml(t('common.label'))} <input type="text" name="label" value="${escapeHtml(action.label)}"></label>
          <p class="muted">${escapeHtml(t('common.slug'))}: ${escapeHtml(action.slug)}</p>
          <label>${escapeHtml(t('common.prompt'))} <textarea class="markdown" name="prompt">${escapeHtml(action.prompt)}</textarea></label>
          <label class="check"><input type="checkbox" name="include_tab_context" value="1" ${checked(action.includeTabContext)}> ${escapeHtml(t('actions.tabContext'))}</label>
          <label class="check"><input type="checkbox" name="enabled" value="1" ${checked(action.enabled)}> ${escapeHtml(t('common.enabled'))}</label>
          <label>${escapeHtml(t('actions.sort'))} <input type="number" name="sort_order" value="${action.sortOrder}"></label>
          <label>${escapeHtml(t('common.changeNote'))} <input type="text" name="note"></label>
          <div class="row">
            <button class="btn" type="submit">${escapeHtml(t('common.save'))}</button>
          </div>
        </form>
        <form method="post" action="/admin/actions/${action.id}/delete" onsubmit="${jsConfirm(t, 'common.confirmDelete')}">${csrfField(ctx.csrfToken)}<button class="btn danger" type="submit">${escapeHtml(t('common.delete'))}</button></form>
        ${revisionTable(
          ctx.store.listActionRevisions(action.id).map((item) => ({
            revision: item.revision,
            createdAt: item.createdAt,
            createdBy: item.createdBy,
            note: item.note
          })),
          `/admin/actions/${action.id}/restore`,
          ctx.csrfToken,
          t
        )}`,
        flashFromUrl(url, t)
      )
    );
    return true;
  }
  if (req.method === 'POST' && one && id && path === `/admin/actions/${id}`) {
    const form = await requireCsrf(req, ctx.csrfToken);
    if (!form) {
      csrfFail(res, path, tx(ctx));
      return true;
    }
    const action = ctx.store.getAction(id);
    if (!action) {
      notFoundPage(res, path, tx(ctx));
      return true;
    }
    ctx.store.updateAction(id, {
      label: (form.get('label') ?? '').trim() || action.label,
      prompt: form.get('prompt') ?? '',
      includeTabContext: form.get('include_tab_context') === '1',
      sortOrder: Number.parseInt(form.get('sort_order') ?? '0', 10) || 0,
      enabled: form.get('enabled') === '1',
      note: (form.get('note') ?? '').trim() || 'Änderung',
      createdBy: ctx.store.adminUser()
    });
    redirect(res, `/admin/actions/${id}?saved=1`);
    return true;
  }
  const restore = matchPath(path, '/admin/actions/:id/restore');
  const restoreId = restore ? intParam(restore.id) : null;
  if (req.method === 'POST' && restore && restoreId) {
    const form = await requireCsrf(req, ctx.csrfToken);
    if (!form) {
      csrfFail(res, path, tx(ctx));
      return true;
    }
    const revision = intParam(form.get('revision') ?? '');
    if (revision) {
      ctx.store.restoreAction(restoreId, revision, ctx.store.adminUser());
    }
    redirect(res, `/admin/actions/${restoreId}?saved=restored`);
    return true;
  }
  const del = matchPath(path, '/admin/actions/:id/delete');
  const delId = del ? intParam(del.id) : null;
  if (req.method === 'POST' && del && delId) {
    const form = await requireCsrf(req, ctx.csrfToken);
    if (!form) {
      csrfFail(res, path, tx(ctx));
      return true;
    }
    ctx.store.deleteAction(delId);
    redirect(res, '/admin/actions?saved=deleted');
    return true;
  }
  return false;
}

async function routeSettings(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  path: string,
  ctx: AdminContext
): Promise<boolean> {
  if (req.method === 'GET' && path === '/admin/settings') {
    const t = tx(ctx);
    const settings = ctx.store.listSettings();
    const runtime = ctx.store.getRuntime();
    if (url.searchParams.get('refresh') === '1') {
      await loadModelCatalog(runtime, { refresh: true });
      redirect(res, '/admin/settings?saved=reloaded');
      return true;
    }
    const catalog = await loadModelCatalog(runtime);
    const cacheInfo = modelCatalogCacheInfo();
    const cacheHint = cacheInfo
      ? ` ${escapeHtml(t('setting.modelsCache'))} (${Math.max(0, Math.round(cacheInfo.ageMs / 60000))} / 60 min)`
      : '';
    const sourceHint =
      catalog.source === 'cursor_cli' ? t('setting.modelsSourceCli') : t('setting.modelsSourceLlm');
    const globalModel = ctx.store.getSetting('llm_model') || runtime.llmModel;
    const allowDefault =
      catalogHasSlug(catalog.families, globalModel)
        ? globalModel
        : catalogHasSlug(catalog.families, 'auto')
          ? 'auto'
          : globalModel;
    const fields = settings
      .map((item) => {
        if (item.key === 'llm_allowed_models') {
          return allowedModelsFields(t, catalog.families, item.value, allowDefault);
        }
        if (item.key === 'llm_model') {
          const known = catalogHasSlug(catalog.families, item.value);
          const pickerSlug =
            known || catalog.families.length === 0
              ? item.value
              : catalogHasSlug(catalog.families, 'auto')
                ? 'auto'
                : item.value;
          const families = ensureCatalogSlug(catalog.families, item.value);
          const picker =
            catalog.families.length > 0
              ? modelPickerFields(t, families, pickerSlug, { optional: false })
              : `<label>${escapeHtml(catalogLabel(t, 'setting', item.key, 'LLM-Modell'))}
          <input type="text" name="llm_model" value="${escapeHtml(item.value)}"></label>`;
          const unknown =
            !known && item.value
              ? `<p class="muted">${escapeHtml(t('setting.modelUnknown'))} <code>${escapeHtml(item.value)}</code></p>`
              : '';
          return `${picker}${unknown}
          <p class="muted">${escapeHtml(t('setting.modelsHelp'))} ${escapeHtml(sourceHint)}${cacheHint}${
            catalog.error ? ` ${escapeHtml(t('setting.modelsUnavailable'))}: ${escapeHtml(catalog.error)}` : ''
          } <a href="/admin/settings?refresh=1">${escapeHtml(t('setting.refreshModels'))}</a>
          <span class="muted">rev ${item.revision}</span></p>`;
        }
        const def = SETTING_DEFS.find((entry) => entry.key === item.key);
        const label = catalogLabel(t, 'setting', item.key, def?.label ?? item.key);
        return `<label>${escapeHtml(label)}
          <input type="text" name="${escapeHtml(item.key)}" value="${escapeHtml(item.value)}">
          <span class="muted">rev ${item.revision}</span></label>`;
      })
      .join('');
    const history = settings
      .map((item) => {
        const rows = ctx.store.listSettingRevisions(item.key).map((rev) => ({
          revision: rev.revision,
          createdAt: rev.createdAt,
          createdBy: rev.createdBy,
          note: `${rev.note} (${rev.value})`
        }));
        return `<h3>${escapeHtml(item.key)}</h3>${revisionTable(rows, `/admin/settings/${item.key}/restore`, ctx.csrfToken, t)}`;
      })
      .join('');
    html(
      res,
      200,
      page(
        t('nav.settings'),
        path,
        `<h2>${escapeHtml(t('nav.settings'))}</h2>
        <form class="stack" method="post" action="/admin/settings">
          ${csrfField(ctx.csrfToken)}
          ${fields}
          <label>${escapeHtml(t('common.changeNote'))} <input type="text" name="note"></label>
          <button class="btn" type="submit">${escapeHtml(t('common.save'))}</button>
        </form>
        ${history}`,
        flashFromUrl(url, t)
      )
    );
    return true;
  }
  if (req.method === 'POST' && path === '/admin/settings') {
    const form = await requireCsrf(req, ctx.csrfToken);
    if (!form) {
      csrfFail(res, path, tx(ctx));
      return true;
    }
    const catalog = cachedModelCatalog(ctx.store.getRuntime());
    const values: Record<string, string> = {};
    for (const def of SETTING_DEFS) {
      if (def.key === 'llm_model') {
        values[def.key] = modelSlugFromForm(form, catalog.families) || (form.get('llm_model') ?? '').trim();
        continue;
      }
      if (def.key === 'llm_allowed_models') {
        values[def.key] = allowedModelsFromForm(form, catalog.families, values.llm_model || ctx.store.getSetting('llm_model'));
        continue;
      }
      values[def.key] = (form.get(def.key) ?? '').trim();
    }
    ctx.store.updateSettings(values, (form.get('note') ?? '').trim() || 'Änderung', ctx.store.adminUser());
    redirect(res, '/admin/settings?saved=1');
    return true;
  }
  const restore = matchPath(path, '/admin/settings/:key/restore');
  if (req.method === 'POST' && restore) {
    const form = await requireCsrf(req, ctx.csrfToken);
    if (!form) {
      csrfFail(res, path, tx(ctx));
      return true;
    }
    const revision = intParam(form.get('revision') ?? '');
    if (revision) {
      ctx.store.restoreSetting(restore.key, revision, ctx.store.adminUser());
    }
    redirect(res, '/admin/settings?saved=restored');
    return true;
  }
  return false;
}

async function routeSecrets(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  path: string,
  ctx: AdminContext
): Promise<boolean> {
  if (req.method === 'GET' && path === '/admin/secrets') {
    const t = tx(ctx);
    const rows = ctx.store
      .listSecrets()
      .map((item) => {
        const restart =
          item.restart === 'listen'
            ? t('secrets.restartListen')
            : item.restart === 'mcp'
              ? t('secrets.restartMcp')
              : '';
        const def = SECRET_DEF_BY_KEY.get(item.key);
        const label = catalogLabel(t, 'secret', item.key, item.label);
        const field =
          item.kind === 'credential'
            ? `<input type="password" name="${escapeHtml(item.key)}" placeholder="${escapeHtml(t('secrets.keep'))}" autocomplete="new-password">
               <div class="secret-mask muted">${escapeHtml(t('secrets.current'))}: ${escapeHtml(item.masked)}</div>`
            : `<input type="text" name="${escapeHtml(item.key)}" value="${escapeHtml(item.masked === '—' ? '' : ctx.store.getSecret(item.key))}" placeholder="${escapeHtml(def?.allowBlank ? t('secrets.blankOk') : t('secrets.keep'))}">`;
        return `<tr>
          <td>${escapeHtml(label)}<div class="muted">${escapeHtml(item.key)}${restart ? ` · ${escapeHtml(restart)}` : ''}</div></td>
          <td>${field}</td>
          <td><a href="/admin/secrets/${encodeURIComponent(item.key)}">${escapeHtml(t('common.history'))}</a></td>
        </tr>`;
      })
      .join('');
    html(
      res,
      200,
      page(
        t('nav.secrets'),
        path,
        `<h2>${escapeHtml(t('secrets.title'))}</h2>
        <p class="muted">${escapeHtml(t('secrets.intro'))}</p>
        <form method="post" action="/admin/secrets">
          ${csrfField(ctx.csrfToken)}
          <table><thead><tr><th>${escapeHtml(t('secrets.keyCol'))}</th><th>${escapeHtml(t('secrets.valueCol'))}</th><th></th></tr></thead><tbody>${rows}</tbody></table>
          <p><label>${escapeHtml(t('common.changeNote'))} <input type="text" name="note"></label></p>
          <button class="btn" type="submit">${escapeHtml(t('common.save'))}</button>
        </form>`,
        flashFromUrl(url, t)
      )
    );
    return true;
  }
  if (req.method === 'POST' && path === '/admin/secrets') {
    const form = await requireCsrf(req, ctx.csrfToken);
    if (!form) {
      csrfFail(res, path, tx(ctx));
      return true;
    }
    const values: Record<string, string> = {};
    for (const item of ctx.store.listSecrets()) {
      const raw = form.get(item.key);
      if (raw === null) {
        continue;
      }
      if (raw === '') {
        if (item.kind === 'credential') {
          continue;
        }
        if (!SECRET_DEF_BY_KEY.get(item.key)?.allowBlank) {
          continue;
        }
      }
      values[item.key] = raw;
    }
    const changed = ctx.store.updateSecrets(
      values,
      (form.get('note') ?? '').trim() || 'Änderung',
      ctx.store.adminUser()
    );
    const hints = ctx.store.secretChangeHints(changed);
    if (hints.mcp) {
      await ctx.onMcpRestart();
    }
    if (hints.listen) {
      redirect(res, '/admin/secrets?warn=restart');
      ctx.onListenRestart();
      return true;
    }
    redirect(res, '/admin/secrets?saved=1');
    return true;
  }
  const one = matchPath(path, '/admin/secrets/:key');
  if (req.method === 'GET' && one && path === `/admin/secrets/${one.key}`) {
    const def = SECRET_DEF_BY_KEY.get(one.key);
    const revs = ctx.store.listSecretRevisions(one.key).map((rev) => ({
      revision: rev.revision,
      createdAt: rev.createdAt,
      createdBy: rev.createdBy,
      note: `${rev.note} · ${maskSecret(rev.value, def?.kind ?? 'env')}`
    }));
    const t = tx(ctx);
    html(
      res,
      200,
      page(
        one.key,
        path,
        `<h2>${escapeHtml(catalogLabel(t, 'secret', one.key, def?.label ?? one.key))}</h2>
        <p><a href="/admin/secrets">${escapeHtml(t('common.back'))}</a></p>
        ${revisionTable(revs, `/admin/secrets/${encodeURIComponent(one.key)}/restore`, ctx.csrfToken, t)}`,
        flashFromUrl(url, t)
      )
    );
    return true;
  }
  const restore = matchPath(path, '/admin/secrets/:key/restore');
  if (req.method === 'POST' && restore) {
    const form = await requireCsrf(req, ctx.csrfToken);
    if (!form) {
      csrfFail(res, path, tx(ctx));
      return true;
    }
    const revision = intParam(form.get('revision') ?? '');
    const changed = revision
      ? ctx.store.restoreSecret(restore.key, revision, ctx.store.adminUser())
      : [];
    const hints = ctx.store.secretChangeHints(changed);
    if (hints.mcp) {
      await ctx.onMcpRestart();
    }
    if (hints.listen) {
      redirect(res, `/admin/secrets/${encodeURIComponent(restore.key)}?warn=restored-restart`);
      ctx.onListenRestart();
      return true;
    }
    redirect(res, `/admin/secrets/${encodeURIComponent(restore.key)}?saved=restored`);
    return true;
  }
  return false;
}

async function routeLogs(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  path: string,
  ctx: AdminContext
): Promise<boolean> {
  const t = ctx.t ?? makeT('de');
  if (req.method === 'GET' && path === '/admin/logs') {
    const ticket = url.searchParams.get('ticket') ?? '';
    const dest = url.searchParams.get('dest') ?? '';
    const from = url.searchParams.get('from') ?? '';
    const to = url.searchParams.get('to') ?? '';
    const offset = Number.parseInt(url.searchParams.get('offset') ?? '0', 10) || 0;
    const result = ctx.store.listOutboundLogs({ ticket, dest, from, to, limit: 50, offset });
    const rows = result.rows
      .map(
        (row) =>
          `<tr><td><a href="/admin/logs/${row.id}">${escapeHtml(row.createdAt)}</a></td><td>${escapeHtml(row.ticket)}</td><td>${escapeHtml(row.dest)}</td><td>${escapeHtml(row.roleSlug)}</td><td>${escapeHtml(row.keyId)}</td><td>${formatTokenCount(row.totalTokens)}</td></tr>`
      )
      .join('');
    const next = offset + 50 < result.total ? offset + 50 : null;
    const prev = offset > 0 ? Math.max(offset - 50, 0) : null;
    const q = new URLSearchParams({ ticket, dest, from, to });
    html(
      res,
      200,
      page(
        t('logs.title'),
        path,
        `<h2>${escapeHtml(t('logs.title'))}</h2>
        <p class="muted">${result.total} ${escapeHtml(t('logs.entries'))}</p>
        <form class="row" method="get" action="/admin/logs">
          <label>${escapeHtml(t('logs.ticket'))} <input type="text" name="ticket" value="${escapeHtml(ticket)}"></label>
          <label>${escapeHtml(t('logs.dest'))} <input type="text" name="dest" value="${escapeHtml(dest)}"></label>
          <label>${escapeHtml(t('common.fromDate'))} <input type="text" name="from" placeholder="2026-01-01" value="${escapeHtml(from)}"></label>
          <label>${escapeHtml(t('logs.until'))} <input type="text" name="to" value="${escapeHtml(to)}"></label>
          <button class="btn secondary" type="submit">${escapeHtml(t('common.filter'))}</button>
        </form>
        <table><thead><tr><th>${escapeHtml(t('common.time'))}</th><th>${escapeHtml(t('logs.ticket'))}</th><th>${escapeHtml(t('logs.dest'))}</th><th>${escapeHtml(t('logs.role'))}</th><th>${escapeHtml(t('usage.key'))}</th><th>${escapeHtml(t('logs.tokens'))}</th></tr></thead>
        <tbody>${rows || `<tr><td colspan="6">${escapeHtml(t('logs.empty'))}</td></tr>`}</tbody></table>
        <div class="pager">
          ${prev !== null ? `<a href="/admin/logs?${q.toString()}&offset=${prev}">${escapeHtml(t('common.prev'))}</a>` : ''}
          ${next !== null ? `<a href="/admin/logs?${q.toString()}&offset=${next}">${escapeHtml(t('common.next'))}</a>` : ''}
        </div>`,
        flashFromUrl(url, t)
      )
    );
    return true;
  }
  const one = matchPath(path, '/admin/logs/:id');
  const id = one ? intParam(one.id) : null;
  if (req.method === 'GET' && one && id) {
    const row = ctx.store.getOutboundLog(id);
    if (!row) {
      html(res, 404, page(t('logs.title'), path, `<p>${escapeHtml(t('common.notFoundBody'))}</p>`));
      return true;
    }
    html(
      res,
      200,
      page(
        `${t('logs.title')} ${row.id}`,
        path,
        `<h2>${escapeHtml(t('logs.title'))} ${row.id}</h2>
        <p><a href="/admin/logs">${escapeHtml(t('common.back'))}</a></p>
        <table>
          <tr><th>${escapeHtml(t('common.time'))}</th><td>${escapeHtml(row.createdAt)}</td></tr>
          <tr><th>${escapeHtml(t('logs.ticket'))}</th><td>${escapeHtml(row.ticket)}</td></tr>
          <tr><th>${escapeHtml(t('logs.dest'))}</th><td>${escapeHtml(row.dest)}</td></tr>
          <tr><th>${escapeHtml(t('logs.role'))}</th><td>${escapeHtml(row.roleSlug)}</td></tr>
          <tr><th>${escapeHtml(t('usage.key'))}</th><td>${escapeHtml(row.keyId)}</td></tr>
          <tr><th>${escapeHtml(t('usage.prompt'))}</th><td>${formatTokenCount(row.promptTokens)}</td></tr>
          <tr><th>${escapeHtml(t('usage.completion'))}</th><td>${formatTokenCount(row.completionTokens)}</td></tr>
          <tr><th>${escapeHtml(t('usage.cacheRead'))}</th><td>${formatTokenCount(row.cacheReadTokens)}</td></tr>
          <tr><th>${escapeHtml(t('usage.cacheWrite'))}</th><td>${formatTokenCount(row.cacheWriteTokens)}</td></tr>
          <tr><th>${escapeHtml(t('usage.total'))}</th><td>${formatTokenCount(row.totalTokens)}</td></tr>
          <tr><th>${escapeHtml(t('logs.placeholders'))}</th><td><pre>${escapeHtml(row.placeholdersJson)}</pre></td></tr>
        </table>
        <h3>${escapeHtml(t('logs.prompt'))}</h3>
        <pre>${escapeHtml(row.prompt)}</pre>`
      )
    );
    return true;
  }
  return false;
}

async function routeUsage(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  path: string,
  ctx: AdminContext
): Promise<boolean> {
  if (req.method !== 'GET' || path !== '/admin/usage') {
    return false;
  }
  const t = ctx.t ?? makeT('de');
  const from = url.searchParams.get('from') ?? '';
  const to = url.searchParams.get('to') ?? '';
  const byKey = ctx.store.usageByKey({ from, to });
  const byDay = ctx.store.usageByDay({ from, to });
  const keyRows = byKey
    .map(
      (row) => `<tr>
        <td>${escapeHtml(row.label)}</td>
        <td><code>${escapeHtml(row.keyId || t('usage.unknown'))}</code></td>
        <td>${row.calls}</td>
        <td>${formatTokenCount(row.promptTokens)}</td>
        <td>${formatTokenCount(row.completionTokens)}</td>
        <td>${formatTokenCount(row.cacheReadTokens)}</td>
        <td>${formatTokenCount(row.cacheWriteTokens)}</td>
        <td>${formatTokenCount(row.totalTokens)}</td>
      </tr>`
    )
    .join('');
  const dayRows = byDay
    .map(
      (row) =>
        `<tr><td>${escapeHtml(row.day)}</td><td><code>${escapeHtml(row.keyId || t('usage.unknown'))}</code></td><td>${row.calls}</td><td>${formatTokenCount(row.totalTokens)}</td></tr>`
    )
    .join('');
  html(
    res,
    200,
    page(
      t('usage.title'),
      path,
      `<h2>${escapeHtml(t('usage.title'))}</h2>
      <p class="muted">${escapeHtml(t('usage.intro'))}</p>
      <form class="row" method="get" action="/admin/usage">
        <label>${escapeHtml(t('common.fromDate'))} <input type="text" name="from" placeholder="2026-01-01" value="${escapeHtml(from)}"></label>
        <label>${escapeHtml(t('logs.until'))} <input type="text" name="to" value="${escapeHtml(to)}"></label>
        <button class="btn secondary" type="submit">${escapeHtml(t('common.filter'))}</button>
      </form>
      <table>
        <thead><tr>
          <th>${escapeHtml(t('usage.key'))}</th><th>ID</th><th>${escapeHtml(t('usage.calls'))}</th>
          <th>${escapeHtml(t('usage.prompt'))}</th><th>${escapeHtml(t('usage.completion'))}</th>
          <th>${escapeHtml(t('usage.cacheRead'))}</th><th>${escapeHtml(t('usage.cacheWrite'))}</th>
          <th>${escapeHtml(t('usage.total'))}</th>
        </tr></thead>
        <tbody>${keyRows || `<tr><td colspan="8">${escapeHtml(t('usage.empty'))}</td></tr>`}</tbody>
      </table>
      <h3>${escapeHtml(t('usage.byDay'))}</h3>
      <table>
        <thead><tr><th>${escapeHtml(t('usage.day'))}</th><th>${escapeHtml(t('usage.key'))}</th><th>${escapeHtml(t('usage.calls'))}</th><th>${escapeHtml(t('usage.total'))}</th></tr></thead>
        <tbody>${dayRows || `<tr><td colspan="4">${escapeHtml(t('usage.empty'))}</td></tr>`}</tbody>
      </table>`,
      flashFromUrl(url, t)
    )
  );
  return true;
}
