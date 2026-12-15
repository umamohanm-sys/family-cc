import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowUp, RotateCw, Users } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useChat } from '../context/ChatContext';
import {
  FAMILY_CONVERSATION,
  MAX_MESSAGE_LENGTH,
  dmConversation,
  dmPartner,
  type ChatMessage,
  type ConversationId,
} from '../lib/chat';
import type { FamilyMember } from '../types';
import { PushPrompt } from './PushControls';

const GROUP_GAP_MS = 5 * 60_000;

function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setMatches(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [query]);
  return matches;
}

const timeLabel = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

function dayLabel(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((startOf(today) - startOf(d)) / 86_400_000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  if (diff < 7) return d.toLocaleDateString([], { weekday: 'long' });
  return d.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric',
  });
}

/** Short time for the conversation list: time today, weekday this week, else date. */
function listTime(iso: string) {
  const label = dayLabel(iso);
  if (label === 'Today') return timeLabel(iso);
  if (label === 'Yesterday') return label;
  return label.length > 9 ? new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric' }) : label.slice(0, 3);
}

const Avatar: React.FC<{ member?: FamilyMember; size?: string }> = ({ member, size = 'w-10 h-10 text-lg' }) => (
  <span
    className={`${size} rounded-full flex items-center justify-center shrink-0`}
    style={{ backgroundColor: member ? `${member.avatarColor}26` : '#f4f2ed' }}
    aria-hidden="true"
  >
    {member?.avatarEmoji || '🙂'}
  </span>
);

const UnreadBadge: React.FC<{ n: number }> = ({ n }) =>
  n > 0 ? (
    <span className="min-w-5 h-5 px-1.5 rounded-full bg-zen-coral text-white text-[11px] font-bold flex items-center justify-center">
      {n > 9 ? '9+' : n}
    </span>
  ) : null;

