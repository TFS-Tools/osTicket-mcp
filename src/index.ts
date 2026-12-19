#!/usr/bin/env node

/**
 * osTicket MCP Server
 *
 * Provides up to 21 tools for ticket and Knowledge Base management via osTicket REST API.
 * Tools without a matching API-key permission are not advertised.
 * Follows MCP best practices with Zod schemas, proper annotations,
 * and actionable error messages.
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { homedir } from 'os';
import { join } from 'path';

// Configuration
import { Configuration } from './config/Configuration.js';

// Infrastructure
import { Logger, type LogLevel } from './infrastructure/logging/Logger.js';
import { OsTicketApiClient } from './infrastructure/http/OsTicketApiClient.js';
import { OsTicketApiError } from './infrastructure/errors/OsTicketApiError.js';
import { restorePlaceholders } from './utils/placeholders.js';

// Schemas
import {
  GetTicketInputSchemaShape,
  GetTicketInputSchema,
  ListTicketsInputSchema,
  SearchTicketsInputSchema,
  GetStatsInputSchema,
  AnalyzeTicketStatsInputSchema,
  SearchTicketsBulkInputSchema,
  GetTicketsInputSchema,
  GetTicketsInputSchemaShape,
  CreateTicketInputSchema,
  UpdateTicketInputSchemaShape,
  UpdateTicketInputSchema,
  DeleteTicketInputSchema,
  GetParentTicketInputSchema,
  GetChildTicketsInputSchema,
  CreateSubticketLinkInputSchema,
  UnlinkSubticketInputSchema,
  DownloadAttachmentInputSchema,
  ListKbArticlesInputSchema,
  GetKbArticleInputSchema,
  ListKbCategoriesInputSchema,
  CreateKbArticleInputSchema,
  CreateKbArticleInputSchemaShape,
  UpdateKbArticleInputSchema,
  UpdateKbArticleInputSchemaShape,
  DeleteKbArticleInputSchema,
  type GetTicketInput,
  type ListTicketsInput,
  type SearchTicketsInput,
  type AnalyzeTicketStatsInput,
  type SearchTicketsBulkInput,
  type GetTicketsInput,
  type CreateTicketInput,
  type UpdateTicketInput,
  type DeleteTicketInput,
  type GetParentTicketInput,
  type GetChildTicketsInput,
  type CreateSubticketLinkInput,
  type UnlinkSubticketInput,
  type DownloadAttachmentInput,
  type ListKbArticlesInput,
  type GetKbArticleInput,
  type CreateKbArticleInput,
  type UpdateKbArticleInput,
  type DeleteKbArticleInput
} from './schemas/index.js';

// Utilities
import { processAttachments, saveAttachmentToTmp } from './utils/attachments.js';

// Constants
import { SERVER_NAME, SERVER_VERSION } from './constants.js';
import { isToolAllowed } from './toolPermissions.js';

// ============================================================================
// Server Setup
// ============================================================================

const config = new Configuration();

// Initialize logger (use config.logLevel as single source of truth)
const logFilePath = join(homedir(), '.claude', 'mcp-servers', 'osticket', 'logs', 'server.log');
const logger = new Logger(
  config.logLevel as LogLevel,
  logFilePath
);

// Initialize API client
if (!config.osTicketApiKey || !config.osTicketApiUrl) {
  logger.error('OSTICKET_API_URL and OSTICKET_API_KEY or OSTICKET_API_KEYS are required');
  process.exit(1);
}

const apiClient = new OsTicketApiClient(
  config.osTicketApiUrl,
  config.osTicketApiKey,
  config.osTicketApiRejectUnauthorized,
  logger,
  config.osTicketApiKeys
);

// Create MCP server instance
const server = new McpServer({
  name: SERVER_NAME,
  version: SERVER_VERSION
});

const queuedTools: Array<{ name: string; apply: () => void }> = [];
function registerTool(name: string, config: object, handler: (...args: never[]) => unknown): void {
  queuedTools.push({
    name,
    apply: () => {
      (server.registerTool as unknown as (n: string, c: object, h: (...args: never[]) => unknown) => void)(
        name,
        config,
        handler
      );
    }
  });
}

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Format error message with actionable suggestions based on error type
 */
