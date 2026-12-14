// Cloud sync for Functional Family.
//
// The app keeps one FamilyCommandState object in memory. In the cloud every
// record (task, event, goal, journal entry, ...) is one row of public.fam_items,
// keyed by (family_id, kind, item_id). We sync by diffing the current state
// against the last state the server confirmed, and sending only changed rows.
// Row-level security on the server enforces who may read and write what.

import type { FamilyCommandState, JournalEntry } from '../types';
import { supabase } from './supabase';

export type ItemKind =
  | 'family'
  | 'member'
  | 'invitation'
  | 'task'
  | 'event'
  | 'goal'
  | 'habit'
  | 'habit_log'
  | 'journal'
  | 'activity'
  | 'prefs';

export interface SyncItem {
  kind: ItemKind;
  id: string;
  data: unknown;
  visibility?: JournalEntry['visibility'];
}

export interface ItemRow {
  family_id: string;
  kind: ItemKind;
  item_id: string;
  data: unknown;
  visibility?: string | null;
}

export interface Membership {
  familyId: string;
  memberId: string;
  role: 'parent' | 'member';
}

const COLLECTIONS: [ItemKind, keyof FamilyCommandState][] = [
  ['member', 'members'],
  ['invitation', 'invitations'],
  ['task', 'tasks'],
  ['event', 'events'],
  ['goal', 'goals'],
  ['habit', 'habits'],
  ['habit_log', 'habitLogs'],
  ['journal', 'journalEntries'],
  ['activity', 'activityFeed'],
];

export const itemKey = (kind: string, id: string) => `${kind}:${id}`;

/** Flattens the state into one entry per synced record. */
export function stateToItems(state: FamilyCommandState): Map<string, SyncItem> {
  const out = new Map<string, SyncItem>();
  out.set(itemKey('family', 'family'), { kind: 'family', id: 'family', data: state.family });
  for (const [kind, field] of COLLECTIONS) {
    for (const rec of state[field] as { id: string }[]) {
      const item: SyncItem = { kind, id: rec.id, data: rec };
      if (kind === 'journal') item.visibility = (rec as JournalEntry).visibility;
      out.set(itemKey(kind, rec.id), item);
    }
  }
  for (const [memberId, prefs] of Object.entries(state.notificationPrefs)) {
    out.set(itemKey('prefs', memberId), { kind: 'prefs', id: memberId, data: prefs });
  }
  return out;
}

/** Rebuilds the state from server rows. */
export function itemsToState(familyId: string, rows: ItemRow[]): FamilyCommandState {
  const state: FamilyCommandState = {
    family: { id: familyId, name: 'My Family', createdBy: '', createdAt: new Date().toISOString() },
    members: [],
    invitations: [],
    tasks: [],
    events: [],
    goals: [],
    habits: [],
    habitLogs: [],
    journalEntries: [],
    activityFeed: [],
    notificationPrefs: {},
  };
  for (const row of rows) applyRow(state, row);
  sortState(state);
  return state;
}

