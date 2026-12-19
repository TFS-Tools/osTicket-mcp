# AGENTS.md

Instructions for AI assistants working with this repository and the osTicket MCP tools. This is the only agent file; do not add `CONTRIBUTING.md`, Cursor `SKILL.md`, or extra `AGENTS.md` copies.

In Cursor the MCP namespace is typically `user-osticket`. Tool names are the same in Claude Code and other MCP hosts.

## Rules

1. Use `osticket_*` tools. Do not invent REST URLs, scrape the staff UI, or query the database when a tool exists.
2. Prefer **read** tools first (`get`, `list`, `search`, `stats`) unless the user asked to create, update, or delete.
3. Identify tickets by **public number** (digits only, e.g. `680284`). Use internal `id` only when the user gives that ID. Knowledge Base articles use FAQ `id`, not ticket numbers.
4. Never print API keys, `.env` values, or other secrets.
5. **Delete is irreversible.** Confirm the ticket number before `osticket_delete_ticket`, and the article `id` before `osticket_delete_kb_article`. Prefer closing tickets with `osticket_update_ticket`.
6. A missing tool means the API key lacks that permission, or the plugin is too old to advertise permissions. HTTP 401/403: check **Admin → Plugins → API Endpoints**.
7. HTTP 501 on subticket tools means Subticket Manager is missing or disabled — stop using those tools.

## Tools

The server registers only tools the API key may call. Pagination: `limit` default 20, max **500**; `offset` for the next page. Pages are not silently truncated — use `has_more` / `next_offset`. `osticket_get_tickets` is the same payload as `osticket_get_ticket` (max 50 per call).

| Tool | Use when |
|------|----------|
| `osticket_get_ticket` | One ticket: thread, metadata, attachment `file_id`s (`number` or `id`; prefer `number`) |
| `osticket_get_tickets` | Mass-read full details (max 50) |
| `osticket_list_tickets` | Browse; optional `status`, `departmentId` |
| `osticket_search_tickets` | Subject or number; `query` min 2 characters |
| `osticket_search_tickets_bulk` | Mass-search summaries; extra filters; `limit` up to 500 |
| `osticket_get_stats` | Unfiltered totals (open/closed/overdue, department/staff) |
| `osticket_analyze_ticket_stats` | Filtered stats plus status/topic/priority/month groupings |
| `osticket_create_ticket` | Open a ticket (`subject`, `message`; default format `markdown`) |
| `osticket_update_ticket` | Status, department, assignee, SLA, due date, staff-only `note` |
| `osticket_delete_ticket` | Permanently remove a ticket |
| `osticket_download_attachment` | Save a ticket file locally (`file_id` from get) |
| `osticket_get_parent_ticket` | This ticket might be a subticket |
| `osticket_get_child_tickets` | List subtickets of a parent |
| `osticket_create_subticket_link` | Link an existing child under a parent |
| `osticket_unlink_subticket` | Make a subticket standalone (use the **child** number) |
| `osticket_list_kb_articles` | Browse or search FAQ articles |
| `osticket_get_kb_article` | Full article (HTML answer, notes, attachments) by FAQ `id` |
| `osticket_list_kb_categories` | Categories for `categoryId` when creating articles |
| `osticket_create_kb_article` | Create a FAQ article |
| `osticket_update_kb_article` | Edit question, answer, category, listing, notes, topics |
| `osticket_delete_kb_article` | Permanently remove a FAQ article |

Subticket tools need Subticket Manager. KB create/update need plugin v2.4+ and `can_create_kb` / `can_update_kb`. Bulk stats/search/read need v2.5+. Permission introspection (hide unauthorized tools) needs v2.5.1.

## Tickets

**Get:** one of `number` (prefer) or `id`. Thread entries may include `attachments[].file_id`.

**Create:** `subject` and `message` required. Format default `markdown` (`html` / `text` also valid). Missing `name` / `email` / `topicId` uses `OSTICKET_DEFAULT_*`; if those are unset, ask the user. Project context is required: if unnamed, ask (*Geht es um das aktuelle Projekt [PROJECT_NAME] oder ein anderes Projekt?*) and pass `projectContext`. The server prepends `**Projekt:** …`. Attachments: local **absolute** paths, max 5 files, 10 MB each (`{ "path": "/tmp/screenshot.png" }`). Search first so you do not create duplicates.

