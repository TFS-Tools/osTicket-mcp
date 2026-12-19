## mcp-osTicket v2.4.0

Complete single-package release from `main` (MCP server + companion API Endpoints plugin).

### Zip layout
- **mcp-server/** — Node MCP server (source + built `dist/`)
- **api-endpoints/** — osTicket plugin (KB, bulk get/search/analyze, IIS PATH_INFO fixes)
- **docs/** — AGENTS.md, skill, README, changelog

### Since 2.3.0
- Bundled `api-endpoints/` into the repo
- Docs point at knightofdemons forks
- Feature branches removed; only `main` remains

### Install
1. Deploy `api-endpoints/` to `{osTicket}/include/plugins/api-endpoints` and enable it
2. Configure API key permissions (Admin → Plugins → API Endpoints)
3. In `mcp-server/`: copy `.env.example` → `.env`, set URL/keys, `npm install`
4. Point your MCP client at `mcp-server/dist/index.js`
