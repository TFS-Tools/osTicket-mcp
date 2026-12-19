import {
  BROWSER_TOOL_FILL_FORM_FIELDS,
  BROWSER_TOOL_GET_TAB_CONTEXT,
  parseServerMessage,
  type AskConfirmMessage,
  type ClientMessage,
  type FillFormArgs,
  type FillFormField,
  type QuickAction,
  type ServerMessage,
  type ModelCatalogPayload
} from '../protocol.ts';
import type { BackgroundToSidebar, ChatLine, ConnectionState, SidebarToBackground, TicketAttachment, TicketBadge } from '../messages.ts';
import { fillFieldsIsolated, fillRichTextMain, fillTicketComposer, readTicketBadge, snapshotPage } from '../content/pageOps.ts';
import { AgentRolesError, fetchAllowedRoles, pickRoleSlug } from '../roles.ts';
import {
  makeT,
  parseLocale,
  type Locale,
  type MessageKey,
  type Translator
} from '../i18n.ts';
import { loadSettings, originPattern, saveSettings, toWebSocketUrl, type Settings } from '../settings.ts';

let socket: WebSocket | null = null;
let connection: ConnectionState = 'disconnected';
let lastError = '';
let lastErrorKey: MessageKey | '' = '';
let lastErrorVars: Record<string, string> = {};
let actions: QuickAction[] = [];
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let idleCloseTimer: ReturnType<typeof setTimeout> | null = null;
let deltaFlushTimer: ReturnType<typeof setTimeout> | null = null;
let backoffMs = 1000;
let settings: Settings | null = null;
let connectSeq = 0;
let wantSocket = false;
const outboundQueue: ClientMessage[] = [];
const ports = new Set<browser.runtime.Port>();
const MAX_TRANSCRIPT = 200;
const MAX_CHATS = 40;
const CHAT_STORE = 'osticketChat';
const PERSIST_MS = 2000;
const DELTA_FLUSH_MS = 80;
const IDLE_CLOSE_MS = 5000;

type ChatBucket = {
  transcript: ChatLine[];
  streaming: boolean;
  liveAssistantIndex: number | null;
  busyStep: string;
  busyStartedAt: number;
  pendingConfirm: AskConfirmMessage | null;
};

const chats = new Map<string, ChatBucket>();
let chatKey = 'none';
let pendingChatKey: string | null = null;
let ticketBadge: TicketBadge | null = null;
let ticketAttachments: TicketAttachment[] = [];
let ticketWatchTimer: ReturnType<typeof setTimeout> | null = null;
let lastWatchedPage = '';

let transcript: ChatLine[] = [];
let streaming = false;
let liveAssistantIndex: number | null = null;
let busyStep = '';
let busyStartedAt = 0;
let pendingConfirm: AskConfirmMessage | null = null;
let persistTimer: ReturnType<typeof setTimeout> | null = null;
let deltaBuffer = '';
let dropServerUntilUser = false;
let viewers: Array<{ keyId: string; label: string }> = [];
let models: ModelCatalogPayload | null = null;

function uiT(): Translator {
  return makeT(parseLocale(settings?.uiLang));
}

async function applyChromeTitles(lang: Locale): Promise<void> {
  const title = makeT(lang)('app.name');
  try {
    await browser.sidebarAction.setTitle({ title });
  } catch {
    /* ignore */
  }
  try {
    await browser.action.setTitle({ title });
  } catch {
    /* ignore */
  }
}

function snapshotState(): Extract<BackgroundToSidebar, { type: 'state' }> {
  return {
    type: 'state',
    connection,
    error: lastErrorKey ? uiT()(lastErrorKey, lastErrorVars) : lastError,
    errorKey: lastErrorKey || undefined,
    errorVars: lastErrorKey ? lastErrorVars : undefined,
    actions,
    autoApply: settings?.autoApply ?? false,
    transcript,
    streaming,
    busyStep,
    busyStartedAt,
    pendingConfirm,
    chatKey,
    ticket: ticketBadge,
    attachments: ticketAttachments,
    viewers,
    models
  };
}

function persistChatSoon(): void {
  if (persistTimer) {
    return;
  }
  persistTimer = setTimeout(() => {
    persistTimer = null;
    void persistChat();
  }, PERSIST_MS);
}

function persistChatNow(): void {
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  void persistChat();
}

