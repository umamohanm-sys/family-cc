import React, { useState } from 'react';
import { ArrowRight, Check, MapPin, Plus, Repeat } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { AUTO_MINUTES, learningApp } from '../lib/learningApps';
import { calculateStreak, formatFriendlyDate, formatTime12h, todayISO } from '../utils/dateUtils';

const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
};

const SectionHead: React.FC<{ title: string; link: string; onClick: () => void }> = ({ title, link, onClick }) => (
  <div className="flex items-center justify-between">
    <h2 className="text-lg font-bold">{title}</h2>
    <button
      onClick={onClick}
      className="btn-tactile text-xs font-semibold accent-text hover:underline underline-offset-4 inline-flex items-center gap-1"
    >
      {link} <ArrowRight className="w-3.5 h-3.5" />
    </button>
  </div>
);

export const HomeDashboard: React.FC = () => {
  const {
    state,
    currentMember,
    inspectingMemberId,
    setActiveTab,
    addTask,
    setTaskStatus,
    toggleHabitDate,
    getVisibleEvents,
  } = useApp();

  const target =
    (inspectingMemberId && state.members.find((m) => m.id === inspectingMemberId)) || currentMember;
  const isOwn = target.id === currentMember.id;
  const today = todayISO();

  const myTasks = state.tasks.filter((t) => t.assignedTo.includes(target.id));
  const todayTasks = myTasks.filter((t) => t.dueDate === today);
  const overdueTasks = myTasks.filter((t) => t.dueDate < today && t.status !== 'completed');
  const remaining = todayTasks.filter((t) => t.status !== 'completed').length;

  const myHabits = state.habits.filter((h) => h.ownerId === target.id);

  const upcoming = getVisibleEvents(target)
    .filter((e) => e.eventDate >= today)
    .sort((a, b) => `${a.eventDate}${a.startTime}`.localeCompare(`${b.eventDate}${b.startTime}`))
    .slice(0, 4);

  const [quickTitle, setQuickTitle] = useState('');

  const handleQuickAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickTitle.trim()) return;
    addTask({
      title: quickTitle.trim(),
      description: '',
      assignedTo: [target.id],
      createdBy: currentMember.id,
      dueDate: today,
      priority: 'medium',
      category: 'Personal',
      status: 'not_started',
      recurrence: 'none',
      subtasks: [],
      notes: '',
      attachments: [],
    });
    setQuickTitle('');
  };

  const summary = [
    remaining === 0 ? 'All done for today' : `${remaining} ${remaining === 1 ? 'task' : 'tasks'} left`,
    overdueTasks.length > 0 ? `${overdueTasks.length} overdue` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className="space-y-6">
      <div>
        <div className="text-sm font-medium text-slate-500">
          {new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
        </div>
        <h1 className="text-3xl sm:text-4xl font-extrabold mt-1">
          {isOwn ? (
            <>
              {greeting()}, <span className="accent-word">{target.displayName}</span>
            </>
          ) : (
            <>
              <span className="accent-word">{target.displayName}</span>’s day
            </>
          )}
        </h1>
        <p className="text-sm text-slate-500 mt-1 tabular-nums">{summary}</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-7 space-y-5">
          <section className="surface-card p-5 sm:p-6 space-y-4">
            <SectionHead title="Today" link="All tasks" onClick={() => setActiveTab('tasks')} />

            <form onSubmit={handleQuickAdd} className="flex gap-2">
              <input
                value={quickTitle}
                onChange={(e) => setQuickTitle(e.target.value)}
                placeholder="Add a task for today…"
                aria-label="New task for today"
                className="flex-1 min-w-0 px-4 py-2.5 border border-slate-300 bg-slate-50 text-sm"
              />
              <button type="submit" className="btn-tactile accent-bg px-4 py-2.5 text-sm font-semibold inline-flex items-center gap-1.5">
                <Plus className="w-4 h-4" /> Add
              </button>
            </form>

            {overdueTasks.length > 0 && (
              <div className="p-4 rounded-3xl bg-rose-50 space-y-2">
                <div className="text-xs font-bold text-rose-700">Overdue</div>
                {overdueTasks.map((t) => (
                  <div key={t.id} className="flex items-center justify-between gap-2 text-sm">
                    <button
                      onClick={() => setTaskStatus(t.id, 'completed')}
                      className="btn-tactile flex items-center gap-3 text-left min-w-0"
                    >
                      <span className="w-5 h-5 rounded-full border-2 border-rose-400 shrink-0" />
                      <span className="font-semibold truncate">{t.title}</span>
                    </button>
                    <span className="text-xs text-rose-700 shrink-0">{formatFriendlyDate(t.dueDate)}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="divide-y divide-slate-100">
              {todayTasks.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500">Nothing due today.</p>
              ) : (
                todayTasks.map((task) => {
                  const done = task.status === 'completed';
                  return (
                    <button
                      key={task.id}
                      onClick={() => setTaskStatus(task.id, done ? 'not_started' : 'completed')}
                      className="btn-tactile w-full flex items-center gap-3.5 py-3 text-left"
                    >
                      <span
                        className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
                          done ? 'bg-teal-500 text-white animate-check-pop' : 'border-2 border-slate-300'
                        }`}
                      >
                        {done && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className={`block text-sm font-semibold truncate ${done ? 'line-through text-slate-400' : ''}`}>
                          {task.title}
                        </span>
                        <span className="text-xs text-slate-500 flex items-center gap-1.5 mt-0.5">
                          {task.dueTime && formatTime12h(task.dueTime)}
                          {task.recurrence !== 'none' && (
                            <span className="inline-flex items-center gap-1 capitalize">
                              {task.dueTime && '·'} <Repeat className="w-3 h-3" /> {task.recurrence}
                            </span>
                          )}
                        </span>
                      </span>
                      {task.priority === 'urgent' && !done && (
                        <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 shrink-0">
                          Urgent
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </section>

          <section className="surface-card p-5 sm:p-6 space-y-4">
            <SectionHead title="Habits" link="Tracker" onClick={() => setActiveTab('goals')} />
            {myHabits.length === 0 ? (
              <p className="text-sm text-slate-500">No habits yet.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {myHabits.map((h) => {
                  const logs = new Set(state.habitLogs.filter((l) => l.habitId === h.id).map((l) => l.loggedDate));
                  const doneToday = logs.has(today);
                  const streak = calculateStreak(logs, today);
                  return (
                    <button
                      key={h.id}
                      onClick={() => toggleHabitDate(h.id, today, target.id)}
                      aria-pressed={doneToday}
                      className={`btn-tactile px-4 py-3 rounded-3xl text-left flex items-center gap-3 ${
                        doneToday ? 'bg-zen-mint' : 'bg-slate-50 hover:bg-slate-100'
                      }`}
                    >
                      <span className="text-xl">{h.icon}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold truncate">{h.title}</span>
                        <span className="text-xs text-slate-500 tabular-nums">
                          {streak > 0
                            ? `${streak} day streak`
                            : learningApp(h.linkedApp)
                              ? `Auto after ${AUTO_MINUTES} min in ${learningApp(h.linkedApp)!.name}`
                              : 'Tap when done'}
                        </span>
                      </span>
                      {doneToday && <Check className="w-4 h-4 text-teal-600 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        <section className="lg:col-span-5 surface-card p-5 sm:p-6 space-y-4">
          <SectionHead title="Coming up" link="Calendar" onClick={() => setActiveTab('calendar')} />
          {upcoming.length === 0 ? (
            <p className="text-sm text-slate-500">Nothing scheduled.</p>
          ) : (
            <ul className="space-y-2.5">
              {upcoming.map((evt) => (
                <li key={evt.id} className={`p-4 rounded-3xl ${evt.isFamilyWide ? 'bg-zen-peach' : 'bg-slate-50'}`}>
                  <div className="text-xs font-semibold text-slate-500 tabular-nums">
                    {formatFriendlyDate(evt.eventDate)} · {formatTime12h(evt.startTime)}
                    {evt.isFamilyWide && ' · Everyone'}
                  </div>
                  <div className="text-sm font-bold mt-0.5">{evt.title}</div>
                  {evt.location && (
                    <div className="text-xs text-slate-500 mt-1 flex items-center gap-1 min-w-0">
                      <MapPin className="w-3 h-3 shrink-0" />
                      <span className="truncate">{evt.location}</span>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
};
