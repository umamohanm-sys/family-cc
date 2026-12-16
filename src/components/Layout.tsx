import React, { useEffect, useState } from 'react';
import {
  Bell,
  BookOpen,
  Calendar,
  CheckSquare,
  CloudOff,
  Download,
  Eye,
  Home,
  LogOut,
  MessageCircle,
  Settings,
  Target,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useChat } from '../context/ChatContext';
import { useLearningUsage } from '../lib/learningApps';
import { todayISO } from '../utils/dateUtils';
import type { NavTab } from '../types';
import { Footer } from './Footer';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const NAV: { id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'home', label: 'Today', icon: Home },
  { id: 'tasks', label: 'Tasks', icon: CheckSquare },
  { id: 'calendar', label: 'Calendar', icon: Calendar },
  { id: 'chat', label: 'Chat', icon: MessageCircle },
  { id: 'goals', label: 'Goals', icon: Target },
  { id: 'journal', label: 'Journal', icon: BookOpen },
  { id: 'family', label: 'Family', icon: Users },
];

export const Layout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    state,
    currentMember,
    isDemo,
    userEmail,
    activeTab,
    setActiveTab,
    inspectingMemberId,
    setInspectingMemberId,
    switchMember,
    logout,
    isOnline,
    pendingSyncCount,
    syncError,
    notifications,
    markNotificationRead,
    mode,
    familyId,
  } = useApp();
  const { totalUnread: chatUnread } = useChat();
  // When the app opens, tick habits whose learning app already reached 5 minutes today.
  useLearningUsage(todayISO(), mode === 'cloud' && !!familyId);

  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  // Close popovers on Escape.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setNotifOpen(false);
        setProfileOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const unreadCount = notifications.filter((n) => !n.read).length;
  const inspectedMember = inspectingMemberId
    ? state.members.find((m) => m.id === inspectingMemberId)
    : null;

  const go = (tab: NavTab) => {
    setActiveTab(tab);
    if (tab !== 'home') setInspectingMemberId(null);
    window.scrollTo({ top: 0 });
  };

  const iconBtn = 'btn-tactile relative p-2.5 rounded-full text-slate-600 hover:bg-slate-100';

  return (
    <div className="min-h-dvh flex flex-col">
      <header className="sticky top-0 z-30 surface-sidebar border-b">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <button onClick={() => go('home')} className="flex items-center gap-2.5 min-w-0 text-left">
            <img src="/icons/favicon-64.png" alt="" className="w-8 h-8 rounded-xl shrink-0" />
            <span className="font-display text-base font-bold tracking-tight truncate">
              {state.family.name || 'Functional Family'}
            </span>
          </button>

          <nav aria-label="Main" className="hidden lg:flex items-center gap-1">
            {NAV.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => go(item.id)}
                  aria-current={active ? 'page' : undefined}
                  aria-label={item.id === 'chat' && chatUnread ? `Chat (${chatUnread} unread)` : undefined}
                  className={`btn-tactile relative px-4 py-2 rounded-full text-sm font-semibold ${
                    active ? 'bg-zen-ink text-white' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {item.label}
                  {item.id === 'chat' && chatUnread > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full bg-zen-coral text-white text-[10px] font-bold flex items-center justify-center">
                      {chatUnread > 9 ? '9+' : chatUnread}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-1">
            {(!isOnline || pendingSyncCount > 0 || syncError) && (
              <span
                title={syncError || (isOnline ? 'Saving…' : 'Offline — changes will sync when you reconnect')}
                className={`hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                  syncError ? 'bg-rose-50 text-rose-700' : 'bg-amber-50 text-amber-700'
                }`}
              >
                <CloudOff className="w-3.5 h-3.5" />
                {syncError ? 'Not saved' : isOnline ? 'Saving' : 'Offline'}
              </span>
            )}

            {installPrompt && (
              <button
                onClick={async () => {
                  await installPrompt.prompt();
                  setInstallPrompt(null);
                }}
                aria-label="Install app"
                className={iconBtn}
              >
                <Download className="w-4 h-4" />
              </button>
            )}

            <div className="relative">
              <button
                onClick={() => {
                  setNotifOpen((o) => !o);
                  setProfileOpen(false);
                }}
                aria-label={`Notifications${unreadCount ? ` (${unreadCount} unread)` : ''}`}
                aria-expanded={notifOpen}
                className={iconBtn}
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-zen-coral" />
                )}
              </button>

              {notifOpen && (
                <div className="animate-surface-enter origin-top-right fixed sm:absolute right-4 sm:right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] surface-card p-3 z-50 shadow-xl">
                  <div className="flex items-center justify-between px-1.5 pb-2">
                    <span className="text-sm font-bold">Notifications</span>
                    <button onClick={() => setNotifOpen(false)} aria-label="Close">
                      <X className="w-4 h-4 text-slate-400" />
                    </button>
                  </div>
                  <div className="max-h-72 overflow-y-auto space-y-1">
                    {notifications.length === 0 ? (
                      <p className="text-xs text-slate-500 py-6 text-center">All caught up</p>
                    ) : (
                      notifications.map((n) => (
                        <button
                          key={n.id}
                          onClick={() => markNotificationRead(n.id)}
                          className={`btn-tactile w-full text-left px-3 py-2.5 rounded-2xl text-xs ${
                            n.read ? 'text-slate-500' : 'bg-zen-sand'
                          }`}
                        >
                          <div className="font-semibold text-slate-900">{n.title}</div>
                          <div className="mt-0.5">{n.body}</div>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="relative">
              <button
                onClick={() => {
                  setProfileOpen((o) => !o);
                  setNotifOpen(false);
                }}
                aria-label="Profile menu"
                aria-expanded={profileOpen}
                className="btn-tactile flex items-center gap-2 pl-1 pr-1 sm:pr-3 py-1 rounded-full hover:bg-slate-100 text-sm font-semibold"
              >
                <span
                  className="w-8 h-8 rounded-full flex items-center justify-center text-base"
                  style={{ backgroundColor: `${currentMember.avatarColor}26` }}
                >
                  {currentMember.avatarEmoji}
                </span>
                <span className="hidden sm:inline">{currentMember.displayName}</span>
              </button>

              {profileOpen && (
                <div className="animate-surface-enter origin-top-right fixed sm:absolute right-4 sm:right-0 mt-2 w-64 surface-card p-3 z-50 space-y-2 shadow-xl">
                  {isDemo ? (
                    <>
                      <div className="text-xs font-semibold text-slate-500 px-2">Demo — view as</div>
                      <div className="space-y-0.5">
                        {state.members.map((m) => (
                          <button
                            key={m.id}
                            onClick={() => {
                              switchMember(m.id);
                              setProfileOpen(false);
                            }}
                            className={`btn-tactile w-full flex items-center gap-2 px-2.5 py-2 rounded-full text-sm font-semibold ${
                              m.id === currentMember.id ? 'bg-zen-peach' : 'hover:bg-slate-100'
                            }`}
                          >
                            <span>{m.avatarEmoji}</span>
                            <span>{m.displayName}</span>
                          </button>
                        ))}
                      </div>
                    </>
                  ) : (
                    <div className="px-2 pb-1">
                      <div className="text-sm font-bold">{currentMember.displayName}</div>
                      {userEmail && <div className="text-xs text-slate-500 truncate">{userEmail}</div>}
                    </div>
                  )}
                  <div className="pt-2 border-t border-slate-200 space-y-0.5">
                    <button
                      onClick={() => {
                        go('settings');
                        setProfileOpen(false);
                      }}
                      className="btn-tactile w-full flex items-center gap-2 px-2.5 py-2 rounded-full text-sm font-medium hover:bg-slate-100"
                    >
                      <Settings className="w-4 h-4" /> Settings
                    </button>
                    <button
                      onClick={logout}
                      className="btn-tactile w-full flex items-center gap-2 px-2.5 py-2 rounded-full text-sm font-medium text-rose-700 hover:bg-rose-50"
                    >
                      <LogOut className="w-4 h-4" /> {isDemo ? 'Exit demo' : 'Sign out'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {isDemo && (
        <div className="bg-zen-sand text-xs text-slate-700 px-4 py-2 text-center">
          You’re exploring a demo family. Nothing here is saved to the cloud.
        </div>
      )}

      {inspectedMember && (
        <div className="bg-zen-peach px-4 sm:px-6 py-2 text-sm">
          <div className="max-w-6xl mx-auto flex items-center justify-between gap-3">
            <span className="flex items-center gap-2">
              <Eye className="w-4 h-4 shrink-0" />
              Viewing <strong>{inspectedMember.displayName}</strong>’s day
            </span>
            <button
              onClick={() => setInspectingMemberId(null)}
              className="btn-tactile btn-ghost px-3 py-1 text-xs font-semibold"
            >
              Done
            </button>
          </div>
        </div>
      )}

      <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8 max-w-6xl w-full mx-auto">{children}</main>

      <Footer className="pb-28 lg:pb-5" />

      <nav
        aria-label="Main"
        className="lg:hidden fixed bottom-3 inset-x-3 h-16 rounded-full surface-sidebar border shadow-lg flex justify-around items-center gap-0.5 px-1.5 z-30"
      >
        {NAV.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => go(item.id)}
              aria-current={active ? 'page' : undefined}
              aria-label={item.id === 'chat' && chatUnread ? `Chat (${chatUnread} unread)` : undefined}
              className={`btn-tactile relative flex-1 max-w-14 flex flex-col items-center justify-center gap-0.5 h-12 rounded-full text-[10px] font-semibold ${
                active ? 'bg-zen-ink text-white' : 'text-slate-500'
              }`}
            >
              <Icon className="w-4 h-4" />
              {item.id === 'chat' && chatUnread > 0 && (
                <span className="absolute top-1 right-1.5 min-w-4 h-4 px-1 rounded-full bg-zen-coral text-white text-[10px] font-bold flex items-center justify-center">
                  {chatUnread > 9 ? '9+' : chatUnread}
                </span>
              )}
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
