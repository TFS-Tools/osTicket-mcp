import type { RuntimeConfig } from '../db/index.js';
import { AnthropicProvider } from './anthropic.js';
import { OpenAiCompatibleProvider } from './openaiCompatible.js';
import type { LlmProvider } from './types.js';

export type { ChatMessage, LlmProvider, LlmTool, ToolCall } from './types.js';

export function createLlmProvider(config: Pick<RuntimeConfig, 'llmProvider' | 'llmBaseUrl' | 'llmApiKey' | 'llmModel'>): LlmProvider {
  if (config.llmProvider === 'anthropic') {
    const base = config.llmBaseUrl || 'https://api.anthropic.com';
    return new AnthropicProvider(base, config.llmApiKey, config.llmModel);
  }
  return new OpenAiCompatibleProvider(config.llmBaseUrl, config.llmApiKey, config.llmModel);
}
