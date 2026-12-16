import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, Sparkles } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { supabase } from '../lib/supabase';

export const MCP_URL = 'https://functionalfamily.zenstudios.io/mcp';

interface Grant {
  client: { id: string; name: string; uri?: string };
  granted_at: string;
}

/** Settings card: connect an AI assistant (MCP) and see or disconnect the ones you've allowed. */
export const AssistantsCard: React.FC = () => {
  const { mode, familyId } = useApp();
  const isCloud = mode === 'cloud' && !!familyId;
  const [copied, setCopied] = useState(false);
  const [grants, setGrants] = useState<Grant[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error: err } = await supabase.auth.oauth.listGrants();
    // Before the OAuth server is switched on this simply fails: show nothing connected.
    setGrants(err ? [] : ((data as Grant[] | null) ?? []));
  }, []);

  useEffect(() => {
    if (isCloud) void load();
  }, [isCloud, load]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(MCP_URL);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const disconnect = async (clientId: string) => {
    setBusyId(clientId);
    setError(null);
    const { error: err } = await supabase.auth.oauth.revokeGrant({ clientId });
    setBusyId(null);
    if (err) setError('Couldn’t disconnect it. Check your connection and try again.');
    else setGrants((g) => (g ? g.filter((x) => x.client.id !== clientId) : g));
  };

  return (
    <section className="surface-card p-6 space-y-4">
      <div className="space-y-1.5">
        <h2 className="text-lg font-bold flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-zen-coral" aria-hidden /> AI assistants
        </h2>
        <p className="text-xs text-slate-600">
          Connect Claude, ChatGPT or another AI assistant so it can check the family plan, add tasks and events, and send
          messages for you. It only sees what you can see here.
        </p>
      </div>

      <div className="flex items-center gap-2">
        <code className="flex-1 min-w-0 truncate rounded-xl bg-zen-sand px-3 py-2 text-xs">{MCP_URL}</code>
        <button onClick={copy} className="btn-tactile btn-ghost px-3 py-2 text-xs font-semibold flex items-center gap-1.5">
          {copied ? <Check className="w-3.5 h-3.5" aria-hidden /> : <Copy className="w-3.5 h-3.5" aria-hidden />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>

      <details className="text-xs text-slate-600">
        <summary className="cursor-pointer font-semibold text-slate-800">How to connect</summary>
        <ol className="list-decimal pl-5 mt-2 space-y-1.5 leading-relaxed">
          <li>
            <strong>Claude:</strong> Settings → Connectors → Add custom connector. Paste the link above.
          </li>
          <li>
            <strong>ChatGPT and others:</strong> add a custom connector or remote MCP server and paste the link above.
          </li>
          <li>Sign in with your Zen Studios account when asked, then tap Allow.</li>
        </ol>
      </details>

      {isCloud && grants && grants.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Connected</h3>
          <ul className="divide-y divide-slate-100">
            {grants.map((g) => (
              <li key={g.client.id} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">{g.client.name || 'AI assistant'}</p>
                  <p className="text-xs text-slate-500">
                    Since {new Date(g.granted_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
                  </p>
                </div>
                <button
                  onClick={() => disconnect(g.client.id)}
                  disabled={busyId === g.client.id}
                  className="btn-tactile btn-ghost px-3 py-1.5 text-xs font-semibold disabled:opacity-60"
                >
                  {busyId === g.client.id ? 'Disconnecting…' : 'Disconnect'}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {!isCloud && <p className="text-xs text-slate-500">Sign in with your family to connect an assistant.</p>}
      {error && <p className="text-xs text-rose-700">{error}</p>}
    </section>
  );
};