export const ChatView: React.FC = () => {
  const { state, setActiveTab } = useApp();
  const { me, messages, ready, loadError, unreadFor, markRead, openRequest, clearOpenRequest } = useChat();
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const [active, setActive] = useState<ConversationId | null>(openRequest);

  // A tapped notification asks for a particular chat.
  useEffect(() => {
    if (!openRequest) return;
    setActive(openRequest);
    clearOpenRequest();
  }, [openRequest, clearOpenRequest]);
  const shown = active ?? (isDesktop ? FAMILY_CONVERSATION : null);

  const memberById = useMemo(() => new Map(state.members.map((m) => [m.id, m])), [state.members]);
  const others = state.members.filter((m) => m.id !== me);

  const lastByConversation = useMemo(() => {
    const out = new Map<ConversationId, ChatMessage>();
    for (const m of messages) out.set(m.conversation, m);
    return out;
  }, [messages]);

  const conversations = useMemo(() => {
    const direct = others.map((m) => ({ id: dmConversation(me, m.id), member: m }));
    direct.sort((a, b) => {
      const ta = lastByConversation.get(a.id)?.createdAt || '';
      const tb = lastByConversation.get(b.id)?.createdAt || '';
      return tb.localeCompare(ta) || a.member.displayName.localeCompare(b.member.displayName);
    });
    return direct;
  }, [others, me, lastByConversation]);

  // Mark the open conversation read while it's on screen.
  const shownCount = shown ? messages.filter((m) => m.conversation === shown).length : 0;
  useEffect(() => {
    if (!shown) return;
    const mark = () => {
      if (document.visibilityState === 'visible') markRead(shown);
    };
    mark();
    document.addEventListener('visibilitychange', mark);
    return () => document.removeEventListener('visibilitychange', mark);
  }, [shown, shownCount, markRead]);

  const preview = (conv: ConversationId) => {
    const last = lastByConversation.get(conv);
    if (!last) return conv === FAMILY_CONVERSATION ? 'Everyone in the family' : 'No messages yet';
    const who =
      last.senderMember === me
        ? 'You: '
        : conv === FAMILY_CONVERSATION
          ? `${memberById.get(last.senderMember)?.displayName || 'Someone'}: `
          : '';
    return who + last.body.replace(/\s+/g, ' ');
  };

  const row = (id: ConversationId, title: string, avatar: React.ReactNode) => {
    const unread = unreadFor(id);
    const last = lastByConversation.get(id);
    const selected = shown === id;
    return (
      <li key={id}>
        <button
          onClick={() => setActive(id)}
          aria-current={selected ? 'true' : undefined}
          className={`btn-tactile w-full flex items-center gap-3 px-3 py-2.5 rounded-3xl text-left ${
            selected ? 'bg-zen-peach' : 'hover:bg-slate-100'
          }`}
        >
          {avatar}
          <span className="flex-1 min-w-0">
            <span className="flex items-baseline justify-between gap-2">
              <span className={`truncate text-sm ${unread ? 'font-bold' : 'font-semibold'}`}>{title}</span>
              {last && <span className="text-[11px] text-slate-500 shrink-0">{listTime(last.createdAt)}</span>}
            </span>
            <span className="flex items-center justify-between gap-2 mt-0.5">
              <span className={`truncate text-xs ${unread ? 'text-slate-900' : 'text-slate-500'}`}>{preview(id)}</span>
              <UnreadBadge n={unread} />
            </span>
          </span>
        </button>
      </li>
    );
  };

  return (
    <div className="space-y-4">
      <h1 className={`text-3xl font-extrabold ${shown && !isDesktop ? 'sr-only' : ''}`}>Chat</h1>

      <div className="surface-card overflow-hidden flex h-[calc(100dvh-13.5rem)] lg:h-[calc(100dvh-12rem)] min-h-[26rem]">
        <aside
          aria-label="Conversations"
          className={`${shown && !isDesktop ? 'hidden' : 'flex'} w-full lg:w-80 lg:border-r border-slate-200 flex-col min-h-0`}
        >
          <PushPrompt />
          <ul className="flex-1 overflow-y-auto p-2 space-y-0.5">
            {row(
              FAMILY_CONVERSATION,
              state.family.name || 'Family',
              <span className="w-10 h-10 rounded-full bg-zen-lilac flex items-center justify-center shrink-0" aria-hidden="true">
                <Users className="w-4 h-4" />
              </span>
            )}
            {conversations.map((c) => row(c.id, c.member.displayName, <Avatar member={c.member} />))}
          </ul>
          {others.length === 0 && (
            <p className="text-xs text-slate-500 px-5 pb-5">
              Invite your family from the{' '}
              <button onClick={() => setActiveTab('family')} className="font-semibold text-zen-coral-strong underline">
                Family
              </button>{' '}
              tab to start chatting.
            </p>
          )}
        </aside>

        {shown && (
          <Thread
            key={shown}
            conversation={shown}
            memberById={memberById}
            familyName={state.family.name || 'Family'}
            memberCount={state.members.length}
            onBack={() => setActive(null)}
            showBack={!isDesktop}
            ready={ready}
            loadError={loadError}
          />
        )}
      </div>
    </div>
  );
};

interface ThreadProps {
  conversation: ConversationId;
  memberById: Map<string, FamilyMember>;
  familyName: string;
  memberCount: number;
  onBack: () => void;
  showBack: boolean;
  ready: boolean;
  loadError: string | null;
}

