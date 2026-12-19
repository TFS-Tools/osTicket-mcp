/**
 * TypeScript Type Definitions for osTicket API Responses
 *
 * These types describe the known response structures from osTicket REST API.
 * Fields marked optional may not be present depending on API version/config.
 */

/** Attachment metadata returned with thread entries */
export interface AttachmentMetadata {
  id: number;
  file_id: number;
  filename: string;
  size: number;
  mime_type: string;
  inline: boolean;
}

/** Ticket thread entry (message, response, or note) — matches plugin getTicket */
export interface TicketThreadEntry {
  id: number;
  type: string;
  poster: string;
  body: string;
  timestamp: string;
  staffId?: number;
  staff?: string;
  userId?: number;
  attachments?: AttachmentMetadata[];
  attachment_count?: number;
}

/** Attachment download response from GET /api/tickets-attachment-download.php/:file_id.json */
export interface AttachmentDownloadResponse {
  file_id: number;
  filename: string;
  mime_type: string;
  size: number;
  content: string; // base64-encoded
}

export interface TicketUser {
  name: string;
  email: string;
}

/**
 * Full ticket payload from GET /api/tickets-get.php/:number.json
 * and POST /api/tickets-bulk-get.php (same shape).
 */
export interface TicketDetailResponse {
  id: number;
  number: string;
  subject: string;
  statusId: number;
  status: string;
  priorityId?: number;
  priority?: string;
  departmentId?: number;
  department?: string | null;
  topicId?: number;
  topic?: string | null;
  userId?: number;
  user?: TicketUser;
  staffId?: number | null;
  staff?: string | null;
  teamId?: number | null;
  team?: string | null;
  slaId?: number | null;
  sla?: string | null;
  created: string;
  updated?: string | null;
  duedate?: string | null;
  closed?: string | null;
  isOverdue?: boolean;
  isAnswered?: boolean;
  source?: string;
  ip?: string | null;
  children?: number[];
  thread?: TicketThreadEntry[];
}

/** Ticket summary in list/search results (no thread) */
export interface TicketSummary {
  id: number;
  number: string;
  subject: string;
  statusId?: number;
  status: string;
  priorityId?: number;
  priority?: string;
  departmentId?: number;
  department?: string | null;
  topicId?: number;
  topic?: string | null;
  created: string;
  updated?: string | null;
  dueDate?: string | null;
  staffId?: number | null;
  staff?: string | null;
  teamId?: number | null;
  team?: string | null;
  slaId?: number | null;
  sla?: string | null;
  isOverdue?: boolean;
  isAnswered?: boolean;
}

export interface BulkSearchResponse {
  tickets: TicketSummary[];
  count: number;
  limit: number;
  offset: number;
  has_more: boolean;
  next_offset?: number;
}

export interface BulkGetResponse {
  tickets: TicketDetailResponse[];
  missing: string[];
  count: number;
  requested: number;
}

export interface StatsBucket {
  total: number;
  open: number;
  closed: number;
  overdue: number;
}

export interface StaffStatsBucket extends StatsBucket {
  staff_id: number;
  staff_name: string;
}

/** Ticket statistics response */
export interface TicketStatsResponse {
  total?: number;
  open?: number;
  closed?: number;
  resolved?: number;
  overdue?: number;
  by_department?: Record<string, StatsBucket>;
  by_staff?: StaffStatsBucket[];
  [key: string]: unknown;
}

export interface AnalyzeTicketStatsResponse extends TicketStatsResponse {
  by_status?: Record<string, StatsBucket>;
  by_topic?: Record<string, StatsBucket>;
  by_priority?: Record<string, StatsBucket>;
  by_month?: Record<string, StatsBucket>;
  filters_applied?: Record<string, unknown>;
}

/** Update ticket response */
export interface UpdateTicketResponse {
  success?: boolean;
  message?: string;
  [key: string]: unknown;
}

/** Delete ticket response */
export interface DeleteTicketResponse {
  success?: boolean;
  message?: string;
}

/** Knowledge Base article list item */
export interface KbArticleSummary {
  id: number;
  question: string;
  teaser?: string;
  categoryId: number;
  category?: string | null;
  categoryPath?: string | null;
  listingTypeId: number;
  listingType: string;
  isPublished: boolean;
  helpTopicIds?: number[];
  helpTopics?: string[];
  created?: string;
  updated?: string;
  answer?: string;
  notes?: string;
  attachments?: AttachmentMetadata[];
  attachmentCount?: number;
}

/** Full Knowledge Base article */
export interface KbArticle extends KbArticleSummary {
  answer?: string;
  notes?: string;
}

export interface KbCategory {
  id: number;
  parentId?: number | null;
  name: string;
  fullName?: string;
  description?: string;
  visibilityId?: number;
  visibility?: string;
  isPublic?: boolean;
  faqCount?: number;
  created?: string | null;
  updated?: string | null;
}

export interface KbDeleteResponse {
  deleted: boolean;
  id: number;
  question: string;
}
