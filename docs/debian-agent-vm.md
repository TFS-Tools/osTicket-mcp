# Debian VM: osTicket Assistant agent

This VM is the **required** host for Cursor, Claude Code, and the Firefox sidebar. It runs the **agent** (LLM or Cursor CLI) and this repository’s MCP server. Staff PCs do not run MCP and do not store osTicket API keys.

Template files live in [`agent/deploy/`](../agent/deploy/). They use example hostnames only (`helpdesk.example.com`, `agent.example.internal`). Replace them on the VM; do not commit real URLs, tokens, or network maps.

## Requirements

**VM**

- Debian 12 or newer (other systemd distros work with small path changes)
- 2 vCPU, 4 GiB RAM, 20 GiB disk is enough for the `llm` runtime
- Outbound HTTPS to osTicket and to your LLM provider
- Inbound HTTPS (443) or 8788 from staff PCs, plus a DNS name those PCs resolve
- A TLS certificate staff Firefox trusts (internal CA or public CA)

**Software on the VM**

- Node.js 18+ (20 LTS recommended), plus `python3`, `make`, and `g++` so `better-sqlite3` can compile if no prebuild exists
- This git clone **or** the GitHub release zip (`mcp-osTicket-*.zip`), built (`npm run build` at the repo root **and** in `agent/`)
- systemd unit from `agent/deploy/osticket-assistant-agent.service` (production hosts often install the agent at `/opt/agent-gateway` and the MCP server at `/opt/osticket-mcp`)

**Accounts and keys (you create these; they are not in the repo)**

- osTicket API key whose **IP allow-list includes this VM**
- LLM provider base URL, model id, and API key **or** a Cursor CLI install if you set `AGENT_RUNTIME=cursor_cli`
- Long random **staff token(s)** for the Firefox add-on (stored in agent SQLite; first start can seed `AGENT_TOKEN`)

**Helpdesk**

- API Endpoints plugin from [`extensions/api-endpoints/`](../extensions/api-endpoints/) enabled (**v2.5.1+** for `GET /api/key-permissions.php`), with ticket (and optional KB) permissions on that API key. Copy that folder to `{osTicket}/include/plugins/api-endpoints`. The MCP server does not advertise tools the key must not use.

**Staff PCs**

- Firefox 140+ on desktop (142+ on Android)
- Add-on XPI from [`extensions/firefox-addon/release/`](../extensions/firefox-addon/release/) (AMO-signed **1.3.9**) or [`extensions/firefox-addon/release/archive/`](../extensions/firefox-addon/release/archive/) (older signed builds). `.xpi` files are always AMO-signed.
- Network path to the agent hostname over HTTPS

## Recommended layout

| Path | Purpose |
|------|---------|
| `/opt/osticket-mcp` | MCP stdio server (`dist/index.js`) |
| `/opt/agent-gateway` | Agent gateway (`dist/index.js`) |
| `/etc/agent-gateway/agent.env` | First-run seed (`AGENT_DB_PATH` stays in env). Do **not** keep `osticket.env` or `keys.json` after seed |
| `/var/lib/agent-gateway/agent.sqlite` | Runtime config, secrets, **Ressourcen** (including MCP launch config), API-Keys, logs, token usage |
| `/var/lib/agent-gateway/agent.sqlite.prev` | Previous live copy (rotated before each write) |
| `/var/lib/agent-gateway/agent.sqlite.older` | Copy before that |
| `/var/lib/agent-gateway/sessions` | Per-token Cursor resume files |
| `/var/lib/agent-gateway/sessions/chats` | Shared ticket chats: `{ticket}.json`, archives `{ticket}-{timestamp}.json` |
| `/srv/agent/workspace` | Workspace for `cursor_cli` runtime (optional). Nested `.cursor/mcp.json` is generated from SQLite resources, including `env` from secrets |

The unit file binds the Node process to `127.0.0.1:8788` via `agent.env.example`. Put **nginx** (or another proxy) on 443 and forward `/v1/` including WebSocket upgrades. See `agent/deploy/nginx-agent.conf.example`.

You can skip nginx and set `AGENT_HOST=0.0.0.0` plus `AGENT_TLS_CERT` / `AGENT_TLS_KEY` instead.

A single clone of this repository can live at `/opt/osticket-mcp` with the agent in `agent/`; production often splits MCP and agent as in the table.

## Install

As root, from a clone of this repo **or** from the GitHub release zip (`mcp-osTicket-*.zip`; unpack so `/opt/osticket-mcp` contains `package.json` and `agent/`):

