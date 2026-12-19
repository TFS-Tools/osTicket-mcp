const INTERNAL_TLDS = [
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
  'ad'
];

const FQDN_RE =
  /\b(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+(?:[A-Za-z]{2,}|local|internal|lan|intranet|corp|vpn|home|intern)\b/giu;
const URL_HOST_RE = /https?:\/\/([^/?#\s]+)/giu;
const TABLE_HOST_RE = /^\|\s*`?([A-Za-z][A-Za-z0-9-]{2,62})`?\s*\|/gmu;

export function hostFromUrl(raw: string): string {
  const text = raw.trim();
  if (!text) {
    return '';
  }
  try {
    const url = new URL(text.includes('://') ? text : `https://${text}`);
    return url.hostname.replace(/\.$/u, '').toLowerCase();
  } catch {
    return '';
  }
}

export function parentDomains(hostname: string): string[] {
  const host = hostname.replace(/\.$/u, '').toLowerCase();
  const labels = host.split('.').filter(Boolean);
  const out: string[] = [];
  if (host) {
    out.push(host);
  }
  for (let i = 1; i < labels.length - 1; i += 1) {
    out.push(labels.slice(i).join('.'));
  }
  if (labels.length >= 2) {
    out.push(labels.slice(-2).join('.'));
  }
  return [...new Set(out.filter((item) => item.includes('.')))];
}

export function extractHostsFromText(text: string): string[] {
  if (!text) {
    return [];
  }
  const found = new Set<string>();
  for (const match of text.matchAll(FQDN_RE)) {
    found.add(match[0].replace(/\.$/u, '').toLowerCase());
  }
  for (const match of text.matchAll(URL_HOST_RE)) {
    const host = (match[1] ?? '').split(':')[0]?.replace(/^\[|\]$/gu, '') ?? '';
    if (host && !/^\d/.test(host)) {
      found.add(host.toLowerCase());
    }
  }
  for (const match of text.matchAll(TABLE_HOST_RE)) {
    const name = match[1] ?? '';
    if (name && (/\d/.test(name) || /[A-Z]{2,}/.test(name))) {
      found.add(name);
    }
  }
  return [...found];
}

export function mergeDomainConfig(parts: string[]): { domains: string; hosts: string[] } {
  const hosts: string[] = [];
  const domains: string[] = [...INTERNAL_TLDS];
  for (const raw of parts) {
    for (const piece of raw.split(/[,;\s]+/u)) {
      const item = piece.trim().replace(/^\./u, '');
      if (!item) {
        continue;
      }
      if (item.includes('.')) {
        domains.push(item.toLowerCase());
        hosts.push(item);
        hosts.push(...parentDomains(item));
      } else {
        hosts.push(item);
      }
    }
  }
  const uniqueHosts = [...new Set(hosts.filter(Boolean))];
  const uniqueDomains = [...new Set(domains.filter(Boolean))];
  return { domains: uniqueDomains.join(','), hosts: uniqueHosts };
}
