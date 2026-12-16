// MCP over Streamable HTTP, stateless: each POST carries one JSON-RPC message
// (or a batch, for older clients) and gets a JSON reply. No sessions or SSE needed.
import { Db, ToolError, type Env } from './db';
import { Family, TOOLS } from './tools';

const SUPPORTED_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];

const INSTRUCTIONS = `Functional Family is a shared family organiser: tasks and chores, a family calendar, goals, habits, journals and a family chat.
You act as the signed-in family member and can only see and change what they can in the app.
Call get_family_overview first to learn who is in the family and today's plan. Refer to people by name.
Pass dates as YYYY-MM-DD in the family's local time zone. Ask before sending messages or writing journal entries on someone's behalf unless they clearly asked you to.`;

interface RpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

const ok = (id: RpcRequest['id'], result: unknown) => ({ jsonrpc: '2.0', id, result });
const fail = (id: RpcRequest['id'], code: number, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

export const toolList = () =>
  TOOLS.map(({ name, title, description, inputSchema, annotations }) => ({ name, title, description, inputSchema, annotations }));

async function callTool(env: Env, token: string, userId: string, params: Record<string, unknown> | undefined) {
  const name = params?.name;
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) return { error: [-32602, `Unknown tool: ${String(name)}`] as const };
  const args = (params?.arguments ?? {}) as Record<string, unknown>;
  if (typeof args !== 'object' || Array.isArray(args)) return { error: [-32602, 'arguments must be an object'] as const };
  try {
    const family = await Family.load(new Db(env, token), userId);
    const result = await tool.handler(family, args);
    return { result: { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }], isError: false } };
  } catch (err) {
    // Tool problems go back to the model as readable errors, not protocol errors.
    const message = err instanceof ToolError ? err.message : 'Something went wrong talking to Functional Family. Try again.';
    if (!(err instanceof ToolError)) console.error('tool failed', name, String(err));
    return { result: { content: [{ type: 'text', text: message }], isError: true } };
  }
}

async function handleOne(env: Env, token: string, userId: string, msg: RpcRequest): Promise<object | null> {
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return fail(msg?.id, -32600, 'Invalid request');
  const isNotification = msg.id === undefined;
  if (isNotification) return null; // notifications/initialized, cancelled, etc.

  switch (msg.method) {
    case 'initialize': {
      const asked = String(msg.params?.protocolVersion || '');
      return ok(msg.id, {
        protocolVersion: SUPPORTED_VERSIONS.includes(asked) ? asked : SUPPORTED_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'functional-family', title: 'Functional Family', version: '1.0.0' },
        instructions: INSTRUCTIONS,
      });
    }
    case 'ping':
      return ok(msg.id, {});
    case 'tools/list':
      return ok(msg.id, { tools: toolList() });
    case 'tools/call': {
      const r = await callTool(env, token, userId, msg.params);
      return 'error' in r ? fail(msg.id, r.error![0], r.error![1]) : ok(msg.id, r.result);
    }
    case 'resources/list':
      return ok(msg.id, { resources: [] });
    case 'prompts/list':
      return ok(msg.id, { prompts: [] });
    default:
      return fail(msg.id, -32601, `Method not found: ${msg.method}`);
  }
}

/** Handles a POST body; returns null when nothing needs a reply (only notifications). */
export async function handleRpc(env: Env, token: string, userId: string, body: unknown): Promise<unknown> {
  if (Array.isArray(body)) {
    if (body.length === 0) return fail(null, -32600, 'Empty batch');
    const replies = (await Promise.all(body.map((m) => handleOne(env, token, userId, m as RpcRequest)))).filter(Boolean);
    return replies.length ? replies : null;
  }
  return handleOne(env, token, userId, body as RpcRequest);
}
