import { escapeHtml } from './form.js';
import { makeT, LOCALES, LOCALE_LABELS, type Locale, type Theme, type Translator } from './i18n.js';

const NAV: Array<[string, string]> = [
  ['/admin', 'nav.home'],
  ['/admin/roles', 'nav.roles'],
  ['/admin/keys', 'nav.keys'],
  ['/admin/resources', 'nav.resources'],
  ['/admin/actions', 'nav.actions'],
  ['/admin/settings', 'nav.settings'],
  ['/admin/secrets', 'nav.secrets'],
  ['/admin/logs', 'nav.logs'],
  ['/admin/usage', 'nav.usage']
];

export interface PageI18n {
  lang: Locale;
  t: Translator;
  csrf: string;
  theme: Theme;
}

let currentI18n: PageI18n | undefined;

export function setPageI18n(i18n: PageI18n): void {
  currentI18n = i18n;
}

export function page(title: string, path: string, body: string, flash = '', i18n?: PageI18n): string {
  const activeI18n = i18n ?? currentI18n;
  const t = activeI18n?.t ?? makeT('de');
  const lang = activeI18n?.lang ?? 'de';
  const theme = activeI18n?.theme ?? 'dark';
  const csrf = activeI18n?.csrf ?? '';
  const links = NAV.map(([href, key]) => {
    const active = path === href || (href !== '/admin' && path.startsWith(href));
    return `<a href="${href}" class="${active ? 'active' : ''}">${escapeHtml(t(key))}</a>`;
  }).join('\n');
  const langOptions = LOCALES.map(
    (code) =>
      `<option value="${code}" ${code === lang ? 'selected' : ''}>${escapeHtml(LOCALE_LABELS[code])}</option>`
  ).join('');
  const nextTheme = theme === 'light' ? 'dark' : 'light';
  return `<!doctype html>
<html lang="${lang}" data-theme="${theme}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="${theme === 'light' ? 'light' : 'dark'}">
  <title>${escapeHtml(title)} · ${escapeHtml(t('nav.brand'))}</title>
  <link rel="stylesheet" href="/admin/static/admin.css?v=1.3.6">
  <link rel="stylesheet" href="/admin/static/easymde.min.css">
</head>
<body>
  <div class="layout">
    <nav>
      <h1>${escapeHtml(t('nav.brand'))}</h1>
      <div class="nav-links">${links}</div>
      <div class="nav-footer">
        <form class="lang-switch" method="post" action="/admin/locale">
          <input type="hidden" name="_csrf" value="${escapeHtml(csrf)}">
          <label>${escapeHtml(t('lang.label'))}
            <select name="lang" onchange="this.form.submit()">${langOptions}</select>
          </label>
        </form>
        <form class="theme-switch" method="post" action="/admin/theme">
          <input type="hidden" name="_csrf" value="${escapeHtml(csrf)}">
          <input type="hidden" name="theme" value="${nextTheme}">
          <button type="submit">${escapeHtml(t(nextTheme === 'light' ? 'theme.light' : 'theme.dark'))}</button>
        </form>
      </div>
    </nav>
    <main>
      ${flash}
      ${body}
    </main>
  </div>
  <script src="/admin/static/easymde.min.js"></script>
  <script src="/admin/static/markdown-editor.js"></script>
</body>
</html>`;
}

export function flashHtml(message: string, kind: 'ok' | 'warn' | 'err' = 'ok'): string {
  if (!message) {
    return '';
  }
  const cls = kind === 'ok' ? 'flash' : `flash ${kind}`;
  return `<div class="${cls}">${escapeHtml(message)}</div>`;
}

export function csrfField(token: string): string {
  return `<input type="hidden" name="_csrf" value="${escapeHtml(token)}">`;
}

export function revisionTable(
  rows: Array<{ revision: number; createdAt: string; createdBy: string; note: string }>,
  action: string,
  csrf: string,
  t: Translator = makeT('de')
): string {
  if (rows.length === 0) {
    return `<p class="muted">${escapeHtml(t('common.noHistory'))}</p>`;
  }
  const body = rows
    .map(
      (row) => `<tr>
        <td>${row.revision}</td>
        <td>${escapeHtml(row.createdAt)}</td>
        <td>${escapeHtml(row.createdBy)}</td>
        <td>${escapeHtml(row.note)}</td>
        <td>
          <form method="post" action="${escapeHtml(action)}">
            ${csrfField(csrf)}
            <input type="hidden" name="revision" value="${row.revision}">
            <button class="btn secondary" type="submit">${escapeHtml(t('common.restore'))}</button>
          </form>
        </td>
      </tr>`
    )
    .join('');
  return `<h3>${escapeHtml(t('common.history'))}</h3>
    <table>
      <thead><tr><th>${escapeHtml(t('common.rev'))}</th><th>${escapeHtml(t('common.time'))}</th><th>${escapeHtml(t('common.author'))}</th><th>${escapeHtml(t('common.note'))}</th><th></th></tr></thead>
      <tbody>${body}</tbody>
    </table>`;
}
