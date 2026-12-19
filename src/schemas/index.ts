/**
 * Zod Schemas for osTicket MCP Server
 *
 * Provides runtime input validation with proper type constraints
 * and descriptive error messages.
 */

import { z } from 'zod';

// Import constants from shared module (avoid duplication)
import { DEFAULT_LIMIT, MAX_LIMIT, MAX_ATTACHMENTS, MAX_BULK_READ, DEFAULT_BULK_SEARCH_LIMIT } from '../constants.js';

// Re-export for convenience
export { DEFAULT_LIMIT, MAX_LIMIT, MAX_BULK_READ };

// ============================================================================
// Enums
// ============================================================================

/** Shared content format for ticket messages and notes */
export enum ContentFormat {
  MARKDOWN = 'markdown',
  HTML = 'html',
  TEXT = 'text'
}

// ============================================================================
// Common Schemas
// ============================================================================

export const TicketNumberSchema = z.string()
  .min(1, 'Ticket number is required')
  .max(20, 'Ticket number must not exceed 20 characters')
  .regex(/^\d+$/, 'Ticket number must contain only digits')
  .describe('Public ticket number (e.g., "680284")');

export const TicketIdSchema = z.number()
  .int('Ticket ID must be an integer')
  .positive('Ticket ID must be positive')
  .describe('Internal ticket database ID');

export const PaginationSchema = z.object({
  limit: z.number()
    .int()
    .min(1, 'Limit must be at least 1')
    .max(MAX_LIMIT, `Limit must not exceed ${MAX_LIMIT}`)
    .default(DEFAULT_LIMIT)
    .describe(`Maximum results to return (default: ${DEFAULT_LIMIT}, max: ${MAX_LIMIT})`),
  offset: z.number()
    .int()
    .min(0, 'Offset cannot be negative')
    .default(0)
    .describe('Number of results to skip for pagination (default: 0)')
});

// ============================================================================
// Attachment Schema
// ============================================================================

export const AttachmentInputSchema = z.object({
  path: z.string()
    .min(1, 'File path is required')
    .describe('Absolute file path to attach (e.g., "/tmp/screenshot.png")')
});

export const AttachmentsArraySchema = z.array(AttachmentInputSchema)
  .min(1, 'At least one attachment is required')
  .max(MAX_ATTACHMENTS, `Maximum ${MAX_ATTACHMENTS} attachments allowed`)
  .optional()
  .describe(`Array of file paths to attach (max ${MAX_ATTACHMENTS}). Each file max 10 MB.`);

// ============================================================================
// Tool Input Schemas
// ============================================================================

/**
 * osticket_get_ticket - Get a specific ticket with all messages
 */
const GetTicketInputSchemaBase = z.object({
  id: TicketIdSchema.optional(),
  number: TicketNumberSchema.optional()
}).strict();

// Schema with refinement for runtime validation
export const GetTicketInputSchema = GetTicketInputSchemaBase.refine(
  data => data.id !== undefined || data.number !== undefined,
  { message: 'Either id or number parameter is required' }
);

// Shape for MCP SDK registration (without refinement)
export const GetTicketInputSchemaShape = GetTicketInputSchemaBase;

export type GetTicketInput = z.infer<typeof GetTicketInputSchema>;

/**
 * osticket_list_tickets - List tickets with filters
 */
export const TicketStatusEnum = z.enum(['open', 'closed', 'resolved', 'archived']);

export const ListTicketsInputSchema = z.object({
  status: TicketStatusEnum
    .optional()
    .describe('Filter by status (open, closed, resolved, archived)'),
  departmentId: z.number()
    .int()
    .positive()
    .optional()
    .describe('Filter by department ID'),
  limit: PaginationSchema.shape.limit,
  offset: PaginationSchema.shape.offset
}).strict();

export type ListTicketsInput = z.infer<typeof ListTicketsInputSchema>;

/**
 * osticket_search_tickets - Search tickets by subject or number
 */
export const SearchTicketsInputSchema = z.object({
  query: z.string()
    .min(2, 'Query must be at least 2 characters')
    .max(200, 'Query must not exceed 200 characters')
    .describe('Search string to match against ticket subjects and numbers'),
  limit: PaginationSchema.shape.limit,
  offset: PaginationSchema.shape.offset
}).strict();

export type SearchTicketsInput = z.infer<typeof SearchTicketsInputSchema>;

/**
 * osticket_get_stats - No input required
 */
export const GetStatsInputSchema = z.object({}).strict();

export type GetStatsInput = z.infer<typeof GetStatsInputSchema>;

/**
 * osticket_create_ticket - Create a new ticket
 */
