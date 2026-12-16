// functionalfamily.zenstudios.io: serves the app, plus the MCP server at /mcp so
// AI assistants (Claude, ChatGPT, ...) can read and update the family's data as
// the signed-in person. Sign-in uses Supabase Auth's OAuth 2.1 server.
import { verifyToken, type Env } from './db';
import { handleRpc } from './mcp';

const MAX_BODY = 256 * 1024;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept, Mcp-Protocol-Version, Mcp-Session-Id, Last-Event-ID',
  'Access-Control-Expose-Headers': 'WWW-Authenticate, Mcp-Session-Id',
  'Access-Control-Max-Age': '86400',
};

function json(body: unknown, status = 200, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...CORS, ...extra },
  });
}

function origin(env: Env, url: URL) {
  return env.PUBLIC_ORIGIN || url.origin;
}

/** RFC 9728: tells MCP clients which authorization server issues tokens for /mcp. */
function protectedResourceMetadata(env: Env, url: URL) {
  return json(
    {
      resource: `${origin(env, url)}/mcp`,
      authorization_servers: [`${env.SUPABASE_URL}/auth/v1`],
      bearer_methods_supported: ['header'],
      scopes_supported: ['openid', 'email', 'profile'],
      resource_name: 'Functional Family',
      resource_documentation: 'https://functionalfamily.zenstudios.io',
    },
    200,
    { 'Cache-Control': 'public, max-age=3600' }
  );
}

function unauthorized(env: Env, url: URL, error?: string) {
  const meta = `${origin(env, url)}/.well-known/oauth-protected-resource/mcp`;
  const challenge = `Bearer resource_metadata="${meta}"${error ? `, error="${error}"` : ''}`;
  return json(
    { jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Sign in to Functional Family to use this server.' } },
    401,
    { 'WWW-Authenticate': challenge }
  );
}

async function handleMcp(request: Request, env: Env, url: URL): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (request.method !== 'POST') {
    // Stateless server: no server-to-client stream and no sessions to delete.
    return json({ jsonrpc: '2.0', id: null, error: { code: -32000, message: 'Use POST.' } }, 405, { Allow: 'POST, OPTIONS' });
  }

  const auth = request.headers.get('Authorization') || '';
  const token = /^Bearer\s+(.+)$/i.exec(auth)?.[1]?.trim();
  if (!token) return unauthorized(env, url);
  const user = await verifyToken(env, token);
  if (!user) return unauthorized(env, url, 'invalid_token');

  const length = Number(request.headers.get('Content-Length') || 0);
  if (length > MAX_BODY) return json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Request too large' } }, 413);
  let body: unknown;
  try {
    const text = await request.text();
    if (text.length > MAX_BODY) throw new Error('too large');
    body = JSON.parse(text);
  } catch {
    return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400);
  }

  const reply = await handleRpc(env, token, user.userId, body);
  if (reply === null) return new Response(null, { status: 202, headers: CORS });
  return json(reply);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';

    if (path === '/mcp') return handleMcp(request, env, url);
    if (path === '/.well-known/oauth-protected-resource' || path === '/.well-known/oauth-protected-resource/mcp') {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
      return protectedResourceMetadata(env, url);
    }
    return env.ASSETS.fetch(request);
  },
};
