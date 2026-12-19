import { join } from 'node:path';
import { DEFAULT_ACTIONS } from '../actions.js';
import { keysToJson, loadKeysFile, mergeKeys } from '../keys.js';
import { FALLBACK_SYSTEM_PROMPT, SECRET_DEF_BY_KEY, SECRET_DEFS, SETTING_DEFS } from './catalog.js';
import { FACTORY_PROMPTS } from './factoryPrompts.js';
import { resolveMcpServerPath } from './paths.js';
import { defaultMcpStdioConfig } from '../resources/kinds.js';
import type { AgentStore } from './store.js';

function env(name: string, fallback = ''): string {
  return (process.env[name] ?? fallback).trim();
}

function factoryPrompt(slug: string): string {
  const body = FACTORY_PROMPTS[slug] ?? '';
  if (slug === 'ticket-staff') {
    return body || FALLBACK_SYSTEM_PROMPT;
  }
  return body;
}

function seedKeysJson(): string {
  const keysFile = env('AGENT_KEYS_FILE', '/etc/agent-gateway/keys.json');
  const keys = mergeKeys(loadKeysFile(keysFile), env('AGENT_TOKEN'));
  return keys.length ? keysToJson(keys) : '';
}

function catalogLookup(key: string): string {
  if (key === 'AGENT_KEYS') {
    return seedKeysJson();
  }
  if (key === 'MCP_SERVER_PATH') {
    return env('MCP_SERVER_PATH') || resolveMcpServerPath();
  }
  if (key === 'AGENT_PLACEHOLDER_FILE') {
    const sessionsDir = env('AGENT_SESSIONS_DIR', '/var/lib/agent-gateway/sessions') || '/var/lib/agent-gateway/sessions';
    return env('AGENT_PLACEHOLDER_FILE') || defaultPlaceholder(sessionsDir);
  }
  const def = SECRET_DEF_BY_KEY.get(key);
  return env(key, def?.defaultValue ?? '') || (def?.defaultValue ?? '');
}

export function ensureCatalogSecrets(store: AgentStore): void {
  store.ensureCatalogSecrets(catalogLookup);
}

function defaultPlaceholder(sessionsDir: string): string {
  return join(sessionsDir, 'placeholders.json');
}

export function seedIfEmpty(store: AgentStore): void {
  if (!store.isSeeded()) {
    store.pauseBackups();
    try {
      seedFresh(store);
    } finally {
      store.resumeBackups();
    }
  }
  ensureCatalogSecrets(store);
  store.migrateApiKeysFromSecrets();
}

function seedFresh(store: AgentStore): void {
  for (const [index, def] of SECRET_DEFS.entries()) {
    store.seedSecret(def.key, def.label, def.kind, index, catalogLookup(def.key));
  }

  for (const def of SETTING_DEFS) {
    let fromEnv = '';
    if (def.key === 'llm_provider') {
      fromEnv = env('LLM_PROVIDER');
    } else if (def.key === 'llm_model') {
      fromEnv = env('LLM_MODEL');
    }
    store.seedSetting(def.key, fromEnv || def.defaultValue, 'seed');
  }

  store.createResource('osticket-mcp', 'osTicket-MCP-Regeln', factoryPrompt('osticket-mcp'), 'seed', 'seed', {
    kind: 'mcp_stdio',
    configJson: JSON.stringify(defaultMcpStdioConfig())
  });
  store.createResource(
    'infrastructure',
    'Infrastruktur',
    factoryPrompt('infrastructure'),
    'seed',
    'seed'
  );

  store.createRole({
    slug: 'ticket-staff',
    name: 'Ticket-Staff',
    description: 'Mitarbeiter-Sidebar im Firefox-Add-on',
    systemPrompt: factoryPrompt('ticket-staff'),
    includeMcpRules: true,
    resourceSlugs: ['osticket-mcp', 'infrastructure'],
    isDefault: true,
    createdBy: 'seed',
    note: 'seed'
  });

  const userDirect = factoryPrompt('user-direct');
  if (userDirect) {
    store.createRole({
      slug: 'user-direct',
      name: 'Nutzer direkt',
      description: 'Öffentliche Antworten an Endnutzer (noch nicht angebunden)',
      systemPrompt: userDirect,
      includeMcpRules: true,
      resourceSlugs: ['osticket-mcp'],
      createdBy: 'seed',
      note: 'seed'
    });
  }

  for (const [index, action] of DEFAULT_ACTIONS.entries()) {
    store.createAction({
      slug: action.id,
      label: action.label,
      prompt: action.prompt,
      includeTabContext: action.includeTabContext,
      sortOrder: index,
      createdBy: 'seed',
      note: 'seed'
    });
  }
}

export function resetFactoryRole(store: AgentStore, slug: string, createdBy: string): boolean {
  const prompt = factoryPrompt(slug);
  if (!prompt) {
    return false;
  }
  const role = store.listRoles().find((item) => item.slug === slug);
  if (!role) {
    return false;
  }
  store.updateRole(role.id, {
    name: role.name,
    description: role.description,
    enabled: role.enabled,
    isDefault: role.isDefault,
    systemPrompt: prompt,
    includeMcpRules: role.includeMcpRules,
    resourceSlugs: role.resourceSlugs,
    llmProvider: role.llmProvider,
    llmModel: role.llmModel,
    note: 'Werkseinstellung',
    createdBy
  });
  return true;
}

export function resetFactoryResource(store: AgentStore, slug: string, createdBy: string): boolean {
  const body = factoryPrompt(slug);
  if (!body) {
    return false;
  }
  const doc = store.listResources().find((item) => item.slug === slug);
  if (!doc) {
    return false;
  }
  store.updateResource(doc.id, doc.name, body, 'Werkseinstellung', createdBy, {
    kind: doc.kind,
    configJson: doc.configJson
  });
  return true;
}

export function resetFactoryActions(store: AgentStore, createdBy: string): void {
  for (const [index, action] of DEFAULT_ACTIONS.entries()) {
    const existing = store.getActionBySlug(action.id);
    if (existing) {
      store.updateAction(existing.id, {
        label: action.label,
        prompt: action.prompt,
        includeTabContext: action.includeTabContext,
        sortOrder: index,
        enabled: true,
        note: 'Werkseinstellung',
        createdBy
      });
    } else {
      store.createAction({
        slug: action.id,
        label: action.label,
        prompt: action.prompt,
        includeTabContext: action.includeTabContext,
        sortOrder: index,
        createdBy,
        note: 'Werkseinstellung'
      });
    }
  }
}