function emptyBucket(): ChatBucket {
  return {
    transcript: [],
    streaming: false,
    liveAssistantIndex: null,
    busyStep: '',
    busyStartedAt: 0,
    pendingConfirm: null
  };
}

function captureBucket(): ChatBucket {
  return {
    transcript: [...transcript],
    streaming,
    liveAssistantIndex,
    busyStep,
    busyStartedAt,
    pendingConfirm
  };
}

function applyBucket(bucket: ChatBucket): void {
  transcript = [...bucket.transcript];
  streaming = bucket.streaming;
  liveAssistantIndex = bucket.liveAssistantIndex;
  busyStep = bucket.busyStep;
  busyStartedAt = bucket.busyStartedAt;
  pendingConfirm = bucket.pendingConfirm;
}

function switchChat(nextKey: string): void {
  if (nextKey === chatKey) {
    return;
  }
  if (streaming) {
    pendingChatKey = nextKey;
    return;
  }
  chats.set(chatKey, captureBucket());
  while (chats.size > MAX_CHATS) {
    const oldest = chats.keys().next().value;
    if (oldest === undefined || oldest === nextKey) {
      break;
    }
    chats.delete(oldest);
  }
  chatKey = nextKey;
  viewers = [];
  applyBucket(chats.get(nextKey) ?? emptyBucket());
  persistChatNow();
  broadcast(snapshotState());
  sendSetTicket(nextKey);
}

function sendSetTicket(key: string): void {
  const bucket = key === chatKey ? captureBucket() : (chats.get(key) ?? emptyBucket());
  sendToAgent({
    type: 'set_ticket',
    ...(key !== 'none' ? { ticketNumber: key } : {}),
    ...(bucket.transcript.length > 0 ? { transcript: bucket.transcript } : {})
  });
  void fetchStaffModels();
}

function applySharedHistory(ticketNumber: string, lines: ChatLine[]): void {
  const normalized = lines.map((line) => {
    const next: ChatLine = { role: line.role, text: line.text };
    if (line.author) {
      next.author = line.author;
    }
    return next;
  });
  if (ticketNumber !== chatKey) {
    const bucket = chats.get(ticketNumber) ?? emptyBucket();
    chats.set(ticketNumber, {
      ...bucket,
      transcript: normalized,
      streaming: false,
      liveAssistantIndex: null,
      busyStep: '',
      pendingConfirm: null
    });
    persistChatSoon();
    return;
  }
  transcript = normalized;
  streaming = false;
  liveAssistantIndex = null;
  busyStep = '';
  pendingConfirm = null;
  persistChatNow();
  broadcast(snapshotState());
  broadcast({
    type: 'transcript',
    lines: transcript,
    streaming,
    busyStartedAt,
    pendingConfirm
  });
}

async function persistChat(): Promise<void> {
  chats.set(chatKey, captureBucket());
  const payload = {
    activeKey: chatKey,
    chats: Object.fromEntries(chats)
  };
  try {
    await browser.storage.session.set({ [CHAT_STORE]: payload });
  } catch {
    await browser.storage.local.set({ [CHAT_STORE]: payload });
  }
}

function parseBucket(raw: unknown): ChatBucket | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const rec = raw as ChatBucket;
  if (!Array.isArray(rec.transcript)) {
    return null;
  }
  const transcriptLines = rec.transcript.filter(
    (line) =>
      line &&
      (line.role === 'user' || line.role === 'assistant' || line.role === 'system') &&
      typeof line.text === 'string'
  ).map((line) => {
    const next: ChatLine = { role: line.role, text: line.text };
    if (typeof line.author === 'string' && line.author.trim()) {
      next.author = line.author.trim();
    }
    return next;
  });
  return {
    transcript: transcriptLines,
    streaming: rec.streaming === true,
    liveAssistantIndex:
      typeof rec.liveAssistantIndex === 'number' ? rec.liveAssistantIndex : null,
    busyStep: typeof rec.busyStep === 'string' ? rec.busyStep : '',
    busyStartedAt: typeof rec.busyStartedAt === 'number' ? rec.busyStartedAt : 0,
    pendingConfirm: rec.pendingConfirm ?? null
  };
}

