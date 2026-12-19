import { randomUUID } from 'node:crypto';
import type { WebSocket } from 'ws';
import { actionById } from './actions.js';
import { createAnonymizer, StreamRestorer, type Anonymizer } from './anonymize.js';
import type { AgentConfig } from './config.js';
import type { RuntimeConfig } from './db/index.js';
import { runCursorCli } from './cursorCli.js';
import { cursorRuntimeWorkspace } from './cursorWorkspace.js';
import {
  clearCursorChatId,
  loadChatModel,
  loadCursorChatId,
  saveChatModel,
  saveCursorChatId,
  type TicketHub
} from './ticketChat.js';
import {
  cachedModelCatalog,
  loadModelCatalog,
  toCatalogPayload,
  catalogHasSlug,
  resolveCliModel,
  staffFamilies,
  type LoadedCatalog
} from './modelCatalog.js';
import { placeholdersForLog, writePlaceholderFile } from './outboundLog.js';
import { addUsage, EMPTY_USAGE } from './tokenUsage.js';
import { progressLabel } from './progress.js';
import { createLlmProvider, type ChatMessage, type LlmProvider, type LlmTool, type ToolCall } from './llm/index.js';
import type { McpBridge } from './mcp/client.js';
import {
  BROWSER_TOOL_FILL_FORM_FIELDS,
  parseClientMessage,
  type ClientMessage,
  type ModelFamilyOption,
  type ServerMessage,
  type TabContext
} from './protocol.js';
import { BROWSER_TOOLS, isBrowserTool } from './tools/browser.js';
import { requiresMcpConfirm } from './tools/filter.js';

const BROWSER_TOOL_TIMEOUT_MS = 30_000;
const CONFIRM_TIMEOUT_MS = 120_000;
const MAX_TOOL_ROUNDS = 12;
const MAX_HISTORY = 40;

interface PendingWait {
  requestId: string;
  resolve: (payload: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

function send(ws: WebSocket, message: ServerMessage): void {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(message));
  }
}

function parseArgs(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    /* ignore */
  }
  return {};
}

function summarizeArgs(name: string, args: Record<string, unknown>): string {
  const keys = Object.keys(args);
  const preview = JSON.stringify(args);
  const clipped = preview.length > 800 ? `${preview.slice(0, 800)}…` : preview;
  return `Call ${name}${keys.length ? ` with ${clipped}` : ''}`;
}

function clip(text: string, max: number): string {
  if (text.length <= max) {
    return text;
  }
  return `${text.slice(0, max)}\n…[gekürzt]`;
}

function formatTabContext(ctx: TabContext): string {
  const fields = ctx.fields.map((field) => ({
    ...field,
    value: clip(field.value, 240)
  }));
  return [
    'Current tab context:',
    `URL: ${ctx.url}`,
    `Title: ${ctx.title}`,
    `Ticket number: ${ctx.ticketNumber ?? '(unknown)'}`,
    ctx.selectedText ? `Selected text: ${clip(ctx.selectedText, 1200)}` : '',
    'Form fields:',
    JSON.stringify(fields, null, 2),
    'Visible text:',
    clip(ctx.visibleText, 4500)
  ]
    .filter((line) => line.length > 0)
    .join('\n');
}

export class Session {
  readonly id: string;
  private llm: LlmProvider | null = null;
  private llmFingerprint = '';
  private readonly history: ChatMessage[] = [];
  private abort: AbortController | null = null;
  private busy = false;
  private generation = 0;
  private pending: PendingWait | null = null;
  private cursorChatId: string | undefined;
  private ticketKey = 'none';
  private modelOverride: string | undefined;

  constructor(
    private readonly ws: WebSocket,
    private readonly config: AgentConfig,
    private readonly mcp: McpBridge,
    private readonly keyId: string,
    private readonly keyLabel: string,
    private readonly hub: TicketHub,
    private readonly roleSlug: string
  ) {
    this.id = randomUUID();
    const runtime = this.runtime();
    this.refreshLlm(runtime);
    this.cursorChatId = loadCursorChatId(config.sessionsDir, keyId);
    this.ticketKey = 'none';
    this.hub.add({
      id: this.id,
      ws: this.ws,
      keyId: this.keyId,
      keyLabel: this.keyLabel,
      onChatCleared: () => {
        this.cursorChatId = undefined;
        if (this.runtime().runtime === 'llm') {
          this.history.splice(1);
        }
      }
    });
    this.hub.setTicket(this.id, this.ticketKey);
  }

