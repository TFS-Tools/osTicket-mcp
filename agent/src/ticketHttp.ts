import { createReadStream, existsSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { ServerResponse } from 'node:http';
import { basename } from 'node:path';
import { corsHeaders } from './httpCors.js';
import type { McpBridge } from './mcp/client.js';

export interface TicketAttachmentMeta {
  file_id: number;
  filename: string;
  size: number;
  mime_type: string;
}

export interface TicketMeta {
  number: string;
  subject: string;
  status: string;
  attachments: TicketAttachmentMeta[];
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function parseJsonBlob(raw: string): unknown {
  const trimmed = raw.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

function ticketFromPayload(payload: unknown): Record<string, unknown> | null {
  const rec = asRecord(payload);
  if (!rec) {
    return null;
  }
  if (asRecord(rec.ticket)) {
    return asRecord(rec.ticket);
  }
  if (typeof rec.number === 'string' || typeof rec.subject === 'string') {
    return rec;
  }
  return null;
}

function collectAttachments(ticket: Record<string, unknown>): TicketAttachmentMeta[] {
  const out: TicketAttachmentMeta[] = [];
  const seen = new Set<number>();
  const thread = Array.isArray(ticket.thread) ? ticket.thread : [];
  for (const entry of thread) {
    const rec = asRecord(entry);
    const files = rec && Array.isArray(rec.attachments) ? rec.attachments : [];
    for (const file of files) {
      const item = asRecord(file);
      if (!item) {
        continue;
      }
      const fileId = Number(item.file_id ?? item.id);
      const filename = typeof item.filename === 'string' ? item.filename : '';
      if (!Number.isFinite(fileId) || fileId <= 0 || !filename) {
        continue;
      }
      if (item.inline === true) {
        continue;
      }
      if (seen.has(fileId)) {
        continue;
      }
      seen.add(fileId);
      out.push({
        file_id: fileId,
        filename,
        size: Number(item.size) || 0,
        mime_type: typeof item.mime_type === 'string' ? item.mime_type : 'application/octet-stream'
      });
    }
  }
  return out;
}

export async function loadTicketMeta(mcp: McpBridge, number: string): Promise<TicketMeta | null> {
  const raw = await mcp.callTool('osticket_get_ticket', { number });
  const payload = parseJsonBlob(raw);
  const ticket = ticketFromPayload(payload);
  if (!ticket) {
    return null;
  }
  const publicNumber = typeof ticket.number === 'string' ? ticket.number : number;
  return {
    number: publicNumber,
    subject: typeof ticket.subject === 'string' ? ticket.subject : '',
    status: typeof ticket.status === 'string' ? ticket.status : '',
    attachments: collectAttachments(ticket)
  };
}

export async function loadAttachmentFile(
  mcp: McpBridge,
  fileId: number
): Promise<{ path: string; filename: string; mime: string; size: number } | null> {
  const raw = await mcp.callTool('osticket_download_attachment', { file_id: fileId });
  const payload = asRecord(parseJsonBlob(raw));
  if (!payload || payload.success === false) {
    return null;
  }
  const path = typeof payload.filePath === 'string' ? payload.filePath : '';
  if (!path || !existsSync(path)) {
    return null;
  }
  const filename =
    typeof payload.filename === 'string' && payload.filename.trim()
      ? payload.filename.trim()
      : basename(path);
  const info = await stat(path);
  return {
    path,
    filename,
    mime: typeof payload.mime_type === 'string' ? payload.mime_type : 'application/octet-stream',
    size: Number(payload.size) || info.size
  };
}

export function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    ...corsHeaders(res.req)
  });
  res.end(JSON.stringify(body));
}

export function streamFile(
  res: ServerResponse,
  file: { path: string; filename: string; mime: string; size: number }
): void {
  const encoded = encodeURIComponent(file.filename).replace(/['()]/g, '');
  res.writeHead(200, {
    'Content-Type': file.mime,
    'Content-Length': String(file.size),
    'Content-Disposition': `attachment; filename*=UTF-8''${encoded}`
  });
  createReadStream(file.path).pipe(res);
}

export function ticketNumberFromPath(pathname: string): string | null {
  const match = /^\/v1\/tickets\/(\d+)$/.exec(pathname);
  return match?.[1] ?? null;
}

export function fileIdFromPath(pathname: string): number | null {
  const match = /^\/v1\/attachments\/(\d+)$/.exec(pathname);
  if (!match) {
    return null;
  }
  const id = Number(match[1]);
  return Number.isFinite(id) && id > 0 ? id : null;
}