async function restoreChat(): Promise<void> {
  let stored: Record<string, unknown> = {};
  try {
    stored = (await browser.storage.session.get(CHAT_STORE)) as Record<string, unknown>;
  } catch {
    stored = {};
  }
  if (!stored[CHAT_STORE]) {
    stored = (await browser.storage.local.get(CHAT_STORE)) as Record<string, unknown>;
  }
  const data = stored[CHAT_STORE];
  if (!data || typeof data !== 'object') {
    return;
  }
  const rec = data as {
    activeKey?: string;
    chats?: Record<string, unknown>;
    transcript?: ChatLine[];
    streaming?: boolean;
    busyStep?: string;
    busyStartedAt?: number;
  };
  if (rec.chats && typeof rec.chats === 'object') {
    for (const [key, value] of Object.entries(rec.chats)) {
      const bucket = parseBucket(value);
      if (bucket) {
        chats.set(key, bucket);
      }
    }
    chatKey = typeof rec.activeKey === 'string' && rec.activeKey ? rec.activeKey : 'none';
    applyBucket(chats.get(chatKey) ?? emptyBucket());
    return;
  }
  if (Array.isArray(rec.transcript)) {
    transcript = rec.transcript.filter(
      (line) =>
        line &&
        (line.role === 'user' || line.role === 'assistant' || line.role === 'system') &&
        typeof line.text === 'string'
    );
    streaming = rec.streaming === true;
    busyStep = typeof rec.busyStep === 'string' ? rec.busyStep : '';
    busyStartedAt = typeof rec.busyStartedAt === 'number' ? rec.busyStartedAt : 0;
    if (streaming && transcript.length > 0 && transcript[transcript.length - 1]?.role === 'assistant') {
      liveAssistantIndex = transcript.length - 1;
    }
    chats.set('none', captureBucket());
  }
}

function trimTranscript(): void {
  if (transcript.length <= MAX_TRANSCRIPT) {
    return;
  }
  const drop = transcript.length - MAX_TRANSCRIPT;
  transcript = transcript.slice(drop);
  if (liveAssistantIndex !== null) {
    liveAssistantIndex -= drop;
    if (liveAssistantIndex < 0 || transcript[liveAssistantIndex]?.role !== 'assistant') {
      liveAssistantIndex = null;
    }
  }
}

function pushLine(role: ChatLine['role'], text: string): void {
  transcript.push({ role, text });
  trimTranscript();
  persistChatSoon();
}

function beginAssistant(): void {
  pushLine('assistant', '');
  liveAssistantIndex = transcript.length - 1;
}

function appendAssistant(text: string): void {
  if (liveAssistantIndex === null || !transcript[liveAssistantIndex] || transcript[liveAssistantIndex].role !== 'assistant') {
    beginAssistant();
  }
  const line = transcript[liveAssistantIndex as number];
  line.text += text;
}

function endStream(): void {
  streaming = false;
  liveAssistantIndex = null;
  busyStep = '';
  busyStartedAt = 0;
  pendingConfirm = null;
  persistChatSoon();
  if (ports.size === 0) {
    scheduleIdleDisconnect();
  }
  if (pendingChatKey && pendingChatKey !== chatKey) {
    const next = pendingChatKey;
    pendingChatKey = null;
    switchChat(next);
  }
}

function clearChat(): void {
  if (streaming) {
    sendToAgent({ type: 'cancel' });
  }
  outboundQueue.length = 0;
  dropServerUntilUser = true;
  if (deltaFlushTimer) {
    clearTimeout(deltaFlushTimer);
    deltaFlushTimer = null;
  }
  deltaBuffer = '';
  transcript = [];
  streaming = false;
  liveAssistantIndex = null;
  busyStep = '';
  busyStartedAt = 0;
  pendingConfirm = null;
  persistChatNow();
  broadcast({ type: 'chat_cleared' });
  sendToAgent({ type: 'clear_chat' });
  if (ports.size === 0) {
    scheduleIdleDisconnect();
  }
}

function rememberServer(msg: ServerMessage): void {
  if (msg.type === 'assistant_delta') {
    streaming = true;
    if (!busyStartedAt) {
      busyStartedAt = Date.now();
    }
    busyStep = 'Antwort wird geschrieben …';
    appendAssistant(msg.text);
    return;
  }
  if (msg.type === 'assistant_done') {
    endStream();
    return;
  }
  if (msg.type === 'tool_progress') {
    streaming = true;
    if (!busyStartedAt) {
      busyStartedAt = Date.now();
    }
    busyStep = msg.label;
    return;
  }
  if (msg.type === 'error') {
    pushLine('system', msg.message);
    endStream();
    return;
  }
  if (msg.type === 'ask_confirm') {
    pendingConfirm = msg;
    busyStep = 'Wartet auf Bestätigung …';
    persistChatSoon();
  }
}

