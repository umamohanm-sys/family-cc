import React, { useState } from 'react';
import { Award, Check, ExternalLink, Flame, Plus, Trash2 } from 'lucide-react';
import { AUTO_MINUTES, LEARNING_APPS, learningApp, useLearningUsage, type LearningApp } from '../lib/learningApps';
import { useApp } from '../context/AppContext';
import type { GoalScope } from '../types';
import { addDaysISO, calculateStreak, todayISO } from '../utils/dateUtils';

export const GoalsHabitsView: React.FC = () => {
  const {
    state,
    currentMember,
    addGoal,
    updateGoalProgress,
    deleteGoal,
    addHabit,
    toggleHabitDate,
    deleteHabit,
    mode,
    familyId,
  } = useApp();

  const [goalScopeFilter, setGoalScopeFilter] = useState<'all' | GoalScope>('all');
  const [goalTitle, setGoalTitle] = useState('');
  const [goalScope, setGoalScope] = useState<GoalScope>('weekly');
  const [goalTarget, setGoalTarget] = useState(5);
  const [goalUnit, setGoalUnit] = useState('days');
  const [showGoalForm, setShowGoalForm] = useState(false);

  const [habitTitle, setHabitTitle] = useState('');
  const [showHabitForm, setShowHabitForm] = useState(false);

  const today = todayISO();
  const last7Days = Array.from({ length: 7 }, (_, i) => addDaysISO(today, i - 6));

  const visibleGoals = state.goals
    .filter((g) => g.ownerId === currentMember.id || g.ownerId === 'family')
    .filter((g) => (goalScopeFilter === 'all' ? true : g.scope === goalScopeFilter));

  const myHabits = state.habits.filter((h) => h.ownerId === currentMember.id);
  const isCloud = mode === 'cloud' && !!familyId;
  const learningUsage = useLearningUsage(today, isCloud);
  const linkedApps = new Set(myHabits.map((h) => h.linkedApp).filter(Boolean));
  const suggestions = LEARNING_APPS.filter((a) => !linkedApps.has(a.id));

  const addLearningHabit = (app: LearningApp) => {
    addHabit({
      ownerId: currentMember.id,
      title: app.habit,
      icon: app.icon,
      color: currentMember.avatarColor,
      targetFrequency: 'daily',
      targetCount: 1,
      linkedApp: app.id,
    });
    setShowHabitForm(false);
  };

  const handleAddGoal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!goalTitle.trim()) return;
    addGoal({
      ownerId: goalScope === 'family' ? 'family' : currentMember.id,
      scope: goalScope,
      title: goalTitle.trim(),
      description: '',
      targetValue: Math.max(1, goalTarget),
      currentValue: 0,
      unit: goalUnit || 'units',
      dueDate: addDaysISO(today, goalScope === 'daily' ? 1 : goalScope === 'weekly' ? 7 : 30),
      status: 'active',
    });
    setGoalTitle('');
    setShowGoalForm(false);
  };

  const handleAddHabit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!habitTitle.trim()) return;
    addHabit({
      ownerId: currentMember.id,
      title: habitTitle.trim(),
      icon: '✓',
      color: currentMember.avatarColor,
      targetFrequency: 'daily',
      targetCount: 1,
    });
    setHabitTitle('');
    setShowHabitForm(false);
  };

  return (
    <div className="space-y-8">
      {/* GOALS SECTION */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-3xl font-extrabold">Goals</h1>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <select
              value={goalScopeFilter}
              onChange={(e) => setGoalScopeFilter(e.target.value as typeof goalScopeFilter)}
              aria-label="Show goals"
              className="px-3 py-2 border border-slate-300 bg-white text-xs font-medium"
            >
              <option value="all">All goals</option>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
              <option value="family">Family</option>
            </select>
            <button
              onClick={() => setShowGoalForm((s) => !s)}
              className="btn-tactile px-3.5 py-2 rounded-full accent-bg text-xs font-semibold flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" /> New goal
            </button>
          </div>
        </div>

        {showGoalForm && (
          <form
            onSubmit={handleAddGoal}
            className="animate-surface-enter bg-white border border-slate-200 rounded-[28px] p-4 grid grid-cols-1 sm:grid-cols-5 gap-3 items-end"
          >
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold mb-1">Goal</label>
              <input
                required
                value={goalTitle}
                onChange={(e) => setGoalTitle(e.target.value)}
                placeholder="e.g., Read 4 books this month"
                className="w-full px-3 py-2 rounded-2xl border border-slate-200 bg-slate-50 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Scope</label>
              <select
                value={goalScope}
                onChange={(e) => setGoalScope(e.target.value as GoalScope)}
                className="w-full px-3 py-2 rounded-2xl border border-slate-200 bg-slate-50 text-xs"
              >
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                {currentMember.role === 'parent' && <option value="family">Family-Wide</option>}
              </select>
            </div>
            <div className="flex gap-2">
              <div className="flex-1">
                <label className="block text-xs font-semibold mb-1">Target</label>
                <input
                  type="number"
                  min={1}
                  value={goalTarget}
                  onChange={(e) => setGoalTarget(Number(e.target.value))}
                  className="w-full px-2.5 py-2 rounded-2xl border border-slate-200 bg-slate-50 text-xs"
                />
              </div>
              <div className="flex-1">
                <label className="block text-xs font-semibold mb-1">Unit</label>
                <input
                  value={goalUnit}
                  onChange={(e) => setGoalUnit(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-2xl border border-slate-200 bg-slate-50 text-xs"
                />
              </div>
            </div>
            <button
              type="submit"
              className="btn-tactile py-2 px-4 rounded-full accent-bg text-xs font-semibold"
            >
              Add Goal
            </button>
          </form>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {visibleGoals.map((g) => {
            const pct = Math.min(100, Math.round((g.currentValue / g.targetValue) * 100));
            const done = g.status === 'completed';
            return (
              <div
                key={g.id}
                className="surface-card rounded-2xl p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full bg-[#F4F2ED] text-stone-700">
                        {g.scope === 'family' ? 'Family' : g.scope}
                      </span>
                      {done && (
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 flex items-center gap-1">
                          <Award className="w-3 h-3" /> Achieved
                        </span>
                      )}
                    </div>
                    <h3 className="font-bold text-sm mt-2">{g.title}</h3>
                  </div>
                  <button
                    onClick={() => deleteGoal(g.id)}
                    className="text-slate-400 hover:text-rose-600"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs text-slate-500 tabular-nums">
                    <span>
                      {g.currentValue} / {g.targetValue} {g.unit}
                    </span>
                    <span className="font-semibold accent-text">{pct}%</span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-stone-100 overflow-hidden">
                    <div
                      className="h-full rounded-full accent-bg transition-all duration-300"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2">
                  <button
                    onClick={() => updateGoalProgress(g.id, g.currentValue - 1)}
                    className="btn-tactile px-2.5 py-1 rounded-full border border-slate-200 text-xs font-semibold tabular-nums"
                  >
                    -1
                  </button>
                  <button
                    onClick={() => updateGoalProgress(g.id, g.currentValue + 1)}
                    className="btn-tactile px-3 py-1 rounded-full bg-zen-mint text-teal-800 text-xs font-semibold tabular-nums"
                  >
                    +1 {g.unit}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* HABITS SECTION */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-2xl font-extrabold">Habits</h2>
            <p className="text-sm text-slate-500 mt-0.5">Tap a day to mark it done.</p>
          </div>
          <button
            onClick={() => setShowHabitForm((s) => !s)}
            className="btn-tactile btn-ghost px-4 py-2 text-sm font-semibold flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" /> New habit
          </button>
        </div>

        {showHabitForm && (
          <form
            onSubmit={handleAddHabit}
            className="animate-surface-enter bg-white border border-stone-300 rounded-xl p-4 flex flex-wrap gap-3 items-end"
          >
            <div className="flex-1 min-w-48">
              <label className="block text-xs font-semibold mb-1">Habit Name</label>
              <input
                required
                value={habitTitle}
                onChange={(e) => setHabitTitle(e.target.value)}
                placeholder="e.g., Read for 20 minutes"
                className="w-full px-3.5 py-2 rounded-2xl border border-slate-200 bg-slate-50 text-sm"
              />
            </div>
            <button
              type="submit"
              className="btn-tactile py-2 px-4 rounded-full accent-bg text-xs font-semibold"
            >
              Add Habit
            </button>
            {suggestions.length > 0 && (
              <div className="w-full pt-1">
                <p className="text-xs font-semibold mb-1.5">Or pick a Zen Studios learning app</p>
                <p className="text-xs text-slate-500 mb-2">
                  Checks itself off after {AUTO_MINUTES} minutes in the app that day, when you’re signed in with the same account.
                </p>
                <div className="flex flex-wrap gap-2">
                  {suggestions.map((app) => (
                    <button
                      key={app.id}
                      type="button"
                      onClick={() => addLearningHabit(app)}
                      className="btn-tactile btn-ghost px-3 py-1.5 text-xs font-semibold flex items-center gap-1.5"
                    >
                      <span aria-hidden>{app.icon}</span> {app.habit}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </form>
        )}

        <div className="surface-card rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200/80 text-[11px] uppercase text-slate-400">
                  <th className="p-4">Habit</th>
                  <th className="p-4 text-center">Streak</th>
                  {last7Days.map((d) => (
                    <th key={d} className="p-2 text-center tabular-nums">
                      <div>
                        {new Date(d + 'T12:00:00').toLocaleDateString('en-US', {
                          weekday: 'short',
                        })}
                      </div>
                      <div className="text-[10px] font-normal">{d.slice(-2)}</div>
                    </th>
                  ))}
                  <th className="p-4" />
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {myHabits.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="p-6 text-center text-sm text-slate-500">
                      No habits yet. Create one to start your streak.
                    </td>
                  </tr>
                ) : (
                  myHabits.map((h) => {
                    const loggedSet = new Set(
                      state.habitLogs.filter((l) => l.habitId === h.id).map((l) => l.loggedDate)
                    );
                    const streak = calculateStreak(loggedSet, today);
                    return (
                      <tr key={h.id} className="hover:bg-[#FAF9F6]">
                        <td className="p-4">
                          <span className="text-sm font-semibold">
                            {h.linkedApp && <span aria-hidden className="mr-1.5">{h.icon}</span>}
                            {h.title}
                          </span>
                          <LinkedAppNote appId={h.linkedApp} seconds={learningUsage[h.linkedApp!]} isCloud={isCloud} done={loggedSet.has(today)} />
                        </td>
                        <td className="p-4 text-center">
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 text-xs font-bold tabular-nums">
                            <Flame className="w-3 h-3" /> {streak}d
                          </span>
                        </td>
                        {last7Days.map((d) => {
                          const done = loggedSet.has(d);
                          return (
                            <td key={d} className="p-2 text-center">
                              <button
                                onClick={() => toggleHabitDate(h.id, d, currentMember.id)}
                                className={`btn-tactile w-8 h-8 rounded-full mx-auto flex items-center justify-center ${
                                  done
                                    ? 'bg-teal-500 text-white'
                                    : 'bg-[#F4F2ED] text-stone-300 hover:bg-stone-200'
                                }`}
                              >
                                <Check className="w-4 h-4" />
                              </button>
                            </td>
                          );
                        })}
                        <td className="p-4 text-right">
                          <button
                            onClick={() => deleteHabit(h.id)}
                            className="text-slate-400 hover:text-rose-600"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
};

/** Under a linked habit: today's minutes in its learning app and a link to open it. */
const LinkedAppNote: React.FC<{ appId?: string; seconds?: number; isCloud: boolean; done: boolean }> = ({
  appId,
  seconds,
  isCloud,
  done,
}) => {
  const app = learningApp(appId);
  if (!app) return null;
  const minutes = Math.min(AUTO_MINUTES, Math.floor((seconds ?? 0) / 60));
  let text = `Checks off after ${AUTO_MINUTES} min in ${app.name}`;
  if (isCloud && !done) text = `${minutes} of ${AUTO_MINUTES} min in ${app.name} today`;
  if (isCloud && done) text = `Done today · ${app.name}`;
  return (
    <span className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500 whitespace-nowrap">
      {text}
      <a
        href={app.url}
        target="_blank"
        rel="noopener"
        className="inline-flex items-center gap-0.5 font-semibold text-zen-coral-strong hover:underline"
      >
        Open <ExternalLink className="w-3 h-3" aria-hidden />
      </a>
    </span>
  );
};
