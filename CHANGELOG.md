# Changelog

Notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).
New work goes into a dated version section. Package versions (`package.json`, agent, add-on) bump with that section.

---

## [2.9.5] - 2026-12-19

### Fixed
- API Endpoints plugin **2.5.3**: see [`extensions/api-endpoints/CHANGELOG.md`](./extensions/api-endpoints/CHANGELOG.md). Name lookups with umlauts, JSON body validation, PHP error handling, staff notes, and the API key admin form.

### Changed
- All repository links (update URL of the Firefox add-on, both update feeds, docs, plugin metadata, changelog links) point to the new repository `TFS-Tools/osTicket-mcp`. The add-on needs a new AMO signing before staff get the new `update_url`. Signed 1.1.0–1.3.9 keep the old feed path.
- Example IP addresses in comments, `.env.example`, the nginx example and test data use documentation ranges (192.0.2.x).

### Removed
- `archive/` folder (old plugin copies) and the release zips `mcp-osTicket-v2.3.0.zip` and `mcp-osTicket-v2.4.0.zip`.

---

## [2.9.4] - 2026-09-12

### Changed
- Extensions layout: Firefox add-on source is [`extensions/firefox-addon/`](./extensions/firefox-addon/); AMO-signed XPIs and the update feed live in [`extensions/firefox-addon/release/`](./extensions/firefox-addon/release/). The API Endpoints plugin is [`extensions/api-endpoints/`](./extensions/api-endpoints/) (copy onto osTicket as `plugins/api-endpoints`). Source `update_url` is `extensions/firefox-addon/release/osticket-assistent_updates.json`. Signed 1.1.0–1.3.9 still fetch `extensions/osticket-assistent_updates.json`, which stays as an identical copy. `update_link` values point at `extensions/firefox-addon/release/`.
- Product zip (`npm run pack:release`) is built by `../releases/pack-release.mjs` into the sibling `releases/` folder next to this clone, not into the git tree. GitHub Releases attach **`mcp-osTicket-2.9.4.zip`**.
- One root [`AGENTS.md`](./AGENTS.md) for assistants (tools, errors, how to develop). README no longer repeats the tool tables.
- Nested `README.md` files are gone. Human docs live in [`docs/`](./docs/) (`agent.md`, `firefox-assistant.md`, `debian-agent-vm.md`) plus the root README.

### Removed
- Dead `examples/metadata-usage.ts` (old MySQL/SSH metadata demo; those classes are not in this repo).
- MCP evaluation harness `evaluation.xml`.
- Duplicate agent/contributor files: Cursor `SKILL.md`, root and plugin `CONTRIBUTING.md`, `VERSION.txt` (version lives in `package.json`).

---

## [2.9.3] - 2026-09-12

### Fixed
- Firefox add-on **1.3.9**: ticket chat follows the active staff tab again when opening a ticket. osTicket often keeps the same `tickets.php` URL and only changes the title (POST). The sidebar now refreshes on tab switch, URL change, title change, and top-level `complete` of the focused tab (plus a short follow-up after load). It does not watch `complete` on background tabs. AMO-signed **1.3.9** is the current staff package on the update feed; signed **1.3.8** stays listed under `extensions/firefox-addon/release/archive/`.

### Changed
- Docs (root README, Firefox/Debian guides, add-on READMEs) describe that ticket watch behaviour. Unsigned zip and source zip remain available for AMO verification (`npm run pack` never writes `.xpi`).
- GitHub Releases attach **`mcp-osTicket-2.9.3.zip`** (`npm run pack:release`): MCP server, agent, API Endpoints plugin, and the AMO-signed Firefox XPI. The add-on-only zip is no longer the product archive.

---

## [2.9.2] - 2026-09-11

### Fixed
- Agent **1.3.8**: the Firefox sidebar loads the Cursor/LLM model catalog itself (and the agent prefetches it on start). After a restart the picker no longer stays on `auto` / the admin default until someone opens Admin → Settings. Empty `--list-models` results are not cached; ANSI color codes are stripped.

