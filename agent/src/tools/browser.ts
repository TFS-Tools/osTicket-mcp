import {
  BROWSER_TOOL_FILL_FORM_FIELDS,
  BROWSER_TOOL_GET_TAB_CONTEXT,
  type BrowserToolName
} from '../protocol.js';

export interface LlmToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export const BROWSER_TOOLS: LlmToolDef[] = [
  {
    name: BROWSER_TOOL_GET_TAB_CONTEXT,
    description:
      'Read the staff member’s current browser tab: URL, title, ticket number, labeled form fields, selected text, and truncated visible text. Use this when the user is looking at an osTicket page.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false
    }
  },
  {
    name: BROWSER_TOOL_FILL_FORM_FIELDS,
    description:
      'Fill form fields on the current osTicket tab (text, textarea, select, dates). Prefer field name or id. Does not submit the form or click Post Reply.',
    inputSchema: {
      type: 'object',
      properties: {
        fields: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              selectorOrName: { type: 'string' },
              value: { type: 'string' }
            },
            required: ['selectorOrName', 'value']
          }
        }
      },
      required: ['fields']
    }
  }
];

export function isBrowserTool(name: string): name is BrowserToolName {
  return name === BROWSER_TOOL_GET_TAB_CONTEXT || name === BROWSER_TOOL_FILL_FORM_FIELDS;
}
