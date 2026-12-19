/**
 * osTicket assistant wire protocol (JSON over WebSocket).
 * Canonical copy — keep extensions/firefox-addon/src/protocol.ts in sync.
 */

export const BROWSER_TOOL_GET_TAB_CONTEXT = 'browser_get_tab_context';
export const BROWSER_TOOL_FILL_FORM_FIELDS = 'browser_fill_form_fields';

export type BrowserToolName =
  | typeof BROWSER_TOOL_GET_TAB_CONTEXT
  | typeof BROWSER_TOOL_FILL_FORM_FIELDS;

export interface QuickAction {
  id: string;
  label: string;
  prompt: string;
  includeTabContext: boolean;
}

export interface FormFieldSnapshot {
  name: string;
  id: string;
  type: string;
  label: string;
  value: string;
  options?: string[];
}

export interface TabContext {
  url: string;
  title: string;
  ticketNumber: string | null;
  selectedText: string;
  fields: FormFieldSnapshot[];
  visibleText: string;
}

export interface FillFormField {
  selectorOrName: string;
  value: string;
}

export interface FillFormArgs {
  fields: FillFormField[];
}

export interface FillFormResult {
  updated: string[];
  failed: Array<{ selectorOrName: string; reason: string }>;
}

export interface AuthMessage {
  type: 'auth';
  token: string;
}

export interface ChatHistoryLine {
  role: 'user' | 'assistant' | 'system';
  text: string;
  author?: string;
}

export interface ModelEffortOption {
  id: string;
  slug: string;
  label: string;
}

export interface ModelFamilyOption {
  id: string;
  name: string;
  efforts: ModelEffortOption[];
}

export interface ModelCatalogPayload {
  source: 'cursor_cli' | 'llm';
  families: ModelFamilyOption[];
  selectedSlug: string;
  allowOverride: boolean;
  error?: string;
}

export interface UserMessage {
  type: 'user_message';
  text: string;
  actionId?: string;
  includeTabContext?: boolean;
  /** When true, skip ask_confirm for fills and mutating MCP writes. Default false. */
  autoApply?: boolean;
  /** Public ticket number for per-ticket Cursor sessions */
  ticketNumber?: string;
}

export interface SetModelMessage {
  type: 'set_model';
  /** Empty slug restores the admin/role default. */
  slug: string;
}

export interface SetTicketMessage {
  type: 'set_ticket';
  ticketNumber?: string;
  transcript?: ChatHistoryLine[];
}

export interface ClearChatMessage {
  type: 'clear_chat';
}

export interface ToolResultMessage {
  type: 'tool_result';
  requestId: string;
  ok: boolean;
  payload: unknown;
}

export interface ToolDeniedMessage {
  type: 'tool_denied';
  requestId: string;
  reason: string;
}

export interface CancelMessage {
  type: 'cancel';
}

export type ClientMessage =
  | AuthMessage
  | UserMessage
  | SetTicketMessage
  | SetModelMessage
  | ClearChatMessage
  | ToolResultMessage
  | ToolDeniedMessage
  | CancelMessage;

export interface ReadyMessage {
  type: 'ready';
  sessionId: string;
  actions: QuickAction[];
}

export interface AssistantDeltaMessage {
  type: 'assistant_delta';
  text: string;
}

export interface AssistantDoneMessage {
  type: 'assistant_done';
}

export interface ToolRequestMessage {
  type: 'tool_request';
  requestId: string;
  name: BrowserToolName;
  args: unknown;
}

export interface ToolProgressMessage {
  type: 'tool_progress';
  label: string;
}

export interface ErrorMessage {
  type: 'error';
  code: string;
  message: string;
}

export interface AskConfirmMessage {
  type: 'ask_confirm';
  requestId: string;
  title: string;
  summary: string;
}

export interface ChatHistoryMessage {
  type: 'chat_history';
  ticketNumber: string;
  lines: ChatHistoryLine[];
}

export interface ChatPresenceViewer {
  keyId: string;
  label: string;
}

