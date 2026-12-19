import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { AgentStore, openDatabase, seedIfEmpty } from './db/index.js';

const agentDir = join(dirname(fileURLToPath(import.meta.url)), '..');

function loadEnv(): void {
  const localEnv = join(agentDir, '.env');
  if (existsSync(localEnv)) {
    dotenv.config({ path: localEnv, quiet: true });
  }

  const mcpEnv = join(homedir(), '.claude', 'mcp-servers', 'osticket', '.env');
  if (existsSync(mcpEnv)) {
    dotenv.config({ path: mcpEnv, override: false, quiet: true });
  }

  const agentGateway = '/etc/agent-gateway/agent.env';
  if (existsSync(agentGateway)) {
    dotenv.config({ path: agentGateway, override: false, quiet: true });
  }

  const cursorEnv = '/etc/agent-gateway/cursor.env';
  if (existsSync(cursorEnv)) {
    dotenv.config({ path: cursorEnv, override: false, quiet: true });
  }
}

loadEnv();

export interface AgentConfig {
  dbPath: string;
  host: string;
  port: number;
  tlsCert: string;
  tlsKey: string;
  sessionsDir: string;
  store: AgentStore;
}

function env(name: string, fallback = ''): string {
  return (process.env[name] ?? fallback).trim();
}

export function defaultDbPath(): string {
  return env('AGENT_DB_PATH') || join(agentDir, 'data', 'agent.sqlite');
}

export function loadConfig(): AgentConfig {
  const dbPath = defaultDbPath();
  const store = new AgentStore(openDatabase(dbPath), dbPath);
  seedIfEmpty(store);

  const keys = store.getAgentKeys();
  if (keys.length === 0) {
    throw new Error('AGENT_TOKEN or AGENT_KEYS with at least one secret is required (Admin → Secrets or first-run seed)');
  }

  const listen = store.listenConfig();
  const runtime = store.getRuntime();
  if (runtime.placeholderFile) {
    process.env.AGENT_PLACEHOLDER_FILE = runtime.placeholderFile;
  }

  return {
    dbPath,
    host: listen.host,
    port: listen.port,
    tlsCert: listen.tlsCert,
    tlsKey: listen.tlsKey,
    sessionsDir: listen.sessionsDir,
    store
  };
}

export { tokensEqual } from './keys.js';

export function extractBearer(header: string | undefined): string | null {
  if (!header) {
    return null;
  }
  const match = /^Bearer\s+(\S+)/i.exec(header.trim());
  return match ? match[1] : null;
}
