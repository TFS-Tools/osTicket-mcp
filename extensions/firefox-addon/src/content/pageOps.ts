import type { FillFormField, FillFormResult, FormFieldSnapshot, TabContext } from '../protocol.ts';

/**
 * Functions passed to browser.scripting.executeScript({ func }) must be
 * self-contained: Firefox serializes only the function body, not module helpers.
 */

export function snapshotPage(): TabContext {
  const VISIBLE_TEXT_LIMIT = 20000;

  const labelFor = (el: Element): string => {
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
      if (el.labels && el.labels[0]) {
        return el.labels[0].innerText.trim();
      }
      const aria = el.getAttribute('aria-label');
      if (aria) {
        return aria;
      }
      if ('placeholder' in el && el.placeholder) {
        return String(el.placeholder);
      }
    }
    return '';
  };

  const fieldType = (el: Element): string => {
    if (el instanceof HTMLSelectElement) {
      return 'select';
    }
    if (el instanceof HTMLTextAreaElement) {
      return 'textarea';
    }
    if (el instanceof HTMLInputElement) {
      return el.type || 'text';
    }
    return 'unknown';
  };

  const fieldValue = (el: Element): string => {
    if (el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
      return el.value;
    }
    return '';
  };

  const extractTicketNumber = (url: string, title: string, bodyText: string): string | null => {
    const fromUrl = new URL(url, location.origin);
    const numberParam = fromUrl.searchParams.get('number');
    if (numberParam && /^\d+$/.test(numberParam)) {
      return numberParam;
    }
    const header = document.querySelector('h1, h2, .ticket-number, #ticket-number, .banner h2');
    const headerText = `${header?.textContent ?? ''} ${title}`;
    const hashMatch = /#\s*(\d{4,})/.exec(headerText);
    if (hashMatch) {
      return hashMatch[1];
    }
    const ticketMatch = /ticket\s+#?(\d{4,})/i.exec(headerText);
    if (ticketMatch) {
      return ticketMatch[1];
    }
    const bodyMatch = /ticket\s+#(\d{4,})/i.exec(bodyText.slice(0, 2000));
    return bodyMatch ? bodyMatch[1] : null;
  };

  const fields: FormFieldSnapshot[] = [];
  const seen = new Set<Element>();
  document.querySelectorAll('input, textarea, select').forEach((el) => {
    if (seen.has(el) || !(el instanceof HTMLElement)) {
      return;
    }
    seen.add(el);
    const type = fieldType(el);
    if (type === 'hidden' || type === 'password' || type === 'submit' || type === 'button' || type === 'file') {
      return;
    }
    const input = el as HTMLInputElement;
    const name = input.name || '';
    const id = el.id || '';
    if (!name && !id) {
      return;
    }
    const snap: FormFieldSnapshot = {
      name,
      id,
      type,
      label: labelFor(el),
      value: fieldValue(el)
    };
    if (el instanceof HTMLSelectElement) {
      snap.options = Array.from(el.options).slice(0, 50).map((opt) => opt.value || opt.text);
    }
    fields.push(snap);
  });

  const visibleText = (document.body?.innerText ?? '').slice(0, VISIBLE_TEXT_LIMIT);
  const url = location.href;
  const title = document.title;
  return {
    url,
    title,
    ticketNumber: extractTicketNumber(url, title, visibleText),
    selectedText: window.getSelection()?.toString() ?? '',
    fields,
    visibleText
  };
}

