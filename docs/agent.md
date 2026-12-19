# osTicket assistant agent

Version **1.3.9**. Remote HTTP/WebSocket service that owns the LLM loop and talks to the osTicket MCP server on the same host. Firefox staff use the [`extensions/firefox-addon/`](../extensions/firefox-addon/) add-on; the browser never speaks MCP.

Optional production install on Debian: **[debian-agent-vm.md](./debian-agent-vm.md)**. Requirements and Firefox settings: **[firefox-assistant.md](./firefox-assistant.md)**. Deploy templates: [`agent/deploy/`](../agent/deploy/).

## Protocol (Phase 0 contract)

Transport: **one WebSocket per sidebar session**. JSON text frames only.

- `/v1/session` — default sidebar role
- `/v1/roles/<slug>/session` — that role (API key must be allowed)

Auth: bearer tokens from Admin → **API-Keys** (first-run seed: `AGENT_TOKEN`). HTTP uses `Authorization: Bearer <token>`. WebSocket accepts the same token as `?token=` or a first-frame `auth` message. Compare with a constant-time check. Do not log tokens.

Extra HTTP:

- `GET /v1/health` — unauthenticated `{ "ok": true, "mcp": N }` (`mcp` is the number of tools after permission filtering)
- `GET /v1/roles` — bearer required; only the roles this key may use (the Firefox add-on uses this for the settings dropdown)
- `GET /v1/models` — bearer required; model families the staff sidebar may pick (prefetched on agent start, then the 60-minute admin cache, filtered by the allowlist)
- `GET /v1/actions` — default-role actions
- `GET /v1/roles/<slug>/actions` — actions for that role
- `/admin` — HTML portal (Basic Auth, CSRF, Markdown editor). Pages: roles, API-Keys, **Ressourcen**, actions, settings, secrets, logs, usage. Independent of `/v1/` except for the shared SQLite file. Disabled if no admin password is stored. See [Admin portal](#admin-portal) below.

### Client → server

**auth** (if the token was not passed as a query param)

```json
{ "type": "auth", "token": "<AGENT_TOKEN>" }
```

**user_message**

```json
{
  "type": "user_message",
  "text": "Summarize this ticket",
  "actionId": "summarize_ticket",
  "includeTabContext": true,
  "autoApply": false
}
```

`actionId`, `includeTabContext`, and `autoApply` are optional. If `actionId` is set, the server prepends that action’s prompt. `autoApply: true` skips `ask_confirm` for form fills and non-delete MCP writes. `ticketNumber` binds the turn to the shared per-ticket chat (all staff API keys see the same transcript and resume the same Cursor session).

**set_ticket** (when the sidebar opens a ticket, including before the first message)

```json
{
  "type": "set_ticket",
  "ticketNumber": "680284",
  "transcript": [{ "role": "user", "text": "Bitte zusammenfassen", "author": "Client 01" }]
}
```

`transcript` is optional and only used to seed the shared store if it is still empty (migration from a local-only chat).

**clear_chat**

```json
{ "type": "clear_chat" }
```

Clears the shared ticket transcript for every staff client on that ticket and **drops the Cursor `--resume` id** so the next turn starts a new model context (role pre-prompt and assigned resources are sent again). The ticket’s chosen model is kept. Later turns in the same Cursor session send only the staff message plus a short resume note — not the full infrastructure block.

**set_model** (sidebar model + effort dropdown)

```json
{ "type": "set_model", "slug": "claude-opus-4-8-thinking-high" }
```

Empty `slug` restores the Admin/role default. The value must be a slug from `agent --list-models` (or the LLM provider’s `/models` list). Effort is part of the slug (`-high`, `-thinking-high-fast`, …). Per-ticket chats share the choice because they share the Cursor `--resume` session.

**tool_result** (browser tool finished, or user approved `ask_confirm`)

```json
{
  "type": "tool_result",
  "requestId": "req_1",
  "ok": true,
  "payload": { "url": "https://helpdesk.example.com/scp/tickets.php?id=42", "ticketNumber": "680284" }
}
```

**tool_denied** (user clicked Cancel on `ask_confirm`, or a browser tool was refused)

```json
{ "type": "tool_denied", "requestId": "req_1", "reason": "user_cancelled" }
```

**cancel**

```json
{ "type": "cancel" }
```

### Server → client

**ready**

```json
{
  "type": "ready",
  "sessionId": "sess_1",
  "actions": [
    {
      "id": "summarize_ticket",
      "label": "Summarize this ticket",
      "prompt": "Summarize the current ticket.",
      "includeTabContext": true
    }
  ]
}
```

**model_catalog** (after ready, and after `set_ticket` / `set_model`)

```json
{
  "type": "model_catalog",
  "catalog": {
    "source": "cursor_cli",
    "families": [
      {
        "id": "claude-opus-4-8",
        "name": "Claude Opus 4.8 1M",
        "efforts": [
          { "id": "high", "slug": "claude-opus-4-8-high", "label": "High" },
          { "id": "thinking-high", "slug": "claude-opus-4-8-thinking-high", "label": "Thinking High" }
        ]
      }
    ],
    "selectedSlug": "claude-opus-4-8-thinking-high",
    "allowOverride": true
  }
}
```

**assistant_delta** (streaming token)

```json
{ "type": "assistant_delta", "text": "The ticket is about " }
```

**assistant_done**

```json
{ "type": "assistant_done" }
```

**tool_request** (browser reverse tools only)

```json
{
  "type": "tool_request",
  "requestId": "req_2",
  "name": "browser_get_tab_context",
  "args": {}
}
```

```json
{
  "type": "tool_request",
  "requestId": "req_3",
  "name": "browser_fill_form_fields",
  "args": {
    "fields": [{ "selectorOrName": "response", "value": "Draft reply…" }]
  }
}
```

**tool_progress**

```json
{ "type": "tool_progress", "label": "osticket_get_ticket" }
```

**error** (safe text only — never keys or stack traces)

```json
{ "type": "error", "code": "unauthorized", "message": "Invalid token" }
```

**ask_confirm** (form fills and non-delete MCP writes; not used for deletes)

```json
{
  "type": "ask_confirm",
  "requestId": "req_4",
  "title": "Update ticket",
  "summary": "Call osticket_update_ticket with status Closed"
}
```

Reply with `tool_result` (`ok: true`) or `tool_denied`.

**chat_history** (shared ticket transcript; sent after `set_ticket` and when a colleague updates the same ticket)

```json
{
  "type": "chat_history",
  "ticketNumber": "680284",
  "lines": [
    { "role": "user", "text": "Bitte zusammenfassen", "author": "Client 01" },
    { "role": "assistant", "text": "<p>…</p>" }
  ]
}
```

**chat_presence** (API-key names currently viewing this ticket; after `set_ticket` and when someone joins or leaves)

```json
{
  "type": "chat_presence",
  "ticketNumber": "680284",
  "viewers": [{ "keyId": "k1", "label": "Support" }]
}
```

### Browser tool payloads

`browser_get_tab_context` result:

```json
{
  "url": "https://helpdesk.example.com/scp/tickets.php?id=42",
  "title": "Ticket #680284",
  "ticketNumber": "680284",
  "selectedText": "",
  "fields": [
    {
      "name": "response",
      "id": "response",
      "type": "textarea",
      "label": "Response",
      "value": ""
    }
  ],
  "visibleText": "…"
}
```

`visibleText` is truncated (about 20k characters).

`browser_fill_form_fields` result:

```json
{
  "updated": ["response"],
  "failed": [{ "selectorOrName": "missing", "reason": "not_found" }]
}
```

Types live in [`agent/src/protocol.ts`](../agent/src/protocol.ts). If you add a field, update this document in the same change.

## Run

For a lab process on this machine:

```bash
cd agent
cp .env.example .env
# Set AGENT_TOKEN (required on first start). Optional: ADMIN_PASSWORD for /admin.
# LLM_* for AGENT_RUNTIME=llm, and osTicket URL/key for MCP.
npm install
npm run build
npm start
```

`npm run dev` runs TypeScript via tsx without a prior build.

Health check:

```bash
curl http://127.0.0.1:8788/v1/health
```

WebSocket smoke (token in query):

```bash
npx --yes wscat -c "ws://127.0.0.1:8788/v1/session?token=YOUR_TOKEN"
# or a named role:
# npx --yes wscat -c "ws://127.0.0.1:8788/v1/roles/ticket-staff/session?token=YOUR_TOKEN"
```

Then send:

```json
{ "type": "user_message", "text": "hello" }
```

Bind is `0.0.0.0` by default so staff PCs can reach a remote host. Put TLS in front (reverse proxy). Do not expose the osTicket MCP port.

## Admin portal

`/admin` is the editor after first start. HTTP Basic Auth uses `ADMIN_USER` / `ADMIN_PASSWORD` from SQLite. CSRF on every POST.

**Pages**

| Path | Purpose |
|------|---------|
| `/admin` | Overview: default sidebar role, runtime, recent outbound logs |
| `/admin/roles` | System prompts; attach **Ressourcen**; optional model/provider override |
| `/admin/keys` | Firefox API keys and which roles each key may open |
| `/admin/resources` | External resources: prompt text, inventory, MCP stdio/HTTP, HTTP checks, webhooks. Test availability; roles pick which entries apply |
| `/admin/actions` | Sidebar quick actions |
| `/admin/settings` | Global LLM provider, grouped model/effort dropdowns, and which families staff may pick (vendor groups plus presets: newest, large/small context, fast, Claude/GPT/Gemini/Cursor). Cursor/`/models` list is cached 60 minutes; **Liste neu laden** is admin-only |
| `/admin/secrets` | Credentials and env (empty credential fields keep the current value) |
| `/admin/logs` | Anonymized outbound prompts (`{{IP_n}}`, `{{HOST_n}}`) |
| `/admin/usage` | Token counts per API key (prompt/completion/cache) |

`/admin/fragments` redirects to `/admin/resources` (schema v4 copies old fragments into resources). Schema v5 adds resource `kind`, MCP/HTTP config, and last-check status.

**UI**

- Dark theme by default. A **Hellmodus / Light mode** button at the bottom of the left nav sets cookie `admin_theme` (`light` or `dark`).
- Language selector in the same footer (`admin_lang`): Deutsch, English, Español, Français, Italiano, Polski, Nederlands. Buttons, labels, descriptions, confirms, and flash messages follow that language.

**Delete**

Roles, resources, API keys, and actions can be deleted from the list and the detail page. The last remaining role cannot. Built-in factory prompts seed SQLite on first start and when you click reset on an item that still has a factory template.

## Environment

See [`agent/.env.example`](../agent/.env.example).

The process keeps reading **`AGENT_DB_PATH`** (default `agent/data/agent.sqlite`). On the first start, tokens, LLM/osTicket keys, and built-in factory prompts are copied into that SQLite file. Afterwards the admin portal at `/admin` is the editor; later `.env` changes are not applied. MCP servers are configured under **Ressourcen**, not a hand-edited `mcp.json` or `osticket.env`. For `cursor_cli`, the agent writes a nested workspace `mcp.json` (command/args plus `env` from those secrets) because Cursor starts MCP as its own child.

A dummy database with placeholder secrets is committed at [`agent/fixtures/dummy.sqlite`](../agent/fixtures/dummy.sqlite) (`cd agent && npm run dummy-db` regenerates it). Do not commit a live database.

Before every write the live file is copied to `*.sqlite.prev`; the previous prev becomes `*.sqlite.older`.

| Variable | Purpose |
|----------|---------|
| `AGENT_DB_PATH` | SQLite file (always read) |
| `ADMIN_USER` / `ADMIN_PASSWORD` | First-run seed for `/admin`. Empty password leaves the portal off |
| `AGENT_TOKEN` | First-run seed for Firefox API keys (then Admin → API-Keys). Optional `AGENT_KEYS_FILE` is only read if that JSON still exists |
| `AGENT_HOST` / `AGENT_PORT` | First-run listen address (changing later restarts the process) |
| `AGENT_RUNTIME` | First-run `cursor_cli` or `llm` |
| `AGENT_WORKSPACE` | Cursor CLI project root. First turn writes the SQLite system prompt to `.agent-runtime`; later `--resume` turns keep a short stub so resources are not re-ingested |
| `AGENT_SESSIONS_DIR` | Cursor resume ids and shared ticket chats (`chats/{ticket}.json`; archives `chats/{ticket}-{timestamp}.json` when staff clear the chat) |
| `AGENT_INTERNAL_DOMAINS` | Extra DNS suffixes/hostnames to redact in outbound prompts (plus osTicket URL and resource bodies) |
| `LLM_*` / `OSTICKET_*` | First-run seed; MCP child env is injected from SQLite |

osTicket API keys stay on the server. The agent spawns the MCP process as a stdio child.

Delete tools (`osticket_delete_ticket`, `osticket_delete_kb_article`) are not advertised by the MCP server when the osTicket API key lacks delete permission (or when plugin v2.5.1 is missing). The agent also strips them from the LLM tool list.

## Reverse proxy hint

Terminate TLS and forward `/v1/` (HTTP + WebSocket upgrade) to `http://127.0.0.1:8788`. Forward `/admin` separately (optional IP allow-list). Keep MCP on localhost only.
