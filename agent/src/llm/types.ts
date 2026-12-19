import type { TokenUsage } from '../tokenUsage.js';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  toolCallId?: string;
  name?: string;
  toolCalls?: ToolCall[];
}

export interface ToolCall {
  id: string;
  name: string;
  arguments: string;
}

export interface LlmTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface LlmStreamEvent {
  type: 'text' | 'tool_calls' | 'done';
  text?: string;
  toolCalls?: ToolCall[];
}

export interface LlmCompleteArgs {
  messages: ChatMessage[];
  tools: LlmTool[];
  signal: AbortSignal;
  onEvent: (event: LlmStreamEvent) => void;
}

export interface LlmProvider {
  readonly configured: boolean;
  complete(args: LlmCompleteArgs): Promise<TokenUsage>;
}