export function readTicketBadge(): { ticketNumber: string | null; subject: string; status: string } {
  const extractTicketNumber = (url: string, title: string, bodyText: string): string | null => {
    const fromUrl = new URL(url, location.origin);
    const numberParam = fromUrl.searchParams.get('number');
    if (numberParam && /^\d+$/.test(numberParam)) {
      return numberParam;
    }
    const header = document.querySelector('h1, h2, .ticket-number, #ticket-number, .banner h2');
    const headerText = `${header?.textContent ?? ''} ${title}`;
    const hashMatch = /#\s*(\d{4,})/.exec(headerText);
    if (hashMatch) {
      return hashMatch[1];
    }
    const ticketMatch = /ticket\s+#?(\d{4,})/i.exec(headerText);
    if (ticketMatch) {
      return ticketMatch[1];
    }
    const bodyMatch = /ticket\s+#(\d{4,})/i.exec(bodyText.slice(0, 2000));
    return bodyMatch ? bodyMatch[1] : null;
  };

  const title = document.title;
  const bodyText = (document.body?.innerText ?? '').slice(0, 4000);
  const ticketNumber = extractTicketNumber(location.href, title, bodyText);
  const subjectInput = document.querySelector(
    'input[name="subject"], #subject, input[id*="subject" i]'
  ) as HTMLInputElement | null;
  const heading = document.querySelector('h1, h2, .flush-left h2, .ticket-info h2');
  let subject = (subjectInput?.value || heading?.textContent || title).trim();
  subject = subject.replace(/^ticket\s*#\s*\d+\s*[:\-–]?\s*/i, '').trim();
  const statusEl = document.querySelector(
    'select[name="statusId"], select[name="status"], #status, .ticket-status, .state'
  );
  let status = '';
  if (statusEl instanceof HTMLSelectElement) {
    status = statusEl.selectedOptions[0]?.text?.trim() ?? '';
  } else if (statusEl) {
    status = (statusEl.textContent ?? '').trim().split('\n')[0] ?? '';
  }
  return { ticketNumber, subject, status };
}

export function fillTicketComposer(target: 'reply' | 'note', html: string): { ok: boolean; updated: string[] } {
  const paneId = target === 'note' ? 'note' : 'reply';
  const tabSelectors =
    target === 'note'
      ? [
          '#post-note-tab',
          '#note-tab',
          '#response_options ul.tabs a[href="#note"]',
          'ul.tabs li a[href="#note"]',
          'a.post-response[href="#note"]'
        ]
      : [
          '#reply-tab',
          '#post-reply-tab',
          '#response_options ul.tabs a[href="#reply"]',
          'ul.tabs li a[href="#reply"]',
          'a.post-response[href="#reply"]'
        ];

  const isUnsafeTab = (el: Element): boolean => {
    const href = (el.getAttribute('href') ?? '').toLowerCase();
    const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
    if (el instanceof HTMLAnchorElement && el.target === '_blank') {
      return true;
    }
    if (el.closest('#action-dropdown-print, [id*="dropdown-print"]')) {
      return true;
    }
    if (/(?:^|[?&])a=(print|zip)\b|[?&]notes=\d|\.pdf(\b|$)|\/print\b/.test(href)) {
      return true;
    }
    if (/\b(pdf|print|export|zip|csv|download|drucken)\b/.test(href)) {
      return true;
    }
    if (/\b(pdf|print|drucken|export|zip)\b/.test(text)) {
      return true;
    }
    if (el instanceof HTMLButtonElement && el.type === 'submit') {
      return true;
    }
    if (el instanceof HTMLInputElement && (el.type === 'submit' || el.type === 'image')) {
      return true;
    }
    if (el instanceof HTMLAnchorElement) {
      const raw = el.getAttribute('href') ?? '';
      if (raw && !raw.startsWith('#') && !raw.toLowerCase().startsWith('javascript:')) {
        try {
          const next = new URL(el.href, location.href);
          const cur = new URL(location.href);
          if (next.pathname !== cur.pathname || next.search !== cur.search) {
            return true;
          }
        } catch {
          return true;
        }
      }
    }
    return false;
  };

  const activateComposerTab = (): void => {
    let tab: HTMLElement | null = null;
    for (const selector of tabSelectors) {
      const found = document.querySelector(selector);
      if (found instanceof HTMLElement && !isUnsafeTab(found)) {
        tab = found;
        break;
      }
    }
    if (tab) {
      const host = window as unknown as {
        jQuery?: (el: HTMLElement) => { trigger: (name: string) => void };
        $?: (el: HTMLElement) => { trigger: (name: string) => void };
      };
      const jq = host.jQuery ?? host.$;
      if (typeof jq === 'function') {
        jq(tab).trigger('click');
      } else {
        tab.click();
      }
    }
    const pane = document.getElementById(paneId);
    if (pane instanceof HTMLElement) {
      pane.classList.remove('hidden');
      pane.style.removeProperty('display');
      pane.classList.add('active');
    }
    const other = document.getElementById(paneId === 'note' ? 'reply' : 'note');
    if (other instanceof HTMLElement) {
      other.classList.remove('active');
    }
  };
  activateComposerTab();

  const names = target === 'note' ? ['note', 'internal_note'] : ['response', 'reply'];
  const w = window as unknown as {
    tinymce?: {
      get: (id: string) => { setContent: (html: string) => void } | null;
      editors?: Array<{ id: string; setContent: (html: string) => void }>;
    };
    CKEDITOR?: { instances: Record<string, { setData: (html: string) => void }> };
    $R?: (el: string, method: string, value?: string) => unknown;
  };
  const updated: string[] = [];
  for (const name of names) {
    if (w.tinymce) {
      const editor = w.tinymce.get(name);
      if (editor) {
        editor.setContent(html);
        updated.push(name);
      }
    }
    if (w.CKEDITOR?.instances[name]) {
      w.CKEDITOR.instances[name].setData(html);
      updated.push(name);
    }
    if (typeof w.$R === 'function') {
      try {
        w.$R(`#${name}`, 'source.setCode', html);
        updated.push(name);
      } catch {
        try {
          w.$R(`[name="${name}"]`, 'source.setCode', html);
          updated.push(name);
        } catch {
          /* ignore */
        }
      }
    }
    const el = (document.getElementById(name) ||
      document.querySelector(`[name="${name}"]`)) as HTMLElement | null;
    if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
      el.value = html;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      updated.push(name);
    } else if (el?.isContentEditable) {
      const parsed = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
      const wrap = parsed.body.firstElementChild;
      const nodes = Array.from(wrap?.childNodes ?? []).map((node) => el.ownerDocument.importNode(node, true));
      el.replaceChildren(...nodes);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      updated.push(name);
    }
  }
  return { ok: updated.length > 0, updated: [...new Set(updated)] };
}

