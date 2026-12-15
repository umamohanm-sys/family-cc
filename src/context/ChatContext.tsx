import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from './AppContext';
import { supabase } from '../lib/supabase';
import { isNetworkError } from '../lib/sync';
import { refreshPush } from '../lib/push';
import {
  FAMILY_CONVERSATION,
  INITIAL_LOAD,
  PAGE_SIZE,
  canSee,
  deleteMessage,
  dmConversation,
  fetchEarlierMessages,
  fetchReads,
  fetchRecentMessages,
  insertMessage,
  mergeMessages,
  newMessageId,
  normaliseBody,
  rowToMessage,
  saveRead,
  unreadCount,
  type ChatMessage,
  type ConversationId,
  type MessageRow,
} from '../lib/chat';

const DEMO_KEY = 'zenfamily_demo_chat_v1';
const CACHE_KEY = 'zenfamily_chat_cache_v1';
const CACHE_LIMIT = 200;

interface DemoStore {
  messages: ChatMessage[];
  /** memberId -> conversation -> last read time */
  reads: Record<string, Record<ConversationId, string>>;
}

interface ChatCache {
  userId: string;
  familyId: string;
  messages: ChatMessage[];
  reads: Record<ConversationId, string>;
}

interface ChatContextValue {
  me: string;
  messages: ChatMessage[];
  ready: boolean;
  loadError: string | null;
  totalUnread: number;
  unreadFor: (conversation: ConversationId) => number;
  send: (conversation: ConversationId, text: string) => void;
  retry: (id: string) => void;
  remove: (id: string) => Promise<string | null>;
  markRead: (conversation: ConversationId) => void;
  hasEarlier: (conversation: ConversationId) => boolean;
  loadEarlier: (conversation: ConversationId) => Promise<void>;
  /** A conversation to open, from a tapped notification. ChatView clears it. */
  openRequest: ConversationId | null;
  clearOpenRequest: () => void;
}

const ChatContext = createContext<ChatContextValue | null>(null);

function seedDemo(): DemoStore {
  const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
  const msg = (conversation: string, senderMember: string, body: string, min: number): ChatMessage => ({
    id: newMessageId(),
    conversation,
    senderMember,
    body,
    createdAt: ago(min),
  });
  const messages = [
    msg(FAMILY_CONVERSATION, 'mem-david', 'Pizza or tacos for Friday dinner?', 26 * 60),
    msg(FAMILY_CONVERSATION, 'mem-leo', 'TACOS 🌮', 26 * 60 - 3),
    msg(FAMILY_CONVERSATION, 'mem-maya', 'Tacos, but can we do the mild salsa this time', 26 * 60 - 5),
    msg(FAMILY_CONVERSATION, 'mem-elena', 'Tacos it is. Leo, your room first please 🙂', 26 * 60 - 12),
    msg(FAMILY_CONVERSATION, 'mem-elena', 'Reminder: soccer practice moved to 5pm today.', 95),
    msg(FAMILY_CONVERSATION, 'mem-maya', 'Can someone pick me up after? I have art club until 4:30', 40),
    msg(dmConversation('mem-elena', 'mem-david'), 'mem-david', 'I can grab Maya on my way back.', 35),
    msg(dmConversation('mem-elena', 'mem-david'), 'mem-elena', 'Thank you! I’ll start dinner.', 33),
    msg(dmConversation('mem-elena', 'mem-maya'), 'mem-maya', 'Mom, did you sign my field trip form?', 12),
  ];
  // The first viewer (Elena) has read everything up to the last hour.
  return { messages, reads: { 'mem-elena': { [FAMILY_CONVERSATION]: ago(60) } } };
}

function readJSON<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeJSON(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or blocked: chat still works, it just isn't cached.
  }
}

const latestConfirmed = (messages: ChatMessage[], conversation: ConversationId) => {
  let latest: string | undefined;
  for (const m of messages) {
    if (m.conversation === conversation && !m.status && (!latest || m.createdAt > latest)) latest = m.createdAt;
  }
  return latest;
};