function formatError(error: unknown, context: string): string {
  // Use structured status code matching for OsTicketApiError
  if (error instanceof OsTicketApiError) {
    const suggestions: Record<number, string> = {
      401: 'Authentication failed. Check OSTICKET_API_KEY / OSTICKET_API_KEYS and that the key IP matches this host.',
      403: 'Permission denied. Ensure the API key has required permissions in osTicket Admin Panel (tickets, stats/analyze, bulk search/read, subtickets, or KB).',
      404: 'Resource not found. Verify the ticket number or Knowledge Base article ID exists.',
      501: 'Feature not available. The Subticket Manager plugin may not be installed.',
    };

    const suggestion = suggestions[error.statusCode];
    if (suggestion) {
      return `Error: ${context} - ${suggestion}`;
    }

    return `Error: ${context} - ${error.message}`;
  }

  // Sanitize non-API errors to prevent leaking internal details (hostnames, IPs, ports)
  if (error instanceof Error) {
    const msg = error.message;

    if (msg.includes('timeout') || msg.includes('ETIMEDOUT')) {
      return `Error: ${context} - Request timed out. Check osTicket server status.`;
    }
    if (msg.includes('ECONNREFUSED') || msg.includes('ECONNRESET')) {
      return `Error: ${context} - Cannot connect to osTicket server.`;
    }
    if (msg.includes('ENOTFOUND')) {
      return `Error: ${context} - osTicket host not reachable. Check OSTICKET_API_URL.`;
    }
    if (msg.includes('EPROTO') || msg.includes('ERR_TLS')) {
      return `Error: ${context} - TLS/SSL connection error. Check certificate configuration.`;
    }
    if (msg.includes('Invalid ticket number') || msg.includes('Invalid article ID')) {
      return `Error: ${context} - ${msg}`;
    }

    // Fallback: do NOT expose raw error messages that may contain internal details
    return `Error: ${context} - Unexpected error occurred. Check server logs for details.`;
  }

  return `Error: ${context} - Unknown error occurred.`;
}

// ============================================================================
// Tool Registrations
// ============================================================================

// ---------------------------------------------------------------------------
// osticket_get_ticket - Get a specific ticket with all messages
// ---------------------------------------------------------------------------
registerTool(
  'osticket_get_ticket',
  {
    title: 'Get osTicket Ticket',
    description: `Get a specific osTicket ticket by ID or number with all messages and metadata.

This tool retrieves complete ticket details including:
- Ticket info (number, subject, status, department, priority, created/updated dates)
- User info (name, email)
- All thread messages (original message and replies)
- Assignee information

Args:
  - id (number, optional): Internal ticket database ID
  - number (string, optional): Public ticket number (e.g., "680284")
  One of id or number is required.

Returns:
  Complete ticket object with all messages and metadata.

Examples:
  - Get by number: { "number": "680284" }
  - Get by ID: { "id": 42 }

Error Handling:
  - Returns "Resource not found" if ticket doesn't exist
  - Returns "Permission denied" if API key lacks read access`,
    inputSchema: GetTicketInputSchemaShape.shape,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true
    }
  },
  async (params: GetTicketInput) => {
    try {
      // Runtime validation with refinement (at least id or number required)
      const validated = GetTicketInputSchema.parse(params);
      const ticketNumber = validated.number || String(validated.id);
      const ticket = await apiClient.getTicket(ticketNumber);

      return {
        content: [{ type: 'text', text: JSON.stringify({ ticket }, null, 2) }]
      };
    } catch (error) {
      return {
        content: [{ type: 'text', text: formatError(error, 'Failed to get ticket') }],
        isError: true
      };
    }
  }
);

// ---------------------------------------------------------------------------
// osticket_list_tickets - List tickets with optional filters
// ---------------------------------------------------------------------------
registerTool(
  'osticket_list_tickets',
  {
    title: 'List osTicket Tickets',
    description: `List osTicket tickets with optional filters and pagination.

Retrieves a paginated list of tickets, optionally filtered by status or department.
Returns ticket summaries (not full messages) for efficient browsing.

Args:
  - status (string, optional): Filter by status (open, closed, resolved, archived)
  - departmentId (number, optional): Filter by department ID
  - limit (number): Max results (default: 20, max: 500)
  - offset (number): Skip N results for pagination (default: 0)

Returns:
  {
    "tickets": [...summaries...],
    "count": number,
    "limit": number,
    "offset": number,
    "has_more": boolean,
    "next_offset": number | undefined
  }

Use offset/limit to page through large result sets. Items are not silently dropped.

Examples:
  - List open tickets: { "status": "open", "limit": 10 }
  - Paginate: { "offset": 20, "limit": 20 }
  - Filter by department: { "departmentId": 5 }`,
    inputSchema: ListTicketsInputSchema.shape,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true
    }
  },
  async (params: ListTicketsInput) => {
    try {
      // Runtime validation with Zod defaults (limit, offset)
      const validated = ListTicketsInputSchema.parse(params);

      const page = await apiClient.searchTicketsBulk({
        status: validated.status,
        departmentId: validated.departmentId,
        limit: validated.limit,
        offset: validated.offset
      });

      return {
        content: [{ type: 'text', text: JSON.stringify(page, null, 2) }]
      };
    } catch (error) {
      return {
        content: [{ type: 'text', text: formatError(error, 'Failed to list tickets') }],
        isError: true
      };
    }
  }
);