export function fillFieldsIsolated(fields: FillFormField[]): FillFormResult {
  const findField = (selectorOrName: string): HTMLElement | null => {
    const byId = document.getElementById(selectorOrName);
    if (byId instanceof HTMLElement) {
      return byId;
    }
    try {
      const byName = document.querySelector(`[name="${CSS.escape(selectorOrName)}"]`);
      if (byName instanceof HTMLElement) {
        return byName;
      }
    } catch {
      /* ignore */
    }
    try {
      const bySel = document.querySelector(selectorOrName);
      if (bySel instanceof HTMLElement) {
        return bySel;
      }
    } catch {
      /* invalid selector */
    }
    return null;
  };

  const setNativeValue = (el: HTMLElement, value: string): boolean => {
    if (el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
      el.focus();
      el.value = value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }
    if (el.isContentEditable) {
      el.focus();
      el.textContent = value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    }
    return false;
  };

  const updated: string[] = [];
  const failed: Array<{ selectorOrName: string; reason: string }> = [];
  for (const field of fields) {
    const el = findField(field.selectorOrName);
    if (!el) {
      failed.push({ selectorOrName: field.selectorOrName, reason: 'not_found' });
      continue;
    }
    if (setNativeValue(el, field.value)) {
      updated.push(field.selectorOrName);
    } else {
      failed.push({ selectorOrName: field.selectorOrName, reason: 'unsupported' });
    }
  }
  return { updated, failed };
}

export function fillRichTextMain(fields: FillFormField[]): string[] {
  const w = window as unknown as {
    tinymce?: {
      get: (id: string) => { setContent: (html: string) => void } | null;
      editors?: Array<{ id: string; setContent: (html: string) => void }>;
    };
    CKEDITOR?: { instances: Record<string, { setData: (html: string) => void }> };
    $R?: (el: string, method: string, value?: string) => unknown;
    jQuery?: (sel: string) => {
      length: number;
      redactor?: (method: string, value?: string) => unknown;
    };
  };
  const updated: string[] = [];

  for (const field of fields) {
    let done = false;
    if (w.tinymce) {
      const editor = w.tinymce.get(field.selectorOrName);
      if (editor) {
        editor.setContent(field.value);
        updated.push(field.selectorOrName);
        done = true;
      } else if (w.tinymce.editors) {
        const match = w.tinymce.editors.find((ed) => ed.id === field.selectorOrName);
        if (match) {
          match.setContent(field.value);
          updated.push(field.selectorOrName);
          done = true;
        }
      }
    }
    if (!done && w.CKEDITOR?.instances[field.selectorOrName]) {
      w.CKEDITOR.instances[field.selectorOrName].setData(field.value);
      updated.push(field.selectorOrName);
      done = true;
    }
    if (!done && typeof w.$R === 'function') {
      try {
        w.$R(`#${field.selectorOrName}`, 'source.setCode', field.value);
        updated.push(field.selectorOrName);
        done = true;
      } catch {
        try {
          w.$R(`[name="${field.selectorOrName}"]`, 'source.setCode', field.value);
          updated.push(field.selectorOrName);
          done = true;
        } catch {
          /* ignore */
        }
      }
    }
    const jq = w.jQuery;
    if (!done && typeof jq === 'function') {
      try {
        const $el = jq(`#${field.selectorOrName}`).length
          ? jq(`#${field.selectorOrName}`)
          : jq(`[name="${field.selectorOrName}"]`);
        if ($el.redactor) {
          $el.redactor('code.set', field.value);
          updated.push(field.selectorOrName);
        }
      } catch {
        /* ignore */
      }
    }
  }
  return updated;
}
