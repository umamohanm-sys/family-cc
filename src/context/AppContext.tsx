import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import type {
  ActivityFeedItem,
  AgeGroup,
  AppNotification,
  CalendarEvent,
  FamilyCommandState,
  FamilyMember,
  Goal,
  Habit,
  Invitation,
  JournalEntry,
  MemberPermissions,
  MemberRole,
  NavTab,
  NotificationPreferences,
  TaskItem,
  TaskStatus,
} from '../types';
import { createSampleFamilyState } from '../data/sampleData';
import { isSupabaseConfigured, signOutSupabase, supabase } from '../lib/supabase';
import { disablePush } from '../lib/push';
import {
  acceptInvite,
  applyRemoteChange,
  createFamily,
  diffSize,
  diffStates,
  fetchFamilyState,
  fetchMembership,
  isNetworkError,
  pushDiff,
  setMemberRole,
  type Diff,
  type ItemKind,
  type ItemRow,
  type Membership,
} from '../lib/sync';
import { todayISO } from '../utils/dateUtils';

const DEMO_STATE_KEY = 'fcc_family_command_state_v1';
const DEMO_MEMBER_KEY = 'fcc_active_member_id_v1';
const DEMO_FLAG_KEY = 'fcc_demo_authenticated_v1';
const CLOUD_CACHE_KEY = 'zenfamily_cloud_cache_v1';
const INVITE_KEY = 'zenfamily_pending_invite_v1';

/** signed_out: show the welcome screen. onboarding: signed in but not in a family yet. */
export type AppMode = 'loading' | 'signed_out' | 'demo' | 'onboarding' | 'cloud';

export const MEMBER_COLORS = ['#D9572B', '#3BAA5F', '#7B6FD0', '#E8A33D', '#2F7FA8', '#C2467A'];
const MEMBER_EMOJIS = ['🙂', '😊', '😄', '🌟', '🌻', '🐻'];

export const DEFAULT_PREFS: NotificationPreferences = {
  taskReminders: true,
  overdueAlerts: true,
  eventReminders: true,
  dailyPlanning: true,
  journalReminders: true,
  weeklySummary: true,
  parentCompletionAlerts: true,
  pushEnabled: false,
};

interface CloudCache {
  userId: string;
  membership: Membership;
  state: FamilyCommandState;
  synced: FamilyCommandState | null;
}

interface AppContextValue {
  mode: AppMode;
  isDemo: boolean;
  state: FamilyCommandState;
  currentMember: FamilyMember;
  userEmail: string | null;
  /** Cloud mode only: the signed-in user and their family. */
  userId: string | null;
  familyId: string | null;
  isOnline: boolean;
  pendingSyncCount: number;
  syncError: string | null;
  pendingInvite: string | null;
  activeTab: NavTab;
  setActiveTab: (tab: NavTab) => void;
  inspectingMemberId: string | null;
  setInspectingMemberId: (id: string | null) => void;

  // Sign-in & family onboarding
  startDemo: () => void;
  logout: () => Promise<void>;
  switchMember: (memberId: string) => void;
  registerNewFamily: (familyName: string, yourName: string) => Promise<string | null>;
  acceptInvitation: (token: string, yourName: string) => Promise<string | null>;
  createInvitation: (displayName: string, role: MemberRole, ageGroup: AgeGroup) => Invitation;
  updateMemberRoleAndPerms: (memberId: string, role: MemberRole, permissions: MemberPermissions) => void;

  // Tasks
  addTask: (task: Omit<TaskItem, 'id' | 'familyId' | 'createdAt'>) => void;
  updateTask: (id: string, patch: Partial<TaskItem>) => void;
  setTaskStatus: (id: string, status: TaskStatus) => void;
  toggleSubtask: (taskId: string, subtaskId: string) => void;
  deleteTask: (id: string) => void;

