import { chmodSync, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';
import type { QuickAction } from '../protocol.js';
import { extractHostsFromText, hostFromUrl, mergeDomainConfig, parentDomains } from '../hosts.js';
import { generateApiSecret, keyMayUseRole, maskApiSecret, mergeKeys, parseKeysJson, type AgentKey } from '../keys.js';
import {
  appendsToPrompt,
  DEFAULT_MCP_ENV_SECRETS,
  defaultMcpStdioConfig,
  isInventoryKind,
  parseMcpHttpConfig,
  parseMcpStdioConfig,
  parseResourceKind,
  resolveStdio,
  type ResourceKind
} from '../resources/kinds.js';
import { billedTokens, type TokenUsage } from '../tokenUsage.js';
import { parseAllowedFamilyIds } from '../modelCatalog.js';
import { LISTEN_SECRET_KEYS, MCP_SECRET_KEYS, SECRET_DEF_BY_KEY, SECRET_DEFS, SETTING_DEFS, maskSecret } from './catalog.js';
import { resolveMcpServerPath } from './paths.js';
import { SCHEMA_V1, SCHEMA_V2, SCHEMA_V3 } from './schema.js';
import type {
  ActionRecord,
  ActionRevision,
  AgentRuntimeName,
  ApiKeyRecord,
  DocRevision,
  LlmProviderName,
  McpServerLaunch,
  NamedDoc,
  OutboundLogInput,
  OutboundLogRow,
  RoleRecord,
  RoleRevision,
  RuntimeConfig,
  SecretMeta,
  SecretRevision,
  SettingRecord,
  SettingRevision,
  UsageDayRow,
  UsageKeyRow
} from './types.js';

type SqliteDb = InstanceType<typeof Database>;

function mapOutboundLog(row: {
  id: number;
  created_at: string;
  dest: string;
  ticket: string;
  prompt: string;
  placeholders_json: string;
  session_id: string;
  role_slug: string;
  key_id: string;
  prompt_tokens?: number;
  completion_tokens?: number;
  cache_read_tokens?: number;
  cache_write_tokens?: number;
  total_tokens?: number;
}): OutboundLogRow {
  return {
    id: row.id,
    createdAt: row.created_at,
    dest: row.dest,
    ticket: row.ticket,
    prompt: row.prompt,
    placeholdersJson: row.placeholders_json,
    sessionId: row.session_id,
    roleSlug: row.role_slug,
    keyId: row.key_id,
    promptTokens: row.prompt_tokens ?? 0,
    completionTokens: row.completion_tokens ?? 0,
    cacheReadTokens: row.cache_read_tokens ?? 0,
    cacheWriteTokens: row.cache_write_tokens ?? 0,
    totalTokens: row.total_tokens ?? 0
  };
}

function nowIso(): string {
  return new Date().toISOString();
}

function asBool(value: number | boolean): boolean {
  return Boolean(value);
}

function parseSlugList(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return cleanSlugList(parsed.filter((item): item is string => typeof item === 'string'));
  } catch {
    return [];
  }
}

function cleanSlugList(slugs: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of slugs) {
    const slug = raw.trim();
    if (!slug || seen.has(slug)) {
      continue;
    }
    seen.add(slug);
    out.push(slug);
  }
  return out;
}

function parsePort(raw: string, fallback: number): number {
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function parseProvider(raw: string): LlmProviderName {
  return raw === 'anthropic' ? 'anthropic' : 'openai_compatible';
}

function parseRuntime(raw: string): AgentRuntimeName {
  return raw === 'llm' ? 'llm' : 'cursor_cli';
}

interface CountRow {
  n: number;
}

interface NextRevRow {
  n: number;
}

interface RoleJoinRow {
  id: number;
  slug: string;
  name: string;
  description: string;
  enabled: number;
  is_default: number;
  created_at: string;
  revision: number;
  system_prompt: string;
  llm_provider: string;
  llm_model: string;
  include_mcp_rules: number;
  resource_slugs: string;
  note: string;
  created_by: string;
}

interface DocJoinRow {
  id: number;
  slug: string;
  name: string;
  created_at: string;
  revision: number;
  body: string;
  note: string;
  created_by: string;
}

interface ResourceJoinRow extends DocJoinRow {
  kind: string;
  config_json: string;
  last_check_at: string;
  last_check_ok: number | null;
  last_check_detail: string;
}

interface ActionJoinRow {
  id: number;
  slug: string;
  role_id: number | null;
  sort_order: number;
  enabled: number;
  created_at: string;
  revision: number;
  label: string;
  prompt: string;
  include_tab_context: number;
  note: string;
  created_by: string;
}

interface ApiKeyRow {
  id: number;
  slug: string;
  label: string;
  secret: string;
  enabled: number;
  allow_all_roles: number;
  created_at: string;
  created_by: string;
  note: string;
}

function mapRole(row: RoleJoinRow): RoleRecord {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    enabled: asBool(row.enabled),
    isDefault: asBool(row.is_default),
    createdAt: row.created_at,
    revision: row.revision,
    systemPrompt: row.system_prompt,
    llmProvider: row.llm_provider,
    llmModel: row.llm_model,
    includeMcpRules: asBool(row.include_mcp_rules),
    resourceSlugs: parseSlugList(row.resource_slugs),
    note: row.note,
    createdBy: row.created_by
  };
}

function mapResource(row: ResourceJoinRow): NamedDoc {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    createdAt: row.created_at,
    revision: row.revision,
    body: row.body,
    note: row.note,
    createdBy: row.created_by,
    kind: parseResourceKind(row.kind),
    configJson: row.config_json || '{}',
    lastCheckAt: row.last_check_at || '',
    lastCheckOk: row.last_check_ok === null || row.last_check_ok === undefined ? null : Boolean(row.last_check_ok),
    lastCheckDetail: row.last_check_detail || ''
  };
}

function mapAction(row: ActionJoinRow): ActionRecord {
  return {
    id: row.id,
    slug: row.slug,
    roleId: row.role_id,
    sortOrder: row.sort_order,
    enabled: asBool(row.enabled),
    createdAt: row.created_at,
    revision: row.revision,
    label: row.label,
    prompt: row.prompt,
    includeTabContext: asBool(row.include_tab_context),
    note: row.note,
    createdBy: row.created_by
  };
}

const ROLE_SELECT = `
  SELECT r.id, r.slug, r.name, r.description, r.enabled, r.is_default, r.created_at,
         v.revision, v.system_prompt, v.llm_provider, v.llm_model, v.include_mcp_rules,
         v.resource_slugs, v.note, v.created_by
  FROM roles r
  JOIN role_revisions v ON v.role_id = r.id
  WHERE v.revision = (SELECT MAX(revision) FROM role_revisions WHERE role_id = r.id)
`;

const RESOURCE_SELECT = `
  SELECT f.id, f.slug, f.name, f.created_at, v.revision, v.body, v.note, v.created_by,
         COALESCE(v.kind, f.kind, 'prompt') AS kind,
         COALESCE(v.config_json, '{}') AS config_json,
         f.last_check_at, f.last_check_ok, f.last_check_detail
  FROM resources f
  JOIN resource_revisions v ON v.resource_id = f.id
  WHERE v.revision = (SELECT MAX(revision) FROM resource_revisions WHERE resource_id = f.id)
`;

const ACTION_SELECT = `
  SELECT a.id, a.slug, a.role_id, a.sort_order, a.enabled, a.created_at,
         v.revision, v.label, v.prompt, v.include_tab_context, v.note, v.created_by
  FROM actions a
  JOIN action_revisions v ON v.action_id = a.id
  WHERE v.revision = (SELECT MAX(revision) FROM action_revisions WHERE action_id = a.id)
`;

export function openDatabase(path: string): SqliteDb {
  mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('busy_timeout = 5000');
  db.pragma('foreign_keys = ON');
  migrate(db);
  return db;
}

function tableExists(db: SqliteDb, name: string): boolean {
  const row = db
    .prepare(`SELECT 1 AS n FROM sqlite_master WHERE type = 'table' AND name = ?`)
    .get(name) as { n: number } | undefined;
  return Boolean(row);
}

