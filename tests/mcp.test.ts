// Tests the MCP worker end to end against a small in-memory stand-in for Supabase
// (auth + the PostgREST calls the tools make). Run with: npx tsx tests/mcp.test.ts
import assert from 'node:assert/strict';
import worker from '../worker/index';
import type { Env } from '../worker/db';

const URL_BASE = 'https://db.test';
const FAMILY = '11111111-1111-1111-1111-111111111111';
const TODAY = new Date().toISOString().slice(0, 10);

type Row = Record<string, unknown>;
const users: Record<string, { id: string; email: string }> = {
  'tok-elena': { id: 'u-elena', email: 'elena@example.com' },
  'tok-leo': { id: 'u-leo', email: 'leo@example.com' },
  'tok-stranger': { id: 'u-stranger', email: 's@example.com' },
};
const db: Record<string, Row[]> = {
  fam_memberships: [
    { family_id: FAMILY, user_id: 'u-elena', member_id: 'm-elena', role: 'parent', created_at: '2026-01-01' },
    { family_id: FAMILY, user_id: 'u-leo', member_id: 'm-leo', role: 'member', created_at: '2026-01-02' },
  ],
  fam_items: [
    { family_id: FAMILY, kind: 'family', item_id: 'family', data: { name: 'The Rivera Family' } },
    { family_id: FAMILY, kind: 'member', item_id: 'm-elena', data: { id: 'm-elena', displayName: 'Elena', role: 'parent', ageGroup: 'adult' } },
    { family_id: FAMILY, kind: 'member', item_id: 'm-leo', data: { id: 'm-leo', displayName: 'Leo', role: 'member', ageGroup: 'child', permissions: { canAssignTasks: false, canCreateFamilyEvents: false } } },
    { family_id: FAMILY, kind: 'member', item_id: 'm-maya', data: { id: 'm-maya', displayName: 'Maya', role: 'member', ageGroup: 'teen' } },
    { family_id: FAMILY, kind: 'task', item_id: 't1', data: { id: 't1', familyId: FAMILY, title: 'Feed the cat', description: '', assignedTo: ['m-leo'], createdBy: 'm-elena', dueDate: TODAY, priority: 'medium', category: 'Chores', status: 'not_started', recurrence: 'none', subtasks: [], notes: '', attachments: [], createdAt: '2026-01-01' } },
    { family_id: FAMILY, kind: 'event', item_id: 'e1', data: { id: 'e1', familyId: FAMILY, title: 'Piano', description: '', location: '', eventDate: TODAY, startTime: '16:00', durationMinutes: 60, isFamilyWide: false, assignedMembers: ['m-maya'], category: 'Music', recurrence: 'none', reminderMinutes: 0, createdBy: 'm-elena', createdAt: '2026-01-01' } },
    { family_id: FAMILY, kind: 'habit', item_id: 'h1', data: { id: 'h1', ownerId: 'm-leo', title: 'Read 20 minutes', icon: '📚', targetFrequency: 'daily', targetCount: 1 } },
  ],
  fam_messages: [],
};

function matches(row: Row, key: string, cond: string): boolean {
  const value = key.startsWith('data->>') ? String((row.data as Row)?.[key.slice(7)] ?? '') : String(row[key] ?? '');
  const [op, ...rest] = cond.split('.');
  const arg = rest.join('.');
  if (op === 'eq') return value === arg;
  if (op === 'gte') return value >= arg;
  if (op === 'in') return arg.slice(1, -1).split(',').includes(value);
  throw new Error(`unsupported filter ${key}=${cond}`);
}

const SPECIAL = new Set(['select', 'order', 'limit', 'on_conflict']);
const calls: string[] = [];