export interface ChatPresenceMessage {
  type: 'chat_presence';
  ticketNumber: string;
  viewers: ChatPresenceViewer[];
}

export interface ModelCatalogMessage {
  type: 'model_catalog';
  catalog: ModelCatalogPayload;
}

export interface ModelSelectedMessage {
  type: 'model_selected';
  ticketNumber: string;
  slug: string;
}

export type ServerMessage =
  | ReadyMessage
  | AssistantDeltaMessage
  | AssistantDoneMessage
  | ToolRequestMessage
  | ToolProgressMessage
  | ErrorMessage
  | AskConfirmMessage
  | ChatHistoryMessage
  | ChatPresenceMessage
  | ModelCatalogMessage
  | ModelSelectedMessage;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseChatLines(raw: unknown): ChatHistoryLine[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const lines: ChatHistoryLine[] = [];
  for (const item of raw) {
    if (!isRecord(item)) {
      continue;
    }
    if (item.role !== 'user' && item.role !== 'assistant' && item.role !== 'system') {
      continue;
    }
    if (typeof item.text !== 'string') {
      continue;
    }
    const line: ChatHistoryLine = { role: item.role, text: item.text };
    if (typeof item.author === 'string') {
      const author = item.author.trim().slice(0, 80);
      if (author) {
        line.author = author;
      }
    }
    lines.push(line);
  }
  return lines;
}

export function parseClientMessage(raw: unknown): ClientMessage | null {
  if (!isRecord(raw) || typeof raw.type !== 'string') {
    return null;
  }

  switch (raw.type) {
    case 'auth':
      if (typeof raw.token !== 'string') {
        return null;
      }
      return { type: 'auth', token: raw.token };
    case 'user_message':
      if (typeof raw.text !== 'string') {
        return null;
      }
      return {
        type: 'user_message',
        text: raw.text,
        ...(typeof raw.actionId === 'string' ? { actionId: raw.actionId } : {}),
        ...(typeof raw.includeTabContext === 'boolean'
          ? { includeTabContext: raw.includeTabContext }
          : {}),
        ...(typeof raw.autoApply === 'boolean' ? { autoApply: raw.autoApply } : {}),
        ...(typeof raw.ticketNumber === 'string' && /^\d+$/.test(raw.ticketNumber)
          ? { ticketNumber: raw.ticketNumber }
          : {})
      };
    case 'set_ticket': {
      const ticketNumber =
        typeof raw.ticketNumber === 'string' && /^\d+$/.test(raw.ticketNumber)
          ? raw.ticketNumber
          : undefined;
      const transcript = parseChatLines(raw.transcript);
      return {
        type: 'set_ticket',
        ...(ticketNumber ? { ticketNumber } : {}),
        ...(transcript.length > 0 ? { transcript } : {})
      };
    }
    case 'set_model':
      if (typeof raw.slug !== 'string') {
        return null;
      }
      return { type: 'set_model', slug: raw.slug.trim().slice(0, 200) };
    case 'clear_chat':
      return { type: 'clear_chat' };
    case 'tool_result':
      if (typeof raw.requestId !== 'string' || typeof raw.ok !== 'boolean') {
        return null;
      }
      return {
        type: 'tool_result',
        requestId: raw.requestId,
        ok: raw.ok,
        payload: raw.payload
      };
    case 'tool_denied':
      if (typeof raw.requestId !== 'string' || typeof raw.reason !== 'string') {
        return null;
      }
      return {
        type: 'tool_denied',
        requestId: raw.requestId,
        reason: raw.reason
      };
    case 'cancel':
      return { type: 'cancel' };
    default:
      return null;
  }
}