### Changed
- Firefox add-on **1.3.8**: ticket context refreshes only when the active page URL changes (or via the new reload button), not on every tab `complete` event. The “osTicket Assistant” heading is removed; reload and close sit at the top right. The AMO-signed **1.3.8** XPI is the current staff package and is listed on the update feed. `npm run pack` writes only the unsigned zip and source zip; `.xpi` files are AMO-signed and must not be generated or overwritten.
- Agent **1.3.9**: Cursor CLI sends the role pre-prompt and assigned resources (including infrastructure) only on the first turn of a chat session. Later turns send the staff message plus a short resume note. The agent is told to ask when facts are missing or only a probability. Repeat sidebar prompts no longer re-attach the full anonymized infrastructure block on `--resume`.
- Root README and Debian/Firefox guides describe the agent VM as required for Cursor, Claude Code, and the sidebar. Secrets stay in SQLite, not in client `.env` / `keys.json` files.

---

## [2.9.1] - 2026-09-11

### Fixed
- Agent **1.3.7**: Cursor CLI workspaces write osTicket secrets into generated `mcp.json` `env`. Without that, the sidebar agent started MCP with no API URL/key (`Connection failed`) and could not save notes or ticket updates. A failed `agent mcp enable` is no longer stamped as success.

### Changed
- Firefox current package is unsigned **1.3.7** in `extensions/release/`. AMO-signed **1.3.0** on the update feed now points at `extensions/release/archive/osticket-assistant-1.3.0.xpi`.

---

## [2.9.0] - 2026-09-11

### Added
- Agent **1.3.4**: Admin model lists nest versions under each vendor (oldest first; within a version small/fast before large/newest)
- Agent **1.3.3**: Admin settings group models by vendor (Anthropic, OpenAI, Google, Cursor, …) and offer presets (newest, large/small context, fast, Claude, GPT, Gemini, Cursor)
- Firefox add-on **1.3.5**: UI language (English, Deutsch, Español, Français, Italiano, Polski, Nederlands) in settings and the sidebar. Choice is stored in the browser; default is English
- Agent **1.3.1**: Admin settings can allowlist which model families staff may pick in the sidebar. Empty / “all models” keeps the previous full catalog. The default model stays available even if unchecked
- Agent **1.3.0**: Admin settings (and role override) pick the Cursor CLI / LLM model from a live dropdown, with a second dropdown for effort (`--model` slug such as `claude-opus-4-8-thinking-high`). Firefox add-on **1.3.2** can change the model for the current ticket chat
- `GET /v1/models`: Firefox add-on reads the allowed staff catalog from the agent (no Cursor CLI from the client)

### Changed
- Ticket-Staff, Nutzer-direkt, MCP-Regeln and factory quick actions answer with problem + suggested fix only; they no longer repeat ticket status, requester, or other header fields already visible on the ticket
- Cursor CLI turns pass `--model` from the admin/role/chat selection instead of ignoring it
- Agent **1.3.2**: Cursor/`agent --list-models` (and LLM `/models`) is cached for **60 minutes**. Only Admin → Einstellungen (page load after TTL, or **Liste neu laden**) refreshes it. Staff sessions use that cache plus the allowlist
- Agent **1.3.5** / Firefox add-on **1.3.6**: unused APIs removed after they were unused by callers
- New work goes into the current dated version (package.json, agent, and add-on versions bump with the change)
- API Endpoints plugin **2.5.2**: create-ticket validation uses `TicketValidatorService` directly
- Agent **1.3.6**: Admin allowlist shows version groups side by side; models under each version stay in a vertical list
- Firefox add-on **1.3.7**: Android `strict_min_version` 142 so `data_collection_permissions` is supported; settings/sidebar i18n no longer assign `innerHTML`

### Deprecated
- `/admin/fragments` still redirects to `/admin/resources` (schema v4). Use the resources URL; fragment tables stay only so existing SQLite files can migrate

