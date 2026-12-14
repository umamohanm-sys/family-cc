import React, { useState } from 'react';
import { ArrowRight, Home, KeyRound, LogOut } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { getZenAuthUrl } from '../lib/supabase';
import { Footer } from './Footer';

const Brand: React.FC = () => (
  <div className="flex items-center gap-2.5">
    <img src="/icons/favicon-64.png" alt="" className="w-9 h-9 rounded-xl" />
    <span className="font-display text-lg font-bold tracking-tight">Functional Family</span>
  </div>
);

/** Shown when nobody is signed in. Sign-in itself happens on Zen Auth. */
export const AuthScreen: React.FC = () => {
  const { startDemo, pendingInvite } = useApp();

  return (
    <div className="min-h-dvh flex flex-col">
      <header className="max-w-6xl w-full mx-auto px-5 sm:px-8 h-20 flex items-center">
        <Brand />
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-5 sm:px-8 py-8 grid lg:grid-cols-2 gap-10 items-center">
        <div className="space-y-6">
          <span className="inline-flex px-3 py-1 rounded-full bg-zen-mint text-xs font-semibold text-slate-700">
            # family
          </span>
          <h1 className="font-display text-5xl sm:text-6xl font-extrabold tracking-tight leading-[1.02]">
            Your family, <span className="accent-word">together.</span>
          </h1>
          <p className="text-lg text-slate-600 max-w-[46ch]">
            Shared tasks, one calendar, habits and a private journal — on every phone in the house.
          </p>

          {pendingInvite && (
            <p className="text-sm font-medium text-slate-700 bg-zen-peach rounded-2xl px-4 py-3 max-w-md">
              You’ve been invited to join a family. Sign in to accept.
            </p>
          )}

          <div className="flex flex-wrap gap-3">
            <a
              href={getZenAuthUrl()}
              className="btn-tactile accent-bg px-6 py-3 text-sm font-semibold inline-flex items-center gap-2"
            >
              Sign in <ArrowRight className="w-4 h-4" />
            </a>
            <button onClick={startDemo} className="btn-tactile btn-ghost px-6 py-3 text-sm font-semibold">
              Try the demo
            </button>
          </div>
          <p className="text-xs text-slate-500">
            One Zen Studios account works across all our apps.
          </p>
        </div>

        <div className="hidden lg:grid grid-cols-2 gap-4 rotate-[-2deg]">
          {[
            { bg: 'bg-zen-peach', title: 'Today', body: '3 tasks · soccer at 4:30' },
            { bg: 'bg-zen-mint', title: 'Habits', body: 'Read 20 minutes · 5 day streak' },
            { bg: 'bg-zen-lilac', title: 'Calendar', body: 'Taco night, Friday 6:45' },
            { bg: 'bg-zen-sand', title: 'Journal', body: 'Private unless you share it' },
          ].map((c) => (
            <div key={c.title} className={`${c.bg} rounded-[28px] p-6 min-h-36`}>
              <div className="font-display text-xl font-bold">{c.title}</div>
              <p className="text-sm text-slate-600 mt-2">{c.body}</p>
            </div>
          ))}
        </div>
      </main>

      <Footer />
    </div>
  );
};

/** Signed in, but not in a family yet: start one or join with an invite code. */
export const OnboardingScreen: React.FC = () => {
  const { registerNewFamily, acceptInvitation, pendingInvite, userEmail, logout, syncError } = useApp();
  const defaultName = (userEmail || '').split('@')[0];
  const [familyName, setFamilyName] = useState('');
  const [yourName, setYourName] = useState(defaultName);
  const [code, setCode] = useState(pendingInvite || '');
  const [joinName, setJoinName] = useState(defaultName);
  const [busy, setBusy] = useState<'create' | 'join' | null>(null);
  const [error, setError] = useState<string | null>(syncError);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!familyName.trim() || !yourName.trim()) return;
    setBusy('create');
    setError(await registerNewFamily(familyName.trim(), yourName.trim()));
    setBusy(null);
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim() || !joinName.trim()) return;
    setBusy('join');
    setError(await acceptInvitation(code.trim().toUpperCase(), joinName.trim()));
    setBusy(null);
  };

  const field = 'w-full px-4 py-3 border border-slate-300 bg-white text-sm';

  return (
    <div className="min-h-dvh flex flex-col">
      <header className="max-w-6xl w-full mx-auto px-5 sm:px-8 h-20 flex items-center justify-between">
        <Brand />
        <button onClick={logout} className="btn-tactile btn-ghost px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5">
          <LogOut className="w-3.5 h-3.5" /> Sign out
        </button>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-5 sm:px-8 py-8 space-y-8">
        <div>
          <h1 className="font-display text-4xl font-extrabold tracking-tight">
            Set up your <span className="accent-word">family</span>
          </h1>
          {userEmail && <p className="text-sm text-slate-500 mt-2">Signed in as {userEmail}</p>}
        </div>

        {error && (
          <p role="alert" className="text-sm font-medium text-rose-700 bg-rose-50 rounded-2xl px-4 py-3">
            {error}
          </p>
        )}

        <div className="grid md:grid-cols-2 gap-5">
          <form onSubmit={handleJoin} className={`rounded-[28px] p-6 space-y-4 ${pendingInvite ? 'bg-zen-peach' : 'bg-zen-sand'}`}>
            <div className="flex items-center gap-2">
              <KeyRound className="w-5 h-5 text-zen-coral" />
              <h2 className="text-xl font-bold">Join with a code</h2>
            </div>
            <p className="text-sm text-slate-600">Ask a parent in your family for an invite code.</p>
            <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Invite code" aria-label="Invite code" className={`${field} uppercase tracking-widest`} />
            <input value={joinName} onChange={(e) => setJoinName(e.target.value)} placeholder="Your name" aria-label="Your name" className={field} />
            <button disabled={busy !== null} className="btn-tactile accent-bg w-full py-3 text-sm font-semibold disabled:opacity-60">
              {busy === 'join' ? 'Joining…' : 'Join family'}
            </button>
          </form>

          <form onSubmit={handleCreate} className="rounded-[28px] p-6 space-y-4 bg-zen-mint">
            <div className="flex items-center gap-2">
              <Home className="w-5 h-5 text-zen-coral" />
              <h2 className="text-xl font-bold">Start a new family</h2>
            </div>
            <p className="text-sm text-slate-600">You’ll be a parent and can invite everyone else.</p>
            <input value={familyName} onChange={(e) => setFamilyName(e.target.value)} placeholder="Family name, e.g. The Lees" aria-label="Family name" className={field} />
            <input value={yourName} onChange={(e) => setYourName(e.target.value)} placeholder="Your name" aria-label="Your name" className={field} />
            <button disabled={busy !== null} className="btn-tactile accent-bg w-full py-3 text-sm font-semibold disabled:opacity-60">
              {busy === 'create' ? 'Creating…' : 'Create family'}
            </button>
          </form>
        </div>
      </main>

      <Footer />
    </div>
  );
};
