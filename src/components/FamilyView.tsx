import React, { useState } from 'react';
import { Check, Copy, UserPlus, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { AgeGroup, Invitation, MemberRole } from '../types';
import { addDaysISO, calculateStreak, formatRelativeTime, todayISO } from '../utils/dateUtils';

export const FamilyView: React.FC = () => {
  const { state, currentMember, setActiveTab, setInspectingMemberId, createInvitation } = useApp();

  const [inviteOpen, setInviteOpen] = useState(false);
  const [invName, setInvName] = useState('');
  const [invRole, setInvRole] = useState<MemberRole>('member');
  const [invAge, setInvAge] = useState<AgeGroup>('child');
  const [created, setCreated] = useState<Invitation | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const today = todayISO();
  const weekAgo = addDaysISO(today, -6);
  const isParent = currentMember.role === 'parent';
  const canInvite = isParent || currentMember.permissions.canInvite;

  // This week at a glance (formerly the Reports tab)
  const weekTasks = state.tasks.filter((t) => t.dueDate >= weekAgo && t.dueDate <= today);
  const weekDone = weekTasks.filter((t) => t.status === 'completed').length;
  const bestStreak = state.habits.reduce((max, h) => {
    const dates = new Set(state.habitLogs.filter((l) => l.habitId === h.id).map((l) => l.loggedDate));
    return Math.max(max, calculateStreak(dates, today));
  }, 0);
  const goalsReached = state.goals.filter((g) => g.status === 'completed').length;
  const goalsActive = state.goals.filter((g) => g.status === 'active').length;

  const pendingInvites = state.invitations.filter((i) => i.status === 'pending');

  const inviteLink = (token: string) => `${window.location.origin}/?invite=${token}`;

  const copy = async (token: string) => {
    try {
      await navigator.clipboard.writeText(inviteLink(token));
      setCopied(token);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      // Clipboard blocked: the code is shown on screen to copy by hand.
    }
  };

  const handleInvite = (e: React.FormEvent) => {
    e.preventDefault();
    if (!invName.trim()) return;
    setCreated(createInvitation(invName.trim(), invRole, invAge));
    setInvName('');
  };

  const closeInvite = () => {
    setInviteOpen(false);
    setCreated(null);
  };

  const field = 'w-full px-4 py-2.5 border border-slate-300 bg-white text-sm';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-extrabold">{state.family.name}</h1>
          <p className="text-sm text-slate-500 mt-1">
            {state.members.length} {state.members.length === 1 ? 'member' : 'members'}
          </p>
        </div>
        {canInvite && (
          <button
            onClick={() => setInviteOpen(true)}
            className="btn-tactile accent-bg px-4 py-2 text-sm font-semibold inline-flex items-center gap-1.5"
          >
            <UserPlus className="w-4 h-4" /> Invite
          </button>
        )}
      </div>

      <section aria-label="This week" className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-[28px] bg-zen-mint p-5">
          <div className="text-sm font-semibold text-slate-600">Tasks done this week</div>
          <div className="font-display text-4xl font-extrabold mt-1 tabular-nums">
            {weekDone}
            <span className="text-xl text-slate-500">/{weekTasks.length}</span>
          </div>
        </div>
        <div className="rounded-[28px] bg-zen-peach p-5">
          <div className="text-sm font-semibold text-slate-600">Best habit streak</div>
          <div className="font-display text-4xl font-extrabold mt-1 tabular-nums">
            {bestStreak}
            <span className="text-xl text-slate-500"> {bestStreak === 1 ? 'day' : 'days'}</span>
          </div>
        </div>
        <div className="rounded-[28px] bg-zen-lilac p-5">
          <div className="text-sm font-semibold text-slate-600">Goals reached</div>
          <div className="font-display text-4xl font-extrabold mt-1 tabular-nums">
            {goalsReached}
            <span className="text-xl text-slate-500"> · {goalsActive} active</span>
          </div>
        </div>
      </section>

      <section aria-label="Members" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {state.members.map((m) => {
          const mTasks = state.tasks.filter((t) => t.assignedTo.includes(m.id));
          const mDone = mTasks.filter((t) => t.status === 'completed').length;
          const mOverdue = mTasks.filter((t) => t.dueDate < today && t.status !== 'completed').length;
          const pct = mTasks.length ? Math.round((mDone / mTasks.length) * 100) : 0;
          const clickable = isParent && m.id !== currentMember.id;
          const body = (
            <>
              <div className="flex items-center gap-3">
                <span
                  className="w-11 h-11 rounded-full flex items-center justify-center text-xl shrink-0"
                  style={{ backgroundColor: `${m.avatarColor}26` }}
                >
                  {m.avatarEmoji}
                </span>
                <div className="min-w-0">
                  <div className="font-bold truncate">
                    {m.displayName}
                    {m.id === currentMember.id && <span className="text-slate-400 font-medium"> (you)</span>}
                  </div>
                  <div className="text-xs text-slate-500 capitalize">
                    {m.role === 'parent' ? 'Parent' : m.ageGroup}
                  </div>
                </div>
              </div>
              <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: m.avatarColor }} />
              </div>
              <div className="flex justify-between text-xs text-slate-500 tabular-nums">
                <span>
                  {mDone}/{mTasks.length} tasks
                </span>
                {mOverdue > 0 && <span className="text-rose-700 font-semibold">{mOverdue} overdue</span>}
              </div>
            </>
          );
          return clickable ? (
            <button
              key={m.id}
              onClick={() => {
                setInspectingMemberId(m.id);
                setActiveTab('home');
              }}
              aria-label={`View ${m.displayName}’s day`}
              className="btn-tactile surface-card p-5 text-left space-y-3 hover:border-slate-300"
            >
              {body}
            </button>
          ) : (
            <div key={m.id} className="surface-card p-5 space-y-3">
              {body}
            </div>
          );
        })}
      </section>

      <section className="surface-card p-5 sm:p-6 space-y-4">
        <h2 className="text-lg font-bold">Recent</h2>

        {pendingInvites.length > 0 && (
          <ul className="space-y-2">
            {pendingInvites.map((inv) => (
              <li key={inv.id} className="flex flex-wrap items-center justify-between gap-2 p-4 rounded-3xl bg-zen-sand text-sm">
                <span>
                  <strong>{inv.displayName}</strong> is invited · code{' '}
                  <span className="font-mono font-bold tracking-widest">{inv.token}</span>
                </span>
                <button
                  onClick={() => copy(inv.token)}
                  className="btn-tactile btn-ghost px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  {copied === inv.token ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied === inv.token ? 'Copied' : 'Copy link'}
                </button>
              </li>
            ))}
          </ul>
        )}

        {state.activityFeed.length === 0 ? (
          <p className="text-sm text-slate-500">Nothing yet.</p>
        ) : (
          <ul className="space-y-3">
            {state.activityFeed.slice(0, 8).map((act) => {
              const actor = state.members.find((m) => m.id === act.actorId);
              return (
                <li key={act.id} className="flex items-start gap-3 text-sm">
                  <span
                    className="w-8 h-8 rounded-full flex items-center justify-center shrink-0"
                    style={{ backgroundColor: `${actor?.avatarColor || '#D9572B'}26` }}
                  >
                    {actor?.avatarEmoji || '🙂'}
                  </span>
                  <div className="min-w-0">
                    <p className="text-slate-800">{act.summary}</p>
                    <span className="text-xs text-slate-400">{formatRelativeTime(act.createdAt)}</span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {inviteOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={closeInvite}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="invite-title"
            className="animate-surface-enter surface-card w-full max-w-md p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h2 id="invite-title" className="text-xl font-bold">
                Invite to {state.family.name}
              </h2>
              <button onClick={closeInvite} aria-label="Close">
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>

            {created ? (
              <div className="space-y-4">
                <p className="text-sm text-slate-600">
                  Send {created.displayName} this link, or have them sign in and enter the code.
                </p>
                <div className="rounded-3xl bg-zen-sand p-5 text-center">
                  <div className="text-xs font-semibold text-slate-500">Invite code</div>
                  <div className="font-mono text-3xl font-bold tracking-[0.3em] mt-1">{created.token}</div>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => copy(created.token)}
                    className="btn-tactile accent-bg flex-1 py-2.5 text-sm font-semibold inline-flex items-center justify-center gap-1.5"
                  >
                    {copied === created.token ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    {copied === created.token ? 'Link copied' : 'Copy link'}
                  </button>
                  <button onClick={closeInvite} className="btn-tactile btn-ghost px-5 py-2.5 text-sm font-semibold">
                    Done
                  </button>
                </div>
                <p className="text-xs text-slate-500">The code works for 14 days.</p>
              </div>
            ) : (
              <form onSubmit={handleInvite} className="space-y-3">
                <input
                  required
                  value={invName}
                  onChange={(e) => setInvName(e.target.value)}
                  placeholder="Name, e.g. Grandma"
                  aria-label="Name"
                  className={field}
                />
                <div className="grid grid-cols-2 gap-3">
                  <select aria-label="Role" value={invRole} onChange={(e) => setInvRole(e.target.value as MemberRole)} className={field}>
                    <option value="member">Member</option>
                    <option value="parent">Parent</option>
                  </select>
                  <select aria-label="Age" value={invAge} onChange={(e) => setInvAge(e.target.value as AgeGroup)} className={field}>
                    <option value="child">Child</option>
                    <option value="teen">Teen</option>
                    <option value="adult">Adult</option>
                  </select>
                </div>
                <button type="submit" className="btn-tactile accent-bg w-full py-2.5 text-sm font-semibold">
                  Create invite
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
