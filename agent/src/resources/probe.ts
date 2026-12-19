import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { existsSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { isAbsolute } from 'node:path';
import type { NamedDoc } from '../db/types.js';
import {
  parseHttpCheckConfig,
  parseMcpHttpConfig,
  parseMcpStdioConfig,
  resolveStdio,
  type ResourceKind
} from './kinds.js';

export type ResourceCheckResult = {
  ok: boolean;
  detail: string;
};

const PROBE_TIMEOUT_MS = 12_000;

function withTimeout<T>(operation: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
  });
  return Promise.race([operation, timeout]).finally(() => {
    if (timer) {
      clearTimeout(timer);
    }
  });
}

async function httpProbe(url: string, method: string): Promise<ResourceCheckResult> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { ok: false, detail: 'Ungültige URL' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, detail: 'Nur http/https' };
  }
  const lib = parsed.protocol === 'https:' ? https : http;
  return withTimeout(
    new Promise<ResourceCheckResult>((resolve) => {
      const req = lib.request(
        {
          method,
          hostname: parsed.hostname,
          port: parsed.port || undefined,
          path: parsed.pathname + parsed.search,
          timeout: PROBE_TIMEOUT_MS,
          rejectUnauthorized: true,
          family: 4,
          headers: { 'User-Agent': 'osticket-assistant-agent/resource-check' }
        },
        (res) => {
          res.resume();
          const status = res.statusCode ?? 0;
          const ok = status >= 200 && status < 400;
          resolve({ ok, detail: `HTTP ${status}` });
        }
      );
      req.on('timeout', () => {
        req.destroy();
        resolve({ ok: false, detail: 'Zeitüberschreitung' });
      });
      req.on('error', (error) => {
        resolve({ ok: false, detail: error.message });
      });
      if (method === 'POST' || method === 'PUT' || method === 'PATCH') {
        req.setHeader('Content-Type', 'application/json');
        req.end('{}');
      } else {
        req.end();
      }
    }),
    PROBE_TIMEOUT_MS + 1000,
    'HTTP'
  );
}

async function mcpStdioProbe(
  command: string,
  args: string[],
  env: Record<string, string>
): Promise<ResourceCheckResult> {
  const entry = args[0] ?? '';
  if (entry && isAbsolute(entry) && !existsSync(entry)) {
    return { ok: false, detail: `Datei fehlt: ${entry}` };
  }
  if (isAbsolute(command) && !existsSync(command)) {
    return { ok: false, detail: `Befehl fehlt: ${command}` };
  }
  const transport = new StdioClientTransport({
    command,
    args,
    env,
    stderr: 'pipe'
  });
  const client = new Client({ name: 'osticket-assistant-probe', version: '1.1.0' });
  try {
    await withTimeout(client.connect(transport), PROBE_TIMEOUT_MS, 'MCP connect');
    const listed = await withTimeout(client.listTools(), PROBE_TIMEOUT_MS, 'MCP listTools');
    const names = Array.isArray(listed.tools) ? listed.tools.map((tool) => tool.name).filter(Boolean) : [];
    return {
      ok: names.length > 0,
      detail: names.length ? `${names.length} Tools: ${names.slice(0, 8).join(', ')}${names.length > 8 ? '…' : ''}` : 'Keine Tools'
    };
  } catch (error) {
    return { ok: false, detail: error instanceof Error ? error.message : String(error) };
  } finally {
    try {
      await client.close();
    } catch {
      /* ignore */
    }
  }
}

export async function probeResource(
  doc: NamedDoc,
  opts: { mcpServerPath: string; env: Record<string, string> }
): Promise<ResourceCheckResult> {
  const kind: ResourceKind = doc.kind;
  if (kind === 'prompt' || kind === 'inventory') {
    const ok = doc.body.trim().length > 0;
    return { ok, detail: ok ? `${doc.body.trim().length} Zeichen` : 'Inhalt leer' };
  }
  if (kind === 'mcp_stdio') {
    const cfg = parseMcpStdioConfig(doc.configJson);
    const launch = resolveStdio(cfg.command, cfg.args, opts.mcpServerPath);
    const env = { ...opts.env };
    return mcpStdioProbe(launch.command, launch.args, env);
  }
  if (kind === 'mcp_http') {
    const cfg = parseMcpHttpConfig(doc.configJson);
    if (!cfg.url) {
      return { ok: false, detail: 'URL fehlt' };
    }
    return httpProbe(cfg.url, 'GET');
  }
  if (kind === 'http_check' || kind === 'webhook') {
    const cfg = parseHttpCheckConfig(doc.configJson);
    if (!cfg.url) {
      return { ok: false, detail: 'URL fehlt' };
    }
    return httpProbe(cfg.url, cfg.method || (kind === 'webhook' ? 'POST' : 'GET'));
  }
  return { ok: false, detail: `Unbekannter Typ ${kind}` };
}