function sortState(state: FamilyCommandState) {
  state.members.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  state.tasks.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  state.goals.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  state.journalEntries.sort((a, b) => b.entryDate.localeCompare(a.entryDate));
  state.activityFeed.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  state.invitations.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Mutates `state` in place with one inserted/updated row. */
function applyRow(state: FamilyCommandState, row: ItemRow) {
  if (row.kind === 'family') {
    state.family = row.data as FamilyCommandState['family'];
    return;
  }
  if (row.kind === 'prefs') {
    state.notificationPrefs[row.item_id] = row.data as FamilyCommandState['notificationPrefs'][string];
    return;
  }
  const field = COLLECTIONS.find(([k]) => k === row.kind)?.[1];
  if (!field) return;
  const list = state[field] as { id: string }[];
  const idx = list.findIndex((r) => r.id === row.item_id);
  if (idx >= 0) list[idx] = row.data as { id: string };
  else list.push(row.data as { id: string });
}

/** Returns a new state with a realtime change applied. */
export function applyRemoteChange(
  state: FamilyCommandState,
  change: { type: 'upsert'; row: ItemRow } | { type: 'delete'; kind: ItemKind; id: string }
): FamilyCommandState {
  const next: FamilyCommandState = {
    ...state,
    members: [...state.members],
    invitations: [...state.invitations],
    tasks: [...state.tasks],
    events: [...state.events],
    goals: [...state.goals],
    habits: [...state.habits],
    habitLogs: [...state.habitLogs],
    journalEntries: [...state.journalEntries],
    activityFeed: [...state.activityFeed],
    notificationPrefs: { ...state.notificationPrefs },
  };
  if (change.type === 'upsert') {
    applyRow(next, change.row);
    sortState(next);
    return next;
  }
  if (change.kind === 'prefs') {
    delete next.notificationPrefs[change.id];
    return next;
  }
  const field = COLLECTIONS.find(([k]) => k === change.kind)?.[1];
  if (field) {
    (next[field] as { id: string }[]) = (next[field] as { id: string }[]).filter(
      (r) => r.id !== change.id
    );
  }
  return next;
}

export interface Diff {
  upserts: SyncItem[];
  deletes: SyncItem[];
}

export function diffStates(base: FamilyCommandState | null, next: FamilyCommandState): Diff {
  const a = base ? stateToItems(base) : new Map<string, SyncItem>();
  const b = stateToItems(next);
  const upserts: SyncItem[] = [];
  const deletes: SyncItem[] = [];
  for (const [key, item] of b) {
    const prev = a.get(key);
    if (!prev || JSON.stringify(prev.data) !== JSON.stringify(item.data)) upserts.push(item);
  }
  for (const [key, item] of a) {
    if (!b.has(key)) deletes.push(item);
  }
  return { upserts, deletes };
}

export const diffSize = (d: Diff) => d.upserts.length + d.deletes.length;

// ---------------------------------------------------------------------------
// Server calls

export async function fetchMembership(userId: string): Promise<Membership | null> {
  const { data, error } = await supabase
    .from('fam_memberships')
    .select('family_id, member_id, role, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: true })
    .limit(1);
  if (error) throw error;
  const row = data?.[0];
  return row ? { familyId: row.family_id, memberId: row.member_id, role: row.role } : null;
}

export async function fetchFamilyState(familyId: string): Promise<FamilyCommandState> {
  const rows: ItemRow[] = [];
  const page = 1000;
  for (let from = 0; ; from += page) {
    const { data, error } = await supabase
      .from('fam_items')
      .select('family_id, kind, item_id, data, visibility')
      .eq('family_id', familyId)
      .range(from, from + page - 1);
    if (error) throw error;
    rows.push(...((data || []) as ItemRow[]));
    if (!data || data.length < page) break;
  }
  return itemsToState(familyId, rows);
}

export async function pushDiff(familyId: string, diff: Diff): Promise<void> {
  if (diff.upserts.length) {
    // Journal rows carry their visibility so the server can apply privacy rules.
    const rows = diff.upserts.map((it) => ({
      family_id: familyId,
      kind: it.kind,
      item_id: it.id,
      data: it.data,
      visibility: it.kind === 'journal' ? it.visibility ?? 'private' : null,
      updated_at: new Date().toISOString(),
    }));
    for (let i = 0; i < rows.length; i += 200) {
      const { error } = await supabase
        .from('fam_items')
        .upsert(rows.slice(i, i + 200), { onConflict: 'family_id,kind,item_id' });
      if (error) throw error;
    }
  }
  const byKind = new Map<ItemKind, string[]>();
  for (const it of diff.deletes) {
    byKind.set(it.kind, [...(byKind.get(it.kind) || []), it.id]);
  }
  for (const [kind, ids] of byKind) {
    for (let i = 0; i < ids.length; i += 100) {
      const { error } = await supabase
        .from('fam_items')
        .delete()
        .eq('family_id', familyId)
        .eq('kind', kind)
        .in('item_id', ids.slice(i, i + 100));
      if (error) throw error;
    }
  }
}

export async function createFamily(name: string, member: unknown): Promise<string> {
  const { data, error } = await supabase.rpc('fam_create_family', {
    p_name: name,
    p_member: member,
  });
  if (error) throw error;
  return data as string;
}

export async function acceptInvite(token: string, displayName: string, member: unknown): Promise<string> {
  const { data, error } = await supabase.rpc('fam_accept_invite', {
    p_token: token,
    p_display_name: displayName,
    p_member: member,
  });
  if (error) throw error;
  return data as string;
}

export async function setMemberRole(familyId: string, memberId: string, role: 'parent' | 'member') {
  const { error } = await supabase.rpc('fam_set_role', {
    p_family: familyId,
    p_member_id: memberId,
    p_role: role,
  });
  if (error) throw error;
}

/** True for errors that mean "try again later" rather than "the server refused". */
export function isNetworkError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  const msg = String((err as { message?: string })?.message || err || '');
  return /fetch|network|timeout|Load failed/i.test(msg);
}