function broadcast(message: BackgroundToSidebar): void {
  for (const port of ports) {
    try {
      port.postMessage(message);
    } catch {
      ports.delete(port);
    }
  }
}

function flushDeltas(): void {
  if (deltaFlushTimer) {
    clearTimeout(deltaFlushTimer);
    deltaFlushTimer = null;
  }
  if (!deltaBuffer) {
    return;
  }
  const text = deltaBuffer;
  deltaBuffer = '';
  broadcast({ type: 'server', payload: { type: 'assistant_delta', text } });
}

function queueDelta(text: string): void {
  deltaBuffer += text;
  if (deltaFlushTimer) {
    return;
  }
  deltaFlushTimer = setTimeout(() => {
    deltaFlushTimer = null;
    flushDeltas();
  }, DELTA_FLUSH_MS);
}

function setState(next: ConnectionState, errorKey: MessageKey | '' = '', vars: Record<string, string> = {}): void {
  connection = next;
  lastErrorKey = errorKey;
  lastErrorVars = vars;
  lastError = errorKey ? uiT()(errorKey, vars) : '';
  broadcast(snapshotState());
}

function flushOutbound(): void {
  if (!socket || socket.readyState !== WebSocket.OPEN) {
    return;
  }
  while (outboundQueue.length > 0) {
    const next = outboundQueue.shift();
    if (next) {
      socket.send(JSON.stringify(next));
    }
  }
}

function sendToAgent(message: ClientMessage): void {
  if (socket && socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(message));
    return;
  }
  if (outboundQueue.length >= 20) {
    outboundQueue.shift();
  }
  outboundQueue.push(message);
}

async function ensureHostPermission(url: string): Promise<boolean> {
  const pattern = originPattern(url);
  if (!pattern) {
    return false;
  }
  try {
    return await browser.permissions.contains({ origins: [pattern] });
  } catch {
    return false;
  }
}

function urlMatchesStaff(tabUrl: string, cfg: Settings): boolean {
  if (!cfg.osTicketOrigin) {
    return false;
  }
  try {
    const tab = new URL(tabUrl);
    const origin = new URL(cfg.osTicketOrigin);
    if (tab.origin !== origin.origin) {
      return false;
    }
    const prefix = cfg.osTicketPathPrefix || '/scp';
    return tab.pathname.startsWith(prefix);
  } catch {
    return false;
  }
}

async function findStaffTab(): Promise<browser.tabs.Tab | null> {
  const cfg = settings ?? (await loadSettings());
  try {
    const focused = await browser.windows.getLastFocused();
    const activeTabs = await browser.tabs.query({ active: true, windowId: focused.id });
    const active = activeTabs[0];
    if (active?.id && active.url && urlMatchesStaff(active.url, cfg)) {
      return active;
    }
  } catch {
    /* ignore */
  }
  if (!cfg.osTicketOrigin) {
    return null;
  }
  try {
    const origin = new URL(cfg.osTicketOrigin);
    const prefix = cfg.osTicketPathPrefix || '/scp';
    const matches = await browser.tabs.query({ url: `${origin.origin}${prefix}*` });
    return matches.find((tab) => tab.url && urlMatchesStaff(tab.url, cfg)) ?? null;
  } catch {
    return null;
  }
}

function agentHttpUrl(path: string): string | null {
  const cfg = settings;
  if (!cfg?.agentBaseUrl) {
    return null;
  }
  try {
    const origin = new URL(cfg.agentBaseUrl);
    return new URL(path, `${origin.protocol}//${origin.host}/`).toString();
  } catch {
    return null;
  }
}

async function fetchStaffModels(): Promise<void> {
  const url = agentHttpUrl('/v1/models');
  const token = settings?.agentToken;
  if (!url || !token) {
    return;
  }
  try {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) {
      return;
    }
    const parsed = parseServerMessage({ type: 'model_catalog', catalog: await res.json() });
    if (parsed?.type !== 'model_catalog') {
      return;
    }
    models = {
      ...parsed.catalog,
      selectedSlug: models?.selectedSlug || parsed.catalog.selectedSlug
    };
    broadcast(snapshotState());
  } catch {
    /* ignore */
  }
}

