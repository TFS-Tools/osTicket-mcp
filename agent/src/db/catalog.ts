import type { RestartHint, SecretKind } from './types.js';

export const FALLBACK_SYSTEM_PROMPT = `Du bist ein deutschsprachiger Helpdesk-Assistent für osTicket. Antworte auf Deutsch in der Sie-Form, als HTML ohne Markdown. Standard: nur Problem und Lösungsvorschlag — Status, Ersteller und andere Ticketköpfe nicht wiederholen. Interne Notizen mit noteTitle und notePoster „KI-Agent“. Keine Tickets löschen. Keine API-Keys ausgeben.`;

export interface SecretDef {
  key: string;
  label: string;
  kind: SecretKind;
  defaultValue: string;
  restart: RestartHint;
  /** Empty form values are stored (optional fields). Otherwise empty means keep current. */
  allowBlank?: boolean;
  /** Managed on a dedicated admin page. */
  hideFromAdmin?: boolean;
}

export const SECRET_DEFS: SecretDef[] = [
  { key: 'ADMIN_USER', label: 'Admin-Benutzer', kind: 'env', defaultValue: 'admin', restart: null },
  { key: 'ADMIN_PASSWORD', label: 'Admin-Passwort', kind: 'credential', defaultValue: '', restart: null },
  {
    key: 'AGENT_TOKEN',
    label: 'Agent-Token (Fallback)',
    kind: 'credential',
    defaultValue: '',
    restart: null,
    hideFromAdmin: true
  },
  {
    key: 'AGENT_KEYS',
    label: 'Agent-Schlüssel (JSON)',
    kind: 'credential',
    defaultValue: '',
    restart: null,
    hideFromAdmin: true
  },
  { key: 'LLM_API_KEY', label: 'LLM-API-Schlüssel', kind: 'credential', defaultValue: '', restart: null },
  {
    key: 'OSTICKET_API_KEY',
    label: 'osTicket-API-Schlüssel',
    kind: 'credential',
    defaultValue: '',
    restart: 'mcp'
  },
  { key: 'OSTICKET_API_URL', label: 'osTicket-URL', kind: 'env', defaultValue: '', restart: 'mcp' },
  {
    key: 'OSTICKET_API_KEYS',
    label: 'osTicket-API-Schlüssel (Liste)',
    kind: 'credential',
    defaultValue: '',
    restart: 'mcp'
  },
  {
    key: 'OSTICKET_DEFAULT_NAME',
    label: 'osTicket-Standardname',
    kind: 'env',
    defaultValue: '',
    restart: 'mcp',
    allowBlank: true
  },
  {
    key: 'OSTICKET_DEFAULT_EMAIL',
    label: 'osTicket-Standard-E-Mail',
    kind: 'env',
    defaultValue: '',
    restart: 'mcp',
    allowBlank: true
  },
  {
    key: 'OSTICKET_DEFAULT_TOPIC_ID',
    label: 'osTicket-Standard-Topic-ID',
    kind: 'env',
    defaultValue: '',
    restart: 'mcp',
    allowBlank: true
  },
  {
    key: 'CURSOR_API_KEY',
    label: 'Cursor-API-Schlüssel',
    kind: 'credential',
    defaultValue: '',
    restart: null
  },
  {
    key: 'OSTICKET_API_REJECT_UNAUTHORIZED',
    label: 'osTicket TLS prüfen',
    kind: 'env',
    defaultValue: 'true',
    restart: 'mcp'
  },
  {
    key: 'OSTICKET_NOTE_POSTER',
    label: 'Notiz-Absender',
    kind: 'env',
    defaultValue: 'KI-Agent',
    restart: 'mcp'
  },
  {
    key: 'LLM_BASE_URL',
    label: 'LLM-Basis-URL',
    kind: 'env',
    defaultValue: 'https://api.openai.com/v1',
    restart: null
  },
  {
    key: 'AGENT_INTERNAL_DOMAINS',
    label: 'Interne DNS-Suffixe und Hostnamen (zusätzlich zu osTicket-URL und Inventar)',
    kind: 'env',
    defaultValue: '',
    restart: null,
    allowBlank: true
  },
  { key: 'AGENT_RUNTIME', label: 'Runtime (llm oder cursor_cli)', kind: 'env', defaultValue: 'cursor_cli', restart: 'listen' },
  { key: 'AGENT_WORKSPACE', label: 'Cursor-Workspace', kind: 'env', defaultValue: '/srv/agent/workspace', restart: 'listen' },
  { key: 'CURSOR_BIN', label: 'Cursor-Binary', kind: 'env', defaultValue: 'agent', restart: 'listen' },
  { key: 'MCP_SERVER_PATH', label: 'MCP-Server-Pfad', kind: 'env', defaultValue: '', restart: 'mcp' },
  { key: 'AGENT_HOST', label: 'Listen-Adresse', kind: 'env', defaultValue: '0.0.0.0', restart: 'listen' },
  { key: 'AGENT_PORT', label: 'Listen-Port', kind: 'env', defaultValue: '8788', restart: 'listen' },
  {
    key: 'AGENT_TLS_CERT',
    label: 'TLS-Zertifikat (Pfad)',
    kind: 'env',
    defaultValue: '',
    restart: 'listen',
    allowBlank: true
  },
  {
    key: 'AGENT_TLS_KEY',
    label: 'TLS-Schlüssel (Pfad)',
    kind: 'env',
    defaultValue: '',
    restart: 'listen',
    allowBlank: true
  },
  {
    key: 'AGENT_SESSIONS_DIR',
    label: 'Session-Verzeichnis',
    kind: 'env',
    defaultValue: '/var/lib/agent-gateway/sessions',
    restart: 'listen'
  },
  { key: 'AGENT_PLACEHOLDER_FILE', label: 'Platzhalter-Datei', kind: 'env', defaultValue: '', restart: null },
  {
    key: 'LLM_SYSTEM_PROMPT',
    label: 'Systemprompt-Override (Notfall)',
    kind: 'env',
    defaultValue: '',
    restart: null,
    allowBlank: true
  }
];

export const SECRET_DEF_BY_KEY = new Map(SECRET_DEFS.map((def) => [def.key, def]));

export const MCP_SECRET_KEYS = SECRET_DEFS.filter((def) => def.restart === 'mcp').map((def) => def.key);
export const LISTEN_SECRET_KEYS = SECRET_DEFS.filter((def) => def.restart === 'listen').map((def) => def.key);

export const SETTING_DEFS = [
  { key: 'llm_provider', label: 'LLM-Provider', defaultValue: 'openai_compatible' },
  { key: 'llm_model', label: 'LLM-Modell', defaultValue: 'auto' },
  { key: 'llm_allowed_models', label: 'Modelle für Supporter', defaultValue: '' }
] as const;

export function maskSecret(value: string, kind: SecretKind): string {
  if (!value) {
    return '—';
  }
  if (kind !== 'credential') {
    return value.length > 120 ? `${value.slice(0, 117)}…` : value;
  }
  if (value.length <= 4) {
    return '••••';
  }
  return `••••${value.slice(-4)}`;
}
