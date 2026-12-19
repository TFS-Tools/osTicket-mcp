import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const agentDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

export function resolveMcpServerPath(configured = ''): string {
  const trimmed = configured.trim();
  const candidates = [
    trimmed,
    '/opt/osticket-mcp/dist/index.js',
    resolve(agentDir, '..', 'dist', 'index.js'),
    resolve(agentDir, '..', 'osticket-mcp', 'dist', 'index.js')
  ].filter((path) => path.length > 0);
  for (const path of candidates) {
    if (existsSync(path)) {
      return path;
    }
  }
  return trimmed || '/opt/osticket-mcp/dist/index.js';
}
