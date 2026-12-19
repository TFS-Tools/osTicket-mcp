import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { McpServerLaunch } from './db/types.js';

export interface CursorWorkspaceOptions {
  scope?: string;
  cursorBin?: string;
  mcpServers?: McpServerLaunch[];
}

function writeMcpConfig(dest: string, servers: McpServerLaunch[]): string[] {
  const mcpServers: Record<string, unknown> = {};
  for (const spec of servers) {
    const name = spec.name.trim() || 'mcp';
    if (spec.transport === 'http' && spec.url) {
      mcpServers[name] = {
        url: spec.url,
        ...(spec.headers && Object.keys(spec.headers).length ? { headers: spec.headers } : {})
      };
      continue;
    }
    if (spec.transport === 'stdio' && spec.command) {
      mcpServers[name] = {
        type: 'stdio',
        command: spec.command,
        args: spec.args ?? [],
        ...(spec.env && Object.keys(spec.env).length ? { env: spec.env } : {})
      };
    }
  }
  writeFileSync(dest, `${JSON.stringify({ mcpServers }, null, 2)}\n`, {
    encoding: 'utf8',
    mode: 0o640
  });
  try {
    chmodSync(dest, 0o640);
  } catch {
    /* ignore */
  }
  return Object.keys(mcpServers);
}

function enableMcpServers(workspace: string, bin: string, names: string[], configDigest: string): void {
  if (!bin || names.length === 0) {
    return;
  }
  const stamp = join(workspace, '.cursor', '.mcp-enabled');
  try {
    if (existsSync(stamp) && readFileSync(stamp, 'utf8').trim() === configDigest) {
      return;
    }
  } catch {
    /* re-enable */
  }
  let failed = false;
  for (const name of names) {
    try {
      execFileSync(bin, ['mcp', 'enable', name], {
        cwd: workspace,
        timeout: 15_000,
        stdio: ['ignore', 'pipe', 'pipe']
      });
    } catch (error) {
      failed = true;
      const message = error instanceof Error ? error.message : String(error);
      console.warn(`MCP enable '${name}' failed: ${message.split('\n')[0]}`);
    }
  }
  if (failed) {
    return;
  }
  try {
    writeFileSync(stamp, `${configDigest}\n`, { encoding: 'utf8', mode: 0o640 });
  } catch {
    /* ignore */
  }
}

/**
 * Cursor CLI otherwise reads every markdown file under AGENT_WORKSPACE
 * as project context. Isolate the run so only the SQLite-composed system
 * prompt is visible, and re-enable project MCP in that nested workspace.
 */
export function cursorRuntimeWorkspace(
  base: string,
  systemPrompt: string,
  options: string | CursorWorkspaceOptions = 'default'
): string {
  const opts: CursorWorkspaceOptions = typeof options === 'string' ? { scope: options } : options;
  const safe =
    (opts.scope ?? 'default').replace(/[^a-zA-Z0-9._-]+/gu, '_').replace(/^_+|_+$/gu, '').slice(0, 80) ||
    'default';
  const dir = join(base, '.agent-runtime', safe);
  mkdirSync(join(dir, '.cursor'), { recursive: true });
  const body = systemPrompt.trim();
  writeFileSync(join(dir, 'AGENTS.md'), body ? `${body}\n` : '', { encoding: 'utf8', mode: 0o640 });
  writeFileSync(join(dir, '.cursorignore'), '', 'utf8');
  const dest = join(dir, '.cursor', 'mcp.json');
  const names = writeMcpConfig(dest, opts.mcpServers ?? []);
  const digest = existsSync(dest)
    ? createHash('sha256').update(readFileSync(dest)).digest('hex').slice(0, 24)
    : '';
  enableMcpServers(dir, opts.cursorBin ?? '', names, digest);
  return dir;
}