// ---------------------------------------------------------------------------
// osticket_search_tickets - Search tickets by subject or number
// ---------------------------------------------------------------------------
registerTool(
  'osticket_search_tickets',
  {
    title: 'Search osTicket Tickets',
    description: `Search tickets by subject, number, or content.

Performs full-text search across ticket subjects and numbers.
Returns matching tickets with relevance ranking.

Args:
  - query (string): Search string (min 2, max 200 characters)
  - limit (number): Max results (default: 20, max: 500)
  - offset (number): Skip N results for pagination (default: 0)

Returns:
  {
    "tickets": [...summaries...],
    "count": number,
    "limit": number,
    "offset": number,
    "has_more": boolean,
    "next_offset": number | undefined,
    "query": string
  }

Use offset to continue. For extra filters (department, dates, staff) use osticket_search_tickets_bulk.
For full ticket details of many tickets use osticket_get_tickets.

Examples:
  - Search: { "query": "login problem" }
  - Search with pagination: { "query": "bug", "limit": 100, "offset": 100 }`,
    inputSchema: SearchTicketsInputSchema.shape,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true
    }
  },
  async (params: SearchTicketsInput) => {
    try {
      const validated = SearchTicketsInputSchema.parse(params);
      const page = await apiClient.searchTicketsBulk({
        query: validated.query,
        limit: validated.limit,
        offset: validated.offset
      });

      return {
        content: [{ type: 'text', text: JSON.stringify({ ...page, query: validated.query }, null, 2) }]
      };
    } catch (error) {
      return {
        content: [{ type: 'text', text: formatError(error, 'Failed to search tickets') }],
        isError: true
      };
    }
  }
);

// ---------------------------------------------------------------------------
// osticket_get_stats - Get ticket statistics
// ---------------------------------------------------------------------------
registerTool(
  'osticket_get_stats',
  {
    title: 'Get osTicket Statistics',
    description: `Get aggregated ticket statistics from osTicket.

Returns summary statistics about all tickets:
- Total ticket count
- Open/closed/resolved counts
- Overdue count
- Per-status breakdown

Args: None

Returns:
  Statistics object with counts and breakdowns.

Use cases:
  - Dashboard overview
  - Monitoring ticket volume
  - Identifying overdue tickets`,
    inputSchema: GetStatsInputSchema.shape,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true
    }
  },
  async () => {
    try {
      const stats = await apiClient.getTicketStats();

      return {
        content: [{ type: 'text', text: JSON.stringify({ statistics: stats }, null, 2) }]
      };
    } catch (error) {
      return {
        content: [{ type: 'text', text: formatError(error, 'Failed to get statistics') }],
        isError: true
      };
    }
  }
);

// ---------------------------------------------------------------------------
// osticket_analyze_ticket_stats - Filtered statistics with extra groupings
// ---------------------------------------------------------------------------
registerTool(
  'osticket_analyze_ticket_stats',
  {
    title: 'Analyze osTicket Ticket Statistics',
    description: `Analyze ticket statistics with optional filters and extra groupings.

Unlike osticket_get_stats (global totals only), this tool filters the set first,
then returns totals plus breakdowns by department, staff, status, topic, priority, and month (YYYY-MM).

Requires plugin v2.5+ and can_analyze_stats (falls back to can_read_stats / can_read_tickets).

Args (all optional):
  - query, status, department / departmentId, topic / topicId, staffId
  - createdFrom, createdTo, updatedFrom, updatedTo (YYYY-MM-DD or YYYY-MM-DDTHH:MM:SS)

Returns:
  { total, open, closed, overdue, by_department, by_staff, by_status, by_topic, by_priority, by_month, filters_applied }

Examples:
  - Open tickets this year: { "status": "open", "createdFrom": "2026-01-01" }
  - One department: { "department": "Support" }`,
    inputSchema: AnalyzeTicketStatsInputSchema.shape,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true
    }
  },
  async (params: AnalyzeTicketStatsInput) => {
    try {
      const validated = AnalyzeTicketStatsInputSchema.parse(params);
      const statistics = await apiClient.analyzeTicketStats(validated);
      return {
        content: [{ type: 'text', text: JSON.stringify({ statistics }, null, 2) }]
      };
    } catch (error) {
      return {
        content: [{ type: 'text', text: formatError(error, 'Failed to analyze ticket statistics') }],
        isError: true
      };
    }
  }
);

// ---------------------------------------------------------------------------
// osticket_search_tickets_bulk - Mass-search summaries
// ---------------------------------------------------------------------------
registerTool(
  'osticket_search_tickets_bulk',
  {
    title: 'Bulk Search osTicket Tickets',
    description: `Mass-search ticket summaries with a high page size (default 100, max 500) and extra filters.

Returns summaries only (no thread). Page via offset/limit. The response includes has_more and next_offset
instead of silently dropping items.

Requires plugin v2.5+ and can_bulk_search (falls back to can_search_tickets / can_read_tickets).

Args:
  - query, status, department / departmentId, topic / topicId, staffId
  - createdFrom, createdTo, updatedFrom, updatedTo
  - numbers (string[]): restrict to these ticket numbers
  - limit (default 100, max 500), offset, sort (created|updated|number)

Returns:
  { tickets, count, limit, offset, has_more, next_offset? }

For full details of many tickets, pass the numbers to osticket_get_tickets (max 50 per call).`,
    inputSchema: SearchTicketsBulkInputSchema.shape,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true
    }
  },
  async (params: SearchTicketsBulkInput) => {
    try {
      const validated = SearchTicketsBulkInputSchema.parse(params);
      const page = await apiClient.searchTicketsBulk(validated);
      return {
        content: [{ type: 'text', text: JSON.stringify(page, null, 2) }]
      };
    } catch (error) {
      return {
        content: [{ type: 'text', text: formatError(error, 'Failed to bulk-search tickets') }],
        isError: true
      };
    }
  }
);

