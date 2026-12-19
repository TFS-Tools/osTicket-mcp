import type { AskConfirmMessage, ChatHistoryLine, ModelCatalogPayload, QuickAction, ServerMessage } from './protocol.ts';

export type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'error';

export type ChatLine = ChatHistoryLine;

export type TicketBadge = {
  number: string;
  subject: string;
  status: string;
  tabId: number | null;
};

export type TicketAttachment = {
  file_id: number;
  filename: string;
  size: number;
  mime_type: string;
};

export type SidebarToBackground =
  | { type: 'user_message'; text: string; actionId?: string; includeTabContext?: boolean }
  | { type: 'confirm'; requestId: string; ok: boolean; reason?: string }
  | { type: 'cancel' }
  | { type: 'clear_chat' }
  | { type: 'focus_ticket' }
  | { type: 'apply_form'; target: 'reply' | 'note'; html: string }
  | { type: 'download_attachment'; fileId: number; filename: string }
  | { type: 'set_model'; slug: string }
  | { type: 'reload_sidebar' };

export type BackgroundToSidebar =
  | {
      type: 'state';
      connection: ConnectionState;
      error: string;
      errorKey?: string;
      errorVars?: Record<string, string>;
      actions: QuickAction[];
      autoApply: boolean;
      transcript: ChatLine[];
      streaming: boolean;
      busyStep: string;
      busyStartedAt: number;
      pendingConfirm: AskConfirmMessage | null;
      chatKey: string;
      ticket: TicketBadge | null;
      attachments: TicketAttachment[];
      viewers: Array<{ keyId: string; label: string }>;
      models: ModelCatalogPayload | null;
    }
  | {
      type: 'transcript';
      lines: ChatLine[];
      streaming: boolean;
      busyStartedAt: number;
      pendingConfirm: AskConfirmMessage | null;
    }
  | { type: 'chat_cleared' }
  | { type: 'server'; payload: ServerMessage };