  start(): void {
    send(this.ws, { type: 'ready', sessionId: this.id, actions: this.runtime().actions });
    this.pushModelCatalog();
  }

  private effectiveModel(runtime: RuntimeConfig): string {
    return this.modelOverride || runtime.llmModel;
  }

  private staffFamiliesFor(runtime: RuntimeConfig, families: ModelFamilyOption[]): ModelFamilyOption[] {
    return staffFamilies(families, runtime.llmAllowedFamilies, [runtime.llmModel]);
  }

  private sendModelCatalog(runtime: RuntimeConfig, catalog: LoadedCatalog): void {
    const families = this.staffFamiliesFor(runtime, catalog.families);
    if (this.modelOverride && !catalogHasSlug(families, this.modelOverride)) {
      this.modelOverride = undefined;
      saveChatModel(this.config.sessionsDir, this.keyId, this.ticketKey, '');
      this.refreshLlm(runtime);
    }
    const selected =
      resolveCliModel(families, this.modelOverride || runtime.llmModel) || runtime.llmModel;
    send(this.ws, {
      type: 'model_catalog',
      catalog: toCatalogPayload({ ...catalog, families }, selected, true)
    });
  }

  private pushModelCatalog(): void {
    const runtime = this.runtime();
    const cached = cachedModelCatalog(runtime);
    if (cached.families.length > 0) {
      this.sendModelCatalog(runtime, cached);
      return;
    }
    void loadModelCatalog(runtime)
      .then((catalog) => this.sendModelCatalog(runtime, catalog))
      .catch((error) => {
        console.warn('Model catalog load failed:', error instanceof Error ? error.message : error);
      });
  }

  private runtime(): RuntimeConfig {
    return this.config.store.getRuntime(this.roleSlug);
  }

  private refreshLlm(runtime: RuntimeConfig): void {
    if (runtime.runtime !== 'llm') {
      this.llm = null;
      this.llmFingerprint = '';
      return;
    }
    const fingerprint = `${runtime.llmProvider}|${runtime.llmBaseUrl}|${runtime.llmApiKey}|${this.effectiveModel(runtime)}`;
    if (!this.llm || fingerprint !== this.llmFingerprint) {
      this.llm = createLlmProvider({ ...runtime, llmModel: this.effectiveModel(runtime) });
      this.llmFingerprint = fingerprint;
    }
    if (this.history[0]?.role === 'system') {
      this.history[0] = { role: 'system', content: runtime.llmSystemPrompt };
    } else {
      this.history.unshift({ role: 'system', content: runtime.llmSystemPrompt });
    }
  }