**Update:** `number` plus at least one other field. `statusId`, `departmentId`, `topicId`, `staffId`, `slaId` accept ID or name (e.g. `"Closed"`). `dueDate` is `YYYY-MM-DD` or `YYYY-MM-DDTHH:MM:SS`; `null` clears it. `note` is staff-only (`noteTitle` / `notePoster` default `"KI-Agent"`, `noteFormat` default `markdown`). `parentTicketNumber` makes this ticket a subticket.

**Attachments:** get ticket → `file_id` → `osticket_download_attachment` (returns `filePath`, `filename`, `size`, `mime_type`). On create/update pass local paths, not URLs or raw base64.

**Subtickets:** at most one parent; do not link a ticket to itself. `osticket_update_ticket` with `parentTicketNumber` is an alternative to `osticket_create_subticket_link`.

**Knowledge Base:** list categories if needed, then list/get. Answers are HTML. Inline `data:` images in `answer` become osTicket `cid:` files.

**Workflows:** find (`search` / `search_tickets_bulk` / `list`) then `get_ticket` / `get_tickets`. Volume: `analyze_ticket_stats` (filtered); `get_stats` only for unfiltered totals. Close: confirm, then `statusId: "Closed"` and `note`.

## Errors

| Symptom | What to do |
|---------|------------|
| 401 / invalid API key | Do not retry with a guessed key. Check `OSTICKET_API_KEY` / `OSTICKET_API_KEYS` and that the key’s IP matches the MCP host. |
| Tool missing from `tools/list` | Permission missing, or plugin v2.5.1 absent. Do not invent a REST call. |
| 403 | Name the missing permission (tickets, stats/analyze, bulk, subtickets, or KB). |
| 404 | Recheck ticket number or FAQ `id`; search/list if unsure. |
| 501 | Subticket plugin missing; stop using those tools. |
| Timeout / cannot connect | Check `OSTICKET_API_URL` and reachability. Keys may be IPv4-restricted. |
| TLS / certificate | Lab/internal CA: `OSTICKET_API_REJECT_UNAUTHORIZED=false` on the MCP server. Do not disable TLS verification in production unless the user asks. |
| Missing name/email on create | Ask, or tell the user to set `OSTICKET_DEFAULT_NAME` / `OSTICKET_DEFAULT_EMAIL`. |

## Developing this repository

Layout: MCP server in `src/` (entry `src/index.ts`, HTTP client under `src/infrastructure/http/`, Zod schemas in `src/schemas/`; `dist/` is `tsc` output, not source). Agent in `agent/` (protocol: `docs/agent.md`). Firefox add-on source in `extensions/firefox-addon/src/` (staff guide: `docs/firefox-assistant.md`; `extensions/firefox-addon/dist/` is the esbuild output for `about:debugging`). osTicket plugin in `extensions/api-endpoints/` (install dest `{osTicket}/include/plugins/api-endpoints`). Signed XPIs live under `extensions/firefox-addon/release/`. The Firefox update feed is `extensions/firefox-addon/release/osticket-assistent_updates.json`. Signed 1.1.0–1.3.9 still fetch the old `update_url` at `extensions/osticket-assistent_updates.json`, so that path keeps an identical copy. Do not generate or overwrite `.xpi` files. Do not add per-folder `README.md` files; human docs live in `docs/` and this file.

TypeScript, 2 spaces, comments in English. MCP: `npm run build`, `npm run lint`, `npm run type-check`. Add a tool in `src/index.ts` with a Zod schema and annotations (`readOnlyHint`, `destructiveHint`, …). Plugin: PHP 8.1+, PSR-12, PHPUnit (`cd extensions/api-endpoints && composer install && vendor/bin/phpunit`). New plugin endpoints go in `api/`, with `htaccess.template`, `openapi.yaml`, `plugin.php`, and tests. Firefox: `cd extensions/firefox-addon && npm ci && npm run pack` (zip + source zip only, into `extensions/firefox-addon/release/`). Product zip: `npm run pack:release` (writes `mcp-osTicket-*.zip` into `releases/`).