export const ChatProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { mode, isDemo, familyId, userId, currentMember, isOnline, setActiveTab } = useApp();
  const me = currentMember.id;
  const isCloud = mode === 'cloud' && !!familyId && !!userId;

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [reads, setReads] = useState<Record<ConversationId, string>>({});
  const [demoReads, setDemoReads] = useState<DemoStore['reads']>({});
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [initialWasFull, setInitialWasFull] = useState(false);
  const [exhausted, setExhausted] = useState<Set<ConversationId>>(new Set());

  // ---- Opening a chat from a notification ---------------------------------
  const [openRequest, setOpenRequest] = useState<ConversationId | null>(() => {
    const conv = new URLSearchParams(window.location.search).get('chat');
    return conv && (conv === FAMILY_CONVERSATION || conv.startsWith('dm:')) ? conv : null;
  });
  useEffect(() => {
    if (!openRequest) return;
    setActiveTab('chat');
    const url = new URL(window.location.href);
    if (url.searchParams.has('chat')) {
      url.searchParams.delete('chat');
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    }
  }, [openRequest, setActiveTab]);
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type === 'open-chat' && typeof e.data.conversation === 'string') setOpenRequest(e.data.conversation);
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, []);
  const clearOpenRequest = useCallback(() => setOpenRequest(null), []);

  // Keep this device's notification subscription current.
  useEffect(() => {
    if (isCloud && familyId) refreshPush(familyId).catch(() => undefined);
  }, [isCloud, familyId]);

  const messagesRef = useRef(messages);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  // ---- Demo: messages live in this browser only --------------------------
  useEffect(() => {
    if (!isDemo) return;
    const store = readJSON<DemoStore>(DEMO_KEY) || seedDemo();
    setMessages(store.messages);
    setDemoReads(store.reads || {});
    setReady(true);
    setLoadError(null);
    setInitialWasFull(false);
  }, [isDemo]);

  useEffect(() => {
    if (isDemo && ready) writeJSON(DEMO_KEY, { messages, reads: demoReads } satisfies DemoStore);
  }, [isDemo, ready, messages, demoReads]);

  // ---- Cloud: load, then follow live changes -----------------------------
  const refresh = useCallback(async () => {
    if (!familyId) return;
    const [fresh, freshReads] = await Promise.all([fetchRecentMessages(familyId), fetchReads(familyId)]);
    setInitialWasFull(fresh.length >= INITIAL_LOAD);
    setMessages((prev) => {
      const oldestFresh = fresh[0]?.createdAt;
      // Keep pages loaded earlier and anything still uploading from this device.
      const keep = prev.filter(
        (m) => m.status || (oldestFresh !== undefined && fresh.length >= INITIAL_LOAD && m.createdAt < oldestFresh)
      );
      return mergeMessages(fresh, keep);
    });
    setReads((prev) => {
      const out = { ...freshReads };
      for (const [c, t] of Object.entries(prev)) if (!out[c] || t > out[c]) out[c] = t;
      return out;
    });
    setLoadError(null);
    setReady(true);
  }, [familyId]);

  useEffect(() => {
    if (!isCloud || !familyId || !userId) return;
    setReady(false);
    setExhausted(new Set());
    const cache = readJSON<ChatCache>(CACHE_KEY);
    if (cache && cache.userId === userId && cache.familyId === familyId) {
      setMessages(cache.messages);
      setReads(cache.reads);
      setReady(true);
    } else {
      setMessages([]);
      setReads({});
    }
    refresh().catch((err) => {
      setReady(true);
      setLoadError(isNetworkError(err) ? 'You’re offline. Showing saved messages.' : 'Couldn’t load messages.');
    });

    const channel = supabase
      .channel(`chat-${familyId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'fam_messages', filter: `family_id=eq.${familyId}` },
        (payload) => setMessages((prev) => mergeMessages(prev, [rowToMessage(payload.new as MessageRow)]))
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'fam_messages', filter: `family_id=eq.${familyId}` },
        (payload) => {
          const id = (payload.old as { id?: string }).id;
          if (id) setMessages((prev) => prev.filter((m) => m.id !== id));
        }
      )
      .subscribe();

    const onVisible = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) refresh().catch(() => undefined);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      supabase.removeChannel(channel);
    };
  }, [isCloud, familyId, userId, refresh]);

  // Cache the latest messages so the chat opens instantly and works offline.
  useEffect(() => {
    if (!isCloud || !ready || !familyId || !userId) return;
    const confirmed = messages.filter((m) => !m.status).slice(-CACHE_LIMIT);
    writeJSON(CACHE_KEY, { userId, familyId, messages: confirmed, reads } satisfies ChatCache);
  }, [isCloud, ready, familyId, userId, messages, reads]);

  // ---- Sending ------------------------------------------------------------
  const upload = useCallback(
    (msg: ChatMessage) => {
      if (!familyId) return;
      insertMessage(familyId, msg)
        .then((saved) => setMessages((prev) => mergeMessages(prev, [saved])))
        .catch(() =>
          setMessages((prev) => prev.map((m) => (m.id === msg.id ? { ...m, status: 'failed' as const } : m)))
        );
    },
    [familyId]
  );

  const send = useCallback(
    (conversation: ConversationId, text: string) => {
      const body = normaliseBody(text);
      if (!body || !canSee(conversation, me)) return;
      const msg: ChatMessage = {
        id: newMessageId(),
        conversation,
        senderMember: me,
        body,
        createdAt: new Date().toISOString(),
        status: isCloud ? 'sending' : undefined,
      };
      setMessages((prev) => mergeMessages(prev, [msg]));
      if (isCloud) {
        if (navigator.onLine) upload(msg);
        else setMessages((prev) => prev.map((m) => (m.id === msg.id ? { ...m, status: 'failed' as const } : m)));
      }
    },
    [me, isCloud, upload]
  );

  const retry = useCallback(
    (id: string) => {
      const msg = messagesRef.current.find((m) => m.id === id);
      if (!msg || msg.status !== 'failed') return;
      setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, status: 'sending' as const } : m)));
      upload(msg);
    },
    [upload]
  );

  // Resend anything that failed while offline.
  useEffect(() => {
    if (!isCloud || !isOnline) return;
    messagesRef.current.filter((m) => m.status === 'failed').forEach((m) => retry(m.id));
  }, [isCloud, isOnline, retry]);

  const remove = useCallback(
    async (id: string): Promise<string | null> => {
      const msg = messagesRef.current.find((m) => m.id === id);
      if (!msg || msg.senderMember !== me) return null;
      if (isCloud && msg.status !== 'failed') {
        try {
          await deleteMessage(id);
        } catch (err) {
          return isNetworkError(err) ? 'You’re offline. Try again when you reconnect.' : 'Couldn’t delete that message.';
        }
      }
      setMessages((prev) => prev.filter((m) => m.id !== id));
      return null;
    },
    [me, isCloud]
  );

  // ---- Read state -----------------------------------------------------------
  const myReads = useMemo(() => (isDemo ? demoReads[me] || {} : reads), [isDemo, demoReads, me, reads]);

  const markRead = useCallback(
    (conversation: ConversationId) => {
      const latest = latestConfirmed(messagesRef.current, conversation);
      if (!latest) return;
      if (isDemo) {
        setDemoReads((prev) => {
          const current = prev[me]?.[conversation];
          if (current && current >= latest) return prev;
          return { ...prev, [me]: { ...prev[me], [conversation]: latest } };
        });
        return;
      }
      setReads((prev) => {
        if (prev[conversation] && prev[conversation] >= latest) return prev;
        if (isCloud && familyId) saveRead(familyId, conversation, latest).catch(() => undefined);
        return { ...prev, [conversation]: latest };
      });
    },
    [isDemo, isCloud, familyId, me]
  );

  const visible = useMemo(() => messages.filter((m) => canSee(m.conversation, me)), [messages, me]);

  const unreadFor = useCallback(
    (conversation: ConversationId) => unreadCount(visible, conversation, me, myReads[conversation]),
    [visible, me, myReads]
  );

  const totalUnread = useMemo(() => {
    const convs = new Set(visible.map((m) => m.conversation));
    let n = 0;
    for (const c of convs) n += unreadCount(visible, c, me, myReads[c]);
    return n;
  }, [visible, me, myReads]);

  // Unread count on the Home Screen icon, where supported.
  useEffect(() => {
    const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
    if (!nav.setAppBadge || !isCloud) return;
    (totalUnread > 0 ? nav.setAppBadge(totalUnread) : nav.clearAppBadge?.())?.catch(() => undefined);
  }, [totalUnread, isCloud]);

  // ---- Older messages -------------------------------------------------------
  const hasEarlier = useCallback(
    (conversation: ConversationId) => isCloud && initialWasFull && !exhausted.has(conversation),
    [isCloud, initialWasFull, exhausted]
  );

  const loadEarlier = useCallback(
    async (conversation: ConversationId) => {
      if (!familyId) return;
      const oldest = messagesRef.current.find((m) => m.conversation === conversation && !m.status);
      const before = oldest?.createdAt || new Date().toISOString();
      const older = await fetchEarlierMessages(familyId, conversation, before);
      setMessages((prev) => mergeMessages(prev, older));
      if (older.length < PAGE_SIZE) setExhausted((prev) => new Set(prev).add(conversation));
    },
    [familyId]
  );

  return (
    <ChatContext.Provider
      value={{
        me,
        messages: visible,
        ready: isDemo || isCloud ? ready : true,
        loadError,
        totalUnread,
        unreadFor,
        send,
        retry,
        remove,
        markRead,
        hasEarlier,
        loadEarlier,
        openRequest,
        clearOpenRequest,
      }}
    >
      {children}
    </ChatContext.Provider>
  );
};

// eslint-disable-next-line react-refresh/only-export-components
export function useChat() {
  const ctx = useContext(ChatContext);
  if (!ctx) throw new Error('useChat must be used inside ChatProvider');
  return ctx;
}
