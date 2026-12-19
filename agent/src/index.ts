#!/usr/bin/env node

import { readFileSync } from 'node:fs';
import { createServer as createHttpServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { WebSocketServer, type WebSocket } from 'ws';
import { handleAdmin } from './admin/http.js';
import { createCsrfToken } from './admin/form.js';
import { extractBearer, loadConfig } from './config.js';
import type { AgentStore, RoleRecord } from './db/index.js';
import { keyMayUseRole, matchKey, type AgentKey } from './keys.js';
import { McpBridge } from './mcp/client.js';
import { loadModelCatalog, staffFamilies, toCatalogPayload, resolveCliModel } from './modelCatalog.js';
import { parseActionsPath, parseModelsPath, parseRolesListPath, parseSessionPath, roleActionsPath, roleSessionPath } from './roleApi.js';
import { Session } from './session.js';
import { TicketHub } from './ticketChat.js';
import { handleCorsPreflight, sendCorsJson } from './httpCors.js';
import {
  fileIdFromPath,
  loadAttachmentFile,
  loadTicketMeta,
  sendJson,
  streamFile,
  ticketNumberFromPath
} from './ticketHttp.js';

function json(res: ServerResponse, status: number, body: unknown): void {
  sendCorsJson(res, status, body);
}

function unauthorized(res: ServerResponse): void {
  json(res, 401, { ok: false, error: 'unauthorized' });
}

function forbidden(res: ServerResponse): void {
  json(res, 403, { ok: false, error: 'forbidden' });
}

function authorizeKey(store: AgentStore, token: string | null): AgentKey | null {
  if (!token) {
    return null;
  }
  return matchKey(token, store.getAgentKeys());
}

function authorizeRole(
  store: AgentStore,
  token: string | null,
  roleSlug: string | null
): { key: AgentKey; role: RoleRecord } | { error: 'unauthorized' | 'forbidden' | 'not_found' } {
  const key = authorizeKey(store, token);
  if (!key) {
    return { error: 'unauthorized' };
  }
  const role = store.resolveRoleForKey(key, roleSlug);
  if (!role) {
    return { error: 'not_found' };
  }
  if (!keyMayUseRole(key, role.slug)) {
    return { error: 'forbidden' };
  }
  return { key, role };
}

function sendAuthError(
  res: ServerResponse,
  error: 'unauthorized' | 'forbidden' | 'not_found'
): void {
  if (error === 'unauthorized') {
    unauthorized(res);
    return;
  }
  if (error === 'forbidden') {
    forbidden(res);
    return;
  }
  json(res, 404, { ok: false, error: 'role_not_found' });
}

function tokenFromRequest(req: IncomingMessage, url: URL): string | null {
  const query = url.searchParams.get('token');
  if (query) {
    return query;
  }
  return extractBearer(req.headers.authorization);
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buf.length;
    if (size > 1_000_000) {
      req.destroy();
      return null;
    }
    chunks.push(buf);
  }
  if (chunks.length === 0) {
    return null;
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return null;
  }
}

