import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import type { WebSocket } from 'ws';
import type { ChatHistoryLine, ServerMessage } from './protocol.js';
import { parseChatLines } from './protocol.js';

const MAX_LIVE_LINES = 200;

export type TicketRecord = {
  ticket: string;
  cursorChatId?: string;
  llmModel?: string;
  lines: ChatHistoryLine[];
  updatedAt: number;
};

export type HubMember = {
  id: string;
  ws: WebSocket;
  keyId: string;
  keyLabel: string;
  onChatCleared?: () => void;
};

function isTicket(ticketKey: string): boolean {
  return /^\d+$/.test(ticketKey);
}

function sendJson(ws: WebSocket, message: ServerMessage): void {
  if (ws.readyState !== ws.OPEN) {
    return;
  }
  try {
    ws.send(JSON.stringify(message));
  } catch {
    /* ignore */
  }
}

function chatsDir(sessionsDir: string): string {
  return join(sessionsDir, 'chats');
}

function liveChatPath(sessionsDir: string, ticket: string): string {
  return join(chatsDir(sessionsDir), `${ticket}.json`);
}

function legacySharedPath(sessionsDir: string, ticket: string): string {
  return join(sessionsDir, `ticket--${ticket}.json`);
}

function archiveStamp(at = new Date()): string {
  return at.toISOString().replace(/[-:]/g, '').replace('T', '-').replace(/\.\d{3}Z$/, 'Z');
}

function archiveChatPath(sessionsDir: string, ticket: string, at = new Date()): string {
  return join(chatsDir(sessionsDir), `${ticket}-${archiveStamp(at)}.json`);
}

function clientLines(lines: ChatHistoryLine[]): ChatHistoryLine[] {
  return lines.slice(-MAX_LIVE_LINES);
}

function keyScopedPath(sessionsDir: string, keyId: string, ticketKey: string): string {
  const safe = isTicket(ticketKey) ? ticketKey : 'none';
  return join(sessionsDir, `${keyId}--${safe}.json`);
}

function readRecordFile(file: string): TicketRecord | null {
  if (!existsSync(file)) {
    return null;
  }
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as {
      ticket?: string;
      cursorChatId?: string;
      llmModel?: string;
      lines?: unknown;
      updatedAt?: number;
    };
    const cursorChatId = parsed.cursorChatId?.trim() || undefined;
    const llmModel = parsed.llmModel?.trim() || undefined;
    const lines = parseChatLines(parsed.lines);
    const updatedAt = typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 0;
    return {
      ticket: typeof parsed.ticket === 'string' ? parsed.ticket : '',
      ...(cursorChatId ? { cursorChatId } : {}),
      ...(llmModel ? { llmModel } : {}),
      lines,
      updatedAt
    };
  } catch {
    return null;
  }
}