export function parseServerMessage(raw: unknown): ServerMessage | null {
  if (!isRecord(raw) || typeof raw.type !== 'string') {
    return null;
  }

  switch (raw.type) {
    case 'ready':
      if (typeof raw.sessionId !== 'string' || !Array.isArray(raw.actions)) {
        return null;
      }
      return { type: 'ready', sessionId: raw.sessionId, actions: raw.actions as QuickAction[] };
    case 'assistant_delta':
      if (typeof raw.text !== 'string') {
        return null;
      }
      return { type: 'assistant_delta', text: raw.text };
    case 'assistant_done':
      return { type: 'assistant_done' };
    case 'tool_request':
      if (
        typeof raw.requestId !== 'string' ||
        (raw.name !== BROWSER_TOOL_GET_TAB_CONTEXT && raw.name !== BROWSER_TOOL_FILL_FORM_FIELDS)
      ) {
        return null;
      }
      return { type: 'tool_request', requestId: raw.requestId, name: raw.name, args: raw.args };
    case 'tool_progress':
      if (typeof raw.label !== 'string') {
        return null;
      }
      return { type: 'tool_progress', label: raw.label };
    case 'error':
      if (typeof raw.code !== 'string' || typeof raw.message !== 'string') {
        return null;
      }
      return { type: 'error', code: raw.code, message: raw.message };
    case 'ask_confirm':
      if (
        typeof raw.requestId !== 'string' ||
        typeof raw.title !== 'string' ||
        typeof raw.summary !== 'string'
      ) {
        return null;
      }
      return {
        type: 'ask_confirm',
        requestId: raw.requestId,
        title: raw.title,
        summary: raw.summary
      };
    case 'chat_history':
      if (typeof raw.ticketNumber !== 'string' || !/^\d+$/.test(raw.ticketNumber)) {
        return null;
      }
      return {
        type: 'chat_history',
        ticketNumber: raw.ticketNumber,
        lines: parseChatLines(raw.lines)
      };
    case 'chat_presence': {
      if (typeof raw.ticketNumber !== 'string' || !/^\d+$/.test(raw.ticketNumber) || !Array.isArray(raw.viewers)) {
        return null;
      }
      const viewers: ChatPresenceViewer[] = [];
      for (const item of raw.viewers) {
        if (!isRecord(item) || typeof item.keyId !== 'string' || typeof item.label !== 'string') {
          continue;
        }
        viewers.push({ keyId: item.keyId, label: item.label });
      }
      return { type: 'chat_presence', ticketNumber: raw.ticketNumber, viewers };
    }
    case 'model_catalog': {
      const catalog = parseModelCatalog(raw.catalog);
      if (!catalog) {
        return null;
      }
      return { type: 'model_catalog', catalog };
    }
    case 'model_selected':
      if (typeof raw.ticketNumber !== 'string' || typeof raw.slug !== 'string') {
        return null;
      }
      return {
        type: 'model_selected',
        ticketNumber: raw.ticketNumber,
        slug: raw.slug.trim().slice(0, 200)
      };
    default:
      return null;
  }
}

function parseModelCatalog(raw: unknown): ModelCatalogPayload | null {
  if (!isRecord(raw) || (raw.source !== 'cursor_cli' && raw.source !== 'llm') || !Array.isArray(raw.families)) {
    return null;
  }
  if (typeof raw.selectedSlug !== 'string' || typeof raw.allowOverride !== 'boolean') {
    return null;
  }
  const families: ModelFamilyOption[] = [];
  for (const item of raw.families) {
    if (!isRecord(item) || typeof item.id !== 'string' || typeof item.name !== 'string' || !Array.isArray(item.efforts)) {
      continue;
    }
    const efforts: ModelEffortOption[] = [];
    for (const effort of item.efforts) {
      if (
        !isRecord(effort) ||
        typeof effort.id !== 'string' ||
        typeof effort.slug !== 'string' ||
        typeof effort.label !== 'string'
      ) {
        continue;
      }
      efforts.push({
        id: effort.id,
        slug: effort.slug,
        label: effort.label
      });
    }
    if (efforts.length === 0) {
      continue;
    }
    families.push({ id: item.id, name: item.name, efforts });
  }
  return {
    source: raw.source,
    families,
    selectedSlug: raw.selectedSlug,
    allowOverride: raw.allowOverride,
    ...(typeof raw.error === 'string' && raw.error ? { error: raw.error } : {})
  };
}