export const CreateTicketInputSchema = z.object({
  projectContext: z.string()
    .min(1)
    .max(100)
    .optional()
    .describe('Project name/path this ticket relates to. Will be prepended as "**Projekt:** [value]"'),
  name: z.string()
    .min(1)
    .max(100)
    .optional()
    .describe('User name (uses OSTICKET_DEFAULT_NAME if not provided)'),
  email: z.string()
    .email('Invalid email format')
    .optional()
    .describe('User email (uses OSTICKET_DEFAULT_EMAIL if not provided)'),
  subject: z.string()
    .min(1, 'Subject is required')
    .max(255, 'Subject must not exceed 255 characters')
    .describe('Ticket subject/title'),
  message: z.string()
    .min(1, 'Message is required')
    .max(65535, 'Message must not exceed 65535 characters')
    .describe('Ticket message/description (supports Markdown)'),
  format: z.nativeEnum(ContentFormat)
    .default(ContentFormat.MARKDOWN)
    .describe('Message format: markdown (default), html, or text'),
  topicId: z.number()
    .int()
    .positive()
    .optional()
    .describe('Help Topic ID (uses OSTICKET_DEFAULT_TOPIC_ID if not provided)'),
  attachments: AttachmentsArraySchema
}).strict();

export type CreateTicketInput = z.infer<typeof CreateTicketInputSchema>;

/**
 * osticket_update_ticket - Update an existing ticket
 */
const UpdateTicketInputSchemaBase = z.object({
  number: TicketNumberSchema,
  departmentId: z.union([z.string().min(1).max(255), z.number()])
    .optional()
    .describe('Department ID or name'),
  statusId: z.union([z.string().min(1).max(255), z.number()])
    .optional()
    .describe('Status ID or name (e.g., "Open", "Closed")'),
  topicId: z.union([z.string().min(1).max(255), z.number()])
    .optional()
    .describe('Help Topic ID or name'),
  staffId: z.union([z.string().min(1).max(255), z.number()])
    .optional()
    .describe('Staff ID or username to assign ticket'),
  slaId: z.union([z.string().min(1).max(255), z.number()])
    .optional()
    .describe('SLA Plan ID or name'),
  dueDate: z.string()
    .regex(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2})?$/, 'Must be ISO 8601 format (YYYY-MM-DD or YYYY-MM-DDTHH:MM:SS)')
    .nullable()
    .optional()
    .describe('Due date in ISO 8601 format (e.g., "2025-01-31" or "2025-01-31T17:30:00"). Set to null to clear.'),
  parentTicketNumber: z.string()
    .regex(/^\d+$/, 'Parent ticket number must contain only digits')
    .optional()
    .describe('Parent ticket number (makes this a subticket)'),
  note: z.string()
    .min(1, 'Note cannot be empty')
    .max(65535)
    .optional()
    .describe('Internal note (staff only, not visible to user)'),
  noteTitle: z.string()
    .max(100)
    .optional()
    .describe('Title for internal note (default: "KI-Agent")'),
  notePoster: z.string()
    .max(80)
    .optional()
    .describe('Display name for the note poster in the ticket thread (default: "KI-Agent")'),
  noteFormat: z.nativeEnum(ContentFormat)
    .default(ContentFormat.MARKDOWN)
    .describe('Format for note: markdown (default), html, or text'),
  attachments: AttachmentsArraySchema
}).strict();

// Schema with refinement for runtime validation
export const UpdateTicketInputSchema = UpdateTicketInputSchemaBase.refine(
  data => {
    // Exclude 'number' (required) and check if at least one other field is set
    const { number: _number, ...rest } = data;
    return Object.values(rest).some(v => v !== undefined);
  },
  { message: 'At least one field must be provided for update besides ticket number' }
);

// Shape for MCP SDK registration (without refinement)
export const UpdateTicketInputSchemaShape = UpdateTicketInputSchemaBase;

export type UpdateTicketInput = z.infer<typeof UpdateTicketInputSchema>;

/**
 * osticket_delete_ticket - Delete a ticket permanently
 */
export const DeleteTicketInputSchema = z.object({
  number: TicketNumberSchema
}).strict();

export type DeleteTicketInput = z.infer<typeof DeleteTicketInputSchema>;

/**
 * osticket_get_parent_ticket - Get parent of a subticket
 */
export const GetParentTicketInputSchema = z.object({
  number: TicketNumberSchema.describe('Child ticket number')
}).strict();

export type GetParentTicketInput = z.infer<typeof GetParentTicketInputSchema>;

/**
 * osticket_get_child_tickets - Get subtickets of a parent
 */
export const GetChildTicketsInputSchema = z.object({
  number: TicketNumberSchema.describe('Parent ticket number')
}).strict();