// ---------------------------------------------------------------------------
// osticket_get_tickets - Mass-read full ticket details
// ---------------------------------------------------------------------------
registerTool(
  'osticket_get_tickets',
  {
    title: 'Get Multiple osTicket Tickets',
    description: `Mass-read full ticket details (same payload as osticket_get_ticket).

Each ticket includes thread, attachments/file_id, user, assignee, SLA, due date, children, and all other getTicket fields.
This is not a summary. Maximum 50 identifiers per request; page with another call for more.

Requires plugin v2.5+ and can_bulk_read (falls back to can_read_tickets).

Args:
  - numbers (string[]): public ticket numbers
  - ids (number[]): internal ticket IDs
  Provide at least one; combined length max 50.

Returns:
  { tickets: [...full...], missing: [...], count, requested }

Example: { "numbers": ["680284", "680285"] }`,
    inputSchema: GetTicketsInputSchemaShape.shape,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true
    }
  },
  async (params: GetTicketsInput) => {
    try {
      const validated = GetTicketsInputSchema.parse(params);
      const result = await apiClient.getTicketsBulk({
        numbers: validated.numbers,
        ids: validated.ids
      });
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }]
      };
    } catch (error) {
      return {
        content: [{ type: 'text', text: formatError(error, 'Failed to get tickets') }],
        isError: true
      };
    }
  }
);

// ---------------------------------------------------------------------------
// osticket_create_ticket - Create a new ticket
// ---------------------------------------------------------------------------
registerTool(
  'osticket_create_ticket',
  {
    title: 'Create osTicket Ticket',
    description: `Create a new ticket in osTicket with Markdown support.

IMPORTANT - Project Context Requirement:
Every ticket MUST include project context. If the user doesn't specify a project,
ask them: "Geht es um das aktuelle Projekt [PROJECT_NAME] oder ein anderes Projekt?"

Args:
  - subject (string, required): Ticket subject/title
  - message (string, required): Ticket description (supports Markdown)
  - projectContext (string, optional): Project name - will be prepended as "**Projekt:** [value]"
  - name (string, optional): User name (uses env default if not provided)
  - email (string, optional): User email (uses env default if not provided)
  - format ('markdown'|'html'|'text'): Message format (default: markdown)
  - topicId (number, optional): Help Topic ID (uses env default if not provided)
  - attachments (array, optional): File paths to attach (max 5, each max 10 MB)

Returns:
  {
    "success": true,
    "ticketNumber": "680284",
    "message": "Ticket created successfully..."
  }

Examples:
  - Basic: { "subject": "Login issue", "message": "Cannot login to portal" }
  - With project: { "subject": "Bug", "message": "Error...", "projectContext": "invoice-management" }
  - With attachment: { "subject": "Audit", "message": "See attached", "attachments": [{"path": "/tmp/report.pdf"}] }`,
    inputSchema: CreateTicketInputSchema.shape,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true
    }
  },
  async (params: CreateTicketInput) => {
    try {
      // Use defaults from config
      const name = params.name || config.osTicketDefaultName;
      const email = params.email || config.osTicketDefaultEmail;
      const topicId = params.topicId || config.osTicketDefaultTopicId || undefined;

      // Validate required fields
      if (!name) {
        return {
          content: [{ type: 'text', text: 'Error: Name is required. Provide name parameter or set OSTICKET_DEFAULT_NAME in .env' }],
          isError: true
        };
      }
      if (!email) {
        return {
          content: [{ type: 'text', text: 'Error: Email is required. Provide email parameter or set OSTICKET_DEFAULT_EMAIL in .env' }],
          isError: true
        };
      }

      // Build message with project context (sanitize control chars)
      let finalMessage = params.message;
      if (params.projectContext) {
        const sanitizedContext = params.projectContext.replace(/[\r\n\t]/g, ' ').trim();
        finalMessage = `**Projekt:** ${sanitizedContext}\n\n${finalMessage}`;
      }

      // Process file attachments if provided
      let osTicketAttachments: Array<Record<string, string>> | undefined;
      let attachmentSummary: string | undefined;
      if (params.attachments && params.attachments.length > 0) {
        const result = await processAttachments(params.attachments);
        osTicketAttachments = result.attachments;
        attachmentSummary = result.summary;
      }

      const ticketNumber = await apiClient.createTicket({
        name,
        email,
        subject: params.subject,
        message: restorePlaceholders(finalMessage),
        format: params.format,
        topicId,
        alert: false,
        autorespond: false,
        attachments: osTicketAttachments
      });

      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            success: true,
            ticketNumber,
            projectContext: params.projectContext || null,
            ...(attachmentSummary ? { attachments: attachmentSummary } : {}),
            message: `Ticket created successfully with number: ${ticketNumber}${topicId ? ` (topic ID ${topicId})` : ''}${params.projectContext ? ` for project "${params.projectContext}"` : ''}${attachmentSummary ? `. ${attachmentSummary}` : ''}`
          }, null, 2)
        }]
      };
    } catch (error) {
      return {
        content: [{ type: 'text', text: formatError(error, 'Failed to create ticket') }],
        isError: true
      };
    }
  }
);

