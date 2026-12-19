# osTicket MCP Server

**Version 2.9.5** — Model Context Protocol server for osTicket. Manage support tickets from Cursor, Claude Code, the Firefox staff sidebar, and any MCP-compatible host.

The companion **API Endpoints** plugin (v2.5.3) lives in [`extensions/api-endpoints/`](./extensions/api-endpoints/). Copy that folder onto the helpdesk server as `plugins/api-endpoints`; there is no separate plugin repository. Firefox add-on source is [`extensions/firefox-addon/`](./extensions/firefox-addon/).

Cursor, Claude Code, and the Firefox sidebar all talk to the same **agent VM**. That host runs this MCP server and the LLM / Cursor CLI loop. Staff PCs do not keep osTicket API keys, `.env` files, or `keys.json`. Secrets live in the agent’s SQLite database on the VM (first-run seed, then the agent — not a file you edit later).

## Documentation

- **[AGENTS.md](./AGENTS.md)** — MCP tool usage for AI assistants
- **[Debian agent VM](./docs/debian-agent-vm.md)** — required host for Cursor, Claude Code, and the Firefox sidebar
- **[Firefox assistant](./docs/firefox-assistant.md)** — staff sidebar add-on (same agent VM)
- **[Agent protocol](./docs/agent.md)** — WebSocket/HTTP contract
- **[Changelog](./CHANGELOG.md)**

## Quick Start

GitHub Releases attach **`mcp-osTicket-*.zip`**: MCP server, agent, API Endpoints plugin, and the AMO-signed Firefox XPI. Unpack and follow `INSTALL.txt` inside. The steps below are the same layout as that archive.

### 1. Install the API plugin on osTicket

Copy [`extensions/api-endpoints/`](./extensions/api-endpoints/) to `{osTicket}/include/plugins/api-endpoints`, enable it, and grant the ticket (and optional KB) permissions this MCP host may use. Plugin **v2.5.1+** adds `GET /api/key-permissions.php` so the MCP server only advertises tools this key may use. Current plugin in this repo is **v2.5.3**. Composer files and `tests/` are for plugin development (`cd extensions/api-endpoints && composer install && vendor/bin/phpunit`); they are not required on the osTicket host.

Create an osTicket API key whose **IP allow-list is the agent VM**. `OSTICKET_API_URL` must be HTTPS. Store that key on the VM with the rest of the agent secrets — do not put it in the git clone, a project `.env`, or `keys.json`.

### 2. Install the Debian agent VM

Required for **Cursor**, **Claude Code**, and the **Firefox sidebar**. Guide: [docs/debian-agent-vm.md](./docs/debian-agent-vm.md). Deploy templates: [`agent/deploy/`](./agent/deploy/). GitHub Releases ship the same tree as `mcp-osTicket-*.zip`.

On that VM you build this repo (`npm run build` at the root **and** in `agent/`), run the agent, and let it spawn MCP. Cursor CLI on the VM gets a generated workspace `mcp.json` (including `env` from SQLite). Firefox staff only enter the agent HTTPS URL and their add-on token.

### 3. Connect the clients

**Cursor / Claude Code** run against the agent on the VM (`AGENT_RUNTIME=cursor_cli` or the LLM loop). They do not use a local stdio MCP with keys in a file.

**Firefox sidebar** (140+ desktop / 142+ Android): install the AMO-signed [`extensions/firefox-addon/release/osticket-assistant-1.3.9.xpi`](./extensions/firefox-addon/release/osticket-assistant-1.3.9.xpi). Existing 1.1.0–1.3.8 installs update to **1.3.9** from the same feed. Ticket chat follows tab switch, URL, title, and load of the focused staff tab (osTicket often POSTs to the same `tickets.php`). For development, load `extensions/firefox-addon/dist/manifest.json` via `about:debugging`. In the add-on, set the agent HTTPS URL, the staff token, and the osTicket staff origin; pick a role from the dropdown. Details: [docs/firefox-assistant.md](./docs/firefox-assistant.md).

## Requirements

- **Debian agent VM** (Node.js 18+) running this MCP server and the agent
- **osTicket instance** with REST API enabled
- **[API Endpoints Plugin](./extensions/api-endpoints/)** installed on osTicket
- **One osTicket API key** whose source IP is the agent VM, stored in the agent’s SQLite secrets (not in a local file)

`OSTICKET_API_URL` must be HTTPS.

## License

- MCP server: MIT — see [LICENSE](./LICENSE)
- Bundled `extensions/api-endpoints/` plugin: GPL-2.0 (compatible with osTicket) — see [extensions/api-endpoints/LICENSE](./extensions/api-endpoints/LICENSE)

## Maintainers

**Fork:** [@TFS-Tools](https://github.com/TFS-Tools) — [osTicket-mcp](https://github.com/TFS-Tools/osTicket-mcp)

**Upstream MCP / plugin origins:** Markus Michalski