function writeJson(file: string, body: unknown): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(body, null, 2)}\n`, { mode: 0o640 });
}

function writeRecord(sessionsDir: string, record: TicketRecord): void {
  const ticket = record.ticket;
  if (!isTicket(ticket)) {
    return;
  }
  mkdirSync(chatsDir(sessionsDir), { recursive: true });
  writeJson(liveChatPath(sessionsDir, ticket), {
    ticket,
    ...(record.cursorChatId ? { cursorChatId: record.cursorChatId } : {}),
    ...(record.llmModel ? { llmModel: record.llmModel } : {}),
    lines: record.lines,
    updatedAt: Date.now()
  });
}

function archiveRecord(sessionsDir: string, record: TicketRecord): void {
  if (!isTicket(record.ticket) || record.lines.length === 0) {
    return;
  }
  mkdirSync(chatsDir(sessionsDir), { recursive: true });
  let file = archiveChatPath(sessionsDir, record.ticket);
  if (existsSync(file)) {
    file = archiveChatPath(sessionsDir, record.ticket, new Date(Date.now() + 1));
  }
  writeJson(file, {
    ticket: record.ticket,
    ...(record.cursorChatId ? { cursorChatId: record.cursorChatId } : {}),
    ...(record.llmModel ? { llmModel: record.llmModel } : {}),
    lines: record.lines,
    updatedAt: record.updatedAt || Date.now(),
    archivedAt: Date.now()
  });
}

function newestLegacyCursorId(sessionsDir: string, ticket: string, keyId: string): string | undefined {
  const preferred = readRecordFile(keyScopedPath(sessionsDir, keyId, ticket));
  if (preferred?.cursorChatId) {
    return preferred.cursorChatId;
  }
  if (!existsSync(sessionsDir)) {
    return undefined;
  }
  const suffix = `--${ticket}.json`;
  let bestId: string | undefined;
  let bestMtime = 0;
  for (const name of readdirSync(sessionsDir)) {
    if (!name.endsWith(suffix) || name.startsWith('ticket--')) {
      continue;
    }
    const file = join(sessionsDir, name);
    try {
      if (statSync(file).isDirectory()) {
        continue;
      }
      const mtime = statSync(file).mtimeMs;
      const rec = readRecordFile(file);
      if (rec?.cursorChatId && mtime >= bestMtime) {
        bestMtime = mtime;
        bestId = rec.cursorChatId;
      }
    } catch {
      /* ignore */
    }
  }
  return bestId;
}

export function loadTicketRecord(sessionsDir: string, ticket: string): TicketRecord {
  const empty: TicketRecord = { ticket, lines: [], updatedAt: 0 };
  if (!isTicket(ticket)) {
    return empty;
  }
  const live = readRecordFile(liveChatPath(sessionsDir, ticket));
  if (live) {
    return { ...live, ticket };
  }
  const legacy = readRecordFile(legacySharedPath(sessionsDir, ticket));
  if (legacy) {
    const migrated = { ...legacy, ticket };
    writeRecord(sessionsDir, migrated);
    return migrated;
  }
  return { ...empty };
}

export function loadCursorChatId(sessionsDir: string, keyId: string, ticketKey = 'none'): string | undefined {
  if (!isTicket(ticketKey)) {
    const scoped = readRecordFile(keyScopedPath(sessionsDir, keyId, ticketKey));
    if (scoped?.cursorChatId) {
      return scoped.cursorChatId;
    }
    const legacy = readRecordFile(join(sessionsDir, `${keyId}.json`));
    return legacy?.cursorChatId;
  }

  const shared = loadTicketRecord(sessionsDir, ticketKey);
  if (shared.cursorChatId) {
    return shared.cursorChatId;
  }
  const migrated = newestLegacyCursorId(sessionsDir, ticketKey, keyId);
  if (migrated) {
    writeRecord(sessionsDir, { ...shared, cursorChatId: migrated, ticket: ticketKey });
    return migrated;
  }
  return undefined;
}

export function saveCursorChatId(
  sessionsDir: string,
  keyId: string,
  cursorChatId: string,
  ticketKey = 'none'
): void {
  const id = cursorChatId.trim();
  if (!id) {
    return;
  }
  if (!isTicket(ticketKey)) {
    mkdirSync(sessionsDir, { recursive: true });
    const current = readRecordFile(keyScopedPath(sessionsDir, keyId, ticketKey));
    writeFileSync(
      keyScopedPath(sessionsDir, keyId, ticketKey),
      `${JSON.stringify({
        cursorChatId: id,
        ...(current?.llmModel ? { llmModel: current.llmModel } : {})
      }, null, 2)}\n`,
      { mode: 0o640 }
    );
    return;
  }
  const current = loadTicketRecord(sessionsDir, ticketKey);
  writeRecord(sessionsDir, { ...current, cursorChatId: id, ticket: ticketKey });
}

export function clearCursorChatId(sessionsDir: string, keyId: string, ticketKey = 'none'): void {
  if (!isTicket(ticketKey)) {
    mkdirSync(sessionsDir, { recursive: true });
    const current = readRecordFile(keyScopedPath(sessionsDir, keyId, ticketKey));
    writeFileSync(
      keyScopedPath(sessionsDir, keyId, ticketKey),
      `${JSON.stringify({ ...(current?.llmModel ? { llmModel: current.llmModel } : {}) }, null, 2)}\n`,
      { mode: 0o640 }
    );
    const legacy = join(sessionsDir, `${keyId}.json`);
    if (existsSync(legacy)) {
      writeFileSync(legacy, `${JSON.stringify({}, null, 2)}\n`, { mode: 0o640 });
    }
    return;
  }
  const current = loadTicketRecord(sessionsDir, ticketKey);
  writeRecord(sessionsDir, {
    ticket: current.ticket || ticketKey,
    lines: current.lines,
    ...(current.llmModel ? { llmModel: current.llmModel } : {}),
    updatedAt: Date.now()
  });
}

export function loadChatModel(sessionsDir: string, keyId: string, ticketKey = 'none'): string | undefined {
  if (!isTicket(ticketKey)) {
    const scoped = readRecordFile(keyScopedPath(sessionsDir, keyId, ticketKey));
    return scoped?.llmModel;
  }
  return loadTicketRecord(sessionsDir, ticketKey).llmModel;
}

export function saveChatModel(
  sessionsDir: string,
  keyId: string,
  ticketKey: string,
  llmModel: string
): void {
  const slug = llmModel.trim();
  if (!isTicket(ticketKey)) {
    const path = keyScopedPath(sessionsDir, keyId, ticketKey);
    const current = readRecordFile(path);
    mkdirSync(sessionsDir, { recursive: true });
    writeFileSync(
      path,
      `${JSON.stringify({
        ...(current?.cursorChatId ? { cursorChatId: current.cursorChatId } : {}),
        ...(slug ? { llmModel: slug } : {})
      }, null, 2)}\n`,
      { mode: 0o640 }
    );
    return;
  }
  const current = loadTicketRecord(sessionsDir, ticketKey);
  const next: TicketRecord = {
    ...current,
    ticket: ticketKey,
    lines: current.lines
  };
  if (slug) {
    next.llmModel = slug;
  } else {
    delete next.llmModel;
  }
  writeRecord(sessionsDir, next);
}

export class TicketHub {
  private readonly members = new Map<string, HubMember>();
  private readonly tickets = new Map<string, string>();
  private readonly queues = new Map<string, Promise<void>>();

  constructor(private readonly sessionsDir: string) {}

  add(member: HubMember): void {
    this.members.set(member.id, member);
  }

  remove(id: string): void {
    const ticketKey = this.tickets.get(id);
    this.members.delete(id);
    this.tickets.delete(id);
    if (ticketKey) {
      this.broadcastPresence(ticketKey);
    }
  }

  setTicket(id: string, ticketKey: string): void {
    const previous = this.tickets.get(id);
    this.tickets.set(id, ticketKey);
    if (previous && previous !== ticketKey) {
      this.broadcastPresence(previous);
    }
    this.broadcastPresence(ticketKey);
  }

  viewers(ticketKey: string): Array<{ keyId: string; label: string }> {
    if (!isTicket(ticketKey)) {
      return [];
    }
    const seen = new Set<string>();
    const out: Array<{ keyId: string; label: string }> = [];
    for (const [id, member] of this.members) {
      if (this.tickets.get(id) !== ticketKey) {
        continue;
      }
      if (seen.has(member.keyId)) {
        continue;
      }
      seen.add(member.keyId);
      out.push({ keyId: member.keyId, label: member.keyLabel.trim() || member.keyId });
    }
    return out;
  }

  enqueue(ticketKey: string, task: () => Promise<void>): Promise<void> {
    if (!isTicket(ticketKey)) {
      return task();
    }
    const previous = this.queues.get(ticketKey) ?? Promise.resolve();
    const next = previous.then(task, task);
    const tracked = next.then(
      () => undefined,
      () => undefined
    );
    this.queues.set(ticketKey, tracked);
    void tracked.then(() => {
      if (this.queues.get(ticketKey) === tracked) {
        this.queues.delete(ticketKey);
      }
    });
    return next;
  }

  seedIfEmpty(ticketKey: string, lines: ChatHistoryLine[], exceptId?: string): ChatHistoryLine[] {
    if (!isTicket(ticketKey)) {
      return [];
    }
    const current = loadTicketRecord(this.sessionsDir, ticketKey);
    if (current.lines.length > 0) {
      return clientLines(current.lines);
    }
    if (lines.length === 0) {
      return [];
    }
    writeRecord(this.sessionsDir, { ...current, ticket: ticketKey, lines });
    const visible = clientLines(lines);
    this.broadcast(
      ticketKey,
      { type: 'chat_history', ticketNumber: ticketKey, lines: visible },
      exceptId
    );
    return visible;
  }

  append(ticketKey: string, line: ChatHistoryLine, exceptId?: string): ChatHistoryLine[] {
    if (!isTicket(ticketKey)) {
      return [];
    }
    const current = loadTicketRecord(this.sessionsDir, ticketKey);
    const next = [...current.lines, line];
    writeRecord(this.sessionsDir, { ...current, ticket: ticketKey, lines: next });
    const visible = clientLines(next);
    this.broadcast(
      ticketKey,
      { type: 'chat_history', ticketNumber: ticketKey, lines: visible },
      exceptId
    );
    return visible;
  }

  clear(ticketKey: string, exceptId?: string): void {
    if (!isTicket(ticketKey)) {
      return;
    }
    const current = loadTicketRecord(this.sessionsDir, ticketKey);
    archiveRecord(this.sessionsDir, current);
    writeRecord(this.sessionsDir, {
      ticket: ticketKey,
      lines: [],
      ...(current.llmModel ? { llmModel: current.llmModel } : {}),
      updatedAt: Date.now()
    });
    for (const [id, member] of this.members) {
      if (this.tickets.get(id) !== ticketKey) {
        continue;
      }
      member.onChatCleared?.();
    }
    this.broadcast(
      ticketKey,
      { type: 'chat_history', ticketNumber: ticketKey, lines: [] },
      exceptId
    );
  }

  forward(ticketKey: string, message: ServerMessage, exceptId?: string): void {
    if (!isTicket(ticketKey)) {
      return;
    }
    for (const [id, member] of this.members) {
      if (id === exceptId) {
        continue;
      }
      if (this.tickets.get(id) !== ticketKey) {
        continue;
      }
      sendJson(member.ws, message);
    }
  }

  private broadcast(ticketKey: string, message: ServerMessage, exceptId?: string): void {
    this.forward(ticketKey, message, exceptId);
  }

  private broadcastPresence(ticketKey: string): void {
    if (!isTicket(ticketKey)) {
      return;
    }
    const viewers = this.viewers(ticketKey);
    this.forward(ticketKey, { type: 'chat_presence', ticketNumber: ticketKey, viewers });
  }
}
