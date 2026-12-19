export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export const EMPTY_USAGE: TokenUsage = {
  promptTokens: 0,
  completionTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function num(record: Record<string, unknown> | null, keys: string[]): number {
  if (!record) {
    return 0;
  }
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'number' && Number.isFinite(value)) {
      return Math.max(0, Math.round(value));
    }
    if (typeof value === 'string' && value.trim()) {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) {
        return Math.max(0, Math.round(parsed));
      }
    }
  }
  return 0;
}

export function billedTokens(usage: TokenUsage): number {
  return usage.promptTokens + usage.completionTokens + usage.cacheReadTokens + usage.cacheWriteTokens;
}

export function addUsage(a: TokenUsage, b: TokenUsage): TokenUsage {
  return {
    promptTokens: a.promptTokens + b.promptTokens,
    completionTokens: a.completionTokens + b.completionTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
    cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens
  };
}

/** Parse OpenAI, Anthropic, and Cursor CLI usage objects. */
export function parseTokenUsage(raw: unknown): TokenUsage {
  const root = asRecord(raw);
  const usage = asRecord(root?.usage) ?? root;
  const prompt = num(usage, ['prompt_tokens', 'input_tokens', 'inputTokens', 'promptTokens']);
  const completion = num(usage, [
    'completion_tokens',
    'output_tokens',
    'outputTokens',
    'completionTokens'
  ]);
  const cacheRead = num(usage, [
    'cache_read_tokens',
    'cacheReadTokens',
    'cache_read_input_tokens',
    'cache_read_tokens'
  ]);
  const cacheWrite = num(usage, [
    'cache_write_tokens',
    'cacheWriteTokens',
    'cache_creation_input_tokens',
    'cache_creation_tokens'
  ]);
  return {
    promptTokens: prompt,
    completionTokens: completion,
    cacheReadTokens: cacheRead,
    cacheWriteTokens: cacheWrite
  };
}

export function formatTokenCount(value: number): string {
  return value.toLocaleString('de-DE');
}
