/**
 * Maps MCP tool names to osTicket API-key permission columns.
 * When the key-permissions endpoint is missing, delete tools stay hidden
 * (fail-closed); other tools stay advertised.
 */

export const DELETE_TOOL_NAMES = new Set([
  'osticket_delete_ticket',
  'osticket_delete_kb_article'
]);

/** Primary permission first; later entries are fallbacks matching the plugin. */
export const TOOL_PERMISSIONS: Record<string, string[]> = {
  osticket_get_ticket: ['can_read_tickets'],
  osticket_get_tickets: ['can_bulk_read', 'can_read_tickets'],
  osticket_list_tickets: ['can_read_tickets'],
  osticket_search_tickets: ['can_search_tickets', 'can_read_tickets'],
  osticket_search_tickets_bulk: ['can_bulk_search', 'can_search_tickets', 'can_read_tickets'],
  osticket_get_stats: ['can_read_stats', 'can_read_tickets'],
  osticket_analyze_ticket_stats: ['can_analyze_stats', 'can_read_stats', 'can_read_tickets'],
  osticket_create_ticket: ['can_create_tickets'],
  osticket_update_ticket: ['can_update_tickets'],
  osticket_delete_ticket: ['can_delete_tickets'],
  osticket_download_attachment: ['can_read_tickets'],
  osticket_get_parent_ticket: ['can_manage_subtickets'],
  osticket_get_child_tickets: ['can_manage_subtickets'],
  osticket_create_subticket_link: ['can_manage_subtickets'],
  osticket_unlink_subticket: ['can_manage_subtickets'],
  osticket_list_kb_articles: ['can_read_kb'],
  osticket_get_kb_article: ['can_read_kb'],
  osticket_list_kb_categories: ['can_read_kb'],
  osticket_create_kb_article: ['can_create_kb'],
  osticket_update_kb_article: ['can_update_kb'],
  osticket_delete_kb_article: ['can_delete_kb']
};

export type KeyPermissions = {
  endpointAvailable: boolean;
  granted: Set<string>;
};

export function isToolAllowed(name: string, perms: KeyPermissions): boolean {
  const need = TOOL_PERMISSIONS[name];
  if (!need || need.length === 0) {
    return true;
  }
  if (!perms.endpointAvailable) {
    return !DELETE_TOOL_NAMES.has(name);
  }
  return need.some((permission) => perms.granted.has(permission));
}