### Removed
- Unused wire-protocol constants `PROTOCOL_VERSION`, `CLIENT_MESSAGE_TYPES`, `SERVER_MESSAGE_TYPES`
- Unused `AnonymizerOptions` and `isMcpKind`
- Unused `AgentStore` fragment CRUD (`listFragments`, `getFragment`, `getFragmentBySlug`, `createFragment`, `updateFragment`, `restoreFragment`, `listFragmentRevisions`) and the generic named-doc helpers that only those methods used
- Unused admin i18n keys `nav.fragments` and `fragments.intro`
- Unused Firefox sidebar messages `get_state` and `use_attachment` (the sidebar already snapshots on connect and sends attachments as `user_message`)
- Unused `internalTldList`
- Deprecated API-Endpoints validation wrappers on `ExtendedTicketApiController` (`validateFormat`, `isMarkdownPluginActive`, `validateDepartmentId`, `validateParentTicketId`, `validateTopicId`, `validateStatusId`, `validateSlaId`, `validateStaffId`) and unused `requireUpdatePermission`. Callers use `TicketValidatorService` / `PermissionChecker`

### Fixed
- Firefox add-on **1.3.4**: sidebar loads allowed models from `GET /v1/models`
- Firefox add-on **1.3.3**: “Ins Antwortfeld” / “In interne Notiz” no longer click osTicket’s Print menu (“Thread + Internal Notes”), so the ticket PDF is not downloaded and Firefox does not ask to leave the page after inserting the text

### Security
- Nothing yet

## [2.8.0] - 2026-09-10

### Added
- Firefox add-on **1.3.1**: settings load only the roles the API key may use (`GET /v1/roles`) and offer them as a dropdown. No free-text slug or API path. Unsigned packages in [`extensions/release/`](./extensions/release/); the update feed stays on AMO-signed 1.3.0 until 1.3.1 is signed
- Agent CORS / `OPTIONS /v1/*` so the Firefox settings page can list roles

### Changed
- Combined `extension/` and `extensions/` into [`extensions/`](./extensions/): [`src/`](./extensions/src/) for add-on source, [`release/`](./extensions/release/) for packages. The Firefox `update_url` stays at `extensions/osticket-assistent_updates.json`; XPI `update_link`s now point at `extensions/release/`
- Built-in factory prompts live in the agent and seed SQLite; runtime config is only `/admin`
- Agent package **1.2.0**

### Deprecated
- Nothing yet

### Removed
- Top-level `agent-rules/` and `agent-logs/` (prompts and outbound logs are SQLite)

### Fixed
- Agent answers `OPTIONS /v1/*` with CORS headers so the Firefox settings page can load `GET /v1/roles`

### Security
- Nothing yet

## [2.7.0] - 2026-09-10

### Added
- MCP hides tools the osTicket API key must not use (plugin **2.5.1** `GET /api/key-permissions.php`). Without that endpoint, delete tools stay hidden
- Typed **Ressourcen**: prompt, inventory, MCP stdio, MCP HTTP, HTTP check, webhook, with availability test and status (schema v5)
- Firefox add-on **1.3.0** (AMO-signed XPI in [`extensions/release/`](./extensions/release/)): sidebar shows which API-key names currently have the shared ticket chat open. The self-hosted update feed lists 1.1.0, 1.2.0, and 1.3.0
- Admin usage page (`/admin/usage`) with prompt/completion/cache tokens per API key
- Admin UI languages: Deutsch, English, Español, Français, Italiano, Polski, Nederlands (cookie `admin_lang`)
- Light/dark theme toggle in the admin nav footer (cookie `admin_theme`; **dark is the default**)
- Delete controls on roles, resources, API keys, and actions (list and detail). The last remaining role cannot be removed

