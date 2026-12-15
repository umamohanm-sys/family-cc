import React, { useState } from 'react';
import { BellRing, Share, X } from 'lucide-react';
import { usePush } from '../lib/usePush';

const DISMISS_KEY = 'zenfamily_push_prompt_dismissed_v1';

const InstallSteps: React.FC = () => (
  <p className="text-xs text-slate-600 leading-relaxed">
    On iPhone and iPad, notifications work once the app is on your Home Screen. In Safari, tap{' '}
    <Share className="inline w-3.5 h-3.5 -mt-0.5" aria-label="Share" /> then <strong>Add to Home Screen</strong>. Open
    Functional Family from the Home Screen and turn notifications on there.
  </p>
);

/** Settings card: shows what this device can do and turns notifications on or off. */
export const PushSettingsCard: React.FC = () => {
  const { state, isCloud, busy, error, enable, disable } = usePush();

  let body: React.ReactNode;
  let action: React.ReactNode = null;
  if (!isCloud) {
    body = <p className="text-xs text-slate-600">Sign in with your family to get notifications.</p>;
  } else if (state === 'on') {
    body = <p className="text-xs text-slate-600">On for this device. You’ll be notified about new chat messages.</p>;
    action = (
      <button onClick={disable} disabled={busy} className="btn-tactile btn-ghost px-4 py-2 text-xs font-semibold disabled:opacity-60">
        Turn off
      </button>
    );
  } else if (state === 'off') {
    body = <p className="text-xs text-slate-600">Get a notification on this device when someone messages you.</p>;
    action = (
      <button onClick={enable} disabled={busy} className="btn-tactile accent-bg px-4 py-2 text-xs font-semibold disabled:opacity-60">
        {busy ? 'Turning on…' : 'Turn on'}
      </button>
    );
  } else if (state === 'denied') {
    body = (
      <p className="text-xs text-slate-600">
        Notifications are blocked for this app. Allow them in your phone or browser settings, then come back here.
      </p>
    );
  } else if (state === 'needs-install') {
    body = <InstallSteps />;
  } else if (state === 'unsupported') {
    body = <p className="text-xs text-slate-600">This browser can’t show notifications. Try Chrome, Edge, Firefox or Safari.</p>;
  }

  return (
    <section className="surface-card p-6">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1.5">
          <h2 className="text-lg font-bold">Notifications</h2>
          {body}
          {error && <p className="text-xs text-rose-700">{error}</p>}
        </div>
        {action}
      </div>
    </section>
  );
};

/** Slim prompt at the top of Chat until notifications are on or the prompt is dismissed. */
export const PushPrompt: React.FC = () => {
  const { state, isCloud, busy, error, enable } = usePush();
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(DISMISS_KEY) === '1');

  if (!isCloud || dismissed || (state !== 'off' && state !== 'needs-install')) return null;

  const dismiss = () => {
    localStorage.setItem(DISMISS_KEY, '1');
    setDismissed(true);
  };

  return (
    <div className="mx-2 mt-2 rounded-3xl bg-zen-peach p-3.5 text-sm">
      <div className="flex items-start gap-3">
        <BellRing className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
        <div className="flex-1 space-y-2">
          {state === 'off' ? (
            <>
              <p className="text-xs">Get a notification when someone messages you.</p>
              <button onClick={enable} disabled={busy} className="btn-tactile bg-zen-ink text-white rounded-full px-3.5 py-1.5 text-xs font-semibold disabled:opacity-60">
                {busy ? 'Turning on…' : 'Turn on notifications'}
              </button>
            </>
          ) : (
            <InstallSteps />
          )}
          {error && <p className="text-xs text-rose-700">{error}</p>}
        </div>
        <button onClick={dismiss} aria-label="Dismiss" className="p-1 -m-1 rounded-full hover:bg-white/60">
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
