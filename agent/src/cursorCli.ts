import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { EMPTY_USAGE, parseTokenUsage, type TokenUsage } from './tokenUsage.js';

export interface CursorCliOptions {
  bin: string;
  workspace: string;
  prompt: string;
  resumeId?: string;
  model?: string;
  extraEnv: Record<string, string>;
  signal: AbortSignal;
  onDelta: (text: string) => void;
  onToolProgress: (label: string) => void;
  onSessionId: (id: string) => void;
  onUsage?: (usage: TokenUsage) => void;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function extractText(message: unknown): string {
  const rec = asRecord(message);
  const content = rec?.content;
  if (typeof content === 'string') {
    return content;
  }
  if (!Array.isArray(content)) {
    return '';
  }
  const parts: string[] = [];
  for (const block of content) {
    const item = asRecord(block);
    if (item && typeof item.text === 'string') {
      parts.push(item.text);
    }
  }
  return parts.join('');
}

function toolLabel(event: Record<string, unknown>): string {
  const call = asRecord(event.tool_call);
  if (!call) {
    return 'tool';
  }
  const keys = Object.keys(call);
  const first = keys[0] ?? 'tool';
  const inner = asRecord(call[first]);
  const args = asRecord(inner?.args);
  const path = typeof args?.path === 'string' ? args.path : '';
  return path ? `${first} ${path}` : first.replace(/ToolCall$/u, '');
}

function fieldPresent(value: unknown): boolean {
  return value !== undefined && value !== null && value !== '';
}

/**
 * `--stream-partial-output` emits three assistant events. Only timestamped
 * events without `model_call_id` are new text; the other two replay the same
 * segment (before a tool call, and once more at the end of the turn).
 * https://cursor.com/docs/cli/reference/output-format
 */
function assistantDeltaText(
  event: Record<string, unknown>,
  state: { sawPartial: boolean }
): string | null {
  const text = extractText(event.message);
  if (!text) {
    return null;
  }
  const hasTimestamp = fieldPresent(event.timestamp_ms);
  const bufferedBeforeTool = fieldPresent(event.model_call_id);
  if (bufferedBeforeTool) {
    return null;
  }
  if (hasTimestamp) {
    state.sawPartial = true;
    return text;
  }
  if (state.sawPartial) {
    return null;
  }
  return text;
}

export function runCursorCli(options: CursorCliOptions): Promise<TokenUsage> {
  const args = [
    '-p',
    '--force',
    '--approve-mcps',
    '--trust',
    '--workspace',
    options.workspace,
    '--output-format',
    'stream-json',
    '--stream-partial-output'
  ];
  if (options.resumeId) {
    args.push('--resume', options.resumeId);
  }
  const model = options.model?.trim();
  if (model) {
    args.push('--model', model);
  }
  args.push(options.prompt);

  return new Promise((resolve, reject) => {
    const child = spawn(options.bin, args, {
      cwd: options.workspace,
      env: { ...process.env, ...options.extraEnv },
      stdio: ['ignore', 'pipe', 'pipe']
    });

    let killTimer: ReturnType<typeof setTimeout> | undefined;
    const onAbort = (): void => {
      child.kill('SIGTERM');
      killTimer = setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) {
          child.kill('SIGKILL');
        }
      }, 2500);
    };
    if (options.signal.aborted) {
      onAbort();
    } else {
      options.signal.addEventListener('abort', onAbort, { once: true });
    }

    const stdout = createInterface({ input: child.stdout });
    const streamState = { sawPartial: false };
    let usage: TokenUsage = { ...EMPTY_USAGE };
    stdout.on('line', (line) => {
      const trimmed = line.trim();
      if (!trimmed.startsWith('{')) {
        return;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        return;
      }
      const event = asRecord(parsed);
      if (!event || typeof event.type !== 'string') {
        return;
      }
      const sessionId =
        (typeof event.session_id === 'string' && event.session_id) ||
        (typeof event.sessionId === 'string' && event.sessionId) ||
        '';
      if (sessionId) {
        options.onSessionId(sessionId);
      }

      if (event.type === 'assistant') {
        const text = assistantDeltaText(event, streamState);
        if (text) {
          options.onDelta(text);
        }
        return;
      }
      if (event.type === 'tool_call' && event.subtype === 'started') {
        options.onToolProgress(toolLabel(event));
        return;
      }
      if (event.type === 'result') {
        usage = parseTokenUsage(event);
        options.onUsage?.(usage);
      }
    });

    let stderr = '';
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
      if (stderr.length > 4000) {
        stderr = stderr.slice(-4000);
      }
    });

    child.on('error', (error) => {
      if (killTimer) {
        clearTimeout(killTimer);
      }
      options.signal.removeEventListener('abort', onAbort);
      reject(error);
    });

    child.on('close', (code) => {
      if (killTimer) {
        clearTimeout(killTimer);
      }
      options.signal.removeEventListener('abort', onAbort);
      if (options.signal.aborted) {
        reject(new Error('cancelled'));
        return;
      }
      if (code === 0) {
        resolve(usage);
        return;
      }
      const hint = stderr.trim().split('\n').slice(-8).join(' ').slice(0, 500);
      reject(new Error(hint || `cursor cli exited ${code ?? 'unknown'}`));
    });
  });
}

export function listCursorModels(bin: string, extraEnv: Record<string, string>): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, ['--list-models'], {
      env: { ...process.env, ...extraEnv, NO_COLOR: '1', FORCE_COLOR: '0' },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const finish = (error: Error | null): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      if (error) {
        reject(error);
        return;
      }
      resolve(stdout);
    };
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      finish(new Error('timeout'));
    }, 20_000);
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
      if (stdout.length > 200_000) {
        stdout = stdout.slice(0, 200_000);
      }
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
      if (stderr.length > 4000) {
        stderr = stderr.slice(-4000);
      }
    });
    child.on('error', (error) => {
      finish(error);
    });
    child.on('close', (code) => {
      if (code === 0 && stdout.trim()) {
        finish(null);
        return;
      }
      const hint = stderr.trim().split('\n').slice(-8).join(' ').slice(0, 500);
      finish(new Error(hint || `cursor cli list-models exited ${code ?? 'unknown'}`));
    });
  });
}