  // Events
  addEvent: (evt: Omit<CalendarEvent, 'id' | 'familyId' | 'createdAt'>) => void;
  updateEvent: (id: string, patch: Partial<CalendarEvent>) => void;
  deleteEvent: (id: string) => void;
  getVisibleEvents: (viewer?: FamilyMember) => CalendarEvent[];

  // Goals
  addGoal: (goal: Omit<Goal, 'id' | 'familyId' | 'createdAt'>) => void;
  updateGoalProgress: (id: string, currentValue: number) => void;
  deleteGoal: (id: string) => void;

  // Habits
  addHabit: (habit: Omit<Habit, 'id' | 'familyId' | 'createdAt'>) => void;
  toggleHabitDate: (habitId: string, dateISO: string, ownerId: string) => void;
  deleteHabit: (id: string) => void;

  // Journal (strict privacy)
  saveJournalEntry: (
    entry: Omit<JournalEntry, 'id' | 'familyId' | 'createdAt' | 'updatedAt'> & { id?: string }
  ) => void;
  deleteJournalEntry: (id: string) => void;
  getVisibleJournalEntries: (viewer?: FamilyMember) => JournalEntry[];

  // Notifications & settings
  notifications: AppNotification[];
  markNotificationRead: (id: string) => void;
  updateNotificationPrefs: (patch: Partial<NotificationPreferences>) => void;
  exportBackupJSON: () => string;
  restoreBackupJSON: (json: string) => boolean;
  resetDemoData: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

const newId = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

function emptyState(): FamilyCommandState {
  return {
    family: { id: '', name: '', createdBy: '', createdAt: new Date().toISOString() },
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
}

const PLACEHOLDER_MEMBER: FamilyMember = {
  id: 'me',
  familyId: '',
  email: '',
  displayName: 'You',
  role: 'parent',
  ageGroup: 'adult',
  avatarColor: MEMBER_COLORS[0],
  avatarEmoji: '🙂',
  permissions: { canAssignTasks: true, canCreateFamilyEvents: true, canInvite: true },
  createdAt: new Date(0).toISOString(),
};

function loadDemoState(): FamilyCommandState {
  try {
    const raw = localStorage.getItem(DEMO_STATE_KEY);
    if (raw) return JSON.parse(raw) as FamilyCommandState;
  } catch {
    // ignore corrupt storage
  }
  return createSampleFamilyState();
}

function readCloudCache(): CloudCache | null {
  try {
    const raw = localStorage.getItem(CLOUD_CACHE_KEY);
    return raw ? (JSON.parse(raw) as CloudCache) : null;
  } catch {
    return null;
  }
}

/** Re-applies local, not-yet-synced changes on top of fresh server state. */
function rebase(server: FamilyCommandState, local: Diff): FamilyCommandState {
  let next = server;
  for (const it of local.upserts) {
    next = applyRemoteChange(next, {
      type: 'upsert',
      row: { family_id: server.family.id, kind: it.kind, item_id: it.id, data: it.data },
    });
  }
  for (const it of local.deletes) {
    next = applyRemoteChange(next, { type: 'delete', kind: it.kind, id: it.id });
  }
  return next;
}

function readInviteFromUrl(): string | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const token = params.get('invite') || params.get('token');
    if (token) {
      localStorage.setItem(INVITE_KEY, token);
      params.delete('invite');
      params.delete('token');
      const q = params.toString();
      window.history.replaceState(null, '', window.location.pathname + (q ? `?${q}` : ''));
      return token;
    }
    return localStorage.getItem(INVITE_KEY);
  } catch {
    return null;
  }
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [mode, setMode] = useState<AppMode>('loading');
  const [state, setState] = useState<FamilyCommandState>(emptyState);
  const [session, setSession] = useState<Session | null>(null);
  const [sessionReady, setSessionReady] = useState(!isSupabaseConfigured);
  const [membership, setMembership] = useState<Membership | null>(null);
  const [demoMemberId, setDemoMemberId] = useState<string>(
    () => localStorage.getItem(DEMO_MEMBER_KEY) || 'mem-elena'
  );
  const [pendingInvite, setPendingInvite] = useState<string | null>(readInviteFromUrl);
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [inspectingMemberId, setInspectingMemberId] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(navigator.onLine);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncTick, setSyncTick] = useState(0);
  const [readNotificationIds, setReadNotificationIds] = useState<Set<string>>(new Set());

  // Last state the server confirmed; the diff against it is what still needs sending.
  const syncedRef = useRef<FamilyCommandState | null>(null);
  const pushingRef = useRef(false);
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const isDemo = mode === 'demo';
  const isCloud = mode === 'cloud';
  const userId = session?.user?.id ?? null;
  const familyId = membership?.familyId ?? null;

  // ---- Auth session ------------------------------------------------------
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setSessionReady(true);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s);
      setSessionReady(true);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  // ---- Load the family for the signed-in user ----------------------------
  const loadCloud = useCallback(async (uid: string) => {
    const mem = await fetchMembership(uid);
    if (!mem) {
      setMembership(null);
      syncedRef.current = null;
      localStorage.removeItem(CLOUD_CACHE_KEY);
      setMode('onboarding');
      return;
    }
    const server = await fetchFamilyState(mem.familyId);
    const cache = readCloudCache();
    let next = server;
    if (cache && cache.userId === uid && cache.membership.familyId === mem.familyId) {
      const local = diffStates(cache.synced, cache.state);
      // Without a confirmed base every local record would look new; only rebase real edits.
      if (cache.synced && diffSize(local) > 0) next = rebase(server, local);
    }
    if (!next.notificationPrefs[mem.memberId]) {
      next = { ...next, notificationPrefs: { ...next.notificationPrefs, [mem.memberId]: DEFAULT_PREFS } };
    }
    syncedRef.current = server;
    setMembership(mem);
    setState(next);
    setMode('cloud');
    setSyncTick((t) => t + 1);
  }, []);

  useEffect(() => {
    if (!sessionReady) return;
    if (!userId) {
      setMembership(null);
      syncedRef.current = null;
      if (localStorage.getItem(DEMO_FLAG_KEY) === 'true') {
        setState(loadDemoState());
        setMode('demo');
      } else {
        setMode('signed_out');
      }
      return;
    }
    // Signed in: show cached data straight away, then refresh from the server.
    localStorage.removeItem(DEMO_FLAG_KEY);
    const cache = readCloudCache();
    if (cache && cache.userId === userId) {
      syncedRef.current = cache.synced;
      setMembership(cache.membership);
      setState(cache.state);
      setMode('cloud');
    } else {
      setMode('loading');
    }
    loadCloud(userId).catch((err) => {
      if (!(cache && cache.userId === userId)) {
        setSyncError(isNetworkError(err) ? 'You are offline. Connect to load your family.' : 'Could not load your family. Please try again.');
        setMode('onboarding');
      }
    });
  }, [sessionReady, userId, loadCloud]);

  // ---- Persist ------------------------------------------------------------
  useEffect(() => {
    if (mode === 'demo') {
      try {
        localStorage.setItem(DEMO_STATE_KEY, JSON.stringify(state));
      } catch {
        // storage full: keep working in memory
      }
    } else if (mode === 'cloud' && userId && membership) {
      try {
        const cache: CloudCache = { userId, membership, state, synced: syncedRef.current };
        localStorage.setItem(CLOUD_CACHE_KEY, JSON.stringify(cache));
      } catch {
        // storage full: keep working in memory
      }
    }
  }, [state, mode, userId, membership, syncTick]);

  // ---- Push local changes (debounced) -------------------------------------
  useEffect(() => {
    if (mode !== 'cloud' || !familyId) {
      setPendingSyncCount(0);
      return;
    }
    const pending = diffSize(diffStates(syncedRef.current, state));
    setPendingSyncCount(pending);
    if (pending === 0 || !isOnline) return;
    const timer = window.setTimeout(async () => {
      if (pushingRef.current) return;
      pushingRef.current = true;
      const snapshot = stateRef.current;
      const diff = diffStates(syncedRef.current, snapshot);
      try {
        await pushDiff(familyId, diff);
        syncedRef.current = snapshot;
        setSyncError(null);
      } catch (err) {
        if (isNetworkError(err)) {
          setSyncError(null);
        } else {
          // The server refused (for example a permission rule): reload its version.
          setSyncError('Some changes could not be saved and were undone.');
          if (userId) await loadCloud(userId).catch(() => undefined);
        }
      } finally {
        pushingRef.current = false;
        setSyncTick((t) => t + 1);
      }
    }, 500);
    return () => window.clearTimeout(timer);
  }, [state, mode, familyId, isOnline, syncTick, userId, loadCloud]);

  // ---- Live updates from other family members -----------------------------
  useEffect(() => {
    if (mode !== 'cloud' || !familyId) return;
    const channel = supabase
      .channel(`fam-${familyId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'fam_items', filter: `family_id=eq.${familyId}` },
        (payload) => {
          const change =
            payload.eventType === 'DELETE'
              ? {
                  type: 'delete' as const,
                  kind: (payload.old as ItemRow).kind as ItemKind,
                  id: (payload.old as ItemRow).item_id,
                }
              : { type: 'upsert' as const, row: payload.new as ItemRow };
          if (change.type === 'delete' && !change.kind) return;
          if (syncedRef.current) syncedRef.current = applyRemoteChange(syncedRef.current, change);
          setState((prev) => applyRemoteChange(prev, change));
        }
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [mode, familyId]);

  // Refresh when the app comes back to the foreground.
  useEffect(() => {
    if (mode !== 'cloud' || !userId) return;
    const onVisible = () => {
      if (document.visibilityState === 'visible' && navigator.onLine && !pushingRef.current) {
        loadCloud(userId).catch(() => undefined);
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [mode, userId, loadCloud]);

  // Online / offline
  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      setSyncTick((t) => t + 1);
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // ---- Current member -----------------------------------------------------
  const currentMember = useMemo(() => {
    const id = isDemo ? demoMemberId : membership?.memberId;
    return state.members.find((m) => m.id === id) || state.members[0] || PLACEHOLDER_MEMBER;
  }, [state.members, isDemo, demoMemberId, membership]);

  const userEmail = session?.user?.email ?? null;

  const pushActivity = (
    prev: FamilyCommandState,
    actorId: string,
    actionType: ActivityFeedItem['actionType'],
    entityType: ActivityFeedItem['entityType'],
    summary: string,
    entityId?: string
  ): ActivityFeedItem[] => {
    const item: ActivityFeedItem = {
      id: newId('act'),
      familyId: prev.family.id,
      actorId,
      actionType,
      entityType,
      entityId,
      summary,
      createdAt: new Date().toISOString(),
    };
    return [item, ...prev.activityFeed].slice(0, 50);
  };

  // ---- Sign-in & onboarding -----------------------------------------------
  const startDemo = () => {
    localStorage.setItem(DEMO_FLAG_KEY, 'true');
    setState(loadDemoState());
    setActiveTab('home');
    setMode('demo');
  };

  const logout = async () => {
    if (isDemo) {
      localStorage.removeItem(DEMO_FLAG_KEY);
      setMode('signed_out');
    } else {
      // Stop notifications for this account on this device before signing out.
      await disablePush().catch(() => undefined);
      await signOutSupabase();
      localStorage.removeItem(CLOUD_CACHE_KEY);
      localStorage.removeItem('zenfamily_chat_cache_v1');
      syncedRef.current = null;
      setSession(null);
      setMembership(null);
      setMode('signed_out');
    }
    setState(emptyState());
    setInspectingMemberId(null);
    setActiveTab('home');
  };

  const switchMember = (memberId: string) => {
    if (!isDemo) return;
    setDemoMemberId(memberId);
    localStorage.setItem(DEMO_MEMBER_KEY, memberId);
    setInspectingMemberId(null);
    setActiveTab('home');
  };

  const buildMember = (displayName: string, index: number) => ({
    id: newId('mem'),
    email: userEmail || '',
    displayName: displayName.trim().slice(0, 40),
    ageGroup: 'adult' as AgeGroup,
    avatarColor: MEMBER_COLORS[index % MEMBER_COLORS.length],
    avatarEmoji: MEMBER_EMOJIS[index % MEMBER_EMOJIS.length],
    permissions: { canAssignTasks: true, canCreateFamilyEvents: true, canInvite: true },
    createdAt: new Date().toISOString(),
  });

  const friendlyError = (err: unknown, fallback: string) =>
    isNetworkError(err) ? 'You are offline. Connect and try again.' : fallback;

  const registerNewFamily = async (familyName: string, yourName: string): Promise<string | null> => {
    if (!userId) return 'Please sign in first.';
    try {
      await createFamily(familyName, buildMember(yourName, 0));
      await loadCloud(userId);
      return null;
    } catch (err) {
      return friendlyError(err, 'Could not create the family. Please try again.');
    }
  };

  const acceptInvitation = async (token: string, yourName: string): Promise<string | null> => {
    if (!userId) return 'Please sign in first.';
    try {
      const member = buildMember(yourName, Math.floor(Math.random() * MEMBER_COLORS.length));
      member.permissions = { canAssignTasks: false, canCreateFamilyEvents: true, canInvite: false };
      await acceptInvite(token, yourName, member);
      localStorage.removeItem(INVITE_KEY);
      setPendingInvite(null);
      await loadCloud(userId);
      return null;
    } catch (err) {
      return friendlyError(err, 'That invite code is not valid or has expired.');
    }
  };

  const createInvitation = (displayName: string, role: MemberRole, ageGroup: AgeGroup): Invitation => {
    const token = Array.from(crypto.getRandomValues(new Uint8Array(6)))
      .map((b) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32])
      .join('');
    const inv: Invitation = {
      id: newId('inv'),
      familyId: state.family.id,
      email: '',
      displayName,
      role,
      ageGroup,
      token,
      status: 'pending',
      invitedBy: currentMember.id,
      expiresAt: new Date(Date.now() + 14 * 86400000).toISOString(),
      createdAt: new Date().toISOString(),
    };
    setState((prev) => ({
      ...prev,
      invitations: [inv, ...prev.invitations],
      activityFeed: pushActivity(
        prev,
        currentMember.id,
        'member_joined',
        'member',
        `${currentMember.displayName} invited ${displayName}`,
        inv.id
      ),
    }));
    return inv;
  };

  const updateMemberRoleAndPerms = (memberId: string, role: MemberRole, permissions: MemberPermissions) => {
    const before = state.members.find((m) => m.id === memberId);
    setState((prev) => ({
      ...prev,
      members: prev.members.map((m) => (m.id === memberId ? { ...m, role, permissions } : m)),
    }));
    if (isCloud && familyId && before && before.role !== role) {
      setMemberRole(familyId, memberId, role).catch(() =>
        setSyncError('Could not change that role. Please try again.')
      );
    }
  };

  // Tasks CRUD
  const addTask = (task: Omit<TaskItem, 'id' | 'familyId' | 'createdAt'>) => {
    const id = newId('task');
    const newTask: TaskItem = {
      ...task,
      id,
      familyId: state.family.id,
      createdAt: new Date().toISOString(),
    };
    setState((prev) => ({
      ...prev,
      tasks: [newTask, ...prev.tasks],
      activityFeed: pushActivity(
        prev,
        currentMember.id,
        'task_created',
        'task',
        `${currentMember.displayName} added task "${newTask.title}"`,
        id
      ),
    }));
  };

  const updateTask = (id: string, patch: Partial<TaskItem>) => {
    setState((prev) => {
      const existing = prev.tasks.find((t) => t.id === id);
      const updated = prev.tasks.map((t) => (t.id === id ? { ...t, ...patch } : t));
      const summary =
        patch.dueDate && existing && patch.dueDate !== existing.dueDate
          ? `${currentMember.displayName} updated deadline for "${existing.title}"`
          : `${currentMember.displayName} updated "${existing?.title || 'task'}"`;
      return {
        ...prev,
        tasks: updated,
        activityFeed: pushActivity(prev, currentMember.id, 'task_updated', 'task', summary, id),
      };
    });
  };

  const setTaskStatus = (id: string, status: TaskStatus) => {
    setState((prev) => {
      const target = prev.tasks.find((t) => t.id === id);
      const completedAt = status === 'completed' ? new Date().toISOString() : undefined;
      const tasks = prev.tasks.map((t) =>
        t.id === id ? { ...t, status, completedAt } : t
      );
      const activityFeed =
        status === 'completed' && target
          ? pushActivity(
              prev,
              currentMember.id,
              'task_completed',
              'task',
              `${currentMember.displayName} completed "${target.title}"`,
              id
            )
          : prev.activityFeed;
      return { ...prev, tasks, activityFeed };
    });
  };

  const toggleSubtask = (taskId: string, subtaskId: string) => {
    setState((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) =>
        t.id === taskId
          ? {
              ...t,
              subtasks: t.subtasks.map((s) =>
                s.id === subtaskId ? { ...s, completed: !s.completed } : s
              ),
            }
          : t
      ),
    }));
  };

  const deleteTask = (id: string) => {
    setState((prev) => ({
      ...prev,
      tasks: prev.tasks.filter((t) => t.id !== id),
    }));
  };

  // Events CRUD
  const addEvent = (evt: Omit<CalendarEvent, 'id' | 'familyId' | 'createdAt'>) => {
    const id = newId('evt');
    const newEvt: CalendarEvent = {
      ...evt,
      id,
      familyId: state.family.id,
      createdAt: new Date().toISOString(),
    };
    setState((prev) => ({
      ...prev,
      events: [...prev.events, newEvt],
      activityFeed: evt.isFamilyWide
        ? pushActivity(
            prev,
            currentMember.id,
            'event_added',
            'event',
            `${currentMember.displayName} added family event "${newEvt.title}"`,
            id
          )
        : prev.activityFeed,
    }));
  };

  const updateEvent = (id: string, patch: Partial<CalendarEvent>) => {
    setState((prev) => ({
      ...prev,
      events: prev.events.map((e) => (e.id === id ? { ...e, ...patch } : e)),
    }));
  };

  const deleteEvent = (id: string) => {
    setState((prev) => ({
      ...prev,
      events: prev.events.filter((e) => e.id !== id),
    }));
  };

  const getVisibleEvents = (viewer: FamilyMember = currentMember): CalendarEvent[] => {
    return state.events.filter(
      (e) =>
        e.isFamilyWide ||
        e.createdBy === viewer.id ||
        e.assignedMembers.includes(viewer.id) ||
        viewer.role === 'parent'
    );
  };

  // Goals CRUD
  const addGoal = (goal: Omit<Goal, 'id' | 'familyId' | 'createdAt'>) => {
    const id = newId('goal');
    const newGoal: Goal = {
      ...goal,
      id,
      familyId: state.family.id,
      createdAt: new Date().toISOString(),
    };
    setState((prev) => ({
      ...prev,
      goals: [newGoal, ...prev.goals],
      activityFeed: pushActivity(
        prev,
        currentMember.id,
        'goal_added',
        'goal',
        `${currentMember.displayName} added a ${newGoal.scope} goal "${newGoal.title}"`,
        id
      ),
    }));
  };

  const updateGoalProgress = (id: string, currentValue: number) => {
    setState((prev) => {
      const target = prev.goals.find((g) => g.id === id);
      const isDone = target ? currentValue >= target.targetValue : false;
      const goals = prev.goals.map((g) =>
        g.id === id
          ? {
              ...g,
              currentValue: Math.max(0, currentValue),
              status: isDone ? ('completed' as const) : ('active' as const),
              completedAt: isDone ? new Date().toISOString() : undefined,
            }
          : g
      );
      const activityFeed =
        isDone && target && target.status !== 'completed'
          ? pushActivity(
              prev,
              currentMember.id,
              'goal_completed',
              'goal',
              `${currentMember.displayName} achieved goal "${target.title}"! 🎉`,
              id
            )
          : prev.activityFeed;
      return { ...prev, goals, activityFeed };
    });
  };

  const deleteGoal = (id: string) => {
    setState((prev) => ({
      ...prev,
      goals: prev.goals.filter((g) => g.id !== id),
    }));
  };

  // Habits CRUD
  const addHabit = (habit: Omit<Habit, 'id' | 'familyId' | 'createdAt'>) => {
    const id = newId('hab');
    setState((prev) => ({
      ...prev,
      habits: [...prev.habits, { ...habit, id, familyId: prev.family.id, createdAt: new Date().toISOString() }],
    }));
  };

  const toggleHabitDate = (habitId: string, dateISO: string, ownerId: string) => {
    setState((prev) => {
      const existing = prev.habitLogs.find(
        (l) => l.habitId === habitId && l.loggedDate === dateISO
      );
      if (existing) {
        // Remove every check-in for that day (one may have come from a learning app).
        return {
          ...prev,
          habitLogs: prev.habitLogs.filter((l) => !(l.habitId === habitId && l.loggedDate === dateISO)),
        };
      }
      return {
        ...prev,
        habitLogs: [
          ...prev.habitLogs,
          {
            id: newId('hl'),
            habitId,
            familyId: prev.family.id,
            ownerId,
            loggedDate: dateISO,
            completed: true,
            count: 1,
          },
        ],
      };
    });
  };

  const deleteHabit = (id: string) => {
    setState((prev) => ({
      ...prev,
      habits: prev.habits.filter((h) => h.id !== id),
      habitLogs: prev.habitLogs.filter((l) => l.habitId !== id),
    }));
  };

  // Journal CRUD with strict privacy
  const saveJournalEntry = (
    entry: Omit<JournalEntry, 'id' | 'familyId' | 'createdAt' | 'updatedAt'> & { id?: string }
  ) => {
    const now = new Date().toISOString();
    setState((prev) => {
      if (entry.id) {
        return {
          ...prev,
          journalEntries: prev.journalEntries.map((j) =>
            j.id === entry.id ? { ...j, ...entry, updatedAt: now } : j
          ),
        };
      }
      const id = newId('j');
      const newEntry: JournalEntry = {
        ...entry,
        id,
        familyId: prev.family.id,
        createdAt: now,
        updatedAt: now,
      };
      return {
        ...prev,
        journalEntries: [newEntry, ...prev.journalEntries],
        // Note: summary intentionally omits private content
        activityFeed: pushActivity(
          prev,
          entry.authorId,
          'journal_created',
          'journal',
          `${currentMember.displayName} created a journal entry`,
          id
        ),
      };
    });
  };

  const deleteJournalEntry = (id: string) => {
    setState((prev) => ({
      ...prev,
      journalEntries: prev.journalEntries.filter((j) => j.id !== id),
    }));
  };

  const getVisibleJournalEntries = (viewer: FamilyMember = currentMember): JournalEntry[] => {
    return state.journalEntries.filter((entry) => {
      if (entry.authorId === viewer.id) return true;
      if (entry.visibility === 'family_shared') return true;
      if (entry.visibility === 'parent_accessible' && viewer.role === 'parent') return true;
      return false;
    });
  };

  // Dynamic Notifications
  const notifications = useMemo<AppNotification[]>(() => {
    const today = todayISO();
    const list: AppNotification[] = [];
    const myTasks = state.tasks.filter(
      (t) => t.assignedTo.includes(currentMember.id) && t.status !== 'completed'
    );
    const overdue = myTasks.filter((t) => t.dueDate < today);
    const dueToday = myTasks.filter((t) => t.dueDate === today);

    overdue.forEach((t) => {
      const id = `notif-overdue-${t.id}`;
      list.push({
        id,
        title: 'Overdue Task',
        body: `"${t.title}" was due on ${t.dueDate}.`,
        type: 'overdue',
        read: readNotificationIds.has(id),
        createdAt: new Date().toISOString(),
      });
    });

    dueToday.forEach((t) => {
      const id = `notif-due-${t.id}`;
      list.push({
        id,
        title: 'Due Today',
        body: `"${t.title}"${t.dueTime ? ` at ${t.dueTime}` : ''}`,
        type: 'task',
        read: readNotificationIds.has(id),
        createdAt: new Date().toISOString(),
      });
    });

    const todayEvents = getVisibleEvents(currentMember).filter((e) => e.eventDate === today);
    todayEvents.forEach((e) => {
      const id = `notif-evt-${e.id}`;
      list.push({
        id,
        title: 'Upcoming Event Today',
        body: `${e.title} at ${e.startTime}${e.location ? ` (${e.location})` : ''}`,
        type: 'event',
        read: readNotificationIds.has(id),
        createdAt: new Date().toISOString(),
      });
    });

    const hasJournalToday = state.journalEntries.some(
      (j) => j.authorId === currentMember.id && j.entryDate === today
    );
    if (!hasJournalToday) {
      const id = `notif-journal-${today}`;
      list.push({
        id,
        title: 'Daily Reflection Reminder',
        body: 'Take 2 minutes to log your highlights and gratitude for today.',
        type: 'journal',
        read: readNotificationIds.has(id),
        createdAt: new Date().toISOString(),
      });
    }

    return list;
  }, [state.tasks, state.events, state.journalEntries, currentMember, readNotificationIds]);

  const markNotificationRead = (id: string) => {
    setReadNotificationIds((prev) => new Set(prev).add(id));
  };

  const updateNotificationPrefs = (patch: Partial<NotificationPreferences>) => {
    setState((prev) => ({
      ...prev,
      notificationPrefs: {
        ...prev.notificationPrefs,
        [currentMember.id]: {
          ...prev.notificationPrefs[currentMember.id],
          ...patch,
        },
      },
    }));
  };

  const exportBackupJSON = () => JSON.stringify(state, null, 2);

  // Restoring replaces everything, so it is only offered in the demo.
  const restoreBackupJSON = (json: string): boolean => {
    if (!isDemo) return false;
    try {
      const parsed = JSON.parse(json) as FamilyCommandState;
      if (!parsed.family || !Array.isArray(parsed.members)) return false;
      setState(parsed);
      return true;
    } catch {
      return false;
    }
  };

  const resetDemoData = () => {
    if (!isDemo) return;
    const fresh = createSampleFamilyState();
    setState(fresh);
    setDemoMemberId(fresh.members[0].id);
    localStorage.setItem(DEMO_MEMBER_KEY, fresh.members[0].id);
  };

  return (
    <AppContext.Provider
      value={{
        mode,
        isDemo,
        state,
        currentMember,
        userEmail,
        userId,
        familyId,
        isOnline,
        pendingSyncCount,
        syncError,
        pendingInvite,
        activeTab,
        setActiveTab,
        inspectingMemberId,
        setInspectingMemberId,
        startDemo,
        logout,
        switchMember,
        registerNewFamily,
        acceptInvitation,
        createInvitation,
        updateMemberRoleAndPerms,
        addTask,
        updateTask,
        setTaskStatus,
        toggleSubtask,
        deleteTask,
        addEvent,
        updateEvent,
        deleteEvent,
        getVisibleEvents,
        addGoal,
        updateGoalProgress,
        deleteGoal,
        addHabit,
        toggleHabitDate,
        deleteHabit,
        saveJournalEntry,
        deleteJournalEntry,
        getVisibleJournalEntries,
        notifications,
        markNotificationRead,
        updateNotificationPrefs,
        exportBackupJSON,
        restoreBackupJSON,
        resetDemoData,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

// eslint-disable-next-line react-refresh/only-export-components
export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
