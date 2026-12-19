import { EMPTY_USAGE, parseTokenUsage, type TokenUsage } from '../tokenUsage.js';
import { toLlmInputSchema } from './schema.js';
import type { ChatMessage, LlmCompleteArgs, LlmProvider, LlmTool, ToolCall } from './types.js';

function toOpenAiMessages(messages: ChatMessage[]): Array<Record<string, unknown>> {
  return messages.map((msg) => {
    if (msg.role === 'tool') {
      return {
        role: 'tool',
        tool_call_id: msg.toolCallId ?? '',
        content: msg.content
      };
    }
    if (msg.role === 'assistant' && msg.toolCalls && msg.toolCalls.length > 0) {
      return {
        role: 'assistant',
        content: msg.content || null,
        tool_calls: msg.toolCalls.map((call) => ({
          id: call.id,
          type: 'function',
          function: { name: call.name, arguments: call.arguments }
        }))
      };
    }
    return { role: msg.role, content: msg.content };
  });
}

function toOpenAiTools(tools: LlmTool[]): Array<Record<string, unknown>> {
  return tools.map((tool) => ({
    type: 'function',
    function: {
      name: tool.name,
      description: tool.description,
      parameters: toLlmInputSchema(tool.inputSchema)
    }
  }));
}

interface ToolCallAcc {
  id: string;
  name: string;
  arguments: string;
}

export class OpenAiCompatibleProvider implements LlmProvider {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
    private readonly model: string
  ) {}

  get configured(): boolean {
    return this.apiKey.length > 0 && this.model.length > 0;
  }

  async complete(args: LlmCompleteArgs): Promise<TokenUsage> {
    const url = `${this.baseUrl.replace(/\/$/, '')}/chat/completions`;
    const body: Record<string, unknown> = {
      model: this.model,
      stream: true,
      stream_options: { include_usage: true },
      messages: toOpenAiMessages(args.messages)
    };
    if (args.tools.length > 0) {
      body.tools = toOpenAiTools(args.tools);
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json'
    };
    if (this.apiKey) {
      headers.Authorization = `Bearer ${this.apiKey}`;
    }

    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: args.signal
    });

    if (!response.ok) {
      await response.text().catch(() => '');
      throw new Error(`LLM request failed (${response.status})`);
    }

    if (!response.body) {
      throw new Error('LLM response had no body');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const toolAcc = new Map<number, ToolCallAcc>();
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
        if (data === '[DONE]') {
          finished = true;
          break;
        }
        let parsed: unknown;
        try {
          parsed = JSON.parse(data);
        } catch {
          continue;
        }
        if (!parsed || typeof parsed !== 'object') {
          continue;
        }
        const rec = parsed as { choices?: Array<{ delta?: Record<string, unknown> }>; usage?: unknown };
        if (rec.usage) {
          usage = parseTokenUsage(rec);
        }
        const choice = rec.choices?.[0];
        const delta = choice?.delta;
        if (!delta) {
          continue;
        }
        if (typeof delta.content === 'string' && delta.content.length > 0) {
          args.onEvent({ type: 'text', text: delta.content });
        }
        const toolCalls = delta.tool_calls as
          | Array<{ index?: number; id?: string; function?: { name?: string; arguments?: string } }>
          | undefined;
        if (Array.isArray(toolCalls)) {
          for (const part of toolCalls) {
            const index = part.index ?? 0;
            const current = toolAcc.get(index) ?? { id: '', name: '', arguments: '' };
            if (part.id) {
              current.id = part.id;
            }
            if (part.function?.name) {
              current.name += part.function.name;
            }
            if (part.function?.arguments) {
              current.arguments += part.function.arguments;
            }
            toolAcc.set(index, current);
          }
        }
      }
    }

    if (toolAcc.size > 0) {
      const calls: ToolCall[] = [...toolAcc.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([, call]) => ({
          id: call.id || `call_${call.name}`,
          name: call.name,
          arguments: call.arguments || '{}'
        }));
      args.onEvent({ type: 'tool_calls', toolCalls: calls });
    }
    args.onEvent({ type: 'done' });
    return usage;
  }
}
