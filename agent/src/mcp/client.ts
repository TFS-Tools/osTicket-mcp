import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { existsSync } from 'node:fs';
import type { AgentStore } from '../db/index.js';
import { toLlmInputSchema } from '../llm/schema.js';
import { filterMcpTools, type McpToolDef } from '../tools/filter.js';

const MCP_CONNECT_TIMEOUT_MS = 20_000;
const MCP_CALL_TIMEOUT_MS = 120_000;

type LooseTool = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
};

type LooseListResult = {
  tools: LooseTool[];
  nextCursor?: string;
};

const LooseListToolsResult = {
  parse(data: unknown): LooseListResult {
    const rec = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
    const raw = Array.isArray(rec.tools) ? rec.tools : [];
    const tools: LooseTool[] = [];
    for (const item of raw) {
      if (!item || typeof item !== 'object') {
        continue;
      }
      const tool = item as Record<string, unknown>;
      if (typeof tool.name !== 'string' || !tool.name.trim()) {
        continue;
      }
      tools.push({
        name: tool.name.trim(),
        description: typeof tool.description === 'string' ? tool.description : '',
        inputSchema: normalizeInputSchema(tool.inputSchema)
      });
    }
    return {
      tools,
      nextCursor: typeof rec.nextCursor === 'string' && rec.nextCursor ? rec.nextCursor : undefined
    };
  },
  safeParse(data: unknown): { success: true; data: LooseListResult } | { success: false; error: unknown } {
    try {
      return { success: true, data: this.parse(data) };
    } catch (error) {
      return { success: false, error };
    }
  }
};

function normalizeInputSchema(raw: unknown): Record<string, unknown> {
  const rec = raw && typeof raw === 'object' && !Array.isArray(raw) ? { ...(raw as Record<string, unknown>) } : {};
  if (Array.isArray(rec.type) && rec.type.includes('object')) {
    rec.type = 'object';
  }
  if (rec.type !== 'object') {
    rec.type = 'object';
  }
  if (rec.properties === undefined || rec.properties === null || typeof rec.properties !== 'object') {
    rec.properties = {};
  }
  return rec;
}

async function withTimeout<T>(operation: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
  });
  try {
    return await Promise.race([operation, timeout]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

async function listAllTools(client: Client): Promise<LooseTool[]> {
  const tools: LooseTool[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 20; page += 1) {
    let batch: LooseListResult;
    try {
      const listed = await client.listTools(cursor ? { cursor } : {});
      batch = LooseListToolsResult.parse(listed);
    } catch (error) {
      console.warn(
        'MCP listTools schema rejected a page; using loose tools/list:',
        error instanceof Error ? error.message : error
      );
      const raw = await client.request(
        { method: 'tools/list', params: cursor ? { cursor } : {} },
        LooseListToolsResult as never
      );
      batch = LooseListToolsResult.parse(raw);
    }
    tools.push(...batch.tools);
    if (!batch.nextCursor || batch.tools.length === 0) {
      break;
    }
    cursor = batch.nextCursor;
  }
  const seen = new Set<string>();
  return tools.filter((tool) => {
    if (seen.has(tool.name)) {
      return false;
    }
    seen.add(tool.name);
    return true;
  });
}

export class McpBridge {
  private client: Client | null = null;
  private tools: McpToolDef[] = [];

  constructor(private readonly store: AgentStore) {}

  get availableTools(): McpToolDef[] {
    return this.tools;
  }

  async start(): Promise<void> {
    const runtime = this.store.getRuntime();
    const stdio = runtime.mcpServers.find((server) => server.transport === 'stdio' && server.command);
    if (!stdio?.command) {
      console.warn('No stdio MCP resource configured; continuing without ticket tools');
      return;
    }
    const entry = stdio.args?.[0] ?? '';
    if (entry && (entry.includes('/') || entry.includes('\\')) && !existsSync(entry)) {
      console.warn(`MCP server not found at ${entry}; continuing without ticket tools`);
      return;
    }

    const transport = new StdioClientTransport({
      command: stdio.command,
      args: stdio.args ?? [],
      env: this.store.mcpChildEnv(),
      stderr: 'inherit'
    });

    const client = new Client({ name: 'osticket-assistant-agent', version: '1.1.0' });
    try {
      await withTimeout(client.connect(transport), MCP_CONNECT_TIMEOUT_MS, 'MCP connect');
      const listed = await withTimeout(listAllTools(client), MCP_CONNECT_TIMEOUT_MS, 'MCP listTools');
      this.client = client;
      this.tools = filterMcpTools(
        listed.map((tool) => ({
          name: tool.name,
          description: tool.description,
          inputSchema: toLlmInputSchema(tool.inputSchema)
        }))
      );
      console.info(`MCP connected (${this.tools.length} tools after delete filter)`);
    } catch (error) {
      console.warn(
        'MCP connect failed; continuing without ticket tools:',
        error instanceof Error ? error.message : error
      );
      this.client = null;
      this.tools = [];
      try {
        await client.close();
      } catch {
        /* ignore */
      }
    }
  }

  async restart(): Promise<void> {
    await this.close();
    this.tools = [];
    await this.start();
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<string> {
    if (!this.client) {
      return JSON.stringify({ error: 'MCP is not connected' });
    }
    if (this.tools.every((t) => t.name !== name)) {
      return JSON.stringify({ error: 'Tool is not available' });
    }
    try {
      const result = await withTimeout(
        this.client.callTool({ name, arguments: args }),
        MCP_CALL_TIMEOUT_MS,
        `MCP ${name}`
      );
      const content = result.content;
      if (!Array.isArray(content)) {
        return JSON.stringify(result);
      }
      return content
        .map((part) => {
          if (part && typeof part === 'object' && 'type' in part && part.type === 'text' && 'text' in part) {
            return String(part.text);
          }
          return JSON.stringify(part);
        })
        .join('\n');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'tool_failed';
      return JSON.stringify({ error: message });
    }
  }

  async close(): Promise<void> {
    if (this.client) {
      await this.client.close();
      this.client = null;
    }
  }
}