export type GetChildTicketsInput = z.infer<typeof GetChildTicketsInputSchema>;

/**
 * osticket_create_subticket_link - Link two tickets
 */
export const CreateSubticketLinkInputSchema = z.object({
  parentNumber: TicketNumberSchema.describe('Parent ticket number'),
  childNumber: TicketNumberSchema.describe('Child ticket number')
}).strict();

export type CreateSubticketLinkInput = z.infer<typeof CreateSubticketLinkInputSchema>;

/**
 * osticket_unlink_subticket - Remove parent-child relationship
 */
export const UnlinkSubticketInputSchema = z.object({
  number: TicketNumberSchema.describe('Child ticket number to unlink')
}).strict();

export type UnlinkSubticketInput = z.infer<typeof UnlinkSubticketInputSchema>;

/**
 * osticket_download_attachment - Download a ticket attachment by file ID
 */
export const DownloadAttachmentInputSchema = z.object({
  file_id: z.number()
    .int('File ID must be an integer')
    .positive('File ID must be positive')
    .describe('File ID from ticket thread entry attachment metadata (file_id field)')
}).strict();

export type DownloadAttachmentInput = z.infer<typeof DownloadAttachmentInputSchema>;

// ============================================================================
// Knowledge Base
// ============================================================================

export const KbListingTypeSchema = z.union([
  z.enum(['internal', 'public', 'featured']),
  z.literal(0),
  z.literal(1),
  z.literal(2)
]).describe('Listing type: internal, public, featured (or 0, 1, 2)');

export const KbArticleIdSchema = z.number()
  .int('Article ID must be an integer')
  .positive('Article ID must be positive')
  .describe('FAQ article ID (ost_faq.faq_id)');

/**
 * osticket_list_kb_articles
 */
export const ListKbArticlesInputSchema = z.object({
  query: z.string()
    .min(1)
    .max(200)
    .optional()
    .describe('Search in question and answer'),
  categoryId: z.union([z.number().int().positive(), z.string().min(1)])
    .optional()
    .describe('Filter by category ID or name'),
  category: z.string()
    .min(1)
    .max(255)
    .optional()
    .describe('Filter by category name (case-insensitive) or ID'),
  listingType: KbListingTypeSchema.optional(),
  includeAnswer: z.boolean()
    .optional()
    .describe('Include full HTML answers (default: false; list returns teaser only)'),
  limit: PaginationSchema.shape.limit,
  offset: PaginationSchema.shape.offset,
  sort: z.enum(['question', 'created', 'updated'])
    .optional()
    .describe('Sort field (default: question)')
}).strict();

export type ListKbArticlesInput = z.infer<typeof ListKbArticlesInputSchema>;

/**
 * osticket_get_kb_article
 */
export const GetKbArticleInputSchema = z.object({
  id: KbArticleIdSchema
}).strict();

export type GetKbArticleInput = z.infer<typeof GetKbArticleInputSchema>;

/**
 * osticket_list_kb_categories
 */
export const ListKbCategoriesInputSchema = z.object({}).strict();

export type ListKbCategoriesInput = z.infer<typeof ListKbCategoriesInputSchema>;

const CreateKbArticleInputSchemaBase = z.object({
  question: z.string()
    .min(1, 'Question is required')
    .max(255)
    .describe('Unique article title'),
  answer: z.string()
    .min(1, 'Answer is required')
    .max(65535)
    .describe('HTML article body. Inline data:image/...;base64 URIs become cid: attachments.'),
  categoryId: z.union([z.number().int().positive(), z.string().min(1)])
    .optional()
    .describe('Category ID or name'),
  category: z.string()
    .min(1)
    .max(255)
    .optional()
    .describe('Category name (case-insensitive) or ID'),
  listingType: KbListingTypeSchema.optional(),
  notes: z.string()
    .max(65535)
    .optional()
    .describe('Internal staff notes'),
  topics: z.array(z.number().int().positive())
    .optional()
    .describe('Help topic IDs')
}).strict();

export const CreateKbArticleInputSchema = CreateKbArticleInputSchemaBase.refine(
  data => data.categoryId !== undefined || data.category !== undefined,
  { message: 'categoryId or category is required' }
);

export const CreateKbArticleInputSchemaShape = CreateKbArticleInputSchemaBase;

export type CreateKbArticleInput = z.infer<typeof CreateKbArticleInputSchema>;

