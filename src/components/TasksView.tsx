import React, { useMemo, useState } from 'react';
import { CheckCircle2, Circle, Edit3, Plus, Repeat, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type {
  RecurrenceType,
  Subtask,
  TaskCategory,
  TaskItem,
  TaskPriority,
  TaskStatus,
} from '../types';
import { formatFriendlyDate, formatTime12h, todayISO } from '../utils/dateUtils';

const CATEGORIES: TaskCategory[] = [
  'Chores',
  'Homework',
  'Reading',
  'Exercise',
  'Health',
  'Errands',
  'Personal',
  'Family',
];

const PRIORITIES: TaskPriority[] = ['low', 'medium', 'high', 'urgent'];

export const TasksView: React.FC = () => {
  const {
    state,
    currentMember,
    addTask,
    updateTask,
    setTaskStatus,
    deleteTask,
  } = useApp();

  const [viewMode, setViewMode] = useState<'list' | 'kanban'>('list');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [scope, setScope] = useState<'mine' | 'family'>('mine');
  const [periodFilter, setPeriodFilter] = useState<'all' | 'today' | 'upcoming' | 'overdue' | 'completed'>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [priorityFilter, setPriorityFilter] = useState<string>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<TaskItem | null>(null);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [assignedTo, setAssignedTo] = useState<string[]>([currentMember.id]);
  const [dueDate, setDueDate] = useState(todayISO());
  const [dueTime, setDueTime] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [category, setCategory] = useState<TaskCategory>('Personal');
  const [recurrence, setRecurrence] = useState<RecurrenceType>('none');
  const [notes, setNotes] = useState('');
  const [subtasks, setSubtasks] = useState<Subtask[]>([]);
  const [newSubtask, setNewSubtask] = useState('');

  const today = todayISO();
  const canAssignOthers =
    currentMember.role === 'parent' || currentMember.permissions.canAssignTasks;

  const openCreateModal = () => {
    setEditingTask(null);
    setTitle('');
    setDescription('');
    setAssignedTo([currentMember.id]);
    setDueDate(today);
    setDueTime('');
    setPriority('medium');
    setCategory('Personal');
    setRecurrence('none');
    setNotes('');
    setSubtasks([]);
    setModalOpen(true);
  };

  const openEditModal = (task: TaskItem) => {
    setEditingTask(task);
    setTitle(task.title);
    setDescription(task.description);
    setAssignedTo(task.assignedTo);
    setDueDate(task.dueDate);
    setDueTime(task.dueTime || '');
    setPriority(task.priority);
    setCategory(task.category);
    setRecurrence(task.recurrence);
    setNotes(task.notes);
    setSubtasks(task.subtasks);
    setModalOpen(true);
  };

  const handleSaveTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const payload = {
      title: title.trim(),
      description: description.trim(),
      assignedTo: assignedTo.length ? assignedTo : [currentMember.id],
      createdBy: editingTask?.createdBy || currentMember.id,
      dueDate,
      dueTime: dueTime || undefined,
      priority,
      category,
      status: editingTask?.status || ('not_started' as TaskStatus),
      recurrence,
      subtasks,
      notes: notes.trim(),
      attachments: editingTask?.attachments || [],
    };
    if (editingTask) updateTask(editingTask.id, payload);
    else addTask(payload);
    setModalOpen(false);
  };

  const filteredTasks = useMemo(() => {
    return state.tasks
      .filter((t) => (scope === 'mine' ? t.assignedTo.includes(currentMember.id) : true))
      .filter((t) => {
        if (periodFilter === 'today') return t.dueDate === today;
        if (periodFilter === 'upcoming') return t.dueDate > today && t.status !== 'completed';
        if (periodFilter === 'overdue') return t.dueDate < today && t.status !== 'completed';
        if (periodFilter === 'completed') return t.status === 'completed';
        return true;
      })
      .filter((t) => (categoryFilter === 'all' ? true : t.category === categoryFilter))
      .filter((t) => (priorityFilter === 'all' ? true : t.priority === priorityFilter));
  }, [state.tasks, scope, currentMember.id, periodFilter, today, categoryFilter, priorityFilter]);

  const activeFilters =
    (periodFilter !== 'all' ? 1 : 0) + (categoryFilter !== 'all' ? 1 : 0) + (priorityFilter !== 'all' ? 1 : 0);
  const selectCls = 'px-3 py-2 border border-slate-300 bg-white text-sm';

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="seg" role="group" aria-label="View">
            <button aria-pressed={viewMode === 'list'} onClick={() => setViewMode('list')}>List</button>
            <button aria-pressed={viewMode === 'kanban'} onClick={() => setViewMode('kanban')}>Board</button>
          </div>
          {canAssignOthers && (
            <div className="seg" role="group" aria-label="Whose tasks">
              <button aria-pressed={scope === 'mine'} onClick={() => setScope('mine')}>Mine</button>
              <button aria-pressed={scope === 'family'} onClick={() => setScope('family')}>Everyone</button>
            </div>
          )}
          <button
            onClick={() => setFiltersOpen((o) => !o)}
            aria-expanded={filtersOpen}
            className="btn-tactile btn-ghost px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" /> Filter{activeFilters ? ` (${activeFilters})` : ''}
          </button>
        </div>
        <button
          onClick={openCreateModal}
          className="btn-tactile accent-bg px-4 py-2 text-sm font-semibold inline-flex items-center gap-1.5"
        >
          <Plus className="w-4 h-4" /> New task
        </button>
      </div>

      {filtersOpen && (
        <div className="surface-card p-4 flex flex-wrap items-center gap-2">
          <select aria-label="When" value={periodFilter} onChange={(e) => setPeriodFilter(e.target.value as typeof periodFilter)} className={selectCls}>
            <option value="all">Any time</option>
            <option value="today">Today</option>
            <option value="upcoming">Upcoming</option>
            <option value="overdue">Overdue</option>
            <option value="completed">Done</option>
          </select>
          <select aria-label="Category" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className={selectCls}>
            <option value="all">Any category</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <select aria-label="Priority" value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)} className={`${selectCls} capitalize`}>
            <option value="all">Any priority</option>
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>{p[0].toUpperCase() + p.slice(1)}</option>
            ))}
          </select>
          {activeFilters > 0 && (
            <button
              onClick={() => {
                setPeriodFilter('all');
                setCategoryFilter('all');
                setPriorityFilter('all');
              }}
              className="text-xs font-semibold accent-text hover:underline px-2"
            >
              Clear
            </button>
          )}
        </div>
      )}

      {/* LIST VIEW */}
      {viewMode === 'list' && (
        <div className="surface-card divide-y divide-slate-100 overflow-hidden">
          {filteredTasks.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">No tasks here.</div>
          ) : (
            filteredTasks.map((task) => {
              const done = task.status === 'completed';
              const overdue = task.dueDate < today && !done;
              const assignees = state.members.filter((m) => task.assignedTo.includes(m.id));
              return (
                <div key={task.id} className="px-4 sm:px-5 py-4 flex items-start gap-3">
                  <button
                    onClick={() => setTaskStatus(task.id, done ? 'not_started' : 'completed')}
                    aria-label={done ? `Mark "${task.title}" not done` : `Mark "${task.title}" done`}
                    className="btn-tactile mt-0.5 shrink-0"
                  >
                    {done ? (
                      <CheckCircle2 className="w-6 h-6 text-teal-600" />
                    ) : (
                      <Circle className="w-6 h-6 text-slate-300 hover:text-teal-600" />
                    )}
                  </button>
                  <button onClick={() => openEditModal(task)} className="min-w-0 flex-1 text-left">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className={`text-sm font-semibold ${done ? 'line-through text-slate-400' : ''}`}>
                        {task.title}
                      </span>
                      {(task.priority === 'urgent' || task.priority === 'high') && !done && (
                        <span
                          className={`text-[11px] font-semibold px-2 py-0.5 rounded-full capitalize ${
                            task.priority === 'urgent' ? 'bg-rose-50 text-rose-700' : 'bg-amber-50 text-amber-800'
                          }`}
                        >
                          {task.priority}
                        </span>
                      )}
                      {task.status === 'in_progress' && (
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-zen-sand text-slate-700">
                          In progress
                        </span>
                      )}
                    </span>
                    <span className="block text-xs text-slate-500 mt-1 tabular-nums">
                      <span className={overdue ? 'text-rose-700 font-semibold' : ''}>
                        {formatFriendlyDate(task.dueDate)}
                        {task.dueTime ? ` · ${formatTime12h(task.dueTime)}` : ''}
                      </span>
                      {' · '}
                      {task.category}
                      {task.recurrence !== 'none' && (
                        <>
                          {' · '}
                          <span className="inline-flex items-center gap-1 capitalize">
                            <Repeat className="w-3 h-3" /> {task.recurrence}
                          </span>
                        </>
                      )}
                      {scope === 'family' && assignees.length > 0 && ` · ${assignees.map((a) => a.displayName).join(', ')}`}
                    </span>
                    {task.subtasks.length > 0 && (
                      <span className="block text-xs text-slate-500 mt-1">
                        {task.subtasks.filter((st) => st.completed).length}/{task.subtasks.length} steps
                      </span>
                    )}
                  </button>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* KANBAN VIEW */}
      {viewMode === 'kanban' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {(
            [
              { id: 'not_started', title: 'To do', dot: 'bg-stone-400' },
              { id: 'in_progress', title: 'In progress', dot: 'bg-amber-500' },
              { id: 'completed', title: 'Done', dot: 'bg-teal-500' },
            ] as { id: TaskStatus; title: string; dot: string }[]
          ).map((col) => {
            const colTasks = filteredTasks.filter((t) => t.status === col.id);
            return (
              <div
                key={col.id}
                className="bg-slate-100 rounded-[28px] p-4 space-y-3"
              >
                <div className="flex items-center justify-between px-1">
                  <div className="flex items-center gap-2 text-xs font-bold">
                    <span className={`w-2 h-2 rounded-full ${col.dot}`} />
                    {col.title}
                  </div>
                  <span className="text-xs font-semibold text-slate-500 tabular-nums">
                    {colTasks.length}
                  </span>
                </div>
                <div className="space-y-2.5">
                  {colTasks.map((t) => (
                    <div
                      key={t.id}
                      className="bg-white rounded-3xl p-4 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-semibold">{t.title}</span>
                        <button
                          onClick={() => openEditModal(t)}
                          className="text-slate-400 hover:text-teal-600"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
                        <span>{formatFriendlyDate(t.dueDate)}</span>
                        <span className="uppercase font-semibold">{t.priority}</span>
                      </div>
                      <div className="flex gap-1 pt-1">
                        {col.id !== 'not_started' && (
                          <button
                            onClick={() => setTaskStatus(t.id, 'not_started')}
                            className="btn-tactile text-[10px] px-2 py-0.5 rounded-full bg-stone-100"
                          >
                            Todo
                          </button>
                        )}
                        {col.id !== 'in_progress' && (
                          <button
                            onClick={() => setTaskStatus(t.id, 'in_progress')}
                            className="btn-tactile text-[10px] px-2 py-0.5 rounded-full bg-amber-50 text-amber-800"
                          >
                            In Progress
                          </button>
                        )}
                        {col.id !== 'completed' && (
                          <button
                            onClick={() => setTaskStatus(t.id, 'completed')}
                            className="btn-tactile text-[10px] px-2 py-0.5 rounded-full bg-teal-50 text-teal-700"
                          >
                            Done
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* CREATE / EDIT MODAL */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="animate-surface-enter surface-card rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold">{editingTask ? 'Edit task' : 'New task'}</h3>
              <button onClick={() => setModalOpen(false)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleSaveTask} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold mb-1">Title</label>
                <input
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Complete science worksheet"
                  className="w-full px-3.5 py-2 rounded-2xl border border-slate-200 bg-slate-50 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Description</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-2xl border border-slate-200 bg-slate-50 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Due</label>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-2xl border border-slate-200 bg-slate-50 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Time</label>
                  <input
                    type="time"
                    value={dueTime}
                    onChange={(e) => setDueTime(e.target.value)}
                    className="w-full px-3 py-2 rounded-2xl border border-slate-200 bg-slate-50 text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Priority</label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as TaskPriority)}
                    className="w-full px-2.5 py-2 rounded-2xl border border-slate-200 bg-slate-50 text-xs"
                  >
                    {PRIORITIES.map((p) => (
                      <option key={p} value={p}>
                        {p[0].toUpperCase() + p.slice(1)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Category</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as TaskCategory)}
                    className="w-full px-2.5 py-2 rounded-2xl border border-slate-200 bg-slate-50 text-xs"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Repeats</label>
                  <select
                    value={recurrence}
                    onChange={(e) => setRecurrence(e.target.value as RecurrenceType)}
                    className="w-full px-2.5 py-2 rounded-2xl border border-slate-200 bg-slate-50 text-xs"
                  >
                    <option value="none">None</option>
                    <option value="daily">Daily</option>
                    <option value="weekly">Weekly</option>
                    <option value="monthly">Monthly</option>
                  </select>
                </div>
              </div>

              {canAssignOthers && (
                <div>
                  <label className="block text-xs font-semibold mb-1.5">For</label>
                  <div className="flex flex-wrap gap-1.5">
                    {state.members.map((m) => {
                      const selected = assignedTo.includes(m.id);
                      return (
                        <button
                          type="button"
                          key={m.id}
                          onClick={() =>
                            setAssignedTo((prev) =>
                              selected ? prev.filter((id) => id !== m.id) : [...prev, m.id]
                            )
                          }
                          className={`btn-tactile px-2.5 py-1 rounded-full text-xs font-medium border flex items-center gap-1.5 ${
                            selected
                              ? 'bg-zen-ink text-white border-zen-ink'
                              : 'border-slate-200'
                          }`}
                        >
                          <span
                            className="w-2 h-2 rounded-full"
                            style={{ backgroundColor: selected ? '#fff' : m.avatarColor }}
                          />
                          {m.displayName}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold mb-1">Checklist</label>
                <div className="flex gap-2 mb-2">
                  <input
                    value={newSubtask}
                    onChange={(e) => setNewSubtask(e.target.value)}
                    placeholder="Add subtask..."
                    className="flex-1 px-3 py-1.5 rounded-2xl border border-slate-200 bg-slate-50 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!newSubtask.trim()) return;
                      setSubtasks((prev) => [
                        ...prev,
                        { id: `st-${Date.now()}`, title: newSubtask.trim(), completed: false },
                      ]);
                      setNewSubtask('');
                    }}
                    className="btn-tactile px-3 py-1.5 rounded-full bg-stone-200 text-xs font-semibold"
                  >
                    Add
                  </button>
                </div>
                <div className="space-y-1">
                  {subtasks.map((st) => (
                    <div
                      key={st.id}
                      className="flex items-center justify-between text-xs px-2.5 py-1.5 rounded-lg bg-slate-50"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setSubtasks((prev) =>
                            prev.map((s) => (s.id === st.id ? { ...s, completed: !s.completed } : s))
                          )
                        }
                        className="flex items-center gap-2 text-left"
                      >
                        {st.completed ? (
                          <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0" />
                        ) : (
                          <Circle className="w-4 h-4 text-slate-300 shrink-0" />
                        )}
                        <span className={st.completed ? 'line-through text-slate-400' : ''}>{st.title}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setSubtasks((prev) => prev.filter((s) => s.id !== st.id))}
                        className="text-rose-500 font-bold"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                {editingTask && (
                  <button
                    type="button"
                    onClick={() => {
                      deleteTask(editingTask.id);
                      setModalOpen(false);
                    }}
                    className="btn-tactile mr-auto inline-flex items-center gap-1.5 px-3 py-2 rounded-full text-xs font-semibold text-rose-700 hover:bg-rose-50"
                  >
                    <Trash2 className="w-4 h-4" /> Delete
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="btn-tactile px-4 py-2 rounded-full border border-slate-200 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-tactile px-5 py-2 rounded-full accent-bg text-xs font-semibold"
                >
                  {editingTask ? 'Save' : 'Add task'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
