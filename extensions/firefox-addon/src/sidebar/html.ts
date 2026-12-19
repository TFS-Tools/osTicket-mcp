const ALLOWED = new Set([
  'A',
  'B',
  'BLOCKQUOTE',
  'BR',
  'CODE',
  'DIV',
  'EM',
  'H1',
  'H2',
  'H3',
  'H4',
  'HR',
  'I',
  'LI',
  'OL',
  'P',
  'PRE',
  'SPAN',
  'STRONG',
  'TABLE',
  'TBODY',
  'TD',
  'TH',
  'THEAD',
  'TR',
  'UL'
]);

const VOID = new Set(['BR', 'HR']);

function unwrapMarkdownFence(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:html)?\s*([\s\S]*?)\s*```$/i);
  return fenced?.[1]?.trim() ?? trimmed;
}

function looksLikeHtml(raw: string): boolean {
  return /<[a-z][\s\S]*>/i.test(raw);
}

function escapeText(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function inlineMarkdown(raw: string): string {
  return escapeText(raw)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/__(.+?)__/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*(?!\*)([^*]+)\*(?!\*)/g, '$1<em>$2</em>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');
}

function markdownToHtml(raw: string): string {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let list: 'ul' | 'ol' | null = null;

  const closeList = (): void => {
    if (list) {
      out.push(`</${list}>`);
      list = null;
    }
  };

  for (const line of lines) {
    const heading = /^(#{1,3})\s+(.+)$/.exec(line);
    if (heading) {
      closeList();
      const level = heading[1].length;
      out.push(`<h${level}>${inlineMarkdown(heading[2])}</h${level}>`);
      continue;
    }
    const ul = /^[-*]\s+(.+)$/.exec(line);
    if (ul) {
      if (list !== 'ul') {
        closeList();
        out.push('<ul>');
        list = 'ul';
      }
      out.push(`<li>${inlineMarkdown(ul[1])}</li>`);
      continue;
    }
    const ol = /^\d+\.\s+(.+)$/.exec(line);
    if (ol) {
      if (list !== 'ol') {
        closeList();
        out.push('<ol>');
        list = 'ol';
      }
      out.push(`<li>${inlineMarkdown(ol[1])}</li>`);
      continue;
    }
    if (line.trim() === '') {
      closeList();
      continue;
    }
    closeList();
    out.push(`<p>${inlineMarkdown(line)}</p>`);
  }
  closeList();
  return out.join('') || `<p>${inlineMarkdown(raw)}</p>`;
}

function plainToHtml(raw: string): string {
  return markdownToHtml(raw);
}

function scrub(node: Node): void {
  if (node.nodeType === Node.COMMENT_NODE) {
    node.parentNode?.removeChild(node);
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return;
  }
  const el = node as HTMLElement;
  const tag = el.tagName.toUpperCase();
  if (!ALLOWED.has(tag)) {
    const parent = el.parentNode;
    if (parent) {
      while (el.firstChild) {
        parent.insertBefore(el.firstChild, el);
      }
      parent.removeChild(el);
    }
    return;
  }
  for (const name of Array.from(el.getAttributeNames())) {
    const lower = name.toLowerCase();
    if (lower.startsWith('on') || lower === 'style') {
      el.removeAttribute(name);
    }
  }
  if (tag === 'A') {
    const href = el.getAttribute('href') ?? '';
    if (!/^(https?:|mailto:)/i.test(href)) {
      el.removeAttribute('href');
    }
    el.setAttribute('rel', 'noreferrer noopener');
    el.setAttribute('target', '_blank');
  }
  for (const child of Array.from(el.childNodes)) {
    scrub(child);
  }
}

function serialize(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return escapeText(node.nodeValue ?? '');
  }
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return '';
  }
  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();
  let attrs = '';
  for (const name of el.getAttributeNames()) {
    const value = el.getAttribute(name) ?? '';
    attrs += ` ${name}="${escapeText(value).replace(/"/g, '&quot;')}"`;
  }
  if (VOID.has(el.tagName)) {
    return `<${tag}${attrs}>`;
  }
  const inner = Array.from(el.childNodes).map(serialize).join('');
  return `<${tag}${attrs}>${inner}</${tag}>`;
}

function parseAndScrub(raw: string): Element | null {
  const unwrapped = unwrapMarkdownFence(raw);
  const source = looksLikeHtml(unwrapped) ? unwrapped : plainToHtml(unwrapped);
  const parsed = new DOMParser().parseFromString(`<div>${source}</div>`, 'text/html');
  const root = parsed.body.firstElementChild;
  if (!root) {
    return null;
  }
  for (const child of Array.from(root.childNodes)) {
    scrub(child);
  }
  return root;
}

export function toSafeHtml(raw: string): string {
  const root = parseAndScrub(raw);
  if (!root) {
    return plainToHtml(raw);
  }
  return Array.from(root.childNodes).map(serialize).join('');
}

export function renderSafeHtml(target: Element, raw: string): void {
  const root = parseAndScrub(raw);
  const doc = target.ownerDocument;
  if (!root) {
    target.replaceChildren(doc.createTextNode(raw));
    return;
  }
  const nodes = Array.from(root.childNodes).map((node) => doc.importNode(node, true));
  target.replaceChildren(...nodes);
}