// ---------------------------------------------------------------------------
// osticket_update_ticket - Update an existing ticket
// ---------------------------------------------------------------------------
registerTool(
  'osticket_update_ticket',
  {
    title: 'Update osTicket Ticket',
    description: `Update an existing ticket's properties (department, status, assignee, due date, etc.).

Can update one or more properties in a single call. Supports adding internal notes
that are visible to staff only.

Args:
  - number (string, required): Ticket number to update
  - departmentId (string|number, optional): Department ID or name
  - statusId (string|number, optional): Status ID or name (e.g., "Open", "Closed")
  - topicId (string|number, optional): Help Topic ID or name
  - staffId (string|number, optional): Staff ID or username to assign
  - slaId (string|number, optional): SLA Plan ID or name
  - dueDate (string|null, optional): Due date in ISO 8601 format (e.g., "2025-01-31"). Set to null to clear.
  - parentTicketNumber (string, optional): Make this a subticket of another ticket
  - note (string, optional): Add internal note (staff only)
  - noteTitle (string, optional): Title for note (default: "KI-Agent")
  - notePoster (string, optional): Name shown as the note author (default: "KI-Agent")
  - noteFormat ('markdown'|'html'|'text'): Note format (default: markdown)
  - attachments (array, optional): File paths to attach to the note (max 5, each max 10 MB). Requires a note.

Returns:
  {
    "success": true,
    "ticket": {...updated ticket...},
    "message": "Ticket updated successfully"
  }

Examples:
  - Close ticket: { "number": "680284", "statusId": "Closed" }
  - Set due date: { "number": "680284", "dueDate": "2025-01-31" }
  - Add note: { "number": "680284", "note": "Investigated, working on fix" }
  - Assign: { "number": "680284", "staffId": 5 }
  - Note with file: { "number": "680284", "note": "See audit report", "attachments": [{"path": "/tmp/audit.pdf"}] }`,
    inputSchema: UpdateTicketInputSchemaShape.shape,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true
    }
  },
  async (params: UpdateTicketInput) => {
    try {
      // Runtime validation with refinement (at least one update field required)
      const validated = UpdateTicketInputSchema.parse(params);

      // Attachments require a note to attach to
      if (validated.attachments && validated.attachments.length > 0 && !validated.note) {
        return {
          content: [{ type: 'text', text: 'Error: Attachments require a note. Provide a "note" parameter to attach files to.' }],
          isError: true
        };
      }

      const updates: Record<string, unknown> = {};

      if (validated.departmentId !== undefined) updates.departmentId = validated.departmentId;
      if (validated.statusId !== undefined) updates.statusId = validated.statusId;
      if (validated.topicId !== undefined) updates.topicId = validated.topicId;
      if (validated.staffId !== undefined) updates.staffId = validated.staffId;
      if (validated.slaId !== undefined) updates.slaId = validated.slaId;
      if (validated.dueDate !== undefined) updates.dueDate = validated.dueDate;
      if (validated.parentTicketNumber !== undefined) updates.parentTicketNumber = validated.parentTicketNumber;
      if (validated.note !== undefined) {
        const poster = process.env.OSTICKET_NOTE_POSTER?.trim() || 'KI-Agent';
        updates.note = restorePlaceholders(validated.note);
        updates.noteTitle = validated.noteTitle ?? poster;
        updates.notePoster = validated.notePoster ?? poster;
      }
      if (validated.noteFormat !== undefined) updates.noteFormat = validated.noteFormat;

      // Process file attachments if provided
      let attachmentSummary: string | undefined;
      if (validated.attachments && validated.attachments.length > 0) {
        const result = await processAttachments(validated.attachments);
        updates.attachments = result.attachments;
        attachmentSummary = result.summary;
      }

      const result = await apiClient.updateTicket(validated.number, updates);

      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            success: true,
            ticket: result,
            ...(attachmentSummary ? { attachments: attachmentSummary } : {}),
            message: `Ticket ${validated.number} updated successfully${attachmentSummary ? `. ${attachmentSummary}` : ''}`
          }, null, 2)
        }]
      };
    } catch (error) {
      return {
        content: [{ type: 'text', text: formatError(error, 'Failed to update ticket') }],
        isError: true
      };
    }
  }
);

// ---------------------------------------------------------------------------
// osticket_delete_ticket - Delete a ticket permanently
// ---------------------------------------------------------------------------
registerTool(
  'osticket_delete_ticket',
  {
    title: 'Delete osTicket Ticket',
    description: `Permanently delete a ticket from osTicket.

WARNING: This action is IRREVERSIBLE! The ticket and all its messages
will be permanently removed from the database.

Args:
  - number (string, required): Ticket number to delete

Returns:
  {
    "success": true,
    "message": "Ticket deleted successfully"
  }

Use with caution:
  - Consider closing instead of deleting to preserve history
  - Verify ticket number before deletion`,
    inputSchema: DeleteTicketInputSchema.shape,
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: true
    }
  },
  async (params: DeleteTicketInput) => {
    try {
      await apiClient.deleteTicket(params.number);

      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            success: true,
            message: `Ticket ${params.number} deleted successfully`
          }, null, 2)
        }]
      };
    } catch (error) {
      return {
        content: [{ type: 'text', text: formatError(error, 'Failed to delete ticket') }],
        isError: true
      };
    }
  }
);