async function main(): Promise<void> {
  const config = loadConfig();
  const mcp = new McpBridge(config.store);
  await mcp.start();
  const csrfToken = createCsrfToken();
  const adminCtx = {
    store: config.store,
    csrfToken,
    onMcpRestart: () => mcp.restart(),
    onListenRestart: () => {
      setTimeout(() => {
        console.info('Listen settings changed; exiting for systemd restart');
        process.exit(0);
      }, 400);
    }
  };

  const requestListener = (req: IncomingMessage, res: ServerResponse): void => {
    const host = req.headers.host ?? `127.0.0.1:${config.port}`;
    const url = new URL(req.url ?? '/', `http://${host}`);

    if (handleCorsPreflight(req, res, url.pathname)) {
      return;
    }

    if (url.pathname === '/admin' || url.pathname.startsWith('/admin/')) {
      void handleAdmin(req, res, url, adminCtx)
        .then((handled) => {
          if (!handled && !res.headersSent) {
            json(res, 404, { error: 'not_found' });
          }
        })
        .catch((error) => {
          console.error('Admin handler failed:', error instanceof Error ? error.message : error);
          if (!res.headersSent) {
            json(res, 500, { error: 'admin_error' });
          }
        });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/v1/health') {
      json(res, 200, { ok: true, mcp: mcp.availableTools.length });
      return;
    }

    if (req.method === 'GET' && parseModelsPath(url.pathname)) {
      const token = tokenFromRequest(req, url);
      const authed = authorizeRole(config.store, token, null);
      if ('error' in authed) {
        sendAuthError(res, authed.error);
        return;
      }
      const runtime = config.store.getRuntime(authed.role.slug);
      void loadModelCatalog(runtime)
        .then((catalog) => {
          const families = staffFamilies(catalog.families, runtime.llmAllowedFamilies, [runtime.llmModel]);
          const selected = resolveCliModel(families, runtime.llmModel) || runtime.llmModel;
          json(res, 200, toCatalogPayload({ ...catalog, families }, selected, true));
        })
        .catch((error) => {
          console.error('Model catalog failed:', error instanceof Error ? error.message : error);
          if (!res.headersSent) {
            json(res, 500, { error: 'models_failed' });
          }
        });
      return;
    }

    if (req.method === 'GET' && parseRolesListPath(url.pathname)) {
      const token = tokenFromRequest(req, url);
      const key = authorizeKey(config.store, token);
      if (!key) {
        unauthorized(res);
        return;
      }
      const roles = config.store
        .listRoles()
        .filter((role) => role.enabled && keyMayUseRole(key, role.slug))
        .map((role) => ({
          slug: role.slug,
          name: role.name,
          default: role.isDefault,
          session: roleSessionPath(role.slug),
          actions: roleActionsPath(role.slug)
        }));
      json(res, 200, { roles, session: '/v1/session', actions: '/v1/actions' });
      return;
    }

    const actionsRoute = parseActionsPath(url.pathname);
    if (req.method === 'GET' && actionsRoute) {
      const token = tokenFromRequest(req, url);
      const authed = authorizeRole(config.store, token, actionsRoute.roleSlug);
      if ('error' in authed) {
        sendAuthError(res, authed.error);
        return;
      }
      json(res, 200, { actions: config.store.getActions(authed.role), role: authed.role.slug });
      return;
    }

    const ticketNumber = ticketNumberFromPath(url.pathname);
    if (req.method === 'GET' && ticketNumber) {
      const token = tokenFromRequest(req, url);
      if (!authorizeKey(config.store, token)) {
        unauthorized(res);
        return;
      }
      void loadTicketMeta(mcp, ticketNumber).then((meta) => {
        if (!meta) {
          sendJson(res, 404, { ok: false, error: 'ticket_not_found' });
          return;
        }
        sendJson(res, 200, meta);
      }).catch(() => {
        sendJson(res, 502, { ok: false, error: 'ticket_lookup_failed' });
      });
      return;
    }

    const fileId = fileIdFromPath(url.pathname);
    if (req.method === 'GET' && fileId) {
      const token = tokenFromRequest(req, url);
      if (!authorizeKey(config.store, token)) {
        unauthorized(res);
        return;
      }
      void loadAttachmentFile(mcp, fileId).then((file) => {
        if (!file) {
          sendJson(res, 404, { ok: false, error: 'attachment_not_found' });
          return;
        }
        streamFile(res, file);
      }).catch(() => {
        sendJson(res, 502, { ok: false, error: 'attachment_failed' });
      });
      return;
    }

    if (req.method === 'POST' && parseSessionPath(url.pathname)) {
      void readJsonBody(req).then(() => {
        json(res, 426, { error: 'Use WebSocket on /v1/session or /v1/roles/:slug/session' });
      });
      return;
    }

    json(res, 404, { error: 'not_found' });
  };

  const useTls = Boolean(config.tlsCert && config.tlsKey);
  const httpServer = useTls
    ? createHttpsServer(
        {
          cert: readFileSync(config.tlsCert),
          key: readFileSync(config.tlsKey)
        },
        requestListener
      )
    : createHttpServer(requestListener);

  const wss = new WebSocketServer({ noServer: true });
  const pendingAuth = new WeakMap<WebSocket, { offered: string | null; roleSlug: string | null }>();
  const hub = new TicketHub(config.sessionsDir);

  httpServer.on('upgrade', (req, socket, head) => {
    const host = req.headers.host ?? `127.0.0.1:${config.port}`;
    const url = new URL(req.url ?? '/', `http://${host}`);
    const sessionRoute = parseSessionPath(url.pathname);
    if (!sessionRoute) {
      socket.destroy();
      return;
    }

    const queryToken = url.searchParams.get('token');
    const headerToken = extractBearer(req.headers.authorization);
    const offered = queryToken ?? headerToken;

    wss.handleUpgrade(req, socket, head, (ws) => {
      pendingAuth.set(ws, { offered, roleSlug: sessionRoute.roleSlug });
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (ws: WebSocket) => {
    const pending = pendingAuth.get(ws) ?? { offered: null, roleSlug: null };
    pendingAuth.delete(ws);
    let session: Session | null = null;
    let authed = false;

    const rejectAuth = (code: 'unauthorized' | 'forbidden' | 'role_not_found' = 'unauthorized'): void => {
      const message =
        code === 'forbidden'
          ? 'Token has no permission for this role'
          : code === 'role_not_found'
            ? 'Role not found'
            : 'Invalid token';
      ws.send(JSON.stringify({ type: 'error', code, message }));
      ws.close();
    };

    const startAuthed = (token: string): boolean => {
      const result = authorizeRole(config.store, token, pending.roleSlug);
      if ('error' in result) {
        if (result.error === 'forbidden') {
          rejectAuth('forbidden');
        } else if (result.error === 'not_found') {
          rejectAuth('role_not_found');
        } else {
          rejectAuth('unauthorized');
        }
        return false;
      }
      authed = true;
      session = new Session(ws, config, mcp, result.key.id, result.key.label, hub, result.role.slug);
      session.start();
      return true;
    };

    if (pending.offered) {
      const key = authorizeKey(config.store, pending.offered);
      if (key) {
        startAuthed(pending.offered);
      } else {
        rejectAuth('unauthorized');
      }
    }

    ws.on('message', (data) => {
      const text = typeof data === 'string' ? data : data.toString('utf8');
      if (!authed) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(text);
        } catch {
          rejectAuth();
          return;
        }
        if (
          parsed &&
          typeof parsed === 'object' &&
          'type' in parsed &&
          parsed.type === 'auth' &&
          'token' in parsed &&
          typeof parsed.token === 'string'
        ) {
          startAuthed(parsed.token);
          return;
        }
        rejectAuth();
        return;
      }
      session?.handleRaw(text);
    });

    ws.on('close', () => {
      session?.dispose();
    });

    ws.on('error', () => {
      session?.dispose();
    });

    if (!authed) {
      const timer = setTimeout(() => {
        if (!authed) {
          rejectAuth();
        }
      }, 10_000);
      ws.once('close', () => clearTimeout(timer));
    }
  });

  await new Promise<void>((resolve) => {
    httpServer.listen(config.port, config.host, () => resolve());
  });

  const runtime = config.store.getRuntime();
  const scheme = useTls ? 'https' : 'http';
  console.info(`Agent listening on ${scheme}://${config.host}:${config.port} runtime=${runtime.runtime} db=${config.dbPath}`);
  void loadModelCatalog(runtime)
    .then((catalog) => {
      const extra = catalog.error ? `, ${catalog.error}` : '';
      console.info(`Model catalog ready (${catalog.families.length} families${extra})`);
    })
    .catch((error) => {
      console.warn('Model catalog prefetch failed:', error instanceof Error ? error.message : error);
    });
  if (config.store.adminEnabled()) {
    console.info(`Admin portal on ${scheme}://${config.host}:${config.port}/admin`);
  }
  if (runtime.runtime === 'llm' && !runtime.llmApiKey) {
    console.info('LLM_API_KEY unset — chat will use stub echoes until configured');
  }

  const shutdown = async (): Promise<void> => {
    wss.close();
    httpServer.close();
    await mcp.close();
    config.store.close();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

main().catch((error) => {
  console.error('Agent failed to start:', error instanceof Error ? error.message : error);
  process.exit(1);
});
