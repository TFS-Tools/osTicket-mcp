## mcp-osTicket v2.3.0

Complete release of the generic osTicket MCP server (works with Cursor, Claude Code, and other MCP hosts).

### Package contents
The attached zip includes:

- **mcp-server/** — Node.js MCP server (source + built `dist/`)
- **api-endpoints/** — Companion osTicket API Endpoints plugin (IIS-compatible PATH_INFO fixes included)
- **docs/** — Agent guide, README, changelog

### Highlights
- 21 MCP tools: tickets, bulk search/read, analyze stats, Knowledge Base, subtickets, attachments
- `OSTICKET_API_KEYS` host/IP map with 401 failover
- IPv4-forced HTTP for IP-bound API keys
- Pagination up to 500; no silent response truncation
- Requires API Endpoints plugin v2.4+ (bulk tools need v2.5+)

### Install
1. Deploy `api-endpoints/` to `{osTicket}/include/plugins/api-endpoints` and enable it
2. Configure API key permissions under Admin → Plugins → API Endpoints
3. In `mcp-server/`: copy `.env.example` → `.env`, set URL/keys, run `npm install` (`dist/` is already built)
4. Point your MCP client at `mcp-server/dist/index.js`

See `CHANGELOG.md` for the full list of changes since 2.2.2.