async function fetchTicketMeta(number: string): Promise<void> {
  const url = agentHttpUrl(`/v1/tickets/${number}`);
  const token = settings?.agentToken;
  if (!url || !token) {
    return;
  }
  try {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) {
      return;
    }
    const body = (await res.json()) as {
      number?: string;
      subject?: string;
      status?: string;
      attachments?: TicketAttachment[];
    };
    if (ticketBadge && ticketBadge.number === number) {
      ticketBadge = {
        ...ticketBadge,
        subject: body.subject || ticketBadge.subject,
        status: body.status || ticketBadge.status
      };
    }
    if (Array.isArray(body.attachments)) {
      ticketAttachments = body.attachments.filter(
        (item) => item && typeof item.file_id === 'number' && typeof item.filename === 'string'
      );
    }
    broadcast(snapshotState());
  } catch {
    /* ignore */
  }
}

async function refreshTicketContext(): Promise<void> {
  const tab = await findStaffTab();
  if (!tab?.id) {
    ticketBadge = null;
    ticketAttachments = [];
    switchChat('none');
    broadcast(snapshotState());
    return;
  }
  let hint = { ticketNumber: null as string | null, subject: '', status: '' };
  try {
    const injected = await browser.scripting.executeScript({
      target: { tabId: tab.id },
      func: readTicketBadge as unknown as () => void
    });
    const result = injected[0]?.result as typeof hint | undefined;
    if (result) {
      hint = result;
    }
  } catch {
    /* ignore */
  }
  const number = hint.ticketNumber && /^\d+$/.test(hint.ticketNumber) ? hint.ticketNumber : null;
  const nextKey = number ?? 'none';
  ticketBadge = {
    number: number ?? '',
    subject: hint.subject,
    status: hint.status,
    tabId: tab.id
  };
  switchChat(nextKey);
  broadcast(snapshotState());
  if (number) {
    void fetchTicketMeta(number);
  } else {
    ticketAttachments = [];
    broadcast(snapshotState());
  }
}

