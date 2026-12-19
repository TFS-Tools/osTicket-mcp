<?php
/**
 * Permission Enum
 *
 * Defines API key permission types for the extended API endpoints.
 * Maps to database columns in ost_api_key table.
 */

declare(strict_types=1);

enum Permission: string
{
    case CreateTickets = 'can_create_tickets';
    case UpdateTickets = 'can_update_tickets';
    case ReadTickets = 'can_read_tickets';
    case SearchTickets = 'can_search_tickets';
    case DeleteTickets = 'can_delete_tickets';
    case ReadStats = 'can_read_stats';
    case ManageSubtickets = 'can_manage_subtickets';
    case ReadKb = 'can_read_kb';
    case CreateKb = 'can_create_kb';
    case UpdateKb = 'can_update_kb';
    case DeleteKb = 'can_delete_kb';
    case AnalyzeStats = 'can_analyze_stats';
    case BulkSearch = 'can_bulk_search';
    case BulkRead = 'can_bulk_read';

    /**
     * Get human-readable label for this permission
     *
     * @return string
     */
    public function label(): string
    {
        return match ($this) {
            self::CreateTickets => 'Create Tickets',
            self::UpdateTickets => 'Update Tickets',
            self::ReadTickets => 'Read Tickets',
            self::SearchTickets => 'Search Tickets',
            self::DeleteTickets => 'Delete Tickets',
            self::ReadStats => 'Read Statistics',
            self::ManageSubtickets => 'Manage Subtickets',
            self::ReadKb => 'Read Knowledge Base',
            self::CreateKb => 'Create Knowledge Base',
            self::UpdateKb => 'Update Knowledge Base',
            self::DeleteKb => 'Delete Knowledge Base',
            self::AnalyzeStats => 'Analyze Ticket Statistics',
            self::BulkSearch => 'Bulk Search Tickets',
            self::BulkRead => 'Bulk Read Tickets',
        };
    }

    /**
     * Get associated API endpoint description
     *
     * @return string
     */
    public function endpoint(): string
    {
        return match ($this) {
            self::CreateTickets => 'POST /tickets',
            self::UpdateTickets => 'PATCH /tickets/:id',
            self::ReadTickets => 'GET /tickets/:number',
            self::SearchTickets => 'GET /tickets/search',
            self::DeleteTickets => 'DELETE /tickets/:number',
            self::ReadStats => 'GET /tickets-stats',
            self::ManageSubtickets => 'Subticket Operations',
            self::ReadKb => 'GET /kb-articles',
            self::CreateKb => 'POST /kb-articles-create',
            self::UpdateKb => 'PATCH /kb-articles-update/:id',
            self::DeleteKb => 'DELETE /kb-articles-delete/:id',
            self::AnalyzeStats => 'GET/POST /tickets-stats-analyze',
            self::BulkSearch => 'GET/POST /tickets-search-bulk',
            self::BulkRead => 'POST /tickets-bulk-get',
        };
    }

    /**
     * Get error message for unauthorized access
     *
     * @param string $context Additional context (e.g., "tickets", "statistics")
     * @return string
     */
    public function unauthorizedMessage(string $context = 'this operation'): string
    {
        return sprintf('API key not authorized to %s', match ($this) {
            self::CreateTickets => 'create tickets',
            self::UpdateTickets => 'update tickets',
            self::ReadTickets => "read {$context}",
            self::SearchTickets => 'search tickets',
            self::DeleteTickets => 'delete tickets',
            self::ReadStats => 'read ticket statistics',
            self::ManageSubtickets => 'manage subtickets',
            self::ReadKb => $context === 'this operation' ? 'read knowledge base articles' : "read {$context}",
            self::CreateKb => 'create knowledge base articles',
            self::UpdateKb => 'update knowledge base articles',
            self::DeleteKb => 'delete knowledge base articles',
            self::AnalyzeStats => 'analyze ticket statistics',
            self::BulkSearch => 'bulk-search tickets',
            self::BulkRead => 'bulk-read tickets',
        });
    }

    /**
     * Get all permission column names
     *
     * @return array<string>
     */
    public static function columnNames(): array
    {
        return array_column(self::cases(), 'value');
    }

    /**
     * Get fallback permission (if any)
     *
     * For some permissions, a more general permission may grant access.
     * This matches the original fallback behavior in the controller:
     * - SearchTickets falls back to ReadTickets
     * - ReadStats falls back to ReadTickets
     *
     * @return self|null
     */
    public function fallback(): ?self
    {
        return match ($this) {
            self::SearchTickets => self::ReadTickets,
            self::ReadStats => self::ReadTickets,
            self::AnalyzeStats => self::ReadStats,
            self::BulkSearch => self::SearchTickets,
            self::BulkRead => self::ReadTickets,
            default => null,
        };
    }
}