```bash
git clone https://github.com/TFS-Tools/osTicket-mcp.git /opt/osticket-mcp
# or: unzip mcp-osTicket-2.9.3.zip && rsync -a mcp-osTicket-2.9.3/ /opt/osticket-mcp/
cd /opt/osticket-mcp
sudo bash agent/deploy/install.sh
```

The script installs Node.js if missing, creates a system user `agent`, copies example env, builds the MCP server and the agent, and enables the systemd service. It does **not** start the service until you edit secrets.

Then:

```bash
# First-run seed only (osTicket URL/key, staff token, LLM or Cursor). Then SQLite owns secrets.
editor /etc/agent-gateway/agent.env
chmod 640 /etc/agent-gateway/agent.env

# TLS reverse proxy (example)
# cp /opt/osticket-mcp/agent/deploy/nginx-agent.conf.example /etc/nginx/sites-available/osticket-assistant
# ... enable site, install certificates, nginx -t && systemctl reload nginx

systemctl start osticket-assistant-agent
curl -fsS http://127.0.0.1:8788/v1/health
# {"ok":true,"mcp":N}
```

Confirm from a staff PC (replace host):

```bash
curl -fsS https://agent.example.internal/v1/health
```

If health works but the sidebar does not, check that `/v1/session` (and `/v1/roles/`) are proxied with HTTP/1.1 Upgrade (WebSocket) and that the add-on token matches a staff token stored on the agent.

## Runtime choice

`AGENT_RUNTIME=llm` (default in `agent.env.example`) uses the built-in OpenAI-compatible or Anthropic loop and spawns the MCP stdio server from the role’s MCP resources in SQLite.

`AGENT_RUNTIME=cursor_cli` spawns Cursor’s CLI (`CURSOR_BIN`, default `agent`) in an isolated subdirectory `AGENT_WORKSPACE/.agent-runtime`. The first turn of a chat session writes the SQLite system prompt and assigned resources into that workspace; later `--resume` turns send only the staff message plus a short note. Install and sign in that CLI yourself. The nested workspace `mcp.json` is generated from enabled MCP resources. Cursor starts MCP as its own child and does not inherit the gateway process environment, so that file also gets `env` values from SQLite secrets (mode `0640`, not a hand-edited credential file). The model catalog is prefetched on agent start so the sidebar picker is filled without opening settings.

## Firewall

Allow staff networks to **443** (or 8788 if you expose the Node port). Do **not** expose the MCP stdio process; it is a child of the agent. osTicket’s HTTP API should stay on its own host.

## Firefox

See [firefox-assistant.md](./firefox-assistant.md). Agent base URL is the public HTTPS origin of this VM (no trailing `/v1`). The token is a staff secret stored on the agent. The add-on then loads the roles that token may use and offers them as a dropdown. Ticket chats are shared across staff; the sidebar shows which token names currently have that ticket open. Opening a ticket (including POST to the same `tickets.php`) or switching the staff tab switches the sidebar chat.

## Updates

On the VM:

```bash
cd /opt/osticket-mcp
git pull
npm install && npm run build
cd agent && npm install && npm run build
systemctl restart osticket-assistant-agent
```

If you installed from the GitHub zip instead of git:

```bash
unzip mcp-osTicket-2.9.3.zip
rsync -a --exclude node_modules --exclude dist mcp-osTicket-2.9.3/ /opt/osticket-mcp/
cd /opt/osticket-mcp
npm install && npm run build
cd agent && npm install && npm run build
systemctl restart osticket-assistant-agent
```

If the agent is installed at `/opt/agent-gateway`, rsync `agent/dist` there (and keep `/opt/agent-gateway/.env`) instead of restarting from the clone path.

The add-on checks the update feed on GitHub when `update_url` is present. Canonical feed: [`extensions/firefox-addon/release/osticket-assistent_updates.json`](../extensions/firefox-addon/release/osticket-assistent_updates.json). Signed 1.1.0–1.3.9 still fetch [`extensions/osticket-assistent_updates.json`](../extensions/osticket-assistent_updates.json). That only works if the repository is public. Current signed package: [`extensions/firefox-addon/release/osticket-assistant-1.3.9.xpi`](../extensions/firefox-addon/release/osticket-assistant-1.3.9.xpi). Older signed XPIs stay under [`extensions/firefox-addon/release/archive/`](../extensions/firefox-addon/release/archive/). `npm run pack` does not write `.xpi` files.