function normalizePageUrl(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.origin}${parsed.pathname}${parsed.search}`;
  } catch {
    return url;
  }
}

async function activePageKey(): Promise<string> {
  try {
    const focused = await browser.windows.getLastFocused();
    const tabs = await browser.tabs.query({ active: true, windowId: focused.id });
    const tab = tabs[0];
    if (tab?.id && tab.url) {
      return `${tab.id}|${normalizePageUrl(tab.url)}|${tab.title ?? ''}`;
    }
  } catch {
    /* ignore */
  }
  return 'none';
}

async function isFocusedActiveTab(tabId: number): Promise<boolean> {
  try {
    const focused = await browser.windows.getLastFocused();
    const tabs = await browser.tabs.query({ active: true, windowId: focused.id });
    return tabs[0]?.id === tabId;
  } catch {
    return false;
  }
}

async function watchActivePage(force = false): Promise<void> {
  if (ports.size === 0 && !force) {
    return;
  }
  const key = await activePageKey();
  if (!force && key === lastWatchedPage) {
    return;
  }
  lastWatchedPage = key;
  await refreshTicketContext();
}

function schedulePageWatch(force = false): void {
  if (ticketWatchTimer) {
    clearTimeout(ticketWatchTimer);
  }
  ticketWatchTimer = setTimeout(() => {
    ticketWatchTimer = null;
    void watchActivePage(force);
  }, 150);
}

async function runGetTabContext(): Promise<unknown> {
  const cfg = settings ?? (await loadSettings());
  if (!cfg.osTicketOrigin) {
    return { ok: false, error: 'configure_osticket_origin' };
  }
  const tab = await findStaffTab();
  if (!tab?.id || !tab.url) {
    return { ok: false, error: 'no_osticket_tab' };
  }
  const allowed = await ensureHostPermission(tab.url);
  if (!allowed && cfg.osTicketOrigin) {
    const originOk = await ensureHostPermission(cfg.osTicketOrigin);
    if (!originOk) {
      return { ok: false, error: 'no_osticket_tab' };
    }
  }
  try {
    const injected = await browser.scripting.executeScript({
      target: { tabId: tab.id },
      func: snapshotPage as unknown as () => void
    });
    return injected[0]?.result ?? { ok: false, error: 'empty_snapshot' };
  } catch {
    return { ok: false, error: 'inject_failed' };
  }
}

async function runFillFields(args: unknown): Promise<unknown> {
  const cfg = settings ?? (await loadSettings());
  if (!cfg.osTicketOrigin) {
    return { ok: false, error: 'configure_osticket_origin', updated: [], failed: [] };
  }
  const tab = await findStaffTab();
  if (!tab?.id || !tab.url) {
    return { ok: false, error: 'no_osticket_tab', updated: [], failed: [] };
  }
  const payload = args as FillFormArgs;
  const fields: FillFormField[] = Array.isArray(payload?.fields) ? payload.fields : [];
  try {
    const isolated = await browser.scripting.executeScript({
      target: { tabId: tab.id },
      func: fillFieldsIsolated as unknown as (fields: FillFormField[]) => void,
      args: [fields]
    });
    const result = isolated[0]?.result ?? { updated: [], failed: [] };
    try {
      await browser.scripting.executeScript({
        target: { tabId: tab.id },
        world: 'MAIN' as browser.scripting.ExecutionWorld,
        func: fillRichTextMain as unknown as (fields: FillFormField[]) => void,
        args: [fields]
      });
    } catch {
      /* MAIN world may be unavailable; isolated fill still applied */
    }
    return result;
  } catch {
    return { ok: false, error: 'inject_failed', updated: [], failed: [] };
  }
}

async function handleToolRequest(msg: Extract<ServerMessage, { type: 'tool_request' }>): Promise<void> {
  if (msg.name === BROWSER_TOOL_GET_TAB_CONTEXT) {
    const payload = await runGetTabContext();
    sendToAgent({ type: 'tool_result', requestId: msg.requestId, ok: true, payload });
    return;
  }
  if (msg.name === BROWSER_TOOL_FILL_FORM_FIELDS) {
    const payload = await runFillFields(msg.args);
    sendToAgent({ type: 'tool_result', requestId: msg.requestId, ok: true, payload });
  }
}

function clearReconnect(): void {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

function scheduleIdleDisconnect(): void {
  if (idleCloseTimer || ports.size > 0 || streaming) {
    return;
  }
  idleCloseTimer = setTimeout(() => {
    idleCloseTimer = null;
    if (ports.size > 0 || streaming) {
      return;
    }
    wantSocket = false;
    clearReconnect();
    if (socket) {
      socket.onclose = null;
      socket.onerror = null;
      socket.onmessage = null;
      socket.close();
      socket = null;
    }
    connection = 'disconnected';
    lastError = '';
    lastErrorKey = '';
    lastErrorVars = {};
  }, IDLE_CLOSE_MS);
}

function ensureConnected(): void {
  wantSocket = true;
  if (idleCloseTimer) {
    clearTimeout(idleCloseTimer);
    idleCloseTimer = null;
  }
  if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) {
    return;
  }
  void connect();
}

function scheduleReconnect(): void {
  if (!wantSocket || reconnectTimer) {
    return;
  }
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    if (wantSocket) {
      void connect();
    }
  }, backoffMs);
  backoffMs = Math.min(backoffMs * 2, 30_000);
}

async function connect(): Promise<void> {
  if (!wantSocket) {
    return;
  }
  const seq = ++connectSeq;
  settings = await loadSettings();
  if (seq !== connectSeq) {
    return;
  }
  if (!settings.agentBaseUrl || !settings.agentToken) {
    setState('disconnected', 'bg.needAgentSettings');
    return;
  }

  if (socket) {
    socket.onclose = null;
    socket.onerror = null;
    socket.onmessage = null;
    socket.close();
    socket = null;
  }

  setState('connecting');

  const granted = await ensureHostPermission(settings.agentBaseUrl);
  if (seq !== connectSeq) {
    return;
  }
  if (!granted) {
    setState('error', 'bg.hostPermission');
    return;
  }

  let roleSlug = settings.roleSlug;
  try {
    const roles = await fetchAllowedRoles(settings.agentBaseUrl, settings.agentToken);
    if (seq !== connectSeq) {
      return;
    }
    roleSlug = pickRoleSlug(roles, settings.roleSlug);
    if (!roleSlug) {
      setState('error', 'bg.noRole');
      return;
    }
    if (roleSlug !== settings.roleSlug) {
      settings = { ...settings, roleSlug };
      await saveSettings(settings);
    }
  } catch (error) {
    if (seq !== connectSeq) {
      return;
    }
    const status = error instanceof AgentRolesError ? error.status : 0;
    if (status === 401 || status === 403 || !roleSlug) {
      if (error instanceof AgentRolesError) {
        if (error.code === 'http') {
          setState('error', 'roles.http', { status: String(error.status) });
        } else if (error.code === 'token_invalid') {
          setState('error', 'roles.tokenInvalid');
        } else if (error.code === 'forbidden') {
          setState('error', 'roles.forbidden');
        } else {
          setState('error', 'roles.unexpected');
        }
      } else {
        setState('error', 'options.rolesFailed');
      }
      return;
    }
  }

  let wsUrl: string;
  try {
    wsUrl = toWebSocketUrl(settings.agentBaseUrl, settings.agentToken, roleSlug);
  } catch {
    setState('error', 'bg.invalidUrl');
    return;
  }

  try {
    socket = new WebSocket(wsUrl);
  } catch {
    setState('error', 'bg.wsOpen');
    scheduleReconnect();
    return;
  }

  const ws = socket;
  socket.onopen = () => {
    if (seq !== connectSeq || socket !== ws) {
      ws.close();
      return;
    }
    backoffMs = 1000;
    setState('connected');
    flushOutbound();
  };
  socket.onerror = () => {
    if (seq !== connectSeq || socket !== ws) {
      return;
    }
    setState('error', 'bg.wsError');
  };
  socket.onclose = () => {
    if (socket === ws) {
      socket = null;
    }
    if (seq !== connectSeq) {
      return;
    }
    if (connection !== 'error') {
      setState('disconnected');
    }
    scheduleReconnect();
  };
  socket.onmessage = (event) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(String(event.data));
    } catch {
      return;
    }
    const msg = parseServerMessage(parsed);
    if (!msg) {
      return;
    }
    if (msg.type === 'ready') {
      actions = msg.actions;
      setState('connected');
      sendSetTicket(chatKey);
      return;
    }
    if (msg.type === 'chat_history') {
      applySharedHistory(msg.ticketNumber, msg.lines);
      return;
    }
    if (msg.type === 'chat_presence') {
      if (msg.ticketNumber === chatKey) {
        viewers = msg.viewers;
        broadcast(snapshotState());
      }
      return;
    }
    if (msg.type === 'model_catalog') {
      models = msg.catalog;
      broadcast(snapshotState());
      return;
    }
    if (msg.type === 'model_selected') {
      if (models && (msg.ticketNumber === chatKey || msg.ticketNumber === 'none')) {
        models = { ...models, selectedSlug: msg.slug };
        broadcast(snapshotState());
      }
      return;
    }
    if (dropServerUntilUser) {
      if (msg.type === 'tool_request') {
        sendToAgent({
          type: 'tool_denied',
          requestId: msg.requestId,
          reason: 'chat_cleared'
        });
        return;
      }
      if (msg.type === 'assistant_done' || msg.type === 'error') {
        dropServerUntilUser = false;
      }
      return;
    }
    if (msg.type === 'tool_request') {
      void handleToolRequest(msg);
      return;
    }
    rememberServer(msg);
    if (msg.type === 'tool_progress') {
      broadcast({ type: 'server', payload: msg });
      return;
    }
    if (msg.type === 'assistant_delta') {
      queueDelta(msg.text);
      return;
    }
    flushDeltas();
    broadcast({ type: 'server', payload: msg });
  };
}

function handleSidebarMessage(raw: unknown): void {
  const msg = raw as SidebarToBackground;
  if (msg.type === 'user_message') {
    const shown = msg.text.trim() || uiT()('sidebar.request');
    pushLine('user', shown);
    streaming = true;
    liveAssistantIndex = null;
    pendingConfirm = null;
    busyStep = 'Anfrage wird gesendet …';
    busyStartedAt = Date.now();
    persistChatSoon();
    dropServerUntilUser = false;
    ensureConnected();
    sendToAgent({
      type: 'user_message',
      text: msg.text,
      ...(msg.actionId ? { actionId: msg.actionId } : {}),
      includeTabContext: msg.includeTabContext === true,
      autoApply: settings?.autoApply ?? false,
      ...(chatKey !== 'none' ? { ticketNumber: chatKey } : {})
    });
    return;
  }
  if (msg.type === 'confirm') {
    pendingConfirm = null;
    persistChatSoon();
    if (msg.ok) {
      sendToAgent({ type: 'tool_result', requestId: msg.requestId, ok: true, payload: { confirmed: true } });
    } else {
      sendToAgent({
        type: 'tool_denied',
        requestId: msg.requestId,
        reason: msg.reason || 'user_cancelled'
      });
    }
    return;
  }
  if (msg.type === 'cancel') {
    sendToAgent({ type: 'cancel' });
    return;
  }
  if (msg.type === 'set_model') {
    sendToAgent({ type: 'set_model', slug: msg.slug });
    return;
  }
  if (msg.type === 'clear_chat') {
    clearChat();
    return;
  }
  if (msg.type === 'reload_sidebar') {
    lastWatchedPage = '';
    void watchActivePage(true).then(() => fetchStaffModels());
    return;
  }
  if (msg.type === 'focus_ticket') {
    if (ticketBadge?.tabId) {
      void browser.tabs.update(ticketBadge.tabId, { active: true });
    }
    return;
  }
  if (msg.type === 'apply_form') {
    void (async () => {
      const tab = await findStaffTab();
      if (!tab?.id) {
        return;
      }
      try {
        await browser.scripting.executeScript({
          target: { tabId: tab.id },
          world: 'MAIN' as browser.scripting.ExecutionWorld,
          func: fillTicketComposer as unknown as (target: 'reply' | 'note', html: string) => void,
          args: [msg.target, msg.html]
        });
      } catch {
        await browser.scripting.executeScript({
          target: { tabId: tab.id },
          func: fillTicketComposer as unknown as (target: 'reply' | 'note', html: string) => void,
          args: [msg.target, msg.html]
        });
      }
    })();
    return;
  }
  if (msg.type === 'download_attachment') {
    void (async () => {
      const url = agentHttpUrl(`/v1/attachments/${msg.fileId}`);
      const token = settings?.agentToken;
      if (!url || !token) {
        return;
      }
      try {
        const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
        if (!res.ok) {
          return;
        }
        const blob = await res.blob();
        const objectUrl = URL.createObjectURL(blob);
        await browser.downloads.download({
          url: objectUrl,
          filename: msg.filename || uiT()('bg.attachmentName', { fileId: msg.fileId }),
          saveAs: true
        });
      } catch {
        /* ignore */
      }
    })();
  }
}

let booted = false;
async function boot(): Promise<void> {
  if (booted) {
    return;
  }
  booted = true;
  settings = await loadSettings();
  await applyChromeTitles(settings.uiLang);
  await restoreChat();
}

browser.runtime.onConnect.addListener((port) => {
  if (port.name !== 'sidebar') {
    return;
  }
  ports.add(port);
  port.onMessage.addListener(handleSidebarMessage);
  port.onDisconnect.addListener(() => {
    ports.delete(port);
    if (ports.size === 0 && !streaming) {
      scheduleIdleDisconnect();
    }
  });
  void boot().then(() => {
    if (!ports.has(port)) {
      return;
    }
    try {
      port.postMessage(snapshotState());
    } catch {
      ports.delete(port);
      return;
    }
    ensureConnected();
    schedulePageWatch(true);
    void fetchStaffModels();
  });
});

browser.tabs.onActivated.addListener(() => {
  schedulePageWatch(true);
});

browser.tabs.onUpdated.addListener((tabId, info) => {
  if (!info.url && !info.title && info.status !== 'complete') {
    return;
  }
  void isFocusedActiveTab(tabId).then((active) => {
    if (!active) {
      return;
    }
    const force = info.status === 'complete' || Boolean(info.title);
    schedulePageWatch(force);
    if (info.status === 'complete') {
      globalThis.setTimeout(() => {
        schedulePageWatch(true);
      }, 400);
    }
  });
});

browser.action.onClicked.addListener(() => {
  void browser.sidebarAction.toggle();
});

browser.runtime.onInstalled.addListener(() => {
  void boot();
});

browser.runtime.onStartup.addListener(() => {
  void boot();
});

browser.storage.onChanged.addListener((changes, area) => {
  if (area === 'session') {
    return;
  }
  if (changes.uiLang) {
    void loadSettings().then((next) => {
      settings = next;
      void applyChromeTitles(next.uiLang);
      broadcast(snapshotState());
    });
  }
  const settingsChanged = ['agentBaseUrl', 'agentToken', 'roleSlug', 'osTicketOrigin', 'osTicketPathPrefix'].some(
    (key) => key in changes
  );
  if (!settingsChanged) {
    if (changes.autoApply && !changes.uiLang) {
      void loadSettings().then((next) => {
        settings = next;
      });
    }
    return;
  }
  backoffMs = 1000;
  clearReconnect();
  if (ports.size > 0) {
    ensureConnected();
  }
});

void boot();
