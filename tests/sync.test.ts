import assert from 'node:assert/strict';
import { stateToItems, itemsToState, diffStates, applyRemoteChange, diffSize } from '../src/lib/sync.ts';
import { createSampleFamilyState } from '../src/data/sampleData.ts';

const s = createSampleFamilyState();
// Round trip: state -> rows -> state keeps every record
const rows = [...stateToItems(s).values()].map((it) => ({ family_id: s.family.id, kind: it.kind, item_id: it.id, data: it.data, visibility: it.visibility }));
const back = itemsToState(s.family.id, rows);
for (const k of ['members','invitations','tasks','events','goals','habits','habitLogs','journalEntries','activityFeed'] as const) {
  assert.equal(back[k].length, s[k].length, k);
}
assert.deepEqual(Object.keys(back.notificationPrefs).sort(), Object.keys(s.notificationPrefs).sort());
assert.equal(diffSize(diffStates(s, back)), 0, 'round trip has no diff');

// Diff picks up exactly one edit, one add, one delete
const edited = { ...s, tasks: s.tasks.map((t, i) => (i === 0 ? { ...t, title: 'Changed' } : t)).slice(0, -1) };
edited.goals = [...s.goals, { ...s.goals[0], id: 'goal-new' }];
const d = diffStates(s, edited);
assert.deepEqual(d.upserts.map((u) => `${u.kind}:${u.id}`).sort(), [`goal:goal-new`, `task:${s.tasks[0].id}`].sort());
assert.deepEqual(d.deletes.map((u) => `${u.kind}:${u.id}`), [`task:${s.tasks[s.tasks.length - 1].id}`]);

// Journal rows carry visibility
const j = d.upserts.length ? [...stateToItems(s).values()].find((x) => x.kind === 'journal') : null;
assert.ok(j && j.visibility, 'journal visibility set');

// Remote changes apply without mutating the input
const before = JSON.stringify(s);
const up = applyRemoteChange(s, { type: 'upsert', row: { family_id: s.family.id, kind: 'task', item_id: 'task-remote', data: { ...s.tasks[0], id: 'task-remote' } } });
assert.equal(up.tasks.length, s.tasks.length + 1);
const del = applyRemoteChange(up, { type: 'delete', kind: 'task', id: 'task-remote' });
assert.equal(del.tasks.length, s.tasks.length);
assert.equal(JSON.stringify(s), before, 'input not mutated');
console.log('sync tests passed');
