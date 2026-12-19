export const RESOURCE_KINDS = [
  'prompt',
  'inventory',
  'mcp_stdio',
  'mcp_http',
  'http_check',
  'webhook'
] as const;

export type ResourceKind = (typeof RESOURCE_KINDS)[number];

export const DEFAULT_MCP_ENV_SECRETS = [
  'OSTICKET_API_URL',
  'OSTICKET_API_KEY',
  'OSTICKET_API_KEYS',
  'OSTICKET_API_REJECT_UNAUTHORIZED',
  'OSTICKET_DEFAULT_NAME',
  'OSTICKET_DEFAULT_EMAIL',
  'OSTICKET_DEFAULT_TOPIC_ID',
  'OSTICKET_NOTE_POSTER',
  'AGENT_PLACEHOLDER_FILE'
] as const;

export type McpStdioConfig = {
  command: string;
  args: string[];
  envFromSecrets: string[];
};

export type McpHttpConfig = {
  url: string;
  headersFromSecrets: Array<{ header: string; secret: string; prefix?: string }>;
};

export type HttpCheckConfig = {
  url: string;
  method: string;
};

export type ResourceConfig = McpStdioConfig | McpHttpConfig | HttpCheckConfig | Record<string, never>;

export function isResourceKind(value: string): value is ResourceKind {
  return (RESOURCE_KINDS as readonly string[]).includes(value);
}

export function parseResourceKind(raw: string | undefined | null): ResourceKind {
  const value = (raw ?? '').trim();
  return isResourceKind(value) ? value : 'prompt';
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function stringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).map((item) => item.trim());
  }
  if (typeof value === 'string') {
    return value
      .split(/[\n,]+/u)
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
}

export function defaultMcpStdioConfig(): McpStdioConfig {
  return {
    command: '',
    args: [],
    envFromSecrets: [...DEFAULT_MCP_ENV_SECRETS]
  };
}

export function parseMcpStdioConfig(raw: string | unknown): McpStdioConfig {
  const rec = typeof raw === 'string' ? asRecord(safeJson(raw)) : asRecord(raw);
  const args = stringList(rec?.args);
  const envFromSecrets = stringList(rec?.envFromSecrets);
  return {
    command: typeof rec?.command === 'string' ? rec.command.trim() : '',
    args,
    envFromSecrets: envFromSecrets.length ? envFromSecrets : [...DEFAULT_MCP_ENV_SECRETS]
  };
}

export function parseMcpHttpConfig(raw: string | unknown): McpHttpConfig {
  const rec = typeof raw === 'string' ? asRecord(safeJson(raw)) : asRecord(raw);
  const headers: Array<{ header: string; secret: string; prefix?: string }> = [];
  const list = rec?.headersFromSecrets;
  if (Array.isArray(list)) {
    for (const item of list) {
      if (typeof item === 'string' && item.trim()) {
        headers.push({ header: 'Authorization', secret: item.trim() });
        continue;
      }
      const row = asRecord(item);
      if (row && typeof row.header === 'string' && typeof row.secret === 'string') {
        headers.push({
          header: row.header.trim(),
          secret: row.secret.trim(),
          ...(typeof row.prefix === 'string' && row.prefix ? { prefix: row.prefix } : {})
        });
      }
    }
  }
  return {
    url: typeof rec?.url === 'string' ? rec.url.trim() : '',
    headersFromSecrets: headers
  };
}

export function parseHttpCheckConfig(raw: string | unknown): HttpCheckConfig {
  const rec = typeof raw === 'string' ? asRecord(safeJson(raw)) : asRecord(raw);
  const method = typeof rec?.method === 'string' && rec.method.trim() ? rec.method.trim().toUpperCase() : 'GET';
  return {
    url: typeof rec?.url === 'string' ? rec.url.trim() : '',
    method
  };
}

export function configFromForm(kind: ResourceKind, form: { get(name: string): string | null | undefined }): string {
  if (kind === 'mcp_stdio') {
    return JSON.stringify({
      command: (form.get('mcp_command') ?? '').trim(),
      args: stringList(form.get('mcp_args') ?? ''),
      envFromSecrets: stringList(form.get('mcp_env_secrets') ?? '')
    } satisfies McpStdioConfig);
  }
  if (kind === 'mcp_http') {
    return JSON.stringify({
      url: (form.get('http_url') ?? '').trim(),
      headersFromSecrets: stringList(form.get('http_header_secrets') ?? '').map((secret) => ({
        header: 'Authorization',
        secret,
        prefix: 'Bearer '
      }))
    } satisfies McpHttpConfig);
  }
  if (kind === 'http_check' || kind === 'webhook') {
    return JSON.stringify({
      url: (form.get('http_url') ?? '').trim(),
      method: (form.get('http_method') ?? (kind === 'webhook' ? 'POST' : 'GET')).trim() || (kind === 'webhook' ? 'POST' : 'GET')
    } satisfies HttpCheckConfig);
  }
  return '{}';
}

export function resolveStdio(
  command: string,
  args: string[],
  mcpServerPath: string
): { command: string; args: string[] } {
  const bin = command.trim() === '' || command.trim() === 'node' ? process.execPath : command.trim();
  const resolvedArgs = args.length > 0 ? args : mcpServerPath ? [mcpServerPath] : [];
  return { command: bin, args: resolvedArgs };
}

export function appendsToPrompt(kind: ResourceKind): boolean {
  return kind === 'prompt' || kind === 'inventory' || kind === 'mcp_stdio' || kind === 'mcp_http';
}

export function isInventoryKind(kind: ResourceKind): boolean {
  return kind === 'inventory';
}

function safeJson(raw: string): unknown {
  const text = raw.trim();
  if (!text) {
    return {};
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return {};
  }
}
