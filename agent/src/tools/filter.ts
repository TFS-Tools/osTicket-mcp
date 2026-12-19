export const DELETE_TOOL_NAMES = new Set([
  'osticket_delete_ticket',
  'osticket_delete_kb_article'
]);

function isOmittedDeleteTool(name: string): boolean {
  if (DELETE_TOOL_NAMES.has(name)) {
    return true;
  }
  return /osticket_.*delete.*/.test(name);
}

export const CONFIRM_MCP_TOOLS = new Set([
  'osticket_update_ticket',
  'osticket_create_ticket',
  'osticket_create_kb_article',
  'osticket_update_kb_article',
  'osticket_create_subticket_link',
  'osticket_unlink_subticket'
]);

export function requiresMcpConfirm(name: string): boolean {
  return CONFIRM_MCP_TOOLS.has(name);
}

export interface McpToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export function filterMcpTools(tools: McpToolDef[]): McpToolDef[] {
  return tools.filter((tool) => !isOmittedDeleteTool(tool.name));
}
