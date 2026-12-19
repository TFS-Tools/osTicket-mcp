import type { IncomingMessage, OutgoingHttpHeaders, ServerResponse } from 'node:http';

export function corsHeaders(req: IncomingMessage | undefined): OutgoingHttpHeaders {
  const origin = req?.headers.origin;
  if (typeof origin !== 'string' || !origin) {
    return {};
  }
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin'
  };
}

export function sendCorsJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    ...corsHeaders(res.req)
  });
  res.end(JSON.stringify(body));
}

export function handleCorsPreflight(req: IncomingMessage, res: ServerResponse, pathname: string): boolean {
  if (req.method !== 'OPTIONS') {
    return false;
  }
  if (pathname !== '/v1' && !pathname.startsWith('/v1/')) {
    return false;
  }
  res.writeHead(204, corsHeaders(req));
  res.end();
  return true;
}
