import { supabase } from './supabase';

/** 'family' for the whole-family chat, or 'dm:<a>|<b>' with the two member ids sorted. */
export type ConversationId = string;
export const FAMILY_CONVERSATION = 'family';

export interface ChatMessage {
  id: string;
  conversation: ConversationId;
  senderMember: string;
  body: string;
  createdAt: string;
  /** Only on this device: still uploading, or the upload failed. */
  status?: 'sending' | 'failed';
}

export interface MessageRow {
  id: string;
  family_id: string;
  conversation: string;
  sender_member: string;
  body: string;
  created_at: string;
}

export const MAX_MESSAGE_LENGTH = 2000;

export function dmConversation(a: string, b: string): ConversationId {
  return `dm:${[a, b].sort().join('|')}`;
}

/** The member ids in a direct conversation, or null for the family chat. */
export function dmMembers(conversation: ConversationId): [string, string] | null {
  if (!conversation.startsWith('dm:')) return null;
  const parts = conversation.slice(3).split('|');
  return parts.length === 2 ? [parts[0], parts[1]] : null;
}

/** The other person in a direct conversation. */
export function dmPartner(conversation: ConversationId, me: string): string | null {
  const pair = dmMembers(conversation);
  if (!pair || !pair.includes(me)) return null;
  return pair[0] === me ? pair[1] : pair[0];
}

export function canSee(conversation: ConversationId, me: string): boolean {
  if (conversation === FAMILY_CONVERSATION) return true;
  return dmMembers(conversation)?.includes(me) ?? false;
}

export function rowToMessage(row: MessageRow): ChatMessage {
  return {
    id: row.id,
    conversation: row.conversation,
    senderMember: row.sender_member,
    body: row.body,
    createdAt: row.created_at,
  };
}

/** Merge messages by id (incoming wins), oldest first. Does not change its inputs. */
export function mergeMessages(current: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  if (incoming.length === 0) return current;
  const byId = new Map(current.map((m) => [m.id, m]));
  for (const m of incoming) byId.set(m.id, m);
  return [...byId.values()].sort(
    (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id.localeCompare(b.id)
  );
}

/** Messages from other people in a conversation that arrived after lastRead. */
export function unreadCount(
  messages: ChatMessage[],
  conversation: ConversationId,
  me: string,
  lastRead: string | undefined
): number {
  const since = lastRead ? Date.parse(lastRead) : 0;
  return messages.filter(
    (m) => m.conversation === conversation && m.senderMember !== me && Date.parse(m.createdAt) > since
  ).length;
}

export function normaliseBody(text: string): string {
  return text.replace(/\r\n/g, '\n').trim().slice(0, MAX_MESSAGE_LENGTH);
}

export function newMessageId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  // RFC 4122 v4 fallback for old browsers.
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

// ---- Supabase ---------------------------------------------------------------

const COLUMNS = 'id, family_id, conversation, sender_member, body, created_at';
export const INITIAL_LOAD = 500;
export const PAGE_SIZE = 100;

/** The latest messages across every conversation the caller can see. */
export async function fetchRecentMessages(familyId: string): Promise<ChatMessage[]> {
  const { data, error } = await supabase
    .from('fam_messages')
    .select(COLUMNS)
    .eq('family_id', familyId)
    .order('created_at', { ascending: false })
    .limit(INITIAL_LOAD);
  if (error) throw error;
  return (data as MessageRow[]).map(rowToMessage).reverse();
}

export async function fetchEarlierMessages(
  familyId: string,
  conversation: ConversationId,
  before: string
): Promise<ChatMessage[]> {
  const { data, error } = await supabase
    .from('fam_messages')
    .select(COLUMNS)
    .eq('family_id', familyId)
    .eq('conversation', conversation)
    .lt('created_at', before)
    .order('created_at', { ascending: false })
    .limit(PAGE_SIZE);
  if (error) throw error;
  return (data as MessageRow[]).map(rowToMessage).reverse();
}

export async function insertMessage(familyId: string, m: ChatMessage): Promise<ChatMessage> {
  const { data, error } = await supabase
    .from('fam_messages')
    .insert({
      id: m.id,
      family_id: familyId,
      conversation: m.conversation,
      sender_member: m.senderMember,
      body: m.body,
    })
    .select(COLUMNS)
    .single();
  // Already saved by an earlier attempt whose reply was lost.
  if (error?.code === '23505') return { ...m, status: undefined };
  if (error) throw error;
  return rowToMessage(data as MessageRow);
}

export async function deleteMessage(id: string): Promise<void> {
  const { error } = await supabase.from('fam_messages').delete().eq('id', id);
  if (error) throw error;
}

export async function fetchReads(familyId: string): Promise<Record<ConversationId, string>> {
  const { data, error } = await supabase
    .from('fam_chat_reads')
    .select('conversation, last_read_at')
    .eq('family_id', familyId);
  if (error) throw error;
  const out: Record<ConversationId, string> = {};
  for (const r of data as { conversation: string; last_read_at: string }[]) out[r.conversation] = r.last_read_at;
  return out;
}

export async function saveRead(familyId: string, conversation: ConversationId, at: string): Promise<void> {
  const { error } = await supabase
    .from('fam_chat_reads')
    .upsert({ family_id: familyId, conversation, last_read_at: at }, { onConflict: 'family_id,user_id,conversation' });
  if (error) throw error;
}
