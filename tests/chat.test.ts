import assert from 'node:assert/strict';
import {
  FAMILY_CONVERSATION,
  canSee,
  dmConversation,
  dmMembers,
  dmPartner,
  mergeMessages,
  normaliseBody,
  unreadCount,
  type ChatMessage,
} from '../src/lib/chat.ts';

// DM ids are the same whichever side starts the chat
const dm = dmConversation('mem-b', 'mem-a');
assert.equal(dm, 'dm:mem-a|mem-b');
assert.equal(dmConversation('mem-a', 'mem-b'), dm);
assert.deepEqual(dmMembers(dm), ['mem-a', 'mem-b']);
assert.equal(dmMembers(FAMILY_CONVERSATION), null);
assert.equal(dmPartner(dm, 'mem-a'), 'mem-b');
assert.equal(dmPartner(dm, 'mem-c'), null);

// Visibility mirrors the database rule
assert.ok(canSee(FAMILY_CONVERSATION, 'mem-c'));
assert.ok(canSee(dm, 'mem-b'));
assert.ok(!canSee(dm, 'mem-c'));

const m = (id: string, conversation: string, sender: string, at: string, extra: Partial<ChatMessage> = {}): ChatMessage => ({
  id, conversation, senderMember: sender, body: id, createdAt: at, ...extra,
});

// Merge dedupes by id, lets the server copy replace the pending one, sorts oldest first
const a = m('a', 'family', 'mem-a', '2026-12-15T10:00:00Z');
const b = m('b', 'family', 'mem-b', '2026-12-15T10:05:00Z', { status: 'sending' });
const current = [b, a];
const merged = mergeMessages(current, [{ ...b, status: undefined, createdAt: '2026-12-15T10:04:59Z' }, a]);
assert.deepEqual(merged.map((x) => x.id), ['a', 'b']);
assert.equal(merged[1].status, undefined);
assert.equal(current[0].status, 'sending', 'inputs are not changed');
assert.equal(mergeMessages(current, []), current);

// Unread: other people's messages after the last read time, in that conversation only
const msgs = [
  m('1', 'family', 'mem-a', '2026-12-15T09:00:00Z'),
  m('2', 'family', 'mem-b', '2026-12-15T10:00:00Z'),
  m('3', 'family', 'mem-b', '2026-12-15T11:00:00Z'),
  m('4', dm, 'mem-b', '2026-12-15T11:30:00Z'),
];
assert.equal(unreadCount(msgs, 'family', 'mem-a', undefined), 2);
assert.equal(unreadCount(msgs, 'family', 'mem-a', '2026-12-15T10:00:00Z'), 1);
assert.equal(unreadCount(msgs, 'family', 'mem-b', undefined), 1, 'own messages never count');
assert.equal(unreadCount(msgs, dm, 'mem-a', undefined), 1);

// Bodies are trimmed and capped
assert.equal(normaliseBody('  hi\r\nthere  '), 'hi\nthere');
assert.equal(normaliseBody('x'.repeat(2500)).length, 2000);
assert.equal(normaliseBody('   '), '');

console.log('chat tests passed');
