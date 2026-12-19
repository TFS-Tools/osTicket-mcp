export interface PlaceholderEntry {
  placeholder: string;
  value: string;
  kind: string;
}

export interface Anonymizer {
  apply(text: string): string;
  restore(text: string): string;
  entries(): PlaceholderEntry[];
}

const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/giu;
const IPV4_RE =
  /\b(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\b/g;
const IPV6_RE =
  /\b(?:(?:[0-9a-f]{1,4}:){2,7}[0-9a-f]{1,4}|fd[0-9a-f]{0,2}:(?:[0-9a-f]{0,4}:){1,6}[0-9a-f]{0,4})\b/giu;
const MAC_RE = /\b[0-9A-F]{2}(?:[:-][0-9A-F]{2}){5}\b/giu;
const PHONE_RE = /(?<!\d)(?:\+49|00\s*49)[\s/-]?(?:\d[\s/-]?){6,13}\d(?!\d)/g;

function internalHostRe(extraDomains = ''): RegExp {
  const extra = extraDomains
    .split(/[,;\s]+/u)
    .map((part) => part.trim().replace(/^\./u, ''))
    .filter(Boolean);
  const suffixes = [
    'local',
    'internal',
    'lan',
    'intranet',
    'corp',
    'vpn',
    'home',
    'localdomain',
    'intern',
    'intra',
    'private',
    'ad',
    ...extra
  ];
  const unique = [...new Set(suffixes.map((part) => part.toLowerCase()))].map((part) =>
    part.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
  );
  return new RegExp(
    `\\b[A-Za-z0-9][A-Za-z0-9-]{0,62}(?:\\.[A-Za-z0-9][A-Za-z0-9-]{0,62})*\\.(?:${unique.join('|')})\\b`,
    'giu'
  );
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

export function createAnonymizer(extraDomains = '', extraHosts: string[] = []): Anonymizer {
  const valueToPh = new Map<string, string>();
  const phToValue = new Map<string, string>();
  const kinds = new Map<string, number>();
  const hosts = [...new Set(extraHosts.map((item) => item.trim()).filter(Boolean))].sort(
    (a, b) => b.length - a.length
  );

  const remember = (value: string, kind: string): string => {
    const existing = valueToPh.get(value);
    if (existing) {
      return existing;
    }
    const folded = valueToPh.get(value.toLowerCase());
    if (folded && kind === 'HOST') {
      return folded;
    }
    const next = (kinds.get(kind) ?? 0) + 1;
    kinds.set(kind, next);
    const placeholder = `{{${kind}_${next}}}`;
    valueToPh.set(value, placeholder);
    if (kind === 'HOST') {
      valueToPh.set(value.toLowerCase(), placeholder);
    }
    phToValue.set(placeholder, value);
    return placeholder;
  };

  const replaceAll = (text: string, re: RegExp, kind: string): string => {
    return text.replace(re, (match) => remember(match, kind));
  };

  const replaceHosts = (text: string): string => {
    let out = text;
    for (const host of hosts) {
      const pattern = new RegExp(`(?<![A-Za-z0-9-])${escapeRegExp(host)}(?![A-Za-z0-9-])`, 'giu');
      out = out.replace(pattern, (match) => remember(match, 'HOST'));
    }
    return out;
  };

  return {
    apply(text: string): string {
      let out = text;
      out = replaceAll(out, EMAIL_RE, 'MAIL');
      out = replaceHosts(out);
      out = replaceAll(out, internalHostRe(extraDomains), 'HOST');
      out = replaceAll(out, IPV6_RE, 'IP6');
      out = replaceAll(out, IPV4_RE, 'IP');
      out = replaceAll(out, MAC_RE, 'MAC');
      out = replaceAll(out, PHONE_RE, 'TEL');
      return out;
    },
    restore(text: string): string {
      let out = text;
      const entries = [...phToValue.entries()].sort((a, b) => b[0].length - a[0].length);
      for (const [placeholder, value] of entries) {
        out = out.split(placeholder).join(value);
      }
      return out;
    },
    entries(): PlaceholderEntry[] {
      const seen = new Set<string>();
      const out: PlaceholderEntry[] = [];
      for (const [placeholder, value] of phToValue.entries()) {
        if (seen.has(placeholder)) {
          continue;
        }
        seen.add(placeholder);
        out.push({
          placeholder,
          value,
          kind: placeholder.replace(/^\{\{|\}\}/g, '').split('_')[0] ?? ''
        });
      }
      return out;
    }
  };
}

export class StreamRestorer {
  private tail = '';

  constructor(private readonly anonymizer: Anonymizer) {}

  push(chunk: string): string {
    const merged = this.tail + chunk;
    const restored = this.anonymizer.restore(merged);
    const open = restored.lastIndexOf('{{');
    if (open >= 0 && restored.indexOf('}}', open) === -1) {
      this.tail = restored.slice(open);
      return restored.slice(0, open);
    }
    this.tail = '';
    return restored;
  }

  flush(): string {
    if (!this.tail) {
      return '';
    }
    const out = this.anonymizer.restore(this.tail);
    this.tail = '';
    return out;
  }
}
