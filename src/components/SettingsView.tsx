import React, { useRef, useState } from 'react';
import { Download, RefreshCw, Upload } from 'lucide-react';
import { DEFAULT_PREFS, useApp } from '../context/AppContext';
import type { MemberRole, NotificationPreferences } from '../types';

const Toggle: React.FC<{ label: string; checked: boolean; onChange: (v: boolean) => void }> = ({
  label,
  checked,
  onChange,
}) => (
  <label className="py-3 flex items-center justify-between gap-4 cursor-pointer text-sm">
    <span>{label}</span>
    <input
      type="checkbox"
      role="switch"
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      className="w-5 h-5 shrink-0"
    />
  </label>
);

export const SettingsView: React.FC = () => {
  const {
    state,
    currentMember,
    isDemo,
    updateNotificationPrefs,
    updateMemberRoleAndPerms,
    exportBackupJSON,
    restoreBackupJSON,
    resetDemoData,
  } = useApp();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const prefs: NotificationPreferences = state.notificationPrefs[currentMember.id] || DEFAULT_PREFS;
  const isParent = currentMember.role === 'parent';

  const handleEnablePush = async () => {
    if (!('Notification' in window)) {
      setStatusMsg('This browser doesn’t support notifications.');
      return;
    }
    const res = await Notification.requestPermission();
    if (res === 'granted') {
      updateNotificationPrefs({ pushEnabled: true });
      setStatusMsg('Notifications are on for this device.');
    } else {
      setStatusMsg('Notifications were blocked. You can allow them in your browser settings.');
    }
  };

  const handleDownload = () => {
    const blob = new Blob([exportBackupJSON()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `functional-family-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRestore = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setStatusMsg(restoreBackupJSON(String(reader.result || '')) ? 'Backup restored.' : 'That file isn’t a Functional Family backup.');
    };
    reader.readAsText(file);
  };

  const reminders: { key: keyof NotificationPreferences; label: string }[] = [
    { key: 'taskReminders', label: 'Tasks due soon' },
    { key: 'overdueAlerts', label: 'Overdue tasks' },
    { key: 'eventReminders', label: 'Calendar events' },
    { key: 'journalReminders', label: 'Evening journal reminder' },
    { key: 'weeklySummary', label: 'Weekly summary' },
    ...(isParent ? [{ key: 'parentCompletionAlerts' as const, label: 'When someone finishes a task' }] : []),
  ];

  return (
    <div className="space-y-5 max-w-2xl mx-auto">
      <h1 className="text-3xl font-extrabold">Settings</h1>

      {statusMsg && (
        <p role="status" className="px-4 py-3 rounded-2xl bg-zen-mint text-sm font-medium">
          {statusMsg}
        </p>
      )}

      <section className="surface-card p-6">
        <div className="flex items-center justify-between gap-3 pb-2">
          <h2 className="text-lg font-bold">Reminders</h2>
          <button onClick={handleEnablePush} className="btn-tactile btn-ghost px-4 py-2 text-xs font-semibold">
            {prefs.pushEnabled ? 'Notifications on' : 'Turn on notifications'}
          </button>
        </div>
        <div className="divide-y divide-slate-100">
          {reminders.map((item) => (
            <Toggle
              key={item.key}
              label={item.label}
              checked={Boolean(prefs[item.key])}
              onChange={(v) => updateNotificationPrefs({ [item.key]: v })}
            />
          ))}
        </div>
      </section>

      {isParent && state.members.length > 1 && (
        <section className="surface-card p-6">
          <h2 className="text-lg font-bold pb-2">Family members</h2>
          <ul className="divide-y divide-slate-100">
            {state.members
              .filter((m) => m.id !== currentMember.id)
              .map((m) => (
                <li key={m.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
                  <span className="flex items-center gap-2 font-semibold">
                    <span>{m.avatarEmoji}</span>
                    {m.displayName}
                  </span>
                  <span className="flex items-center gap-4">
                    <label className="flex items-center gap-2 text-xs text-slate-600">
                      <input
                        type="checkbox"
                        checked={m.permissions.canAssignTasks}
                        onChange={(e) =>
                          updateMemberRoleAndPerms(m.id, m.role, { ...m.permissions, canAssignTasks: e.target.checked })
                        }
                        className="w-4 h-4"
                      />
                      Can assign tasks
                    </label>
                    <select
                      aria-label={`${m.displayName}’s role`}
                      value={m.role}
                      onChange={(e) => {
                        const role = e.target.value as MemberRole;
                        updateMemberRoleAndPerms(m.id, role, {
                          canAssignTasks: role === 'parent' || m.permissions.canAssignTasks,
                          canCreateFamilyEvents: true,
                          canInvite: role === 'parent',
                        });
                      }}
                      className="px-3 py-1.5 border border-slate-300 bg-white text-xs"
                    >
                      <option value="member">Member</option>
                      <option value="parent">Parent</option>
                    </select>
                  </span>
                </li>
              ))}
          </ul>
        </section>
      )}

      <section className="surface-card p-6 space-y-3">
        <h2 className="text-lg font-bold">Your data</h2>
        <p className="text-sm text-slate-500">
          {isDemo
            ? 'The demo family lives only in this browser.'
            : 'Your family’s data is saved to your Zen Studios account and syncs to every member’s devices.'}
        </p>
        <div className="flex flex-wrap gap-2">
          <button onClick={handleDownload} className="btn-tactile btn-ghost px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5">
            <Download className="w-4 h-4" /> Download a copy
          </button>
          {isDemo && (
            <>
              <button
                onClick={() => fileInputRef.current?.click()}
                className="btn-tactile btn-ghost px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Upload className="w-4 h-4" /> Restore
              </button>
              <input ref={fileInputRef} type="file" accept="application/json" onChange={handleRestore} className="hidden" />
              <button
                onClick={() => {
                  resetDemoData();
                  setStatusMsg('Demo family reset.');
                }}
                className="btn-tactile px-4 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 text-rose-700 hover:bg-rose-50"
              >
                <RefreshCw className="w-4 h-4" /> Reset demo
              </button>
            </>
          )}
        </div>
      </section>
    </div>
  );
};