// ---------------------------------------------------------------------------
// osticket_get_parent_ticket - Get parent of a subticket
// ---------------------------------------------------------------------------
registerTool(
  'osticket_get_parent_ticket',
  {
    title: 'Get Parent Ticket',
    description: `Get the parent ticket of a subticket.

Requires the Subticket Manager Plugin to be installed in osTicket.
Returns the parent ticket info if this ticket is a subticket,
or null if it has no parent.

Args:
  - number (string, required): Child ticket number

Returns:
  {
    "success": true,
    "parent": { ticket_id, number, subject, status } | null,
    "message": "..."
  }

Error Handling:
  - Returns HTTP 501 if Subticket Manager plugin is not installed`,
    inputSchema: GetParentTicketInputSchema.shape,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true
    }
  },
  async (params: GetParentTicketInput) => {
    try {
      const result = await apiClient.getParentTicket(params.number);

      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            success: true,
            parent: result.parent ?? null,
            message: result.parent
              ? `Parent ticket found: ${result.parent.number}`
              : `Ticket ${params.number} has no parent`
          }, null, 2)
        }]
      };
    } catch (error) {
      return {
        content: [{ type: 'text', text: formatError(error, 'Failed to get parent ticket') }],
        isError: true
      };
    }
  }
);

// ---------------------------------------------------------------------------
// osticket_get_child_tickets - Get subtickets of a parent
// ---------------------------------------------------------------------------
registerTool(
  'osticket_get_child_tickets',
  {
    title: 'Get Child Tickets',
    description: `Get all child tickets (subtickets) of a parent ticket.

Requires the Subticket Manager Plugin to be installed in osTicket.
Returns a list of all subtickets linked to the specified parent.

Args:
  - number (string, required): Parent ticket number

Returns:
  {
    "success": true,
    "children": [{ ticket_id, number, subject, status }, ...],
    "total": number,
    "message": "Found N child ticket(s)"
  }

Error Handling:
  - Returns HTTP 501 if Subticket Manager plugin is not installed`,
    inputSchema: GetChildTicketsInputSchema.shape,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true
    }
  },
  async (params: GetChildTicketsInput) => {
    try {
      const result = await apiClient.getChildTickets(params.number);
      const children = result.children || [];

      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            success: true,
            children,
            total: children.length,
            message: `Found ${children.length} child ticket(s) for ticket ${params.number}`
          }, null, 2)
        }]
      };
    } catch (error) {
      return {
        content: [{ type: 'text', text: formatError(error, 'Failed to get child tickets') }],
        isError: true
      };
    }
  }
);

// ---------------------------------------------------------------------------
// osticket_create_subticket_link - Create parent-child relationship
// ---------------------------------------------------------------------------
registerTool(
  'osticket_create_subticket_link',
  {
    title: 'Create Subticket Link',
    description: `Create a parent-child relationship between two tickets.

Requires the Subticket Manager Plugin. The child ticket will become
a subticket of the parent. A ticket can only have one parent.

Args:
  - parentNumber (string, required): Parent ticket number
  - childNumber (string, required): Child ticket number

Returns:
  {
    "success": true,
    "parent": { ticket_id, number, subject, status },
    "child": { ticket_id, number, subject, status },
    "message": "Subticket link created"
  }

Constraints:
  - Child ticket must not already have a parent
  - Cannot link a ticket to itself
  - Both tickets must exist`,
    inputSchema: CreateSubticketLinkInputSchema.shape,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true
    }
  },
  async (params: CreateSubticketLinkInput) => {
    try {
      const result = await apiClient.createSubticketLink(params.parentNumber, params.childNumber);

      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            success: true,
            parent: result.parent,
            child: result.child,
            message: `Subticket link created: ${params.childNumber} is now a child of ${params.parentNumber}`
          }, null, 2)
        }]
      };
    } catch (error) {
      return {
        content: [{ type: 'text', text: formatError(error, 'Failed to create subticket link') }],
        isError: true
      };
    }
  }
);

// ---------------------------------------------------------------------------
// osticket_unlink_subticket - Remove parent-child relationship
// ---------------------------------------------------------------------------
registerTool(
  'osticket_unlink_subticket',
  {
    title: 'Unlink Subticket',
    description: `Remove the parent-child relationship from a subticket.

Requires the Subticket Manager Plugin. The ticket will become
a standalone ticket again, no longer linked to any parent.

Args:
  - number (string, required): Child ticket number to unlink

Returns:
  {
    "success": true,
    "child": { ticket_id, number, subject, status },
    "message": "Subticket unlinked"
  }

Error Handling:
  - Returns error if ticket has no parent
  - Returns HTTP 501 if plugin not installed`,
    inputSchema: UnlinkSubticketInputSchema.shape,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true
    }
  },
  async (params: UnlinkSubticketInput) => {
    try {
      const result = await apiClient.unlinkSubticket(params.number);

      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            success: true,
            child: result.child,
            message: `Subticket ${params.number} has been unlinked from its parent`
          }, null, 2)
        }]
      };
    } catch (error) {
      return {
        content: [{ type: 'text', text: formatError(error, 'Failed to unlink subticket') }],
        isError: true
      };
    }
  }
);