const UpdateKbArticleInputSchemaBase = z.object({
  id: KbArticleIdSchema,
  question: z.string().min(1).max(255).optional(),
  answer: z.string().min(1).max(65535).optional(),
  categoryId: z.union([z.number().int().positive(), z.string().min(1)]).optional(),
  category: z.string().min(1).max(255).optional(),
  listingType: KbListingTypeSchema.optional(),
  notes: z.string().max(65535).optional(),
  topics: z.array(z.number().int().positive()).optional()
}).strict();

export const UpdateKbArticleInputSchema = UpdateKbArticleInputSchemaBase.refine(
  data => {
    const { id: _id, ...rest } = data;
    return Object.values(rest).some(v => v !== undefined);
  },
  { message: 'At least one field besides id must be provided' }
);

export const UpdateKbArticleInputSchemaShape = UpdateKbArticleInputSchemaBase;

export type UpdateKbArticleInput = z.infer<typeof UpdateKbArticleInputSchema>;

/**
 * osticket_delete_kb_article
 */
export const DeleteKbArticleInputSchema = z.object({
  id: KbArticleIdSchema
}).strict();

export type DeleteKbArticleInput = z.infer<typeof DeleteKbArticleInputSchema>;

const DateBoundSchema = z.string()
  .regex(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2})?$/, 'Must be YYYY-MM-DD or YYYY-MM-DDTHH:MM:SS')
  .describe('Date bound: YYYY-MM-DD or YYYY-MM-DDTHH:MM:SS');

const TicketFilterFields = {
  query: z.string()
    .min(1)
    .max(200)
    .optional()
    .describe('Match ticket subject (contains)'),
  status: z.union([TicketStatusEnum, z.string().min(1), z.number().int().positive()])
    .optional()
    .describe('Status name or ID'),
  department: z.union([z.string().min(1), z.number().int().positive()])
    .optional()
    .describe('Department name or ID'),
  departmentId: z.union([z.string().min(1), z.number().int().positive()])
    .optional()
    .describe('Department ID or name'),
  topic: z.union([z.string().min(1), z.number().int().positive()])
    .optional()
    .describe('Help topic name or ID'),
  topicId: z.union([z.string().min(1), z.number().int().positive()])
    .optional()
    .describe('Help topic ID or name'),
  staffId: z.union([z.string().min(1), z.number().int().positive()])
    .optional()
    .describe('Assigned staff ID or name'),
  createdFrom: DateBoundSchema.optional(),
  createdTo: DateBoundSchema.optional(),
  updatedFrom: DateBoundSchema.optional(),
  updatedTo: DateBoundSchema.optional()
};

/**
 * osticket_analyze_ticket_stats - Filtered statistics with extra groupings
 */
export const AnalyzeTicketStatsInputSchema = z.object(TicketFilterFields).strict();

export type AnalyzeTicketStatsInput = z.infer<typeof AnalyzeTicketStatsInputSchema>;

/**
 * osticket_search_tickets_bulk - Mass-search summaries (max 500 per page)
 */
export const SearchTicketsBulkInputSchema = z.object({
  ...TicketFilterFields,
  numbers: z.array(TicketNumberSchema)
    .max(MAX_LIMIT)
    .optional()
    .describe('Restrict results to these ticket numbers'),
  limit: z.number()
    .int()
    .min(1)
    .max(MAX_LIMIT)
    .default(DEFAULT_BULK_SEARCH_LIMIT)
    .describe(`Maximum results to return (default: ${DEFAULT_BULK_SEARCH_LIMIT}, max: ${MAX_LIMIT})`),
  offset: PaginationSchema.shape.offset,
  sort: z.enum(['created', 'updated', 'number'])
    .optional()
    .describe('Sort field (default: created)')
}).strict();

export type SearchTicketsBulkInput = z.infer<typeof SearchTicketsBulkInputSchema>;

const GetTicketsInputSchemaBase = z.object({
  numbers: z.array(TicketNumberSchema)
    .min(1)
    .max(MAX_BULK_READ)
    .optional()
    .describe(`Public ticket numbers (max ${MAX_BULK_READ} per request)`),
  ids: z.array(TicketIdSchema)
    .min(1)
    .max(MAX_BULK_READ)
    .optional()
    .describe(`Internal ticket IDs (max ${MAX_BULK_READ} per request)`)
}).strict();

export const GetTicketsInputSchema = GetTicketsInputSchemaBase.refine(
  data => {
    const count = (data.numbers?.length ?? 0) + (data.ids?.length ?? 0);
    return count >= 1 && count <= MAX_BULK_READ;
  },
  { message: `Provide numbers and/or ids (1–${MAX_BULK_READ} total). For more tickets, send another request.` }
);

export const GetTicketsInputSchemaShape = GetTicketsInputSchemaBase;

export type GetTicketsInput = z.infer<typeof GetTicketsInputSchema>;

