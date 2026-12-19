import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AgentStore, openDatabase, seedIfEmpty } from '../src/db/index.js';

const agentDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const fixturesDir = join(agentDir, 'fixtures');
const dummyPath = join(fixturesDir, 'dummy.sqlite');

const dummyEnv: Record<string, string> = {
  AGENT_KEYS_FILE: '',
  ADMIN_USER: 'admin',
  ADMIN_PASSWORD: 'dummy-admin-password',
  AGENT_TOKEN: 'dummy-extension-token',
  AGENT_HOST: '127.0.0.1',
  AGENT_PORT: '8788',
  AGENT_RUNTIME: 'llm',
  AGENT_WORKSPACE: '/tmp/agent-workspace',
  AGENT_SESSIONS_DIR: '/var/lib/agent-gateway/sessions',
  AGENT_PLACEHOLDER_FILE: '/var/lib/agent-gateway/sessions/placeholders.json',
  LLM_PROVIDER: 'openai_compatible',
  LLM_BASE_URL: 'https://api.openai.com/v1',
  LLM_API_KEY: 'dummy-llm-api-key',
  LLM_MODEL: 'gpt-4o-mini',
  OSTICKET_API_URL: 'https://helpdesk.example.com',
  OSTICKET_API_KEY: 'dummy-osticket-api-key',
  OSTICKET_API_KEYS: '',
  OSTICKET_DEFAULT_NAME: 'Example User',
  OSTICKET_DEFAULT_EMAIL: 'helpdesk@example.com',
  OSTICKET_DEFAULT_TOPIC_ID: '1',
  OSTICKET_API_REJECT_UNAUTHORIZED: 'true',
  OSTICKET_NOTE_POSTER: 'KI-Agent',
  CURSOR_API_KEY: 'dummy-cursor-api-key',
  MCP_SERVER_PATH: '/opt/osticket-mcp/dist/index.js',
  AGENT_INTERNAL_DOMAINS: 'corp.example'
};

for (const [key, value] of Object.entries(dummyEnv)) {
  process.env[key] = value;
}

mkdirSync(fixturesDir, { recursive: true });
for (const path of [dummyPath, `${dummyPath}-wal`, `${dummyPath}-shm`, `${dummyPath}.prev`, `${dummyPath}.older`]) {
  if (existsSync(path)) {
    rmSync(path, { force: true });
  }
}

const store = new AgentStore(openDatabase(dummyPath), dummyPath);
store.pauseBackups();
try {
  seedIfEmpty(store);
  store.pauseBackups();
  const staff = store.listRoles().find((role) => role.slug === 'ticket-staff');
  store.createApiKey({
    slug: 'firefox-staff',
    label: 'Firefox Sidebar (dummy)',
    secret: 'dummy-firefox-staff-token',
    allowAllRoles: false,
    roleIds: staff ? [staff.id] : [],
    createdBy: 'dummy',
    note: 'fixture'
  });
} finally {
  store.close();
}

for (const path of [`${dummyPath}-wal`, `${dummyPath}-shm`, `${dummyPath}.prev`, `${dummyPath}.older`]) {
  if (existsSync(path)) {
    rmSync(path, { force: true });
  }
}

console.log(`wrote ${dummyPath}`);