async function fakeFetch(input: string | URL | Request, init: RequestInit = {}): Promise<Response> {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  const headers = new Headers(init.headers);
  const token = (headers.get('Authorization') || '').replace(/^Bearer /, '');
  const user = users[token];
  const method = init.method || 'GET';
  calls.push(`${method} ${url.pathname}`);
  if (url.pathname === '/auth/v1/user') return user ? Response.json(user) : new Response('{}', { status: 401 });
  if (!user) return new Response('{"message":"JWT expired"}', { status: 401 });
  const table = url.pathname.replace('/rest/v1/', '');
  const rows = db[table];
  assert.ok(rows, `unknown table ${table}`);
  const myFamilies = db.fam_memberships.filter((m) => m.user_id === user.id).map((m) => m.family_id);
  const visible = (r: Row) => (table === 'fam_memberships' ? r.user_id === user.id : myFamilies.includes(r.family_id));
  const filters = [...url.searchParams].filter(([k]) => !SPECIAL.has(k));
  const pick = () => rows.filter((r) => visible(r) && filters.every(([k, v]) => matches(r, k, v)));

  if (method === 'GET') {
    let out = pick();
    const order = url.searchParams.get('order');
    if (order) {
      const [col, dir] = order.split('.');
      out = [...out].sort((a, b) => String(a[col]).localeCompare(String(b[col])) * (dir === 'desc' ? -1 : 1));
    }
    return Response.json(out.slice(0, Number(url.searchParams.get('limit') || 1e9)));
  }
  if (method === 'DELETE') {
    for (const r of pick()) rows.splice(rows.indexOf(r), 1);
    return new Response(null, { status: 204 });
  }
  const body = JSON.parse(String(init.body));
  const incoming: Row[] = Array.isArray(body) ? body : [body];
  for (const row of incoming) if (!myFamilies.includes(row.family_id)) return new Response('{"message":"RLS"}', { status: 403 });
  if (table === 'fam_items') {
    for (const row of incoming) {
      const i = rows.findIndex((r) => r.family_id === row.family_id && r.kind === row.kind && r.item_id === row.item_id);
      if (i >= 0) rows[i] = { ...rows[i], ...row };
      else rows.push({ owner_user: user.id, ...row });
    }
    return new Response(null, { status: 201 });
  }
  const saved = incoming.map((r) => ({ id: crypto.randomUUID(), sender_user: user.id, created_at: new Date().toISOString(), ...r }));
  rows.push(...saved);
  return Response.json(saved, { status: 201 });
}
globalThis.fetch = fakeFetch as typeof fetch;

const env: Env = {
  ASSETS: { fetch: async () => new Response('<!doctype html>app', { headers: { 'Content-Type': 'text/html' } }) },
  SUPABASE_URL: URL_BASE,
  SUPABASE_ANON_KEY: 'anon',
  PUBLIC_ORIGIN: 'https://functionalfamily.zenstudios.io',
};

let nextId = 1;
async function rpc(token: string | null, method: string, params?: unknown) {
  const res = await worker.fetch(
    new Request('https://functionalfamily.zenstudios.io/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method, params }),
    }),
    env
  );
  return { status: res.status, headers: res.headers, body: res.status === 202 ? null : await res.json() };
}
async function tool(token: string, name: string, args: Record<string, unknown> = {}) {
  const { body } = await rpc(token, 'tools/call', { name, arguments: args });
  const result = body.result;
  assert.ok(result, `no result for ${name}: ${JSON.stringify(body)}`);
  const text = result.content[0].text;
  return { isError: result.isError as boolean, text, data: result.isError ? null : JSON.parse(text) };
}