function hasColumn(db: SqliteDb, table: string, column: string): boolean {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return cols.some((col) => col.name === column);
}

function migrate(db: SqliteDb): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);
  const row = db.prepare('SELECT MAX(version) AS n FROM schema_migrations').get() as { n: number | null };
  const current = row.n ?? 0;
  if (current < 1) {
    db.exec(SCHEMA_V1);
    db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(1, nowIso());
  }
  if (current < 2) {
    db.exec(SCHEMA_V2);
    db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(2, nowIso());
  }
  if (current < 3) {
    const applyV3 = db.transaction(() => {
      if (!hasColumn(db, 'outbound_logs', 'prompt_tokens')) {
        db.exec(SCHEMA_V3);
      } else {
        db.exec('CREATE INDEX IF NOT EXISTS idx_outbound_logs_key ON outbound_logs(key_id)');
      }
      db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(3, nowIso());
    });
    applyV3();
  }
  if (current < 4) {
    const applyV4 = db.transaction(() => {
      mergeFragmentsIntoResources(db);
      db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(4, nowIso());
    });
    applyV4();
  }
  if (current < 5) {
    const applyV5 = db.transaction(() => {
      migrateResourcesV5(db);
      db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(5, nowIso());
    });
    applyV5();
  }
}

function mergeFragmentsIntoResources(db: SqliteDb): void {
  if (!tableExists(db, 'fragments') || !tableExists(db, 'resources')) {
    return;
  }
  const fragments = db
    .prepare(`SELECT id, slug, name, created_at FROM fragments`)
    .all() as Array<{ id: number; slug: string; name: string; created_at: string }>;
  for (const fragment of fragments) {
    const existing = db.prepare('SELECT id FROM resources WHERE slug = ?').get(fragment.slug) as
      | { id: number }
      | undefined;
    const resourceId = existing
      ? existing.id
      : Number(
          db
            .prepare('INSERT INTO resources (slug, name, created_at) VALUES (?, ?, ?)')
            .run(fragment.slug, fragment.name, fragment.created_at).lastInsertRowid
        );
    const revisions = db
      .prepare(
        `SELECT revision, body, note, created_at, created_by FROM fragment_revisions WHERE fragment_id = ?`
      )
      .all(fragment.id) as Array<{
      revision: number;
      body: string;
      note: string;
      created_at: string;
      created_by: string;
    }>;
    for (const rev of revisions) {
      const has = db
        .prepare('SELECT 1 AS n FROM resource_revisions WHERE resource_id = ? AND revision = ?')
        .get(resourceId, rev.revision) as { n: number } | undefined;
      if (has) {
        continue;
      }
      db.prepare(
        `INSERT INTO resource_revisions (resource_id, revision, body, note, created_at, created_by)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(resourceId, rev.revision, rev.body, rev.note, rev.created_at, rev.created_by);
    }
  }
  const roles = db
    .prepare(
      `SELECT v.id AS rev_id, v.include_mcp_rules, v.resource_slugs
       FROM roles r
       JOIN role_revisions v ON v.role_id = r.id
       WHERE v.revision = (SELECT MAX(revision) FROM role_revisions WHERE role_id = r.id)`
    )
    .all() as Array<{ rev_id: number; include_mcp_rules: number; resource_slugs: string }>;
  for (const role of roles) {
    const slugs = parseSlugList(role.resource_slugs);
    if (role.include_mcp_rules && !slugs.includes('osticket-mcp')) {
      slugs.push('osticket-mcp');
      db.prepare('UPDATE role_revisions SET resource_slugs = ? WHERE id = ?').run(
        JSON.stringify(slugs),
        role.rev_id
      );
    }
  }
}

function migrateResourcesV5(db: SqliteDb): void {
  if (tableExists(db, 'resources')) {
    if (!hasColumn(db, 'resources', 'kind')) {
      db.exec(`ALTER TABLE resources ADD COLUMN kind TEXT NOT NULL DEFAULT 'prompt'`);
    }
    if (!hasColumn(db, 'resources', 'last_check_at')) {
      db.exec(`ALTER TABLE resources ADD COLUMN last_check_at TEXT NOT NULL DEFAULT ''`);
    }
    if (!hasColumn(db, 'resources', 'last_check_ok')) {
      db.exec(`ALTER TABLE resources ADD COLUMN last_check_ok INTEGER`);
    }
    if (!hasColumn(db, 'resources', 'last_check_detail')) {
      db.exec(`ALTER TABLE resources ADD COLUMN last_check_detail TEXT NOT NULL DEFAULT ''`);
    }
  }
  if (tableExists(db, 'resource_revisions')) {
    if (!hasColumn(db, 'resource_revisions', 'kind')) {
      db.exec(`ALTER TABLE resource_revisions ADD COLUMN kind TEXT NOT NULL DEFAULT 'prompt'`);
    }
    if (!hasColumn(db, 'resource_revisions', 'config_json')) {
      db.exec(`ALTER TABLE resource_revisions ADD COLUMN config_json TEXT NOT NULL DEFAULT '{}'`);
    }
  }
  const mcp = db.prepare(`SELECT id FROM resources WHERE slug = 'osticket-mcp'`).get() as { id: number } | undefined;
  if (!mcp) {
    return;
  }
  const latest = db
    .prepare(`SELECT MAX(revision) AS n FROM resource_revisions WHERE resource_id = ?`)
    .get(mcp.id) as { n: number | null };
  const config = JSON.stringify(defaultMcpStdioConfig());
  db.prepare(`UPDATE resources SET kind = 'mcp_stdio' WHERE id = ?`).run(mcp.id);
  if (latest.n) {
    db.prepare(`UPDATE resource_revisions SET kind = 'mcp_stdio', config_json = ? WHERE resource_id = ? AND revision = ?`).run(
      config,
      mcp.id,
      latest.n
    );
  }
}

export class AgentStore {
  private backupsEnabled = true;
  private writeDepth = 0;

  constructor(
    private readonly db: SqliteDb,
    private readonly dbPath: string
  ) {}

  pauseBackups(): void {
    this.backupsEnabled = false;
  }

  resumeBackups(): void {
    this.backupsEnabled = true;
  }

  hasSecretKey(key: string): boolean {
    const row = this.db.prepare('SELECT 1 AS n FROM secrets WHERE key = ?').get(key) as { n: number } | undefined;
    return Boolean(row);
  }

  ensureCatalogSecrets(lookup: (key: string) => string): void {
    const missing = SECRET_DEFS.filter((def) => !this.hasSecretKey(def.key));
    if (missing.length === 0) {
      return;
    }
    this.withWrite(() => {
      for (const [index, def] of SECRET_DEFS.entries()) {
        if (this.hasSecretKey(def.key)) {
          continue;
        }
        this.seedSecret(def.key, def.label, def.kind, index, lookup(def.key) || def.defaultValue);
      }
    });
  }

  private backupPath(slot: 'prev' | 'older' | 'tmp'): string {
    if (slot === 'prev') {
      return `${this.dbPath}.prev`;
    }
    if (slot === 'older') {
      return `${this.dbPath}.older`;
    }
    return `${this.dbPath}.prev.tmp`;
  }

  private removeDbFile(path: string): void {
    rmSync(path, { force: true });
    rmSync(`${path}-wal`, { force: true });
    rmSync(`${path}-shm`, { force: true });
  }

  private rotateBackups(): void {
    if (!this.backupsEnabled || !this.dbPath) {
      return;
    }
    try {
      this.db.pragma('wal_checkpoint(TRUNCATE)');
    } catch {
      /* continue with VACUUM INTO anyway */
    }
    const prev = this.backupPath('prev');
    const older = this.backupPath('older');
    const tmp = this.backupPath('tmp');
    this.removeDbFile(tmp);
    const escaped = tmp.replace(/\\/gu, '/').replace(/'/gu, "''");
    this.db.exec(`VACUUM INTO '${escaped}'`);
    this.removeDbFile(older);
    if (existsSync(prev)) {
      renameSync(prev, older);
    }
    renameSync(tmp, prev);
    try {
      chmodSync(prev, 0o640);
      if (existsSync(older)) {
        chmodSync(older, 0o640);
      }
    } catch {
      /* chmod may fail on some volumes */
    }
  }

  private withWrite<T>(fn: () => T, options: { backup?: boolean } = {}): T {
    this.writeDepth += 1;
    try {
      if (this.writeDepth === 1 && options.backup !== false) {
        this.rotateBackups();
      }
      return fn();
    } finally {
      this.writeDepth -= 1;
    }
  }

  private ensureSomeDefault(): void {
    const roles = this.listRoles();
    const enabled = roles.filter((role) => role.enabled);
    if (enabled.some((role) => role.isDefault)) {
      return;
    }
    const next = enabled[0] ?? roles[0];
    if (!next) {
      return;
    }
    this.db.prepare('UPDATE roles SET is_default = 0').run();
    this.db.prepare('UPDATE roles SET is_default = 1 WHERE id = ?').run(next.id);
  }

  isSeeded(): boolean {
    const row = this.db.prepare('SELECT COUNT(*) AS n FROM roles').get() as CountRow;
    return row.n > 0;
  }

  close(): void {
    try {
      this.db.pragma('wal_checkpoint(TRUNCATE)');
    } catch {
      /* ignore */
    }
    this.db.close();
  }

  private nextRevision(table: string, fk: string, id: number | string): number {
    const row = this.db
      .prepare(`SELECT COALESCE(MAX(revision), 0) + 1 AS n FROM ${table} WHERE ${fk} = ?`)
      .get(id) as NextRevRow;
    return row.n;
  }

  getSecret(key: string): string {
    const row = this.db
      .prepare(
        `SELECT value FROM secret_revisions WHERE secret_key = ? ORDER BY revision DESC LIMIT 1`
      )
      .get(key) as { value: string } | undefined;
    return row?.value ?? '';
  }

  getSetting(key: string): string {
    const row = this.db
      .prepare(
        `SELECT value FROM setting_revisions WHERE setting_key = ? ORDER BY revision DESC LIMIT 1`
      )
      .get(key) as { value: string } | undefined;
    return row?.value ?? '';
  }

  listRoles(): RoleRecord[] {
    return (this.db.prepare(`${ROLE_SELECT} ORDER BY r.name`).all() as RoleJoinRow[]).map(mapRole);
  }

  getRole(id: number): RoleRecord | null {
    const row = this.db.prepare(`${ROLE_SELECT} AND r.id = ?`).get(id) as RoleJoinRow | undefined;
    return row ? mapRole(row) : null;
  }

  getRoleBySlug(slug: string): RoleRecord | null {
    const row = this.db.prepare(`${ROLE_SELECT} AND r.slug = ?`).get(slug) as RoleJoinRow | undefined;
    return row ? mapRole(row) : null;
  }

  getDefaultRole(): RoleRecord | null {
    const marked = this.db
      .prepare(`${ROLE_SELECT} AND r.is_default = 1 AND r.enabled = 1`)
      .get() as RoleJoinRow | undefined;
    if (marked) {
      return mapRole(marked);
    }
    const fallback = this.db
      .prepare(`${ROLE_SELECT} AND r.enabled = 1 ORDER BY r.id LIMIT 1`)
      .get() as RoleJoinRow | undefined;
    return fallback ? mapRole(fallback) : null;
  }

  listRoleRevisions(id: number): RoleRevision[] {
    const rows = this.db
      .prepare(
        `SELECT id, role_id, revision, system_prompt, llm_provider, llm_model, include_mcp_rules,
                resource_slugs, note, created_at, created_by
         FROM role_revisions WHERE role_id = ? ORDER BY revision DESC`
      )
      .all(id) as Array<{
      id: number;
      role_id: number;
      revision: number;
      system_prompt: string;
      llm_provider: string;
      llm_model: string;
      include_mcp_rules: number;
      resource_slugs: string;
      note: string;
      created_at: string;
      created_by: string;
    }>;
    return rows.map((row) => ({
      id: row.id,
      roleId: row.role_id,
      revision: row.revision,
      systemPrompt: row.system_prompt,
      llmProvider: row.llm_provider,
      llmModel: row.llm_model,
      includeMcpRules: asBool(row.include_mcp_rules),
      resourceSlugs: parseSlugList(row.resource_slugs),
      note: row.note,
      createdAt: row.created_at,
      createdBy: row.created_by
    }));
  }

  getRoleRevision(id: number, revision: number): RoleRevision | null {
    return this.listRoleRevisions(id).find((item) => item.revision === revision) ?? null;
  }

  createRole(input: {
    slug: string;
    name: string;
    description: string;
    systemPrompt: string;
    includeMcpRules: boolean;
    resourceSlugs: string[];
    llmProvider?: string;
    llmModel?: string;
    isDefault?: boolean;
    createdBy: string;
    note?: string;
  }): number {
    if (this.getRoleBySlug(input.slug)) {
      throw new Error('id_taken');
    }
    return this.withWrite(() => {
      const created = nowIso();
      const txn = this.db.transaction(() => {
        if (input.isDefault) {
          this.db.prepare('UPDATE roles SET is_default = 0').run();
        }
        const result = this.db
          .prepare(
            `INSERT INTO roles (slug, name, description, enabled, is_default, created_at)
             VALUES (?, ?, ?, 1, ?, ?)`
          )
          .run(
            input.slug,
            input.name,
            input.description,
            input.isDefault ? 1 : 0,
            created
          );
        const id = Number(result.lastInsertRowid);
        this.db
          .prepare(
            `INSERT INTO role_revisions (role_id, revision, system_prompt, llm_provider, llm_model,
              include_mcp_rules, resource_slugs, note, created_at, created_by)
             VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            id,
            input.systemPrompt,
            input.llmProvider ?? '',
            input.llmModel ?? '',
            input.includeMcpRules ? 1 : 0,
            JSON.stringify(cleanSlugList(input.resourceSlugs)),
            input.note ?? 'angelegt',
            created,
            input.createdBy
          );
        this.ensureSomeDefault();
        return id;
      });
      return txn();
    });
  }

  updateRole(
    id: number,
    input: {
      name: string;
      description: string;
      enabled: boolean;
      isDefault: boolean;
      systemPrompt: string;
      includeMcpRules: boolean;
      resourceSlugs: string[];
      llmProvider: string;
      llmModel: string;
      note: string;
      createdBy: string;
    }
  ): void {
    this.withWrite(() => {
      const role = this.getRole(id);
      if (!role) {
        throw new Error('role_not_found');
      }
      const otherEnabled = this.listRoles().some((item) => item.enabled && item.id !== id);
      const enabled = input.enabled || !otherEnabled;
      const txn = this.db.transaction(() => {
        if (input.isDefault) {
          this.db.prepare('UPDATE roles SET is_default = 0').run();
        }
        this.db
          .prepare('UPDATE roles SET name = ?, description = ?, enabled = ?, is_default = ? WHERE id = ?')
          .run(input.name, input.description, enabled ? 1 : 0, input.isDefault ? 1 : 0, id);
        const rev = this.nextRevision('role_revisions', 'role_id', id);
        this.db
          .prepare(
            `INSERT INTO role_revisions (role_id, revision, system_prompt, llm_provider, llm_model,
              include_mcp_rules, resource_slugs, note, created_at, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            id,
            rev,
            input.systemPrompt,
            input.llmProvider,
            input.llmModel,
            input.includeMcpRules ? 1 : 0,
            JSON.stringify(cleanSlugList(input.resourceSlugs)),
            input.note,
            nowIso(),
            input.createdBy
          );
        this.ensureSomeDefault();
      });
      txn();
    });
  }

  restoreRole(id: number, revision: number, createdBy: string): void {
    const old = this.getRoleRevision(id, revision);
    const role = this.getRole(id);
    if (!old || !role) {
      throw new Error('revision_not_found');
    }
    this.updateRole(id, {
      name: role.name,
      description: role.description,
      enabled: role.enabled,
      isDefault: role.isDefault,
      systemPrompt: old.systemPrompt,
      includeMcpRules: old.includeMcpRules,
      resourceSlugs: old.resourceSlugs,
      llmProvider: old.llmProvider,
      llmModel: old.llmModel,
      note: `Wiederhergestellt aus Revision ${revision}`,
      createdBy
    });
  }

  deleteRole(id: number): void {
    this.withWrite(() => {
      const role = this.getRole(id);
      if (!role) {
        throw new Error('role_not_found');
      }
      if (this.listRoles().length <= 1) {
        throw new Error('last_role');
      }
      this.db.prepare('DELETE FROM roles WHERE id = ?').run(id);
      this.ensureSomeDefault();
    });
  }

  listResources(): NamedDoc[] {
    return (this.db.prepare(`${RESOURCE_SELECT} ORDER BY f.name`).all() as ResourceJoinRow[]).map(mapResource);
  }

  getResource(id: number): NamedDoc | null {
    const row = this.db.prepare(`${RESOURCE_SELECT} AND f.id = ?`).get(id) as ResourceJoinRow | undefined;
    return row ? mapResource(row) : null;
  }

  getResourceBySlug(slug: string): NamedDoc | null {
    const row = this.db.prepare(`${RESOURCE_SELECT} AND f.slug = ?`).get(slug) as ResourceJoinRow | undefined;
    return row ? mapResource(row) : null;
  }

  listResourceRevisions(id: number): DocRevision[] {
    const rows = this.db
      .prepare(
        `SELECT id, resource_id AS parent_id, revision, body, note, created_at, created_by, kind, config_json
         FROM resource_revisions WHERE resource_id = ? ORDER BY revision DESC`
      )
      .all(id) as Array<{
      id: number;
      parent_id: number;
      revision: number;
      body: string;
      note: string;
      created_at: string;
      created_by: string;
      kind: string;
      config_json: string;
    }>;
    return rows.map((row) => ({
      id: row.id,
      parentId: row.parent_id,
      revision: row.revision,
      body: row.body,
      note: row.note,
      createdAt: row.created_at,
      createdBy: row.created_by,
      kind: parseResourceKind(row.kind),
      configJson: row.config_json || '{}'
    }));
  }

  createResource(
    slug: string,
    name: string,
    body: string,
    createdBy: string,
    note = 'angelegt',
    extra?: { kind?: ResourceKind; configJson?: string }
  ): number {
    const taken = this.db.prepare(`SELECT 1 AS n FROM resources WHERE slug = ?`).get(slug) as { n: number } | undefined;
    if (taken) {
      throw new Error('id_taken');
    }
    const kind = extra?.kind ?? 'prompt';
    const configJson = extra?.configJson ?? (kind === 'mcp_stdio' ? JSON.stringify(defaultMcpStdioConfig()) : '{}');
    return this.withWrite(() => {
      const created = nowIso();
      const txn = this.db.transaction(() => {
        const result = this.db
          .prepare(`INSERT INTO resources (slug, name, created_at, kind) VALUES (?, ?, ?, ?)`)
          .run(slug, name, created, kind);
        const id = Number(result.lastInsertRowid);
        this.db
          .prepare(
            `INSERT INTO resource_revisions (resource_id, revision, body, note, created_at, created_by, kind, config_json)
             VALUES (?, 1, ?, ?, ?, ?, ?, ?)`
          )
          .run(id, body, note, created, createdBy, kind, configJson);
        return id;
      });
      return txn();
    });
  }

  updateResource(
    id: number,
    name: string,
    body: string,
    note: string,
    createdBy: string,
    extra?: { kind?: ResourceKind; configJson?: string }
  ): void {
    const current = this.getResource(id);
    if (!current) {
      throw new Error('not_found');
    }
    const kind = extra?.kind ?? current.kind;
    const configJson = extra?.configJson ?? current.configJson;
    this.withWrite(() => {
      const txn = this.db.transaction(() => {
        this.db.prepare(`UPDATE resources SET name = ?, kind = ? WHERE id = ?`).run(name, kind, id);
        const rev = this.nextRevision('resource_revisions', 'resource_id', id);
        this.db
          .prepare(
            `INSERT INTO resource_revisions (resource_id, revision, body, note, created_at, created_by, kind, config_json)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(id, rev, body, note, nowIso(), createdBy, kind, configJson);
      });
      txn();
    });
  }

  restoreResource(id: number, revision: number, createdBy: string): void {
    const old = this.listResourceRevisions(id).find((item) => item.revision === revision);
    const doc = this.getResource(id);
    if (!old || !doc) {
      throw new Error('revision_not_found');
    }
    this.updateResource(id, doc.name, old.body, `Wiederhergestellt aus Revision ${revision}`, createdBy, {
      kind: old.kind ?? doc.kind,
      configJson: old.configJson ?? doc.configJson
    });
  }

  recordResourceCheck(id: number, ok: boolean, detail: string): void {
    this.withWrite(() => {
      this.db
        .prepare(
          `UPDATE resources SET last_check_at = ?, last_check_ok = ?, last_check_detail = ? WHERE id = ?`
        )
        .run(nowIso(), ok ? 1 : 0, detail.slice(0, 500), id);
    });
  }

  deleteResource(id: number): void {
    this.withWrite(() => {
      const doc = this.getResource(id);
      this.db.prepare('DELETE FROM resources WHERE id = ?').run(id);
      if (!doc) {
        return;
      }
      const roles = this.db
        .prepare(
          `SELECT v.id AS rev_id, v.resource_slugs, v.include_mcp_rules
           FROM roles r
           JOIN role_revisions v ON v.role_id = r.id
           WHERE v.revision = (SELECT MAX(revision) FROM role_revisions WHERE role_id = r.id)`
        )
        .all() as Array<{ rev_id: number; resource_slugs: string; include_mcp_rules: number }>;
      for (const role of roles) {
        const slugs = parseSlugList(role.resource_slugs);
        if (!slugs.includes(doc.slug)) {
          continue;
        }
        const next = slugs.filter((slug) => slug !== doc.slug);
        const includeMcp = doc.slug === 'osticket-mcp' ? 0 : role.include_mcp_rules;
        this.db
          .prepare('UPDATE role_revisions SET resource_slugs = ?, include_mcp_rules = ? WHERE id = ?')
          .run(JSON.stringify(next), includeMcp, role.rev_id);
      }
    });
  }

  listActions(): ActionRecord[] {
    return (this.db.prepare(`${ACTION_SELECT} ORDER BY a.sort_order, a.id`).all() as ActionJoinRow[]).map(
      mapAction
    );
  }

  getAction(id: number): ActionRecord | null {
    const row = this.db.prepare(`${ACTION_SELECT} AND a.id = ?`).get(id) as ActionJoinRow | undefined;
    return row ? mapAction(row) : null;
  }

  getActionBySlug(slug: string): ActionRecord | null {
    const row = this.db.prepare(`${ACTION_SELECT} AND a.slug = ?`).get(slug) as ActionJoinRow | undefined;
    return row ? mapAction(row) : null;
  }

  listActionRevisions(id: number): ActionRevision[] {
    const rows = this.db
      .prepare(
        `SELECT id, action_id, revision, label, prompt, include_tab_context, note, created_at, created_by
         FROM action_revisions WHERE action_id = ? ORDER BY revision DESC`
      )
      .all(id) as Array<{
      id: number;
      action_id: number;
      revision: number;
      label: string;
      prompt: string;
      include_tab_context: number;
      note: string;
      created_at: string;
      created_by: string;
    }>;
    return rows.map((row) => ({
      id: row.id,
      actionId: row.action_id,
      revision: row.revision,
      label: row.label,
      prompt: row.prompt,
      includeTabContext: asBool(row.include_tab_context),
      note: row.note,
      createdAt: row.created_at,
      createdBy: row.created_by
    }));
  }

  createAction(input: {
    slug: string;
    label: string;
    prompt: string;
    includeTabContext: boolean;
    sortOrder: number;
    createdBy: string;
    note?: string;
  }): number {
    if (this.getActionBySlug(input.slug)) {
      throw new Error('id_taken');
    }
    return this.withWrite(() => {
      const created = nowIso();
      const txn = this.db.transaction(() => {
        const result = this.db
          .prepare(
            `INSERT INTO actions (slug, role_id, sort_order, enabled, created_at) VALUES (?, NULL, ?, 1, ?)`
          )
          .run(input.slug, input.sortOrder, created);
        const id = Number(result.lastInsertRowid);
        this.db
          .prepare(
            `INSERT INTO action_revisions (action_id, revision, label, prompt, include_tab_context, note, created_at, created_by)
             VALUES (?, 1, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            id,
            input.label,
            input.prompt,
            input.includeTabContext ? 1 : 0,
            input.note ?? 'angelegt',
            created,
            input.createdBy
          );
        return id;
      });
      return txn();
    });
  }

  updateAction(
    id: number,
    input: {
      label: string;
      prompt: string;
      includeTabContext: boolean;
      sortOrder: number;
      enabled: boolean;
      note: string;
      createdBy: string;
    }
  ): void {
    this.withWrite(() => {
      if (!this.getAction(id)) {
        throw new Error('action_not_found');
      }
      const txn = this.db.transaction(() => {
        this.db
          .prepare('UPDATE actions SET sort_order = ?, enabled = ? WHERE id = ?')
          .run(input.sortOrder, input.enabled ? 1 : 0, id);
        const rev = this.nextRevision('action_revisions', 'action_id', id);
        this.db
          .prepare(
            `INSERT INTO action_revisions (action_id, revision, label, prompt, include_tab_context, note, created_at, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            id,
            rev,
            input.label,
            input.prompt,
            input.includeTabContext ? 1 : 0,
            input.note,
            nowIso(),
            input.createdBy
          );
      });
      txn();
    });
  }

  restoreAction(id: number, revision: number, createdBy: string): void {
    const old = this.listActionRevisions(id).find((item) => item.revision === revision);
    const action = this.getAction(id);
    if (!old || !action) {
      throw new Error('revision_not_found');
    }
    this.updateAction(id, {
      label: old.label,
      prompt: old.prompt,
      includeTabContext: old.includeTabContext,
      sortOrder: action.sortOrder,
      enabled: action.enabled,
      note: `Wiederhergestellt aus Revision ${revision}`,
      createdBy
    });
  }

  deleteAction(id: number): void {
    this.withWrite(() => {
      this.db.prepare('DELETE FROM actions WHERE id = ?').run(id);
    });
  }

  listSettings(): SettingRecord[] {
    return SETTING_DEFS.map((def) => {
      const row = this.db
        .prepare(
          `SELECT revision, value, created_at, note, created_by FROM setting_revisions
           WHERE setting_key = ? ORDER BY revision DESC LIMIT 1`
        )
        .get(def.key) as
        | { revision: number; value: string; created_at: string; note: string; created_by: string }
        | undefined;
      return {
        key: def.key,
        value: row?.value ?? def.defaultValue,
        revision: row?.revision ?? 0,
        updatedAt: row?.created_at ?? '',
        note: row?.note ?? '',
        createdBy: row?.created_by ?? ''
      };
    });
  }

  listSettingRevisions(key: string): SettingRevision[] {
    const rows = this.db
      .prepare(
        `SELECT id, setting_key, revision, value, note, created_at, created_by
         FROM setting_revisions WHERE setting_key = ? ORDER BY revision DESC`
      )
      .all(key) as Array<{
      id: number;
      setting_key: string;
      revision: number;
      value: string;
      note: string;
      created_at: string;
      created_by: string;
    }>;
    return rows.map((row) => ({
      id: row.id,
      settingKey: row.setting_key,
      revision: row.revision,
      value: row.value,
      note: row.note,
      createdAt: row.created_at,
      createdBy: row.created_by
    }));
  }

  updateSettings(values: Record<string, string>, note: string, createdBy: string): void {
    this.withWrite(() => {
      const txn = this.db.transaction(() => {
        for (const def of SETTING_DEFS) {
          if (!(def.key in values)) {
            continue;
          }
          const value = values[def.key] ?? '';
          const current = this.getSetting(def.key);
          if (value === current) {
            continue;
          }
          this.db.prepare('INSERT OR IGNORE INTO settings (key) VALUES (?)').run(def.key);
          const rev = this.nextRevision('setting_revisions', 'setting_key', def.key);
          this.db
            .prepare(
              `INSERT INTO setting_revisions (setting_key, revision, value, note, created_at, created_by)
               VALUES (?, ?, ?, ?, ?, ?)`
            )
            .run(def.key, rev, value, note, nowIso(), createdBy);
        }
      });
      txn();
    });
  }

  restoreSetting(key: string, revision: number, createdBy: string): void {
    const old = this.listSettingRevisions(key).find((item) => item.revision === revision);
    if (!old) {
      throw new Error('revision_not_found');
    }
    this.updateSettings({ [key]: old.value }, `Wiederhergestellt aus Revision ${revision}`, createdBy);
  }

  seedSetting(key: string, value: string, createdBy: string): void {
    this.withWrite(() => {
      this.db.prepare('INSERT OR IGNORE INTO settings (key) VALUES (?)').run(key);
      this.db
        .prepare(
          `INSERT INTO setting_revisions (setting_key, revision, value, note, created_at, created_by)
           VALUES (?, 1, ?, 'seed', ?, ?)`
        )
        .run(key, value, nowIso(), createdBy);
    });
  }

  seedSecret(key: string, label: string, kind: 'credential' | 'env', sortOrder: number, value: string): void {
    this.withWrite(() => {
      this.db
        .prepare('INSERT OR IGNORE INTO secrets (key, label, kind, sort_order) VALUES (?, ?, ?, ?)')
        .run(key, label, kind, sortOrder);
      this.db
        .prepare(
          `INSERT INTO secret_revisions (secret_key, revision, value, note, created_at, created_by)
           VALUES (?, 1, ?, 'seed', ?, 'seed')`
        )
        .run(key, value, nowIso());
    });
  }

  listSecrets(): SecretMeta[] {
    const rows = this.db
      .prepare(
        `SELECT s.key, s.label, s.kind, s.sort_order, v.revision, v.value, v.created_at
         FROM secrets s
         JOIN secret_revisions v ON v.secret_key = s.key
         WHERE v.revision = (SELECT MAX(revision) FROM secret_revisions WHERE secret_key = s.key)
         ORDER BY s.sort_order, s.key`
      )
      .all() as Array<{
      key: string;
      label: string;
      kind: 'credential' | 'env';
      sort_order: number;
      revision: number;
      value: string;
      created_at: string;
    }>;
    return rows.map((row) => {
      const def = SECRET_DEF_BY_KEY.get(row.key);
      if (def?.hideFromAdmin) {
        return null;
      }
      return {
        key: row.key,
        label: row.label,
        kind: row.kind,
        restart: def?.restart ?? null,
        revision: row.revision,
        updatedAt: row.created_at,
        hasValue: row.value.length > 0,
        masked: maskSecret(row.value, row.kind)
      };
    }).filter((item): item is SecretMeta => item !== null);
  }

  listSecretRevisions(key: string): SecretRevision[] {
    const rows = this.db
      .prepare(
        `SELECT id, secret_key, revision, value, note, created_at, created_by
         FROM secret_revisions WHERE secret_key = ? ORDER BY revision DESC`
      )
      .all(key) as Array<{
      id: number;
      secret_key: string;
      revision: number;
      value: string;
      note: string;
      created_at: string;
      created_by: string;
    }>;
    return rows.map((row) => ({
      id: row.id,
      secretKey: row.secret_key,
      revision: row.revision,
      value: row.value,
      note: row.note,
      createdAt: row.created_at,
      createdBy: row.created_by
    }));
  }

  updateSecrets(values: Record<string, string>, note: string, createdBy: string): string[] {
    return this.withWrite(() => {
      const changed: string[] = [];
      const txn = this.db.transaction(() => {
        for (const [key, value] of Object.entries(values)) {
          if (!SECRET_DEF_BY_KEY.has(key)) {
            continue;
          }
          const current = this.getSecret(key);
          if (value === current) {
            continue;
          }
          const def = SECRET_DEF_BY_KEY.get(key);
          if (!def) {
            continue;
          }
          this.db
            .prepare('INSERT OR IGNORE INTO secrets (key, label, kind, sort_order) VALUES (?, ?, ?, ?)')
            .run(key, def.label, def.kind, SECRET_DEFS.indexOf(def));
          const rev = this.nextRevision('secret_revisions', 'secret_key', key);
          this.db
            .prepare(
              `INSERT INTO secret_revisions (secret_key, revision, value, note, created_at, created_by)
               VALUES (?, ?, ?, ?, ?, ?)`
            )
            .run(key, rev, value, note, nowIso(), createdBy);
          changed.push(key);
        }
      });
      txn();
      return changed;
    });
  }

  restoreSecret(key: string, revision: number, createdBy: string): string[] {
    const old = this.listSecretRevisions(key).find((item) => item.revision === revision);
    if (!old) {
      throw new Error('revision_not_found');
    }
    return this.updateSecrets({ [key]: old.value }, `Wiederhergestellt aus Revision ${revision}`, createdBy);
  }

  appendOutboundLog(entry: OutboundLogInput): number {
    return this.withWrite(() => {
      const result = this.db
        .prepare(
          `INSERT INTO outbound_logs (created_at, dest, ticket, prompt, placeholders_json, session_id, role_slug, key_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          nowIso(),
          entry.dest,
          entry.ticket,
          entry.prompt,
          JSON.stringify(entry.placeholders),
          entry.sessionId ?? '',
          entry.roleSlug ?? '',
          entry.keyId ?? ''
        );
      return Number(result.lastInsertRowid);
    }, { backup: false });
  }

  updateOutboundLogUsage(id: number, usage: TokenUsage): void {
    this.withWrite(() => {
      this.db
        .prepare(
          `UPDATE outbound_logs
           SET prompt_tokens = ?, completion_tokens = ?, cache_read_tokens = ?, cache_write_tokens = ?, total_tokens = ?
           WHERE id = ?`
        )
        .run(
          usage.promptTokens,
          usage.completionTokens,
          usage.cacheReadTokens,
          usage.cacheWriteTokens,
          billedTokens(usage),
          id
        );
    }, { backup: false });
  }

  listOutboundLogs(filter: {
    ticket?: string;
    dest?: string;
    from?: string;
    to?: string;
    limit?: number;
    offset?: number;
  }): { rows: OutboundLogRow[]; total: number } {
    const where: string[] = [];
    const params: unknown[] = [];
    if (filter.ticket) {
      where.push('ticket LIKE ?');
      params.push(`%${filter.ticket}%`);
    }
    if (filter.dest) {
      where.push('dest LIKE ?');
      params.push(`%${filter.dest}%`);
    }
    if (filter.from) {
      where.push('created_at >= ?');
      params.push(filter.from);
    }
    if (filter.to) {
      where.push('created_at <= ?');
      params.push(filter.to);
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = (this.db.prepare(`SELECT COUNT(*) AS n FROM outbound_logs ${clause}`).get(...params) as CountRow)
      .n;
    const limit = Math.min(Math.max(filter.limit ?? 50, 1), 200);
    const offset = Math.max(filter.offset ?? 0, 0);
    const rows = this.db
      .prepare(
        `SELECT id, created_at, dest, ticket, prompt, placeholders_json, session_id, role_slug, key_id,
                prompt_tokens, completion_tokens, cache_read_tokens, cache_write_tokens, total_tokens
         FROM outbound_logs ${clause} ORDER BY id DESC LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset) as Array<Parameters<typeof mapOutboundLog>[0]>;
    return {
      total,
      rows: rows.map(mapOutboundLog)
    };
  }

  getOutboundLog(id: number): OutboundLogRow | null {
    const row = this.db
      .prepare(
        `SELECT id, created_at, dest, ticket, prompt, placeholders_json, session_id, role_slug, key_id,
                prompt_tokens, completion_tokens, cache_read_tokens, cache_write_tokens, total_tokens
         FROM outbound_logs WHERE id = ?`
      )
      .get(id) as
      | (Parameters<typeof mapOutboundLog>[0] & { id: number })
      | undefined;
    if (!row) {
      return null;
    }
    return mapOutboundLog(row);
  }

  usageByKey(filter: { from?: string; to?: string } = {}): UsageKeyRow[] {
    const where: string[] = [];
    const params: unknown[] = [];
    if (filter.from) {
      where.push('created_at >= ?');
      params.push(filter.from);
    }
    if (filter.to) {
      where.push('created_at <= ?');
      params.push(filter.to);
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const rows = this.db
      .prepare(
        `SELECT key_id AS keyId,
                COUNT(*) AS calls,
                COALESCE(SUM(prompt_tokens), 0) AS promptTokens,
                COALESCE(SUM(completion_tokens), 0) AS completionTokens,
                COALESCE(SUM(cache_read_tokens), 0) AS cacheReadTokens,
                COALESCE(SUM(cache_write_tokens), 0) AS cacheWriteTokens,
                COALESCE(SUM(total_tokens), 0) AS totalTokens
         FROM outbound_logs ${clause}
         GROUP BY key_id
         ORDER BY totalTokens DESC, calls DESC`
      )
      .all(...params) as Array<{
      keyId: string;
      calls: number;
      promptTokens: number;
      completionTokens: number;
      cacheReadTokens: number;
      cacheWriteTokens: number;
      totalTokens: number;
    }>;
    const labels = new Map(this.listApiKeys().map((key) => [key.slug, key.label]));
    return rows.map((row) => ({
      ...row,
      label: labels.get(row.keyId) || row.keyId || '—'
    }));
  }

  usageByDay(filter: { from?: string; to?: string; keyId?: string } = {}): UsageDayRow[] {
    const where: string[] = [];
    const params: unknown[] = [];
    if (filter.from) {
      where.push('created_at >= ?');
      params.push(filter.from);
    }
    if (filter.to) {
      where.push('created_at <= ?');
      params.push(filter.to);
    }
    if (filter.keyId) {
      where.push('key_id = ?');
      params.push(filter.keyId);
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    return this.db
      .prepare(
        `SELECT substr(created_at, 1, 10) AS day, key_id AS keyId, COUNT(*) AS calls,
                COALESCE(SUM(total_tokens), 0) AS totalTokens
         FROM outbound_logs ${clause}
         GROUP BY day, key_id
         ORDER BY day DESC, totalTokens DESC`
      )
      .all(...params) as UsageDayRow[];
  }

  getAgentKeys(): AgentKey[] {
    const stored = this.listApiKeyAuth();
    if (stored.length > 0) {
      return stored;
    }
    const fromJson = parseKeysJson(this.getSecret('AGENT_KEYS'));
    return mergeKeys(fromJson, this.getSecret('AGENT_TOKEN'));
  }

  migrateApiKeysFromSecrets(): void {
    const count = this.db.prepare('SELECT COUNT(*) AS n FROM api_keys').get() as CountRow;
    if (count.n > 0) {
      return;
    }
    const fromJson = parseKeysJson(this.getSecret('AGENT_KEYS'));
    const keys = mergeKeys(fromJson, this.getSecret('AGENT_TOKEN'));
    if (keys.length === 0) {
      return;
    }
    this.withWrite(() => {
      const txn = this.db.transaction(() => {
        for (const key of keys) {
          this.insertApiKeyRow({
            slug: key.id,
            label: key.label || key.id,
            secret: key.secret,
            enabled: true,
            allowAllRoles: true,
            roleIds: [],
            createdBy: 'seed',
            note: 'migriert'
          });
        }
      });
      txn();
    });
  }

  listApiKeys(): ApiKeyRecord[] {
    const rows = this.db
      .prepare(
        `SELECT id, slug, label, secret, enabled, allow_all_roles, created_at, created_by, note
         FROM api_keys ORDER BY label, slug`
      )
      .all() as ApiKeyRow[];
    return rows.map((row) => this.mapApiKey(row));
  }

  getApiKey(id: number): ApiKeyRecord | null {
    const row = this.db
      .prepare(
        `SELECT id, slug, label, secret, enabled, allow_all_roles, created_at, created_by, note
         FROM api_keys WHERE id = ?`
      )
      .get(id) as ApiKeyRow | undefined;
    return row ? this.mapApiKey(row) : null;
  }

  createApiKey(input: {
    slug: string;
    label: string;
    secret?: string;
    enabled?: boolean;
    allowAllRoles: boolean;
    roleIds: number[];
    createdBy: string;
    note?: string;
  }): { id: number; secret: string } {
    return this.withWrite(() => {
      const secret = input.secret?.trim() || generateApiSecret();
      const txn = this.db.transaction(() =>
        this.insertApiKeyRow({
          slug: input.slug,
          label: input.label,
          secret,
          enabled: input.enabled !== false,
          allowAllRoles: input.allowAllRoles,
          roleIds: input.roleIds,
          createdBy: input.createdBy,
          note: input.note ?? 'angelegt'
        })
      );
      return { id: txn(), secret };
    });
  }

  updateApiKey(
    id: number,
    input: {
      label: string;
      enabled: boolean;
      allowAllRoles: boolean;
      roleIds: number[];
      note?: string;
    }
  ): void {
    this.withWrite(() => {
      if (!this.getApiKey(id)) {
        throw new Error('key_not_found');
      }
      const txn = this.db.transaction(() => {
        this.db
          .prepare('UPDATE api_keys SET label = ?, enabled = ?, allow_all_roles = ?, note = ? WHERE id = ?')
          .run(input.label, input.enabled ? 1 : 0, input.allowAllRoles ? 1 : 0, input.note ?? '', id);
        this.replaceApiKeyRoles(id, input.allowAllRoles ? [] : input.roleIds);
      });
      txn();
    });
  }

  rotateApiKeySecret(id: number): string {
    return this.withWrite(() => {
      if (!this.getApiKey(id)) {
        throw new Error('key_not_found');
      }
      const secret = generateApiSecret();
      this.db.prepare('UPDATE api_keys SET secret = ? WHERE id = ?').run(secret, id);
      return secret;
    });
  }

  deleteApiKey(id: number): void {
    this.withWrite(() => {
      this.db.prepare('DELETE FROM api_keys WHERE id = ?').run(id);
    });
  }

  private listApiKeyAuth(): AgentKey[] {
    return this.listApiKeys().map((key) => ({
      id: key.slug,
      secret: this.apiKeySecret(key.id),
      label: key.label,
      enabled: key.enabled,
      allowAllRoles: key.allowAllRoles,
      roleSlugs: key.roleSlugs
    }));
  }

  private apiKeySecret(id: number): string {
    const row = this.db.prepare('SELECT secret FROM api_keys WHERE id = ?').get(id) as { secret: string } | undefined;
    return row?.secret ?? '';
  }

  private mapApiKey(row: ApiKeyRow): ApiKeyRecord {
    const links = this.db
      .prepare(
        `SELECT r.id, r.slug, r.name
         FROM api_key_roles kr
         JOIN roles r ON r.id = kr.role_id
         WHERE kr.key_id = ?
         ORDER BY r.name`
      )
      .all(row.id) as Array<{ id: number; slug: string; name: string }>;
    return {
      id: row.id,
      slug: row.slug,
      label: row.label,
      masked: maskApiSecret(row.secret),
      enabled: asBool(row.enabled),
      allowAllRoles: asBool(row.allow_all_roles),
      roleIds: links.map((item) => item.id),
      roleSlugs: links.map((item) => item.slug),
      roleNames: links.map((item) => item.name),
      createdAt: row.created_at,
      createdBy: row.created_by,
      note: row.note
    };
  }

  private insertApiKeyRow(input: {
    slug: string;
    label: string;
    secret: string;
    enabled: boolean;
    allowAllRoles: boolean;
    roleIds: number[];
    createdBy: string;
    note: string;
  }): number {
    const result = this.db
      .prepare(
        `INSERT INTO api_keys (slug, label, secret, enabled, allow_all_roles, created_at, created_by, note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        input.slug,
        input.label,
        input.secret,
        input.enabled ? 1 : 0,
        input.allowAllRoles ? 1 : 0,
        nowIso(),
        input.createdBy,
        input.note
      );
    const id = Number(result.lastInsertRowid);
    this.replaceApiKeyRoles(id, input.allowAllRoles ? [] : input.roleIds);
    return id;
  }

  private replaceApiKeyRoles(keyId: number, roleIds: number[]): void {
    this.db.prepare('DELETE FROM api_key_roles WHERE key_id = ?').run(keyId);
    const insert = this.db.prepare('INSERT INTO api_key_roles (key_id, role_id) VALUES (?, ?)');
    for (const roleId of roleIds) {
      if (this.getRole(roleId)) {
        insert.run(keyId, roleId);
      }
    }
  }

  adminEnabled(): boolean {
    return this.getSecret('ADMIN_PASSWORD').trim().length > 0;
  }

  adminUser(): string {
    return this.getSecret('ADMIN_USER').trim() || 'admin';
  }

  adminPassword(): string {
    return this.getSecret('ADMIN_PASSWORD');
  }

  composeSystemPrompt(role?: RoleRecord | null): string {
    const override = this.getSecret('LLM_SYSTEM_PROMPT').trim();
    if (override) {
      return override;
    }
    const active = role ?? this.getDefaultRole();
    if (!active) {
      return '';
    }
    const parts = [active.systemPrompt.trim()];
    const slugs = [...active.resourceSlugs];
    if (active.includeMcpRules && !slugs.includes('osticket-mcp')) {
      slugs.push('osticket-mcp');
    }
    for (const slug of slugs) {
      const resource = this.getResourceBySlug(slug);
      if (resource?.body.trim() && appendsToPrompt(resource.kind)) {
        parts.push(`## ${resource.name}\n\n${resource.body.trim()}`);
      }
    }
    return parts.join('\n\n');
  }

  getActions(role?: RoleRecord | null): QuickAction[] {
    const active = role ?? this.getDefaultRole();
    return this.listActions()
      .filter((action) => action.enabled && (action.roleId === null || action.roleId === active?.id))
      .map((action) => ({
        id: action.slug,
        label: action.label,
        prompt: action.prompt,
        includeTabContext: action.includeTabContext
      }));
  }

  resolveRole(slug?: string | null): RoleRecord | null {
    if (slug && slug.trim()) {
      const named = this.getRoleBySlug(slug.trim());
      if (named?.enabled) {
        return named;
      }
      return null;
    }
    return this.getDefaultRole();
  }

  resolveRoleForKey(key: AgentKey, slug?: string | null): RoleRecord | null {
    if (slug && slug.trim()) {
      const named = this.getRoleBySlug(slug.trim());
      return named?.enabled ? named : null;
    }
    const allowed = this.listRoles().filter((role) => role.enabled && keyMayUseRole(key, role.slug));
    if (allowed.length === 0) {
      return null;
    }
    if (allowed.length === 1) {
      return allowed[0] ?? null;
    }
    const def = this.getDefaultRole();
    if (def && allowed.some((role) => role.id === def.id)) {
      return def;
    }
    return allowed[0] ?? null;
  }

  private redactHostConfig(): { domains: string; hosts: string[] } {
    const parts = [this.getSecret('AGENT_INTERNAL_DOMAINS')];
    const osticketHost = hostFromUrl(this.getSecret('OSTICKET_API_URL'));
    if (osticketHost) {
      parts.push(osticketHost, ...parentDomains(osticketHost));
    }
    const listenHost = this.getSecret('AGENT_HOST').trim();
    if (listenHost && !/^\d/.test(listenHost) && listenHost !== '0.0.0.0' && listenHost !== 'localhost') {
      parts.push(listenHost);
    }
    const inventory: string[] = [];
    for (const resource of this.listResources()) {
      if (isInventoryKind(resource.kind) || resource.slug === 'infrastructure') {
        inventory.push(resource.body);
        parts.push(...extractHostsFromText(resource.body));
      }
    }
    if (inventory.length) {
      parts.push(...extractHostsFromText(inventory.join('\n')));
    }
    return mergeDomainConfig(parts);
  }

  getRuntime(roleSlug?: string | null): RuntimeConfig {
    const role = this.resolveRole(roleSlug);
    const sessionsDir =
      this.getSecret('AGENT_SESSIONS_DIR').trim() || '/var/lib/agent-gateway/sessions';
    const placeholder =
      this.getSecret('AGENT_PLACEHOLDER_FILE').trim() || `${sessionsDir.replace(/[/\\]+$/u, '')}/placeholders.json`;
    const providerFromRole = role?.llmProvider.trim();
    const modelFromRole = role?.llmModel.trim();
    const redact = this.redactHostConfig();
    return {
      runtime: parseRuntime(this.getSecret('AGENT_RUNTIME')),
      llmProvider: parseProvider(providerFromRole || this.getSetting('llm_provider')),
      llmBaseUrl: this.getSecret('LLM_BASE_URL').trim() || 'https://api.openai.com/v1',
      llmApiKey: this.getSecret('LLM_API_KEY'),
      llmModel: modelFromRole || this.getSetting('llm_model') || 'auto',
      llmAllowedFamilies: parseAllowedFamilyIds(this.getSetting('llm_allowed_models')),
      llmSystemPrompt: this.composeSystemPrompt(role),
      mcpServerPath: resolveMcpServerPath(this.getSecret('MCP_SERVER_PATH')),
      workspace: this.getSecret('AGENT_WORKSPACE').trim() || '/srv/agent/workspace',
      cursorBin: this.getSecret('CURSOR_BIN').trim() || 'agent',
      keys: this.getAgentKeys(),
      sessionsDir,
      placeholderFile: placeholder,
      internalDomains: redact.domains,
      extraHosts: redact.hosts,
      roleSlug: role?.slug ?? '',
      actions: this.getActions(role),
      osticketApiUrl: this.getSecret('OSTICKET_API_URL'),
      osticketApiKey: this.getSecret('OSTICKET_API_KEY'),
      osticketApiKeys: this.getSecret('OSTICKET_API_KEYS'),
      osticketRejectUnauthorized: this.getSecret('OSTICKET_API_REJECT_UNAUTHORIZED') || 'true',
      osticketNotePoster: this.getSecret('OSTICKET_NOTE_POSTER') || 'KI-Agent',
      osticketDefaultName: this.getSecret('OSTICKET_DEFAULT_NAME'),
      osticketDefaultEmail: this.getSecret('OSTICKET_DEFAULT_EMAIL'),
      osticketDefaultTopicId: this.getSecret('OSTICKET_DEFAULT_TOPIC_ID'),
      cursorApiKey: this.getSecret('CURSOR_API_KEY'),
      mcpServers: this.mcpServersForRole(role)
    };
  }

  mcpServersForRole(role?: RoleRecord | null): McpServerLaunch[] {
    const active = role ?? this.getDefaultRole();
    const slugs = [...(active?.resourceSlugs ?? [])];
    if (active?.includeMcpRules && !slugs.includes('osticket-mcp')) {
      slugs.push('osticket-mcp');
    }
    const path = resolveMcpServerPath(this.getSecret('MCP_SERVER_PATH'));
    const servers: McpServerLaunch[] = [];
    const seen = new Set<string>();
    for (const slug of slugs) {
      const resource = this.getResourceBySlug(slug);
      if (!resource || seen.has(resource.slug)) {
        continue;
      }
      if (resource.kind === 'mcp_stdio') {
        const cfg = parseMcpStdioConfig(resource.configJson);
        const launch = resolveStdio(cfg.command, cfg.args, path);
        seen.add(resource.slug);
        servers.push({
          name: resource.slug,
          transport: 'stdio',
          command: launch.command,
          args: launch.args,
          env: this.secretEnv(cfg.envFromSecrets)
        });
        continue;
      }
      if (resource.kind === 'mcp_http') {
        const cfg = parseMcpHttpConfig(resource.configJson);
        if (!cfg.url) {
          continue;
        }
        const headers: Record<string, string> = {};
        for (const item of cfg.headersFromSecrets) {
          const value = this.getSecret(item.secret);
          if (value) {
            headers[item.header] = `${item.prefix ?? ''}${value}`;
          }
        }
        seen.add(resource.slug);
        servers.push({
          name: resource.slug,
          transport: 'http',
          url: cfg.url,
          ...(Object.keys(headers).length ? { headers } : {})
        });
      }
    }
    if (servers.length === 0 && path) {
      servers.push({
        name: 'osticket',
        transport: 'stdio',
        command: process.execPath,
        args: [path],
        env: this.secretEnv([...DEFAULT_MCP_ENV_SECRETS])
      });
    }
    return servers;
  }

  listenConfig(): { host: string; port: number; tlsCert: string; tlsKey: string; sessionsDir: string } {
    return {
      host: this.getSecret('AGENT_HOST').trim() || '0.0.0.0',
      port: parsePort(this.getSecret('AGENT_PORT'), 8788),
      tlsCert: this.getSecret('AGENT_TLS_CERT').trim(),
      tlsKey: this.getSecret('AGENT_TLS_KEY').trim(),
      sessionsDir: this.getSecret('AGENT_SESSIONS_DIR').trim() || '/var/lib/agent-gateway/sessions'
    };
  }

  mcpChildEnv(): Record<string, string> {
    const rt = this.getRuntime();
    const env: Record<string, string> = {};
    for (const [key, value] of Object.entries(process.env)) {
      if (typeof value === 'string') {
        env[key] = value;
      }
    }
    env.OSTICKET_API_URL = rt.osticketApiUrl;
    env.OSTICKET_API_KEY = rt.osticketApiKey;
    env.OSTICKET_API_KEYS = rt.osticketApiKeys;
    env.OSTICKET_API_REJECT_UNAUTHORIZED = rt.osticketRejectUnauthorized;
    env.OSTICKET_NOTE_POSTER = rt.osticketNotePoster;
    env.OSTICKET_DEFAULT_NAME = rt.osticketDefaultName;
    env.OSTICKET_DEFAULT_EMAIL = rt.osticketDefaultEmail;
    env.OSTICKET_DEFAULT_TOPIC_ID = rt.osticketDefaultTopicId;
    env.AGENT_PLACEHOLDER_FILE = rt.placeholderFile;
    return env;
  }

  mcpLaunchEnv(): Record<string, string> {
    const env = this.mcpChildEnv();
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(env)) {
      if (key === 'AGENT_PLACEHOLDER_FILE' || key.startsWith('OSTICKET_')) {
        out[key] = value;
      }
    }
    return out;
  }

  private secretEnv(keys: string[]): Record<string, string> {
    const env: Record<string, string> = {};
    const sessionsDir =
      this.getSecret('AGENT_SESSIONS_DIR').trim() || '/var/lib/agent-gateway/sessions';
    for (const key of keys) {
      let value = this.getSecret(key);
      if (key === 'AGENT_PLACEHOLDER_FILE' && !value.trim()) {
        value = `${sessionsDir.replace(/[/\\]+$/u, '')}/placeholders.json`;
      }
      if (value) {
        env[key] = value;
      }
    }
    return env;
  }

  secretChangeHints(changed: string[]): { mcp: boolean; listen: boolean } {
    return {
      mcp: changed.some((key) => MCP_SECRET_KEYS.includes(key)),
      listen: changed.some((key) => LISTEN_SECRET_KEYS.includes(key))
    };
  }
}