  handleRaw(data: string): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(data);
    } catch {
      send(this.ws, { type: 'error', code: 'bad_json', message: 'Invalid JSON' });
      return;
    }
    const message = parseClientMessage(parsed);
    if (!message) {
      send(this.ws, { type: 'error', code: 'bad_message', message: 'Unrecognized client message' });
      return;
    }
    void this.handle(message);
  }

  private async handle(message: ClientMessage): Promise<void> {
    if (message.type === 'auth') {
      return;
    }
    if (message.type === 'cancel') {
      this.abort?.abort();
      this.failPending(new Error('cancelled'));
      return;
    }
    if (message.type === 'tool_result' || message.type === 'tool_denied') {
      this.resolvePending(message);
      return;
    }
    if (message.type === 'set_ticket') {
      await this.handleSetTicket(message);
      return;
    }
    if (message.type === 'set_model') {
      await this.handleSetModel(message);
      return;
    }
    if (message.type === 'clear_chat') {
      this.resetCursorSession();
      this.hub.clear(this.ticketKey, this.id);
      if (/^\d+$/.test(this.ticketKey)) {
        send(this.ws, { type: 'chat_history', ticketNumber: this.ticketKey, lines: [] });
      }
      return;
    }
    if (message.type === 'user_message') {
      if (this.busy) {
        this.abort?.abort();
        this.failPending(new Error('superseded'));
      }
      await this.runTurn(message);
    }
  }

  private emit(message: ServerMessage, share = false): void {
    send(this.ws, message);
    if (share) {
      this.hub.forward(this.ticketKey, message, this.id);
    }
  }

  private bindTicket(ticketKey: string): void {
    this.ticketKey = /^\d+$/.test(ticketKey) ? ticketKey : 'none';
    this.hub.setTicket(this.id, this.ticketKey);
    this.cursorChatId = loadCursorChatId(this.config.sessionsDir, this.keyId, this.ticketKey);
    this.modelOverride = loadChatModel(this.config.sessionsDir, this.keyId, this.ticketKey);
  }

  private resetCursorSession(): void {
    this.cursorChatId = undefined;
    clearCursorChatId(this.config.sessionsDir, this.keyId, this.ticketKey);
    this.abort?.abort();
    this.generation += 1;
    this.failPending(new Error('chat_cleared'));
    if (this.runtime().runtime === 'llm') {
      this.history.splice(1);
    }
  }

  private async handleSetTicket(
    message: Extract<ClientMessage, { type: 'set_ticket' }>
  ): Promise<void> {
    const ticket =
      message.ticketNumber && /^\d+$/.test(message.ticketNumber) ? message.ticketNumber : 'none';
    const offered = message.transcript ?? [];
    const apply = (): void => {
      this.bindTicket(ticket);
      if (ticket === 'none') {
        return;
      }
      const lines = this.hub.seedIfEmpty(ticket, offered, this.id);
      send(this.ws, { type: 'chat_history', ticketNumber: ticket, lines });
    };
    if (ticket === 'none') {
      apply();
      this.pushModelCatalog();
      return;
    }
    await this.hub.enqueue(ticket, async () => {
      apply();
    });
    this.pushModelCatalog();
  }

  private async handleSetModel(
    message: Extract<ClientMessage, { type: 'set_model' }>
  ): Promise<void> {
    const runtime = this.runtime();
    const slug = message.slug.trim();
    if (!slug) {
      this.modelOverride = undefined;
      saveChatModel(this.config.sessionsDir, this.keyId, this.ticketKey, '');
      this.pushModelCatalog();
      this.emit(
        { type: 'model_selected', ticketNumber: this.ticketKey, slug: runtime.llmModel },
        true
      );
      return;
    }
    const catalog = await loadModelCatalog(runtime);
    const families = this.staffFamiliesFor(runtime, catalog.families);
    if (!catalogHasSlug(families, slug)) {
      send(this.ws, { type: 'error', code: 'unknown_model', message: 'Unknown model' });
      return;
    }
    this.modelOverride = slug;
    saveChatModel(this.config.sessionsDir, this.keyId, this.ticketKey, slug);
    this.refreshLlm(runtime);
    this.pushModelCatalog();
    this.emit({ type: 'model_selected', ticketNumber: this.ticketKey, slug }, true);
  }

  private rememberUser(text: string): void {
    if (!/^\d+$/.test(this.ticketKey) || !text) {
      return;
    }
    this.hub.append(this.ticketKey, { role: 'user', text, author: this.keyLabel }, this.id);
  }

  private rememberAssistant(text: string): void {
    if (!/^\d+$/.test(this.ticketKey) || !text) {
      return;
    }
    this.hub.append(this.ticketKey, { role: 'assistant', text }, this.id);
  }

  private resolvePending(message: Extract<ClientMessage, { type: 'tool_result' | 'tool_denied' }>): void {
    if (!this.pending || this.pending.requestId !== message.requestId) {
      return;
    }
    const pending = this.pending;
    this.pending = null;
    clearTimeout(pending.timer);
    if (message.type === 'tool_denied' || !message.ok) {
      pending.reject(
        new Error(message.type === 'tool_denied' ? message.reason : 'tool_failed')
      );
      return;
    }
    pending.resolve(message.payload);
  }

  private failPending(error: Error): void {
    if (!this.pending) {
      return;
    }
    const pending = this.pending;
    this.pending = null;
    clearTimeout(pending.timer);
    pending.reject(error);
  }

  private waitForClient(requestId: string, timeoutMs: number): Promise<unknown> {
    this.failPending(new Error('superseded'));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending?.requestId === requestId) {
          this.pending = null;
          reject(new Error('timeout'));
        }
      }, timeoutMs);
      this.pending = { requestId, resolve, reject, timer };
    });
  }

  private async askConfirm(title: string, summary: string): Promise<boolean> {
    const requestId = randomUUID();
    send(this.ws, { type: 'ask_confirm', requestId, title, summary });
    try {
      await this.waitForClient(requestId, CONFIRM_TIMEOUT_MS);
      return true;
    } catch {
      return false;
    }
  }

  private async callBrowserTool(name: string, args: Record<string, unknown>): Promise<string> {
    const requestId = randomUUID();
    send(this.ws, {
      type: 'tool_request',
      requestId,
      name: name as typeof BROWSER_TOOL_FILL_FORM_FIELDS | 'browser_get_tab_context',
      args
    });
    try {
      const payload = await this.waitForClient(requestId, BROWSER_TOOL_TIMEOUT_MS);
      return JSON.stringify(payload ?? {});
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'tool_failed';
      return JSON.stringify({ ok: false, error: reason });
    }
  }

  private async maybeFetchTabContext(include: boolean | undefined): Promise<string> {
    if (!include) {
      return '';
    }
    const raw = await this.callBrowserTool('browser_get_tab_context', {});
    try {
      const parsed = JSON.parse(raw) as TabContext & { error?: string };
      if (parsed.error) {
        return `Tab context unavailable: ${parsed.error}`;
      }
      if (typeof parsed.url === 'string') {
        return formatTabContext(parsed);
      }
    } catch {
      /* ignore */
    }
    return `Tab context: ${raw}`;
  }

  private toolsForModel(): LlmTool[] {
    const mcpTools: LlmTool[] = this.mcp.availableTools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      inputSchema: tool.inputSchema
    }));
    return [...BROWSER_TOOLS, ...mcpTools];
  }

  private async executeTool(
    call: ToolCall,
    autoApply: boolean
  ): Promise<string> {
    const args = parseArgs(call.arguments);

    if (isBrowserTool(call.name)) {
      if (call.name === BROWSER_TOOL_FILL_FORM_FIELDS && !autoApply) {
        const ok = await this.askConfirm('Fill form fields', summarizeArgs(call.name, args));
        if (!ok) {
          return JSON.stringify({ ok: false, error: 'user_cancelled' });
        }
      }
      send(this.ws, { type: 'tool_progress', label: progressLabel(call.name) });
      return this.callBrowserTool(call.name, args);
    }

    if (requiresMcpConfirm(call.name) && !autoApply) {
      const ok = await this.askConfirm('Change ticket data', summarizeArgs(call.name, args));
      if (!ok) {
        return JSON.stringify({ ok: false, error: 'user_cancelled' });
      }
    }

    send(this.ws, { type: 'tool_progress', label: progressLabel(call.name) });
    return this.mcp.callTool(call.name, args);
  }

  private async runTurn(message: Extract<ClientMessage, { type: 'user_message' }>): Promise<void> {
    const turnId = ++this.generation;
    this.busy = true;
    const abort = new AbortController();
    this.abort = abort;
    const autoApply = message.autoApply === true;
    this.bindTicket(
      message.ticketNumber && /^\d+$/.test(message.ticketNumber) ? message.ticketNumber : 'none'
    );

    const body = async (): Promise<void> => {
      if (turnId !== this.generation || abort.signal.aborted) {
        return;
      }
      this.cursorChatId = loadCursorChatId(this.config.sessionsDir, this.keyId, this.ticketKey);
      try {
        const runtime = this.runtime();
        this.refreshLlm(runtime);
        const actions = runtime.actions;
        let text = message.text.trim();
        if (message.actionId) {
          const action = actionById(message.actionId, actions);
          if (action && text !== action.prompt.trim()) {
            text = `${action.prompt}\n\n${text}`.trim();
          }
        }

        this.rememberUser(text);
        this.emit({ type: 'tool_progress', label: 'Anfrage wird bearbeitet …' });

        const includeTab =
          message.includeTabContext === true ||
          (message.actionId ? actionById(message.actionId, actions)?.includeTabContext === true : false);
        if (includeTab) {
          this.emit({ type: 'tool_progress', label: progressLabel('browser_get_tab_context') });
        }
        const tabBlock = await this.maybeFetchTabContext(includeTab);
        const userContent = tabBlock ? `${text}\n\n${tabBlock}` : text;
        const anonymizer = createAnonymizer(runtime.internalDomains, runtime.extraHosts);
        const outboundUser = anonymizer.apply(userContent);
        writePlaceholderFile(runtime.placeholderFile, anonymizer.entries());

        if (runtime.runtime === 'cursor_cli') {
          this.emit({ type: 'tool_progress', label: 'Agent arbeitet …' });
          const visible = await this.runCursorTurn(runtime, outboundUser, anonymizer, abort.signal, turnId);
          if (turnId === this.generation) {
            this.rememberAssistant(visible);
          }
          return;
        }

        this.history.push({ role: 'user', content: outboundUser });
        this.trimHistory();
        if (this.history[0]?.role === 'system') {
          this.history[0] = { role: 'system', content: anonymizer.apply(runtime.llmSystemPrompt) };
        }
        const logId = this.config.store.appendOutboundLog({
          dest: `llm:${runtime.llmProvider}`,
          ticket: this.ticketKey,
          prompt: `${this.history[0]?.content ?? ''}\n\nStaff message:\n${outboundUser}`,
          placeholders: placeholdersForLog(anonymizer.entries()),
          sessionId: this.id,
          roleSlug: runtime.roleSlug,
          keyId: this.keyId
        });

        if (!this.llm?.configured) {
          const stub = `stub: ${message.text}`;
          this.emit({ type: 'assistant_delta', text: stub }, true);
          this.emit({ type: 'assistant_done' }, true);
          this.history.push({ role: 'assistant', content: stub });
          this.rememberAssistant(stub);
          return;
        }

        const tools = this.toolsForModel();
        let visibleOut = '';
        let usage = { ...EMPTY_USAGE };

        for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
          if (abort.signal.aborted || turnId !== this.generation) {
            break;
          }
          let roundText = '';
          let toolCalls: ToolCall[] = [];

          const restorer = new StreamRestorer(anonymizer);
          const roundUsage = await this.llm.complete({
            messages: this.history,
            tools,
            signal: abort.signal,
            onEvent: (event) => {
              if (event.type === 'text' && event.text) {
                roundText += event.text;
                const restored = restorer.push(event.text);
                visibleOut += restored;
                this.emit({ type: 'assistant_delta', text: restored }, true);
              }
              if (event.type === 'tool_calls' && event.toolCalls) {
                toolCalls = event.toolCalls.map((call) => ({
                  ...call,
                  arguments: anonymizer.restore(call.arguments)
                }));
              }
            }
          });
          const flushed = restorer.flush();
          if (flushed && turnId === this.generation) {
            visibleOut += flushed;
            this.emit({ type: 'assistant_delta', text: flushed }, true);
          }
          usage = addUsage(usage, roundUsage);
          this.config.store.updateOutboundLogUsage(logId, usage);

          if (toolCalls.length === 0) {
            if (roundText && turnId === this.generation) {
              this.history.push({ role: 'assistant', content: roundText });
            }
            if (turnId === this.generation) {
              this.emit({ type: 'assistant_done' }, true);
              this.rememberAssistant(visibleOut);
            }
            return;
          }

          this.history.push({
            role: 'assistant',
            content: roundText,
            toolCalls
          });

          for (const call of toolCalls) {
            if (turnId !== this.generation) {
              return;
            }
            const result = await this.executeTool(call, autoApply);
            this.history.push({
              role: 'tool',
              content: anonymizer.apply(result),
              toolCallId: call.id,
              name: call.name
            });
          }
        }

        if (turnId !== this.generation) {
          return;
        }
        const tooMany = 'Nach zu vielen Tool-Runden abgebrochen.';
        this.emit({ type: 'assistant_delta', text: tooMany }, true);
        this.emit({ type: 'assistant_done' }, true);
        this.rememberAssistant(`${visibleOut}${tooMany}`);
      } catch (error) {
        if (turnId !== this.generation) {
          return;
        }
        if (abort.signal.aborted) {
          this.emit({ type: 'error', code: 'cancelled', message: 'Anfrage abgebrochen' });
          this.emit({ type: 'assistant_done' }, true);
          return;
        }
        this.emit({
          type: 'error',
          code: 'llm_error',
          message: 'Die Modellanfrage ist fehlgeschlagen. Bitte Agent-Logs und Konfiguration prüfen.'
        });
        this.emit({ type: 'assistant_done' }, true);
        if (error instanceof Error) {
          console.error('Turn failed:', error.message);
        }
      }
    };

    try {
      if (/^\d+$/.test(this.ticketKey)) {
        this.emit({ type: 'tool_progress', label: 'Ticket-Chat wird geladen …' });
        await this.hub.enqueue(this.ticketKey, body);
      } else {
        await body();
      }
    } finally {
      if (turnId === this.generation) {
        this.busy = false;
        if (this.abort === abort) {
          this.abort = null;
        }
      }
    }
  }

  private async runCursorTurn(
    runtime: RuntimeConfig,
    userContent: string,
    anonymizer: Anonymizer,
    signal: AbortSignal,
    turnId: number
  ): Promise<string> {
    const header = anonymizer.apply(runtime.llmSystemPrompt);
    const resume = Boolean(this.cursorChatId);
    const askWhenUnsure =
      'Unklarheiten: Wenn Fakten fehlen, mehrere Ursachen möglich sind oder nur eine Wahrscheinlichkeit besteht, nachfragen statt raten. Nichts erfinden.';
    const continuation =
      'Fortsetzung. Systemprompt, zugeordnete Ressourcen, Infrastruktur und Platzhalter gelten aus der ersten Nachricht. Persönliches ignorieren, nur Technik. Internet nur mit Platzhaltern. Bei Unklarheit nachfragen.';
    const workspacePrompt = resume
      ? `${continuation}\n\n${askWhenUnsure}`
      : `${header}\n\n${askWhenUnsure}`;
    const prompt = resume
      ? [continuation, askWhenUnsure, 'Staff message:', userContent].join('\n\n')
      : [header, askWhenUnsure, 'Staff message:', userContent].join('\n\n');
    const logId = this.config.store.appendOutboundLog({
      dest: 'cursor_cli',
      ticket: this.ticketKey,
      prompt,
      placeholders: placeholdersForLog(anonymizer.entries()),
      sessionId: this.id,
      roleSlug: runtime.roleSlug,
      keyId: this.keyId
    });
    writePlaceholderFile(runtime.placeholderFile, anonymizer.entries());
    const restorer = new StreamRestorer(anonymizer);
    let visible = '';

    const mcpEnv = this.config.store.mcpLaunchEnv();
    const catalog = cachedModelCatalog(runtime);
    const families = this.staffFamiliesFor(runtime, catalog.families);
    const usage = await runCursorCli({
      bin: runtime.cursorBin,
      workspace: cursorRuntimeWorkspace(runtime.workspace, workspacePrompt, {
        scope: `${runtime.roleSlug}--${this.ticketKey}`,
        cursorBin: runtime.cursorBin,
        mcpServers: runtime.mcpServers
      }),
      prompt,
      resumeId: this.cursorChatId,
      model: resolveCliModel(families, this.modelOverride || runtime.llmModel),
      extraEnv: {
        ...mcpEnv,
        ...(runtime.cursorApiKey ? { CURSOR_API_KEY: runtime.cursorApiKey } : {})
      },
      signal,
      onDelta: (text) => {
        if (turnId === this.generation) {
          const restored = restorer.push(text);
          visible += restored;
          this.emit({ type: 'assistant_delta', text: restored }, true);
        }
      },
      onToolProgress: (label) => {
        if (turnId === this.generation) {
          this.emit({ type: 'tool_progress', label: progressLabel(label) });
        }
      },
      onSessionId: (id) => {
        this.cursorChatId = id;
        saveCursorChatId(this.config.sessionsDir, this.keyId, id, this.ticketKey);
      }
    });
    const flushed = restorer.flush();
    if (flushed && turnId === this.generation) {
      visible += flushed;
      this.emit({ type: 'assistant_delta', text: flushed }, true);
    }
    this.config.store.updateOutboundLogUsage(logId, usage);

    if (turnId === this.generation) {
      this.emit({ type: 'assistant_done' }, true);
    }
    return visible;
  }

  private trimHistory(): void {
    const system = this.history[0];
    const rest = this.history.slice(1);
    if (rest.length <= MAX_HISTORY) {
      return;
    }
    let start = rest.length - MAX_HISTORY;
    while (start < rest.length && rest[start]?.role === 'tool') {
      start += 1;
    }
    this.history.splice(0, this.history.length, system, ...rest.slice(start));
  }

  dispose(): void {
    this.hub.remove(this.id);
    this.generation += 1;
    this.abort?.abort();
    this.failPending(new Error('disconnected'));
  }
}
