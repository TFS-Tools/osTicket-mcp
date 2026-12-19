import { EMPTY_USAGE, addUsage, parseTokenUsage, type TokenUsage } from '../tokenUsage.js';
import { toLlmInputSchema } from './schema.js';
import type { ChatMessage, LlmCompleteArgs, LlmProvider, LlmTool, ToolCall } from './types.js';

function toAnthropicMessages(messages: ChatMessage[]): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  let pendingToolUses: Array<Record<string, unknown>> = [];
  let pendingToolResults: Array<Record<string, unknown>> = [];

  const flushTools = (): void => {
    if (pendingToolUses.length > 0) {
      out.push({ role: 'assistant', content: pendingToolUses });
      pendingToolUses = [];
    }
    if (pendingToolResults.length > 0) {
      out.push({ role: 'user', content: pendingToolResults });
      pendingToolResults = [];
    }
  };

  for (const msg of messages) {
    if (msg.role === 'system') {
      continue;
    }
    if (msg.role === 'assistant' && msg.toolCalls && msg.toolCalls.length > 0) {
      flushTools();
      for (const call of msg.toolCalls) {
        let input: unknown = {};
        try {
          input = JSON.parse(call.arguments);
        } catch {
          input = {};
        }
        pendingToolUses.push({
          type: 'tool_use',
          id: call.id,
          name: call.name,
          input
        });
      }
      continue;
    }
    if (msg.role === 'tool') {
      pendingToolResults.push({
        type: 'tool_result',
        tool_use_id: msg.toolCallId ?? '',
        content: msg.content
      });
      continue;
    }
    flushTools();
    out.push({ role: msg.role, content: msg.content });
  }
  flushTools();
  return out;
}

function toAnthropicTools(tools: LlmTool[]): Array<Record<string, unknown>> {
  return tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    input_schema: toLlmInputSchema(tool.inputSchema)
  }));
}

export class AnthropicProvider implements LlmProvider {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
    private readonly model: string
  ) {}

  get configured(): boolean {
    return this.apiKey.length > 0 && this.model.length > 0;
  }

  async complete(args: LlmCompleteArgs): Promise<TokenUsage> {
    const system = args.messages.find((m) => m.role === 'system')?.content ?? '';
    const url = `${this.baseUrl.replace(/\/$/, '')}/v1/messages`;
    const body: Record<string, unknown> = {
      model: this.model,
      stream: true,
      max_tokens: 4096,
      system,
      messages: toAnthropicMessages(args.messages)
    };
    if (args.tools.length > 0) {
      body.tools = toAnthropicTools(args.tools);
    }

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify(body),
      signal: args.signal
    });

    if (!response.ok) {
      throw new Error(`LLM request failed (${response.status})`);
    }
    if (!response.body) {
      throw new Error('LLM response had no body');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const toolCalls: ToolCall[] = [];
    let currentTool: { id: string; name: string; arguments: string } | null = null;
    let finished = false;
    let usage = { ...EMPTY_USAGE };

    while (!finished) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      buffer += decoder.decode(value, { stream: true });
      if (buffer.length > 2_000_000) {
        throw new Error('LLM stream overflow');
      }
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) {
          continue;
        }
        const data = trimmed.slice(5).trim();
        if (!data) {
          continue;
        }
        let event: Record<string, unknown>;
        try {
          event = JSON.parse(data) as Record<string, unknown>;
        } catch {
          continue;
        }
        const type = event.type;
        if (type === 'content_block_start') {
          const block = event.content_block as { type?: string; id?: string; name?: string } | undefined;
          if (block?.type === 'tool_use' && block.id && block.name) {
            currentTool = { id: block.id, name: block.name, arguments: '' };
          }
        } else if (type === 'content_block_delta') {
          const delta = event.delta as { type?: string; text?: string; partial_json?: string } | undefined;
          if (delta?.type === 'text_delta' && delta.text) {
            args.onEvent({ type: 'text', text: delta.text });
          }
          if (delta?.type === 'input_json_delta' && delta.partial_json && currentTool) {
            currentTool.arguments += delta.partial_json;
          }
        } else if (type === 'content_block_stop') {
          if (currentTool) {
            toolCalls.push({
              id: currentTool.id,
              name: currentTool.name,
              arguments: currentTool.arguments || '{}'
            });
            currentTool = null;
          }
        } else if (type === 'message_delta') {
          const delta = event.usage ?? (event.delta as { usage?: unknown } | undefined)?.usage;
          if (delta) {
            usage = addUsage(usage, parseTokenUsage({ usage: delta }));
          }
        } else if (type === 'message_start') {
          const message = event.message as { usage?: unknown } | undefined;
          if (message?.usage) {
            usage = addUsage(usage, parseTokenUsage({ usage: message.usage }));
          }
        } else if (type === 'message_stop') {
          finished = true;
        }
      }
    }

    if (toolCalls.length > 0) {
      args.onEvent({ type: 'tool_calls', toolCalls });
    }
    args.onEvent({ type: 'done' });
    return usage;
  }
}