### Changed
- Empty add-on role slug uses `/v1/session` with the default role only if that API key may use it; otherwise the key’s only assigned role
- Cursor CLI runs in an isolated workspace (`AGENT_WORKSPACE/.agent-runtime`) so `agent-rules/ticket-staff.md` is not injected as extra project context
- Outbound anonymization also redacts internal hostnames and domains (including `.vpn`), not only IP addresses
- Admin **Fragmente** are merged into **Ressourcen** (schema v4). Tool notes, inventory, MCP servers, and other attachments live there; roles select which entries apply
- Language selector moved to the bottom of the left admin nav, next to the theme button
- Admin chrome (buttons, labels, descriptions, confirms, secret names, flash messages) follows the selected language, not only the navigation
- MCP launch config lives in SQLite resources; Cursor `mcp.json` is generated. Add-on tokens live in Admin → API-Keys
- Deploy templates use `/opt/osticket-mcp` (MCP) and `/opt/agent-gateway` (agent)
- Agent package **1.1.0**
- Add-on packages live in [`extensions/release/`](./extensions/release/) (current) and [`extensions/release/archive/`](./extensions/release/archive/) (older signed builds). The Firefox update feed stays at [`extensions/osticket-assistent_updates.json`](./extensions/osticket-assistent_updates.json)

### Deprecated
- Nothing yet

### Removed
- Separate Fragmente admin page. `/admin/fragments` redirects to `/admin/resources`
- Runtime use of `/etc/agent-gateway/osticket.env`, `keys.json`, and workspace `mcp.json` as sources of truth

### Fixed
- Outbound logs now store token counts from Cursor CLI `result.usage` and LLM `usage` chunks
- **Chat leeren** drops the Cursor `--resume` id so the next turn starts a new model context

### Security
- Hostnames from the osTicket URL and inventory resources are treated as internal and replaced with `{{HOST_n}}` before the prompt leaves the host

## [2.6.0] - 2026-09-10

### Added
- Agent SQLite config (`AGENT_DB_PATH`) with versioned roles, fragments, resources, actions, settings, secrets, outbound logs, and Firefox API keys
- HTML admin portal at `/admin` (Basic Auth, CSRF, Markdown editor) including **API-Keys** with per-role permissions
- Role-specific agent endpoints `/v1/roles/:slug/session` and `/v1/roles/:slug/actions` (`GET /v1/roles` lists what a key may use)
- Rotating SQLite backups before each write: live file plus `.prev` and `.older`
- Shared Firefox ticket chats (one transcript and Cursor session per ticket)
- Firefox add-on **1.2.0** with optional role slug
- Dummy fixture database [`agent/fixtures/dummy.sqlite`](./agent/fixtures/dummy.sqlite) (placeholder secrets only)

### Changed
- After first start, prompts and tokens are edited in `/admin`, not by changing `.env` or `agent-rules/*.md`
- `/v1/session` stays the default-sidebar role; extension tokens are managed under Admin → API-Keys
- systemd unit example uses `Restart=always` so listen/TLS changes can restart cleanly

### Fixed
- Empty admin secret fields no longer wipe stored credentials
- Sidebar always keeps an enabled default role; Cursor CLI turns send the current system prompt
- MCP server path fallback includes `/opt/osticket-mcp/dist/index.js`

## [2.5.0] - 2026-09-09

### Added
- Firefox **osTicket Assistant**: remote [`agent/`](./agent/) (LLM or Cursor CLI + private MCP) and sidebar add-on [`extensions/`](./extensions/)
- Self-hosted add-on update feed [`extensions/osticket-assistent_updates.json`](./extensions/osticket-assistent_updates.json) (GitHub raw URL on `main`)
- Optional Debian VM install: [`docs/debian-agent-vm.md`](./docs/debian-agent-vm.md), [`docs/firefox-assistant.md`](./docs/firefox-assistant.md), systemd/nginx/env templates in [`agent/deploy/`](./agent/deploy/)
- `notePoster` on ticket notes (default display name `KI-Agent`); restore `{{IP_1}}`-style placeholders in notes and create-ticket messages
- PHPUnit tests, Composer files, and plugin docs under [`api-endpoints/`](./api-endpoints/); CI job for PHP 8.2–8.4

### Changed
- Default internal note title/poster from `API Update` / `API` to `KI-Agent`
- Treat [`api-endpoints/`](./api-endpoints/) as the only source for the API Endpoints plugin (no separate plugin repository)

### Removed
- Standalone `osticket-api-endpoints` tree (plugin tests and docs live here)