let passed = 0;
async function test(name: string, fn: () => Promise<void>) {
  await fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

console.log('mcp worker');

await test('serves the app for normal paths', async () => {
  const res = await worker.fetch(new Request('https://functionalfamily.zenstudios.io/tasks'), env);
  assert.equal(await res.text(), '<!doctype html>app');
});

await test('publishes protected-resource metadata', async () => {
  for (const path of ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp']) {
    const res = await worker.fetch(new Request(`https://functionalfamily.zenstudios.io${path}`), env);
    const meta = await res.json();
    assert.equal(meta.resource, 'https://functionalfamily.zenstudios.io/mcp');
    assert.deepEqual(meta.authorization_servers, ['https://db.test/auth/v1']);
  }
});

await test('asks for sign-in without a token, and rejects a bad one', async () => {
  const none = await rpc(null, 'initialize', {});
  assert.equal(none.status, 401);
  assert.match(none.headers.get('WWW-Authenticate')!, /resource_metadata="https:\/\/functionalfamily\.zenstudios\.io\/\.well-known\/oauth-protected-resource\/mcp"/);
  const bad = await rpc('tok-nope', 'tools/list');
  assert.equal(bad.status, 401);
  assert.match(bad.headers.get('WWW-Authenticate')!, /error="invalid_token"/);
});

await test('CORS preflight and GET are handled', async () => {
  const pre = await worker.fetch(new Request('https://functionalfamily.zenstudios.io/mcp', { method: 'OPTIONS' }), env);
  assert.equal(pre.status, 204);
  assert.match(pre.headers.get('Access-Control-Allow-Headers')!, /Authorization/);
  const get = await worker.fetch(new Request('https://functionalfamily.zenstudios.io/mcp'), env);
  assert.equal(get.status, 405);
});

await test('initialize negotiates the protocol version', async () => {
  const a = await rpc('tok-elena', 'initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't', version: '1' } });
  assert.equal(a.body.result.protocolVersion, '2025-03-26');
  assert.equal(a.body.result.serverInfo.name, 'functional-family');
  assert.ok(a.body.result.capabilities.tools);
  const b = await rpc('tok-elena', 'initialize', { protocolVersion: '1999-01-01' });
  assert.equal(b.body.result.protocolVersion, '2025-06-18');
});

await test('notifications get 202, unknown methods -32601, bad JSON -32700', async () => {
  const res = await worker.fetch(
    new Request('https://functionalfamily.zenstudios.io/mcp', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-elena' },
      body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
    }),
    env
  );
  assert.equal(res.status, 202);
  assert.equal((await rpc('tok-elena', 'sampling/whatever')).body.error.code, -32601);
  const bad = await worker.fetch(
    new Request('https://functionalfamily.zenstudios.io/mcp', { method: 'POST', headers: { Authorization: 'Bearer tok-elena' }, body: '{nope' }),
    env
  );
  assert.equal((await bad.json()).error.code, -32700);
});

await test('lists every tool with a schema and annotations', async () => {
  const { body } = await rpc('tok-elena', 'tools/list');
  const names = body.result.tools.map((t: { name: string }) => t.name);
  assert.equal(names.length, 13);
  for (const t of body.result.tools) {
    assert.equal(t.inputSchema.type, 'object', t.name);
    assert.equal(typeof t.annotations.readOnlyHint, 'boolean', t.name);
    assert.ok(t.description.length > 20, t.name);
  }
});

await test('overview shows the family and the day', async () => {
  const { data } = await tool('tok-leo', 'get_family_overview', { date: TODAY });
  assert.equal(data.family, 'The Rivera Family');
  assert.equal(data.you.name, 'Leo');
  assert.equal(data.members.length, 3);
  assert.deepEqual(data.yourTasksDue.map((t: { title: string }) => t.title), ['Feed the cat']);
  // Leo is not in Maya's piano lesson, so he does not see it.
  assert.equal(data.events.length, 0);
  assert.deepEqual(data.yourHabits, [{ id: 'h1', title: 'Read 20 minutes', doneOnDate: false }]);
  const parent = await tool('tok-elena', 'get_family_overview', { date: TODAY });
  assert.equal(parent.data.events[0].title, 'Piano');
});

await test('someone outside any family gets a helpful error', async () => {
  const r = await tool('tok-stranger', 'get_family_overview');
  assert.equal(r.isError, true);
  assert.match(r.text, /not in a family/);
});

await test('bad arguments come back as tool errors, not crashes', async () => {
  const r = await tool('tok-elena', 'list_tasks', { due_from: 'next tuesday' });
  assert.equal(r.isError, true);
  assert.match(r.text, /YYYY|2026-12-31/);
  const unknown = await rpc('tok-elena', 'tools/call', { name: 'drop_tables', arguments: {} });
  assert.equal(unknown.body.error.code, -32602);
});

await test('a child cannot assign tasks to others, but can add their own', async () => {
  const denied = await tool('tok-leo', 'create_task', { title: 'Wash the car', assignees: ['Maya'] });
  assert.equal(denied.isError, true, denied.text);
  const ok = await tool('tok-leo', 'create_task', { title: 'Pack school bag', due_date: TODAY, priority: 'high' });
  assert.equal(ok.isError, false, ok.text);
  const saved = db.fam_items.find((r) => r.kind === 'task' && (r.data as Row).title === 'Pack school bag');
  assert.ok(saved);
  assert.deepEqual((saved!.data as Row).assignedTo, ['m-leo']);
  assert.ok(db.fam_items.some((r) => r.kind === 'activity' && String((r.data as Row).summary).includes('Pack school bag')));
});

await test('a parent assigns a task by name and it can be completed', async () => {
  const created = await tool('tok-elena', 'create_task', { title: 'Practice piano', assignees: ['maya'], due_date: TODAY });
  assert.equal(created.isError, false, created.text);
  const list = await tool('tok-elena', 'list_tasks', { assignee: 'Maya' });
  const task = list.data.tasks.find((t: { title: string }) => t.title === 'Practice piano');
  assert.ok(task, JSON.stringify(list.data));
  const done = await tool('tok-elena', 'update_task', { task_id: task.id, status: 'completed' });
  assert.equal(done.isError, false, done.text);
  const row = db.fam_items.find((r) => r.kind === 'task' && r.item_id === task.id)!;
  assert.equal((row.data as Row).status, 'completed');
  assert.ok((row.data as Row).completedAt);
});

await test('family-wide events respect the permission setting', async () => {
  const denied = await tool('tok-leo', 'create_event', { title: 'Movie night', date: TODAY, start_time: '19:00', family_wide: true });
  assert.equal(denied.isError, true, denied.text);
  const ok = await tool('tok-elena', 'create_event', { title: 'Movie night', date: TODAY, start_time: '19:00', family_wide: true });
  assert.equal(ok.isError, false, ok.text);
  const leo = await tool('tok-leo', 'list_events', { from: TODAY, to: TODAY });
  assert.deepEqual(leo.data.events.map((e: { title: string }) => e.title), ['Movie night']);
});

await test('habits can be logged once per day', async () => {
  const first = await tool('tok-leo', 'log_habit', { habit: 'Read 20 minutes', date: TODAY });
  assert.equal(first.isError, false, first.text);
  const again = await tool('tok-leo', 'log_habit', { habit: 'read', date: TODAY });
  assert.equal(again.isError, false, again.text);
  const logs = db.fam_items.filter((r) => r.kind === 'habit_log');
  assert.equal(logs.length, 1);
  const overview = await tool('tok-leo', 'get_family_overview', { date: TODAY });
  assert.equal(overview.data.yourHabits[0].doneOnDate, true);
});

await test('journal entries are private by default', async () => {
  const r = await tool('tok-leo', 'write_journal_entry', { content: 'Had a good day at school.', mood: 'good' });
  assert.equal(r.isError, false, r.text);
  const row = db.fam_items.find((x) => x.kind === 'journal')!;
  assert.equal(row.visibility, 'private');
  assert.equal((row.data as Row).visibility, 'private');
});

await test('chat: send to family and to one person, then read back', async () => {
  const fam = await tool('tok-elena', 'send_message', { to: 'family', text: 'Dinner at 7!' });
  assert.equal(fam.isError, false, fam.text);
  const dm = await tool('tok-elena', 'send_message', { to: 'Leo', text: 'Don’t forget your bag' });
  assert.equal(dm.isError, false, dm.text);
  assert.equal(db.fam_messages.at(-1)!.conversation, 'dm:m-elena|m-leo');
  const read = await tool('tok-leo', 'read_messages', { with: 'Elena' });
  assert.deepEqual(read.data.messages.map((m: { text: string }) => m.text), ['Don’t forget your bag']);
  assert.equal(read.data.messages[0].from, 'Elena');
  const self = await tool('tok-leo', 'send_message', { to: 'me', text: 'hi' });
  assert.equal(self.isError, true);
  const empty = await tool('tok-leo', 'send_message', { to: 'family', text: '   ' });
  assert.equal(empty.isError, true);
});

await test('batches are answered together', async () => {
  const res = await worker.fetch(
    new Request('https://functionalfamily.zenstudios.io/mcp', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-elena' },
      body: JSON.stringify([
        { jsonrpc: '2.0', id: 'a', method: 'ping' },
        { jsonrpc: '2.0', method: 'notifications/initialized' },
        { jsonrpc: '2.0', id: 'b', method: 'tools/list' },
      ]),
    }),
    env
  );
  const out = await res.json();
  assert.deepEqual(out.map((r: { id: string }) => r.id), ['a', 'b']);
});

console.log(`\n${passed} passed`);
