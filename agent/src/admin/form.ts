import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tokensEqual } from '../keys.js';

export function createCsrfToken(): string {
  return randomBytes(24).toString('hex');
}

export function csrfOk(offered: string, expected: string): boolean {
  const a = Buffer.from(offered);
  const b = Buffer.from(expected);
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}

export function unauthorizedAdmin(res: ServerResponse): void {
  res.writeHead(401, {
    'WWW-Authenticate': 'Basic realm="osTicket Agent Admin"',
    'Content-Type': 'text/plain; charset=utf-8'
  });
  res.end('Authentifizierung erforderlich');
}

export function checkBasicAuth(req: IncomingMessage, user: string, password: string): boolean {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Basic ')) {
    return false;
  }
  let decoded = '';
  try {
    decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
  } catch {
    return false;
  }
  const idx = decoded.indexOf(':');
  if (idx < 0) {
    return false;
  }
  const offeredUser = decoded.slice(0, idx);
  const offeredPass = decoded.slice(idx + 1);
  return tokensEqual(offeredUser, user) && tokensEqual(offeredPass, password);
}

export async function readForm(req: IncomingMessage): Promise<URLSearchParams> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buf.length;
    if (size > 2_000_000) {
      throw new Error('body_too_large');
    }
    chunks.push(buf);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
}

export function redirect(res: ServerResponse, location: string): void {
  res.writeHead(303, { Location: location });
  res.end();
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function slugOk(slug: string): boolean {
  return /^[a-z0-9][a-z0-9-]{0,62}$/u.test(slug);
}
