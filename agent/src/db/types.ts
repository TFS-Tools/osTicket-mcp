import type { AgentKey } from '../keys.js';
import type { QuickAction } from '../protocol.js';
import type { ResourceKind } from '../resources/kinds.js';

export type LlmProviderName = 'openai_compatible' | 'anthropic';
export type AgentRuntimeName = 'cursor_cli' | 'llm';
export type SecretKind = 'credential' | 'env';
export type RestartHint = 'listen' | 'mcp' | null;

export interface RoleRecord {
  id: number;
  slug: string;
  name: string;
  description: string;
  enabled: boolean;
  isDefault: boolean;
  createdAt: string;
  revision: number;
  systemPrompt: string;
  llmProvider: string;
  llmModel: string;
  includeMcpRules: boolean;
  resourceSlugs: string[];
  note: string;
  createdBy: string;
}

export interface RoleRevision {
  id: number;
  roleId: number;
  revision: number;
  systemPrompt: string;
  llmProvider: string;
  llmModel: string;
  includeMcpRules: boolean;
  resourceSlugs: string[];
  note: string;
  createdAt: string;
  createdBy: string;
}

export interface NamedDoc {
  id: number;
  slug: string;
  name: string;
  createdAt: string;
  revision: number;
  body: string;
  note: string;
  createdBy: string;
  kind: ResourceKind;
  configJson: string;
  lastCheckAt: string;
  lastCheckOk: boolean | null;
  lastCheckDetail: string;
}

export interface DocRevision {
  id: number;
  parentId: number;
  revision: number;
  body: string;
  note: string;
  createdAt: string;
  createdBy: string;
  kind?: ResourceKind;
  configJson?: string;
}

export interface ActionRecord {
  id: number;
  slug: string;
  roleId: number | null;
  sortOrder: number;
  enabled: boolean;
  createdAt: string;
  revision: number;
  label: string;
  prompt: string;
  includeTabContext: boolean;
  note: string;
  createdBy: string;
}

export interface ActionRevision {
  id: number;
  actionId: number;
  revision: number;
  label: string;
  prompt: string;
  includeTabContext: boolean;
  note: string;
  createdAt: string;
  createdBy: string;
}

export interface SecretMeta {
  key: string;
  label: string;
  kind: SecretKind;
  restart: RestartHint;
  revision: number;
  updatedAt: string;
  hasValue: boolean;
  masked: string;
}

export interface SecretRevision {
  id: number;
  secretKey: string;
  revision: number;
  value: string;
  note: string;
  createdAt: string;
  createdBy: string;
}

export interface SettingRecord {
  key: string;
  value: string;
  revision: number;
  updatedAt: string;
  note: string;
  createdBy: string;
}

export interface SettingRevision {
  id: number;
  settingKey: string;
  revision: number;
  value: string;
  note: string;
  createdAt: string;
  createdBy: string;
}

export interface ApiKeyRecord {
  id: number;
  slug: string;
  label: string;
  masked: string;
  enabled: boolean;
  allowAllRoles: boolean;
  roleIds: number[];
  roleSlugs: string[];
  roleNames: string[];
  createdAt: string;
  createdBy: string;
  note: string;
}

export interface OutboundLogRow {
  id: number;
  createdAt: string;
  dest: string;
  ticket: string;
  prompt: string;
  placeholdersJson: string;
  sessionId: string;
  roleSlug: string;
  keyId: string;
  promptTokens: number;
  completionTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  totalTokens: number;
}

export interface OutboundLogInput {
  dest: string;
  ticket: string;
  prompt: string;
  placeholders: Array<{ placeholder: string; kind: string }>;
  sessionId?: string;
  roleSlug?: string;
  keyId?: string;
}

export interface UsageKeyRow {
  keyId: string;
  label: string;
  calls: number;
  promptTokens: number;
  completionTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  totalTokens: number;
}

export interface UsageDayRow {
  day: string;
  keyId: string;
  calls: number;
  totalTokens: number;
}

export interface RuntimeConfig {
  runtime: AgentRuntimeName;
  llmProvider: LlmProviderName;
  llmBaseUrl: string;
  llmApiKey: string;
  llmModel: string;
  /** Family ids staff may pick. `null` means every catalog family. */
  llmAllowedFamilies: string[] | null;
  llmSystemPrompt: string;
  mcpServerPath: string;
  workspace: string;
  cursorBin: string;
  keys: AgentKey[];
  sessionsDir: string;
  placeholderFile: string;
  internalDomains: string;
  extraHosts: string[];
  roleSlug: string;
  actions: QuickAction[];
  osticketApiUrl: string;
  osticketApiKey: string;
  osticketApiKeys: string;
  osticketRejectUnauthorized: string;
  osticketNotePoster: string;
  osticketDefaultName: string;
  osticketDefaultEmail: string;
  osticketDefaultTopicId: string;
  cursorApiKey: string;
  mcpServers: McpServerLaunch[];
}

export interface McpServerLaunch {
  name: string;
  transport: 'stdio' | 'http';
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
}