// ============================================================================
// Tool: osticket_download_attachment
// ============================================================================

registerTool(
  'osticket_download_attachment',
  {
    title: 'Download Attachment',
    description: `Download a ticket attachment by file ID and save it to a local temp file.

Use the file_id from the attachment metadata returned in ticket thread entries
(via osticket_get_ticket). The file is saved to the system temp directory.

Args:
  - file_id (number, required): File ID from thread entry attachment metadata

Returns:
  {
    "success": true,
    "filePath": "/tmp/a1b2c3d4_report.pdf",
    "filename": "report.pdf",
    "size": 1024,
    "mime_type": "application/pdf"
  }

Error Handling:
  - Returns error if file_id is invalid
  - Returns HTTP 403 if file not linked to a ticket attachment
  - Returns HTTP 404 if file not found`,
    inputSchema: DownloadAttachmentInputSchema.shape,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true
    }
  },
  async (params: DownloadAttachmentInput) => {
    try {
      const response = await apiClient.downloadAttachment(params.file_id);

      // Save to temp file
      const filePath = await saveAttachmentToTmp(response.filename, response.content);

      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            success: true,
            filePath,
            filename: response.filename,
            size: response.size,
            mime_type: response.mime_type
          }, null, 2)
        }]
      };
    } catch (error) {
      return {
        content: [{ type: 'text', text: formatError(error, 'Failed to download attachment') }],
        isError: true
      };
    }
  }
);

// ============================================================================
// Knowledge Base tools
// ============================================================================

function compactRecord(data: Record<string, unknown>): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    if (value !== undefined) {
      body[key] = value;
    }
  }
  return body;
}

registerTool(
  'osticket_list_kb_articles',
  {
    title: 'List Knowledge Base Articles',
    description: `List or search osTicket Knowledge Base (FAQ) articles.

Answers are omitted by default (a teaser is included). Set includeAnswer=true for full HTML.

Requires API key permission can_read_kb (plugin v2.4+).

Args:
  - query (string, optional): Search in question and answer
  - categoryId (number|string, optional): Category ID or name
  - category (string, optional): Category name or ID
  - listingType (internal|public|featured|0|1|2, optional)
  - includeAnswer (boolean, optional): Include full HTML answers
  - limit (number): Max results (default 20, max 500)
  - offset (number): Pagination offset
  - sort (question|created|updated, optional)

Examples:
  - { "query": "password", "limit": 10 }
  - { "category": "Outlook", "listingType": "public" }`,
    inputSchema: ListKbArticlesInputSchema.shape,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true
    }
  },
  async (params: ListKbArticlesInput) => {
    try {
      const validated = ListKbArticlesInputSchema.parse(params);
      const articles = await apiClient.listKbArticles({
        query: validated.query,
        categoryId: validated.categoryId,
        category: validated.category,
        listingType: validated.listingType,
        includeAnswer: validated.includeAnswer,
        limit: validated.limit,
        offset: validated.offset,
        sort: validated.sort
      });

      const response = {
        articles,
        count: articles.length,
        limit: validated.limit,
        offset: validated.offset,
        has_more: articles.length === validated.limit,
        ...(articles.length === validated.limit ? { next_offset: validated.offset + articles.length } : {})
      };

      return {
        content: [{ type: 'text', text: JSON.stringify(response, null, 2) }]
      };
    } catch (error) {
      return {
        content: [{ type: 'text', text: formatError(error, 'Failed to list knowledge base articles') }],
        isError: true
      };
    }
  }
);

registerTool(
  'osticket_get_kb_article',
  {
    title: 'Get Knowledge Base Article',
    description: `Get one Knowledge Base article by FAQ id, including HTML answer, notes, help topics, and attachment metadata.

Requires can_read_kb.

Args:
  - id (number, required): FAQ article ID

Example: { "id": 12 }`,
    inputSchema: GetKbArticleInputSchema.shape,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true
    }
  },
  async (params: GetKbArticleInput) => {
    try {
      const article = await apiClient.getKbArticle(params.id);
      return {
        content: [{ type: 'text', text: JSON.stringify(article, null, 2) }]
      };
    } catch (error) {
      return {
        content: [{ type: 'text', text: formatError(error, 'Failed to get knowledge base article') }],
        isError: true
      };
    }
  }
);

registerTool(
  'osticket_list_kb_categories',
  {
    title: 'List Knowledge Base Categories',
    description: `List Knowledge Base categories (to resolve categoryId when creating articles).

Available with any KB permission: can_read_kb, can_create_kb, can_update_kb, or can_delete_kb.`,
    inputSchema: ListKbCategoriesInputSchema.shape,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true
    }
  },
  async () => {
    try {
      const categories = await apiClient.listKbCategories();
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            categories,
            count: categories.length
          }, null, 2)
        }]
      };
    } catch (error) {
      return {
        content: [{ type: 'text', text: formatError(error, 'Failed to list knowledge base categories') }],
        isError: true
      };
    }
  }
);