const Thread: React.FC<ThreadProps> = ({
  conversation,
  memberById,
  familyName,
  memberCount,
  onBack,
  showBack,
  ready,
  loadError,
}) => {
  const { me, messages, send, retry, remove, hasEarlier, loadEarlier } = useChat();
  const coarse = useMediaQuery('(pointer: coarse)');
  const [draft, setDraft] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const stickToBottom = useRef(true);
  const prevHeight = useRef(0);

  const isFamily = conversation === FAMILY_CONVERSATION;
  const partner = isFamily ? undefined : memberById.get(dmPartner(conversation, me) || '');
  const title = isFamily ? familyName : partner?.displayName || 'Former member';
  const thread = useMemo(() => messages.filter((m) => m.conversation === conversation), [messages, conversation]);

  // Stay pinned to the newest message unless the reader has scrolled up;
  // keep the view steady when older messages are added above.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (stickToBottom.current) el.scrollTop = el.scrollHeight;
    else if (prevHeight.current && el.scrollHeight > prevHeight.current && el.scrollTop < 40) {
      el.scrollTop += el.scrollHeight - prevHeight.current;
    }
    prevHeight.current = el.scrollHeight;
  }, [thread]);

  useEffect(() => {
    if (!coarse) inputRef.current?.focus();
  }, [coarse]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (el) stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  const autosize = () => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
  };

  const submit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!draft.trim()) return;
    send(conversation, draft);
    setDraft('');
    stickToBottom.current = true;
    requestAnimationFrame(autosize);
    if (!coarse) inputRef.current?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter sends on a keyboard; on phones Enter adds a new line and the button sends.
    if (e.key === 'Enter' && !e.shiftKey && !coarse && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  const onDelete = async (id: string) => {
    setActionError(await remove(id));
    setSelectedId(null);
  };

  const onLoadEarlier = async () => {
    setLoadingEarlier(true);
    stickToBottom.current = false;
    try {
      await loadEarlier(conversation);
      setActionError(null);
    } catch {
      setActionError('Couldn’t load earlier messages.');
    } finally {
      setLoadingEarlier(false);
    }
  };

  const nearLimit = draft.length > MAX_MESSAGE_LENGTH - 200;

  return (
    <section aria-label={`Chat with ${title}`} className="flex-1 flex flex-col min-w-0 min-h-0">
      <header className="flex items-center gap-3 px-4 py-3 border-b border-slate-200">
        {showBack && (
          <button onClick={onBack} aria-label="Back to conversations" className="btn-tactile p-2 -ml-2 rounded-full hover:bg-slate-100">
            <ArrowLeft className="w-4 h-4" />
          </button>
        )}
        {isFamily ? (
          <span className="w-9 h-9 rounded-full bg-zen-lilac flex items-center justify-center shrink-0" aria-hidden="true">
            <Users className="w-4 h-4" />
          </span>
        ) : (
          <Avatar member={partner} size="w-9 h-9 text-base" />
        )}
        <div className="min-w-0">
          <h2 className="font-display font-bold text-base leading-tight truncate">{title}</h2>
          <p className="text-xs text-slate-500">
            {isFamily ? `${memberCount} ${memberCount === 1 ? 'member' : 'members'}` : 'Only you two can see this'}
          </p>
        </div>
      </header>

      <div ref={scrollRef} onScroll={onScroll} className="flex-1 overflow-y-auto px-3 sm:px-5 py-4" aria-live="polite">
        {loadError && <p className="text-center text-xs text-amber-700 bg-amber-50 rounded-full px-3 py-1.5 mb-3">{loadError}</p>}

        {hasEarlier(conversation) && thread.length > 0 && (
          <div className="text-center mb-3">
            <button
              onClick={onLoadEarlier}
              disabled={loadingEarlier}
              className="btn-tactile btn-ghost px-3 py-1.5 text-xs font-semibold disabled:opacity-60"
            >
              {loadingEarlier ? 'Loading…' : 'Load earlier messages'}
            </button>
          </div>
        )}

        {!ready ? (
          <p className="text-center text-sm text-slate-500 py-10">Loading messages…</p>
        ) : thread.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-6">
            <div className="text-3xl mb-2" aria-hidden="true">
              {isFamily ? '👋' : partner?.avatarEmoji || '💬'}
            </div>
            <p className="font-display font-bold">
              {isFamily ? 'Say hi to everyone' : `Start a chat with ${title}`}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {isFamily ? 'Messages here go to the whole family.' : 'Nobody else in the family can see these messages.'}
            </p>
          </div>
        ) : (
          <ol className="space-y-0.5">
            {thread.map((m, i) => {
              const prev = thread[i - 1];
              const next = thread[i + 1];
              const mine = m.senderMember === me;
              const newDay = !prev || dayLabel(prev.createdAt) !== dayLabel(m.createdAt);
              const startsGroup =
                newDay ||
                prev.senderMember !== m.senderMember ||
                Date.parse(m.createdAt) - Date.parse(prev.createdAt) > GROUP_GAP_MS;
              const endsGroup =
                !next ||
                next.senderMember !== m.senderMember ||
                dayLabel(next.createdAt) !== dayLabel(m.createdAt) ||
                Date.parse(next.createdAt) - Date.parse(m.createdAt) > GROUP_GAP_MS;
              const sender = memberById.get(m.senderMember);
              const selected = selectedId === m.id;
              const showMeta = endsGroup || selected || !!m.status;

              return (
                <li key={m.id}>
                  {newDay && (
                    <div className="text-center my-3">
                      <span className="text-[11px] font-semibold text-slate-500 bg-slate-100 rounded-full px-3 py-1">
                        {dayLabel(m.createdAt)}
                      </span>
                    </div>
                  )}
                  <div className={`flex items-end gap-2 ${mine ? 'justify-end' : 'justify-start'} ${startsGroup && !newDay ? 'mt-3' : ''}`}>
                    {!mine && isFamily && (
                      <span className="w-7 shrink-0">{endsGroup && <Avatar member={sender} size="w-7 h-7 text-sm" />}</span>
                    )}
                    <div className={`max-w-[80%] sm:max-w-[70%] flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                      {!mine && isFamily && startsGroup && (
                        <span className="text-[11px] font-semibold text-slate-500 px-3 mb-0.5">
                          {sender?.displayName || 'Former member'}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => setSelectedId(selected ? null : m.id)}
                        className={`text-left text-sm leading-snug px-4 py-2.5 whitespace-pre-wrap break-words [overflow-wrap:anywhere] ${
                          mine
                            ? `bg-zen-ink text-white rounded-3xl ${endsGroup ? 'rounded-br-lg' : ''} ${m.status ? 'opacity-70' : ''}`
                            : `bg-zen-sand text-slate-900 rounded-3xl ${endsGroup ? 'rounded-bl-lg' : ''}`
                        }`}
                      >
                        {m.body}
                      </button>
                      {showMeta && (
                        <span className="flex items-center gap-2 text-[11px] text-slate-500 px-2 mt-0.5">
                          {m.status === 'sending' && <span>Sending…</span>}
                          {m.status === 'failed' && (
                            <>
                              <span className="text-rose-700 font-semibold">Not sent</span>
                              <button onClick={() => retry(m.id)} className="inline-flex items-center gap-1 font-semibold text-slate-900">
                                <RotateCw className="w-3 h-3" /> Retry
                              </button>
                            </>
                          )}
                          {!m.status && <span>{timeLabel(m.createdAt)}</span>}
                          {selected && mine && (
                            <button onClick={() => onDelete(m.id)} className="font-semibold text-rose-700">
                              Delete
                            </button>
                          )}
                        </span>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>

      {actionError && <p className="text-center text-xs text-rose-700 px-4 pb-1">{actionError}</p>}

      <form onSubmit={submit} className="flex items-end gap-2 p-3 border-t border-slate-200">
        <label htmlFor="chat-input" className="sr-only">
          Message {title}
        </label>
        <textarea
          id="chat-input"
          ref={inputRef}
          rows={1}
          value={draft}
          maxLength={MAX_MESSAGE_LENGTH}
          onChange={(e) => {
            setDraft(e.target.value);
            autosize();
          }}
          onKeyDown={onKeyDown}
          placeholder={`Message ${isFamily ? 'everyone' : title}`}
          className="flex-1 resize-none rounded-3xl border border-slate-300 bg-white px-4 py-2.5 text-sm leading-snug max-h-33 focus:outline-none focus:border-zen-ink"
        />
        <button
          type="submit"
          disabled={!draft.trim()}
          aria-label="Send"
          className="btn-tactile accent-bg w-11 h-11 flex items-center justify-center shrink-0 disabled:opacity-40"
        >
          <ArrowUp className="w-5 h-5" />
        </button>
      </form>
      {nearLimit && (
        <p className="text-right text-[11px] text-slate-500 px-5 -mt-2 pb-2">
          {draft.length}/{MAX_MESSAGE_LENGTH}
        </p>
      )}
    </section>
  );
};