## [2.4.0] - 2026-08-29

### Added
- Bundle the companion **API Endpoints** plugin under [`api-endpoints/`](./api-endpoints/) (KB, bulk get/search/analyze, IIS PATH_INFO fixes)

### Changed
- Point documentation at this fork’s plugin ([knightofdemons/osticket-api-endpoints](https://github.com/knightofdemons/osticket-api-endpoints))
- Single-branch `main` package (feature branches folded/removed)

## [2.3.0] - 2026-08-28

### Added
- Add `osticket_analyze_ticket_stats`, `osticket_search_tickets_bulk`, and `osticket_get_tickets` (full-detail mass-read)
- Add `offset` to `osticket_search_tickets`
- Add six Knowledge Base MCP tools (`osticket_list_kb_articles`, `osticket_get_kb_article`, `osticket_list_kb_categories`, `osticket_create_kb_article`, `osticket_update_kb_article`, `osticket_delete_kb_article`)
- Add `AGENTS.md` and Cursor skill `.cursor/skills/osticket-mcp` for AI assistants
- Add `OSTICKET_API_KEYS` host/IP → API key map (`apiKeyResolver`) for IP-bound osTicket keys
- On HTTP 401, retry the request with other configured API keys before failing

### Changed
- Raise list/search/KB `limit` max from 100 to 500
- Stop silently truncating list/search/KB payloads; paginate with `has_more` / `next_offset`
- Align `TicketDetailResponse` with the plugin getTicket payload (`id`, `duedate`, flat `status`, `thread[].timestamp`, `children`)
- Route list/search through the bulk-search API; bulk HTTP timeout 60s
- Document 21 MCP tools in README; rename fork repository to `mcp-osTicket`
- Health check tries `/api/tickets-statuses.php` before `/api/tickets-stats.php`

### Fixed
- Force IPv4 for osTicket HTTP requests so IP-bound API keys are not rejected when DNS prefers AAAA records

## [2.2.2] - 2026-02-20

### Changed
- upgrade eslint to v10 and fix audit warnings

## [2.2.1] - 2026-02-20

### Changed
- removed md file

### Fixed
- comprehensive security audit fixes and code improvements
- implement all 20 security audit findings

## [2.2.0] - 2026-01-05


---

## [2.1.0] - 2025-12-25

### Added
- Add dueDate parameter to update_ticket tool
---

## [2.0.2] - 2025-12-19


---

## [2.0.1] - 2025-12-19

### Changed
- refactor!: Implement MCP best practices architecture

### Fixed
- Correct MCP SDK inputSchema usage and reset version to 2.0.0
- Rename unused variable to satisfy ESLint no-unused-vars rule
---

## [1.2.0] - 2025-12-10

### Added
- Add projectContext parameter for ticket creation
---

## [1.1.1] - 2025-11-10

### Changed
- Add CLAUDE.md to .gitignore

### Fixed
- Add graceful MCP server shutdown
---

## [1.1.0] - 2025-11-08

### Added
- Add TypeScript type safety for Subticket API endpoints
- Add Subticket Management tools and improve error handling

### Fixed
- Remove explicit port from HTTP requests to fix 404 errors

### Added
- Add Subticket Management tools (4 new MCP tools):
  - `get_parent_ticket` - Get parent ticket of a subticket
  - `get_child_tickets` - Get list of child tickets
  - `create_subticket_link` - Create parent-child relationship
  - `unlink_subticket` - Remove parent-child relationship
- Add support for new Subticket API endpoints from API Endpoints Plugin v1.1.0+
- Add TypeScript type definitions for Subticket API endpoints
  - New file: `src/infrastructure/http/types/SubticketTypes.ts`
  - Strict typing for `GetParentResponse`, `GetChildrenResponse`, `CreateLinkResponse`, `UnlinkResponse`
  - Comprehensive JSDoc documentation with error codes
- Add HTTP 422 and 501 error handling to error map
- Add response validation in all Subticket tool handlers

### Changed
- Improve JSON error response parsing (support new security-enhanced error format)
- Improve type safety by replacing `Promise<any>` with specific types for Subticket APIs
- Enhance error handling with detailed `@throws` JSDoc annotations
- Add runtime response validation (type checks before returning data)

### Fixed
- Fix HTTP 404 errors by removing explicit port from HTTP requests
  - Node.js HTTP client now omits default ports (443/80) from requests
  - Matches curl behavior for better Apache compatibility
- Improve 404 error messages to show specific osTicket messages
  - Now shows "Ticket not found" instead of generic "API endpoint not found"
  - Better error context for users (e.g., "Help Topic not found", "Department not found")

### Security
- Improve error message handling for JSON error responses from API
- Add stricter runtime type validation for API responses
- Improve error message handling to prevent data leakage
---

## [1.0.1] - 2025-11-06

### Added
- Add dynamic status lookup with API caching
- Add status name to ID resolution for update_ticket

### Changed
- removed Zone.Identifier file
- added missing License file
- Add GitHub Actions CI workflow
- Reduce README to minimum and reference Wiki.js FAQ

### Fixed
- Add ESLint 9.x flat config and fix linting errors
---

## [1.0.0] - 2025-11-05

### Added
- Add note parameters to update_ticket
- Add noteFormat parameter to update_ticket tool
- set markdown as default format for tickets
- add markdown format support for ticket creation
- add default topic ID support for ticket creation
- add default name/email config for ticket creation
- Switch to wildcard API endpoint for ticket creation
- Add Phase 2 features - API integration and metadata service
- Add file-based logging and fix SSH tunnel port forwarding
- Initial implementation of osTicket MCP Server

### Changed
- fixed verion in package.json
- Reset CHANGELOG.md for fresh start
- Add .claude/ to .gitignore
- Remove internal files for public release
- Remove priorityId and add note/noteTitle to update_ticket
- feat!: Migrate to API-only architecture (v2.0.0)
- update dependencies to latest versions
- Add --scope user for global MCP registration
- Fix DEPLOYMENT.md for Claude Code CLI

### Fixed
- Add HTTP timeout and make health check non-blocking
- Handle API response arrays correctly in list/search tools
- Update Configuration for API-only architecture and health check endpoint
- update API URL to production domain in example config
- correct SSL certificate verification logic
- Remove unsupported departmentId and topicId from create_ticket
- Handle numeric ticket numbers from wildcard API
- Prevent EPIPE exception loops and implement log rotation
- Handle MCP close event for graceful shutdown
- corrected json response parsing
- Use ost_user_email for user email address
- Use ost_ticket__cdata for subject field
- Load .env from absolute deployment path

### Security
---

[2.9.4]: https://github.com/TFS-Tools/osTicket-mcp/releases/tag/v2.9.4
[2.9.3]: https://github.com/TFS-Tools/osTicket-mcp/releases/tag/v2.9.3
[2.9.2]: https://github.com/TFS-Tools/osTicket-mcp/releases/tag/v2.9.2
[2.9.1]: https://github.com/TFS-Tools/osTicket-mcp/releases/tag/v2.9.1
[2.9.0]: https://github.com/TFS-Tools/osTicket-mcp/releases/tag/v2.9.0
[2.8.0]: https://github.com/TFS-Tools/osTicket-mcp/releases/tag/v2.8.0
[2.7.0]: https://github.com/TFS-Tools/osTicket-mcp/releases/tag/v2.7.0
[2.6.0]: https://github.com/TFS-Tools/osTicket-mcp/releases/tag/v2.6.0
[2.5.0]: https://github.com/TFS-Tools/osTicket-mcp/releases/tag/v2.5.0
[2.4.0]: https://github.com/TFS-Tools/osTicket-mcp/releases/tag/v2.4.0
[2.3.0]: https://github.com/TFS-Tools/osTicket-mcp/releases/tag/v2.3.0
[2.2.2]: https://github.com/markus-michalski/claude-mcp-osTicket/releases/tag/v2.2.2
[2.2.1]: https://github.com/markus-michalski/claude-mcp-osTicket/releases/tag/v2.2.1
