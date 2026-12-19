# Firefox osTicket Assistant

Staff can chat about tickets from a **Firefox sidebar** on the same **agent VM** that Cursor and Claude Code use. The add-on is a thin client. The agent owns the LLM / Cursor CLI loop and this repo’s osTicket MCP server. The browser never calls MCP or LLM APIs and never holds osTicket API keys.

## What you need

| Piece | Where | Notes |
|------|--------|--------|
| osTicket + **API Endpoints** plugin | Helpdesk server | Same plugin as the MCP server ([`extensions/api-endpoints/`](../extensions/api-endpoints/)) |
| osTicket **API key** bound to the **agent VM IP** | Helpdesk (stored in agent SQLite) | The VM is the HTTP client, not the staff PC |
| **Agent** (`agent/`) | Debian VM (typical) | Node.js 18+, SQLite config, LLM key **or** Cursor CLI |
| **Firefox 140+** + add-on | Each staff PC | Settings: agent URL, staff token, role from the dropdown, osTicket staff origin |
| TLS | In front of the agent | Firefox HTTPS-Only / `wss://` need a trusted certificate |

Not required on staff PCs: Node, MCP, LLM keys, osTicket API keys.

## Architecture

```
Staff Firefox sidebar  --HTTPS/WSS-->  Agent VM  --stdio MCP-->  this repo’s dist/index.js
                                           |                         |
                                           +-- LLM provider API      +-- osTicket HTTPS API
                                           +-- optional page tools back to the open ticket tab
```

Ticket chats are stored on the agent **per ticket number**, not per staff API key (`{AGENT_SESSIONS_DIR}/chats/{ticket}.json`; clearing a chat writes `{ticket}-{timestamp}.json` in the same folder). Any colleague who opens the same ticket sees the same sidebar transcript and continues the same Cursor session. The sidebar lists the API-key **names** that currently have that ticket open. The first message of a chat sends the role prompt and assigned resources; later messages resume without that preamble. **Chat leeren** starts a new Cursor session (`--resume` is dropped) so the preamble is sent again. The model picker is filled from the agent catalog (prefetched on start), not only after someone opens Admin → Settings.

The sidebar binds that shared chat to the **focused staff tab**. It refreshes on tab switch, URL change, title change, and when that tab finishes loading (osTicket often POSTs to the same `tickets.php`, so the URL may not change). The reload button next to close still forces a refresh. Background tabs are ignored.

The agent chooses the **role** (system prompt, actions) from the WebSocket path. `/v1/session` is the default sidebar role. `/v1/roles/<slug>/session` selects that role; the staff token must be allowed to use it.

Delete tools are not advertised to the model when the osTicket API key lacks delete permission (or when plugin v2.5.1 is missing).

## Docs

- **[Debian VM setup](./debian-agent-vm.md)** — required agent host (Cursor, Claude Code, and Firefox)
- **[Agent protocol](./agent.md)** — WebSocket/HTTP contract and environment
- Packed XPI: [`extensions/firefox-addon/release/`](../extensions/firefox-addon/release/) (current) and [`extensions/firefox-addon/release/archive/`](../extensions/firefox-addon/release/archive/) (older). `.xpi` files are AMO-signed; do not generate or overwrite them. Unsigned store archives in `archive/` use `*_unsigned.zip` or `*-source.zip`.
- Full install zip: GitHub Releases `mcp-osTicket-*.zip` (`npm run pack:release` writes into the sibling `releases/` folder next to this clone)
- Update feed: [`extensions/firefox-addon/release/osticket-assistent_updates.json`](../extensions/firefox-addon/release/osticket-assistent_updates.json). Signed 1.1.0–1.3.9 still request [`extensions/osticket-assistent_updates.json`](../extensions/osticket-assistent_updates.json) (that `update_url` is frozen in those XPIs), so the old path stays as an identical copy.

## Packages and AMO

Current staff package is AMO-signed **1.3.9** at `extensions/firefox-addon/release/osticket-assistant-1.3.9.xpi`. Signed 1.1.0–1.3.8 stay under `extensions/firefox-addon/release/archive/` for the update feed.

`npm run pack` in `extensions/firefox-addon/` writes zip + source zip into `extensions/firefox-addon/release/` only — never an `.xpi`.

AMO source rebuild (from the source zip, which contains this file as `README.md`):

1. Node.js 18.18+ (20 LTS recommended), npm 9+
2. `npm ci` then `npm run pack`
3. Compare `artifacts/osticket-assistant-1.3.9.zip` to the AMO upload (`manifest.json`, `background.js`, `sidebar.js`, `options.js`, HTML/CSS, `icons/`; no `.map`, no generated `.xpi`)

`npm run build` fills `dist/` for `about:debugging` (`Load Temporary Add-on` → `dist/manifest.json`).

## Permissions

Requested up front: `storage`, `tabs`, `scripting`, `downloads`. Host access for the agent and osTicket origins is optional and granted from the settings page. If chat says `configure_osticket_origin` or `no_osticket_tab`, set the staff origin (and `/scp` prefix) and grant that host permission.

## Staff add-on settings

After the agent is up:

1. Install the add-on (signed XPI or `extensions/firefox-addon/dist` via `about:debugging`). Firefox **140+** desktop / **142+** Android.
2. Open add-on settings. **Language** defaults to English and is stored in this browser.
3. Set **Agent base URL** to the VM origin (`https://agent.example.internal`), without `/v1`.
4. Set **Agent token** to the staff token from the agent (SQLite; first-run can seed `AGENT_TOKEN`).
5. Choose a **role** from the dropdown. The add-on asks the agent (`GET /v1/roles`) and lists only the roles this token may use. There is no free-text slug or API path.
6. Set **osTicket staff origin** (e.g. `https://helpdesk.example.com`) and path prefix `/scp`.
7. Save so Firefox asks for host permissions.

Do not put company-specific hostnames or tokens into git. Outbound prompts replace internal IPs and hostnames with `{{IP_n}}` / `{{HOST_n}}`. Logs live in SQLite on the VM, not in files on the staff PC.
