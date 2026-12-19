export const SCHEMA_V1 = `
CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS roles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS role_revisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL,
  system_prompt TEXT NOT NULL,
  llm_provider TEXT NOT NULL DEFAULT '',
  llm_model TEXT NOT NULL DEFAULT '',
  include_mcp_rules INTEGER NOT NULL DEFAULT 1,
  resource_slugs TEXT NOT NULL DEFAULT '[]',
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL DEFAULT 'admin',
  UNIQUE(role_id, revision)
);

CREATE TABLE IF NOT EXISTS fragments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS fragment_revisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fragment_id INTEGER NOT NULL REFERENCES fragments(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL,
  body TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL DEFAULT 'admin',
  UNIQUE(fragment_id, revision)
);

CREATE TABLE IF NOT EXISTS resources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS resource_revisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  resource_id INTEGER NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL,
  body TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL DEFAULT 'admin',
  UNIQUE(resource_id, revision)
);

CREATE TABLE IF NOT EXISTS actions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  role_id INTEGER REFERENCES roles(id) ON DELETE SET NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS action_revisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  action_id INTEGER NOT NULL REFERENCES actions(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL,
  label TEXT NOT NULL,
  prompt TEXT NOT NULL,
  include_tab_context INTEGER NOT NULL DEFAULT 1,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL DEFAULT 'admin',
  UNIQUE(action_id, revision)
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS setting_revisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  setting_key TEXT NOT NULL REFERENCES settings(key),
  revision INTEGER NOT NULL,
  value TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL DEFAULT 'admin',
  UNIQUE(setting_key, revision)
);

CREATE TABLE IF NOT EXISTS secrets (
  key TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('credential', 'env')),
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS secret_revisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  secret_key TEXT NOT NULL REFERENCES secrets(key),
  revision INTEGER NOT NULL,
  value TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL DEFAULT 'admin',
  UNIQUE(secret_key, revision)
);

CREATE TABLE IF NOT EXISTS outbound_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL,
  dest TEXT NOT NULL,
  ticket TEXT NOT NULL,
  prompt TEXT NOT NULL,
  placeholders_json TEXT NOT NULL DEFAULT '[]',
  session_id TEXT NOT NULL DEFAULT '',
  role_slug TEXT NOT NULL DEFAULT '',
  key_id TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_outbound_logs_created ON outbound_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_outbound_logs_ticket ON outbound_logs(ticket);
`;

export const SCHEMA_V3 = `
ALTER TABLE outbound_logs ADD COLUMN prompt_tokens INTEGER NOT NULL DEFAULT 0;
ALTER TABLE outbound_logs ADD COLUMN completion_tokens INTEGER NOT NULL DEFAULT 0;
ALTER TABLE outbound_logs ADD COLUMN cache_read_tokens INTEGER NOT NULL DEFAULT 0;
ALTER TABLE outbound_logs ADD COLUMN cache_write_tokens INTEGER NOT NULL DEFAULT 0;
ALTER TABLE outbound_logs ADD COLUMN total_tokens INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_outbound_logs_key ON outbound_logs(key_id);
`;

export const SCHEMA_V5 = `
ALTER TABLE resources ADD COLUMN kind TEXT NOT NULL DEFAULT 'prompt';
ALTER TABLE resources ADD COLUMN last_check_at TEXT NOT NULL DEFAULT '';
ALTER TABLE resources ADD COLUMN last_check_ok INTEGER;
ALTER TABLE resources ADD COLUMN last_check_detail TEXT NOT NULL DEFAULT '';
ALTER TABLE resource_revisions ADD COLUMN kind TEXT NOT NULL DEFAULT 'prompt';
ALTER TABLE resource_revisions ADD COLUMN config_json TEXT NOT NULL DEFAULT '{}';
`;

export const SCHEMA_V2 = `
CREATE TABLE IF NOT EXISTS api_keys (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  secret TEXT NOT NULL UNIQUE,
  enabled INTEGER NOT NULL DEFAULT 1,
  allow_all_roles INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL DEFAULT 'admin',
  note TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS api_key_roles (
  key_id INTEGER NOT NULL REFERENCES api_keys(id) ON DELETE CASCADE,
  role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  PRIMARY KEY (key_id, role_id)
);
`;