registerTool(
  'osticket_create_kb_article',
  {
    title: 'Create Knowledge Base Article',
    description: `Create a Knowledge Base FAQ article.

Requires can_create_kb. Question must be unique. Category is required.
listingType default is public (internal | public | featured).
Inline data:image base64 in answer/notes is converted to osTicket cid: files.

Args:
  - question (string, required)
  - answer (string, required): HTML body
  - categoryId or category (required): ID or name
  - listingType (optional)
  - notes (optional): staff notes
  - topics (number[], optional): help topic IDs

Example: { "question": "How do I reset my password?", "answer": "<p>Use the portal.</p>", "category": "Outlook" }`,
    inputSchema: CreateKbArticleInputSchemaShape.shape,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true
    }
  },
  async (params: CreateKbArticleInput) => {
    try {
      const validated = CreateKbArticleInputSchema.parse(params);
      const article = await apiClient.createKbArticle(compactRecord({
        question: validated.question,
        answer: validated.answer,
        categoryId: validated.categoryId,
        category: validated.category,
        listingType: validated.listingType,
        notes: validated.notes,
        topics: validated.topics
      }));
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({ success: true, article }, null, 2)
        }]
      };
    } catch (error) {
      return {
        content: [{ type: 'text', text: formatError(error, 'Failed to create knowledge base article') }],
        isError: true
      };
    }
  }
);

registerTool(
  'osticket_update_kb_article',
  {
    title: 'Update Knowledge Base Article',
    description: `Update a Knowledge Base article. Omitted fields are left unchanged.

Requires can_update_kb. At least one field besides id is required.

Args:
  - id (number, required)
  - question, answer, categoryId, category, listingType, notes, topics (optional)

Example: { "id": 12, "listingType": "internal", "answer": "<p>Updated.</p>" }`,
    inputSchema: UpdateKbArticleInputSchemaShape.shape,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true
    }
  },
  async (params: UpdateKbArticleInput) => {
    try {
      const validated = UpdateKbArticleInputSchema.parse(params);
      const { id, ...rest } = validated;
      const article = await apiClient.updateKbArticle(id, compactRecord(rest as Record<string, unknown>));
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({ success: true, article }, null, 2)
        }]
      };
    } catch (error) {
      return {
        content: [{ type: 'text', text: formatError(error, 'Failed to update knowledge base article') }],
        isError: true
      };
    }
  }
);

registerTool(
  'osticket_delete_kb_article',
  {
    title: 'Delete Knowledge Base Article',
    description: `Permanently delete a Knowledge Base article.

WARNING: Irreversible. Confirm the article id with the user first.
Requires can_delete_kb.

Args:
  - id (number, required): FAQ article ID`,
    inputSchema: DeleteKbArticleInputSchema.shape,
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: true
    }
  },
  async (params: DeleteKbArticleInput) => {
    try {
      const result = await apiClient.deleteKbArticle(params.id);
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            success: true,
            ...result,
            message: `Knowledge Base article ${params.id} deleted`
          }, null, 2)
        }]
      };
    } catch (error) {
      return {
        content: [{ type: 'text', text: formatError(error, 'Failed to delete knowledge base article') }],
        isError: true
      };
    }
  }
);

// ============================================================================
// Server Startup
// ============================================================================

async function main(): Promise<void> {
  logger.info(`Starting ${SERVER_NAME} v${SERVER_VERSION}...`);
  config.logSummary();

  // Health check
  const healthy = await apiClient.healthCheck();
  if (!healthy) {
    logger.warn('⚠ Health check failed - Some API endpoints may not be available');
  } else {
    logger.info('✓ Health check passed');
  }

  const permissions = await apiClient.getKeyPermissions();
  if (!permissions.endpointAvailable) {
    logger.warn('API key-permissions endpoint missing — delete tools will not be advertised');
  } else {
    logger.info(`API key permissions: ${[...permissions.granted].sort().join(', ') || '(none)'}`);
  }
  let advertised = 0;
  for (const tool of queuedTools) {
    if (!isToolAllowed(tool.name, permissions)) {
      logger.info(`Not advertising tool ${tool.name} (API key lacks permission)`);
      continue;
    }
    tool.apply();
    advertised += 1;
  }
  logger.info(`Advertising ${advertised} of ${queuedTools.length} tools`);

  // Connect via stdio
  const transport = new StdioServerTransport();
  await server.connect(transport);

  logger.info('✓ Server running and ready');
}

// Handle graceful shutdown
process.on('SIGINT', async () => {
  logger.info('Received SIGINT, shutting down...');
  await server.close();
  process.exit(0);
});

process.on('SIGTERM', async () => {
  logger.info('Received SIGTERM, shutting down...');
  await server.close();
  process.exit(0);
});

// Start server
main().catch((error) => {
  logger.error('Failed to start server:', error);
  process.exit(1);
});
