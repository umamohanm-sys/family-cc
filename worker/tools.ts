// Functional Family tools for AI assistants. Every read and write goes through the
// signed-in person's own token, so database row-level security decides what they
// can see; the checks here mirror the app's own rules (who may assign tasks, etc.).
import { Db, ToolError, type Membership } from './db';

// ---- Shapes stored in fam_items.data (kept in step with src/types) -------------

interface Member {
  id: string;
  displayName: string;
  role: 'parent' | 'member';
  ageGroup: string;
  avatarEmoji?: string;
  permissions?: { canAssignTasks?: boolean; canCreateFamilyEvents?: boolean };
}
interface Task {
  id: string;
  familyId: string;
  title: string;
  description: string;
  assignedTo: string[];
  createdBy: string;
  dueDate: string;
  dueTime?: string;
  priority: 'low' | 'medium' | 'high' | 'urgent';
  category: string;
  status: 'not_started' | 'in_progress' | 'completed';
  recurrence: string;
  subtasks: { id: string; title: string; completed: boolean }[];
  notes: string;
  attachments: unknown[];
  completedAt?: string;
  createdAt: string;
}
interface CalEvent {
  id: string;
  familyId: string;
  title: string;
  description: string;
  location: string;
  eventDate: string;
  startTime: string;
  durationMinutes: number;
  isFamilyWide: boolean;
  assignedMembers: string[];
  category: string;
  recurrence: string;
  reminderMinutes: number;
  createdBy: string;
  createdAt: string;
}
interface Goal {
  id: string;
  ownerId: string;
  scope: string;
  title: string;
  description: string;
  targetValue: number;
  currentValue: number;
  unit: string;
  dueDate: string;
  status: 'active' | 'completed' | 'archived';
  completedAt?: string;
}
interface Habit {
  id: string;
  ownerId: string;
  title: string;
  icon: string;
  targetFrequency: string;
  targetCount: number;
  linkedApp?: string;
}
interface HabitLog {
  id: string;
  habitId: string;
  familyId: string;
  ownerId: string;
  loggedDate: string;
  completed: boolean;
  count: number;
}
interface Journal {
  id: string;
  familyId: string;
  authorId: string;
  entryDate: string;
  visibility: 'private' | 'family_shared' | 'parent_accessible';
  mood: string;
  energy: number;
  content: string;
  highlights: string;
  learned: string;
  gratitude: string;
  tomorrowPriorities: string;
  createdAt: string;
  updatedAt: string;
}

// ---- Helpers ---------------------------------------------------------------

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;
const TASK_CATEGORIES = ['Chores', 'Homework', 'Reading', 'Exercise', 'Health', 'Errands', 'Personal', 'Family'];
const EVENT_CATEGORIES = ['School', 'Sports', 'Music', 'Medical', 'Outing', 'Birthday', 'Deadline', 'Family'];
const MOODS = ['amazing', 'good', 'okay', 'tired', 'stressed'];
const LEARNING_APP_NAMES: Record<string, string> = {
  learntamil: 'Learn Tamil',
  learnhindi: 'Learn Hindi',
  learntelugu: 'Learn Telugu',
  learnkannada: 'Learn Kannada',
  learncoding: 'Zen Code',
  testme: 'Zen Test',
};
const VISIBILITIES = ['private', 'parent_accessible', 'family_shared'] as const;

const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const todayUTC = () => new Date().toISOString().slice(0, 10);
const nowISO = () => new Date().toISOString();

function addDays(date: string, days: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

type Args = Record<string, unknown>;

function str(args: Args, key: string, opts: { required?: boolean; max?: number } = {}): string | undefined {
  const v = args[key];
  if (v === undefined || v === null || v === '') {
    if (opts.required) throw new ToolError(`"${key}" is required.`);
    return undefined;
  }
  if (typeof v !== 'string') throw new ToolError(`"${key}" must be text.`);
  const t = v.trim();
  if (opts.required && !t) throw new ToolError(`"${key}" is required.`);
  if (opts.max && t.length > opts.max) throw new ToolError(`"${key}" is too long (max ${opts.max} characters).`);
  return t;
}

function date(args: Args, key: string, fallback?: string): string | undefined {
  const v = str(args, key) ?? fallback;
  if (v !== undefined && !DATE_RE.test(v)) throw new ToolError(`"${key}" must be a date like 2026-12-31.`);
  return v;
}

function time(args: Args, key: string): string | undefined {
  const v = str(args, key);
  if (v !== undefined && !TIME_RE.test(v)) throw new ToolError(`"${key}" must be a 24-hour time like 16:30.`);
  return v;
}

function oneOf<T extends string>(args: Args, key: string, allowed: readonly T[], fallback?: T): T | undefined {
  const v = str(args, key);
  if (v === undefined) return fallback;
  const hit = allowed.find((a) => a.toLowerCase() === v.toLowerCase());
  if (!hit) throw new ToolError(`"${key}" must be one of: ${allowed.join(', ')}.`);
  return hit;
}

function num(args: Args, key: string, opts: { min?: number; max?: number; fallback?: number } = {}): number | undefined {
  const v = args[key];
  if (v === undefined || v === null || v === '') return opts.fallback;
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) throw new ToolError(`"${key}" must be a number.`);
  if (opts.min !== undefined && n < opts.min) throw new ToolError(`"${key}" must be at least ${opts.min}.`);
  if (opts.max !== undefined && n > opts.max) throw new ToolError(`"${key}" must be at most ${opts.max}.`);
  return n;
}

function bool(args: Args, key: string, fallback: boolean): boolean {
  const v = args[key];
  if (v === undefined || v === null) return fallback;
  if (typeof v !== 'boolean') throw new ToolError(`"${key}" must be true or false.`);
  return v;
}

function list(args: Args, key: string): string[] | undefined {
  const v = args[key];
  if (v === undefined || v === null) return undefined;
  if (typeof v === 'string') return [v];
  if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) throw new ToolError(`"${key}" must be a list of names.`);
  return v as string[];
}

// ---- Per-request family context ----------------------------------------------

export class Family {
  members: Member[] = [];
  familyName = '';
  me!: Member;

  db: Db;
  membership: Membership;

  constructor(db: Db, membership: Membership) {
    this.db = db;
    this.membership = membership;
  }

  static async load(db: Db, userId: string): Promise<Family> {
    const rows = await db.select<{ family_id: string; member_id: string; role: 'parent' | 'member' }>(
      'fam_memberships',
      { select: 'family_id,member_id,role,created_at', user_id: `eq.${userId}`, order: 'created_at.asc', limit: '1' },
      'look up your family'
    );
    if (!rows[0]) {
      throw new ToolError(
        'You are not in a family yet. Open https://functionalfamily.zenstudios.io to start a family or join one with an invite code.'
      );
    }
    const f = new Family(db, { familyId: rows[0].family_id, memberId: rows[0].member_id, role: rows[0].role });
    const items = await f.items<Member | { name: string }>(['member', 'family']);
    for (const it of items) {
      if (it.kind === 'family') f.familyName = (it.data as { name: string }).name;
      else f.members.push(it.data as Member);
    }
    const me = f.members.find((m) => m.id === f.membership.memberId);
    if (!me) throw new ToolError('Your family profile is missing. Open the app once to finish joining.');
    f.me = { ...me, role: f.membership.role };
    return f;
  }

  get isParent() {
    return this.membership.role === 'parent';
  }

  async items<T>(kinds: string[], extra: Record<string, string> = {}): Promise<{ kind: string; item_id: string; data: T }[]> {
    return this.db.select('fam_items', {
      select: 'kind,item_id,data',
      family_id: `eq.${this.membership.familyId}`,
      kind: kinds.length === 1 ? `eq.${kinds[0]}` : `in.(${kinds.join(',')})`,
      limit: '2000',
      ...extra,
    });
  }

  async item<T>(kind: string, id: string): Promise<T | null> {
    const rows = await this.items<T>([kind], { item_id: `eq.${id}` });
    return rows[0]?.data ?? null;
  }

  async save(kind: string, id: string, data: unknown, visibility?: string) {
    const row: Record<string, unknown> = {
      family_id: this.membership.familyId,
      kind,
      item_id: id,
      data,
      updated_at: nowISO(),
    };
    if (visibility) row.visibility = visibility;
    await this.db.upsert('fam_items', [row], 'family_id,kind,item_id', `save this ${kind}`);
  }

  async activity(actionType: string, entityType: string, summary: string, entityId?: string) {
    const id = newId('act');
    await this.save('activity', id, {
      id,
      familyId: this.membership.familyId,
      actorId: this.me.id,
      actionType,
      entityType,
      entityId,
      summary,
      createdAt: nowISO(),
    }).catch(() => undefined); // the feed is a nicety; never fail the real change over it
  }

  name(id: string) {
    if (id === 'family') return 'the whole family';
    return this.members.find((m) => m.id === id)?.displayName || 'a former member';
  }

  /** Accepts a member id, a display name (any case), or "me". */
  resolve(who: string): Member {
    const w = who.trim().toLowerCase();
    if (w === 'me' || w === 'myself' || w === 'i') return this.me;
    const exact = this.members.find((m) => m.id.toLowerCase() === w || m.displayName.toLowerCase() === w);
    if (exact) return exact;
    const partial = this.members.filter((m) => m.displayName.toLowerCase().startsWith(w));
    if (partial.length === 1) return partial[0];
    const names = this.members.map((m) => m.displayName).join(', ');
    throw new ToolError(
      partial.length > 1 ? `"${who}" matches more than one person (${names}). Use the full name.` : `No one called "${who}" in this family. Members: ${names}.`
    );
  }
}

// ---- Output shaping -----------------------------------------------------------

function taskOut(f: Family, t: Task) {
  return {
    id: t.id,
    title: t.title,
    status: t.status,
    due: t.dueTime ? `${t.dueDate} ${t.dueTime}` : t.dueDate,
    priority: t.priority,
    category: t.category,
    assignedTo: t.assignedTo.map((id) => f.name(id)),
    createdBy: f.name(t.createdBy),
    recurrence: t.recurrence !== 'none' ? t.recurrence : undefined,
    notes: t.notes || t.description || undefined,
    checklist: t.subtasks?.length ? t.subtasks.map((s) => `${s.completed ? '[x]' : '[ ]'} ${s.title}`) : undefined,
    completedAt: t.completedAt,
  };
}

function eventOut(f: Family, e: CalEvent) {
  return {
    id: e.id,
    title: e.title,
    date: e.eventDate,
    start: e.startTime,
    durationMinutes: e.durationMinutes,
    category: e.category,
    location: e.location || undefined,
    who: e.isFamilyWide ? 'whole family' : e.assignedMembers.map((id) => f.name(id)),
    notes: e.description || undefined,
    recurrence: e.recurrence !== 'none' ? e.recurrence : undefined,
    addedBy: f.name(e.createdBy),
  };
}

function canSeeEvent(f: Family, e: CalEvent) {
  return f.isParent || e.isFamilyWide || e.createdBy === f.me.id || e.assignedMembers.includes(f.me.id);
}

/** Recurring tasks count as due on matching days; one-off tasks on their due date. */
function dueOn(t: Task, day: string) {
  if (t.recurrence === 'daily') return day >= t.dueDate;
  if (t.recurrence === 'weekly') return day >= t.dueDate && (Date.parse(day) - Date.parse(t.dueDate)) % (7 * 86400000) === 0;
  if (t.recurrence === 'monthly') return day >= t.dueDate && day.slice(8) === t.dueDate.slice(8);
  return t.dueDate === day;
}

// ---- Tool definitions -----------------------------------------------------------

type Handler = (f: Family, args: Args) => Promise<unknown>;

interface ToolDef {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: Record<string, boolean | string>;
  handler: Handler;
}

const DATE_HINT = 'Date as YYYY-MM-DD in the family’s local time zone.';
const read = (title: string) => ({ title, readOnlyHint: true, openWorldHint: false });
const write = (title: string, idempotent = false) => ({
  title,
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: idempotent,
  openWorldHint: false,
});

export const TOOLS: ToolDef[] = [
  {
    name: 'get_family_overview',
    title: 'Family overview',
    description:
      'Start here. Returns the family name, who you are, every family member, and a snapshot for one day: your tasks due or overdue, calendar events, and your habits. Pass `date` as the user’s local date (defaults to today in UTC).',
    inputSchema: {
      type: 'object',
      properties: { date: { type: 'string', description: DATE_HINT } },
      additionalProperties: false,
    },
    annotations: read('Family overview'),
    handler: async (f, args) => {
      const day = date(args, 'date', todayUTC())!;
      const [tasks, events, habits, logs] = await Promise.all([
        f.items<Task>(['task']),
        f.items<CalEvent>(['event']),
        f.items<Habit>(['habit']),
        f.items<HabitLog>(['habit_log'], { 'data->>loggedDate': `eq.${day}` }),
      ]);
      const mine = tasks.map((r) => r.data).filter((t) => t.assignedTo.includes(f.me.id));
      const doneToday = new Set(logs.map((l) => l.data.habitId));
      return {
        date: day,
        family: f.familyName,
        you: { id: f.me.id, name: f.me.displayName, role: f.me.role },
        members: f.members.map((m) => ({ id: m.id, name: m.displayName, role: m.role, ageGroup: m.ageGroup })),
        yourTasksDue: mine.filter((t) => t.status !== 'completed' && dueOn(t, day)).map((t) => taskOut(f, t)),
        yourOverdueTasks: mine
          .filter((t) => t.status !== 'completed' && t.recurrence === 'none' && t.dueDate < day)
          .map((t) => taskOut(f, t)),
        events: events
          .map((r) => r.data)
          .filter((e) => e.eventDate === day && canSeeEvent(f, e))
          .sort((a, b) => a.startTime.localeCompare(b.startTime))
          .map((e) => eventOut(f, e)),
        yourHabits: habits
          .map((r) => r.data)
          .filter((h) => h.ownerId === f.me.id)
          .map((h) => ({ id: h.id, title: h.title, doneOnDate: doneToday.has(h.id) })),
      };
    },
  },
  {
    name: 'list_tasks',
    title: 'List tasks',
    description:
      'List family tasks and chores. Filter by who they are assigned to, status, and a due-date range. Returns ids you can pass to update_task.',
    inputSchema: {
      type: 'object',
      properties: {
        assignee: { type: 'string', description: 'A member’s name, or "me". Omit for everyone.' },
        status: { type: 'string', enum: ['open', 'completed', 'all'], description: 'Default "open".' },
        due_from: { type: 'string', description: `Earliest due date. ${DATE_HINT}` },
        due_to: { type: 'string', description: `Latest due date. ${DATE_HINT}` },
        limit: { type: 'number', description: 'Maximum tasks to return (default 50, max 200).' },
      },
      additionalProperties: false,
    },
    annotations: read('List tasks'),
    handler: async (f, args) => {
      const who = str(args, 'assignee');
      const member = who ? f.resolve(who) : null;
      const status = oneOf(args, 'status', ['open', 'completed', 'all'] as const, 'open');
      const from = date(args, 'due_from');
      const to = date(args, 'due_to');
      const limit = num(args, 'limit', { min: 1, max: 200, fallback: 50 })!;
      const tasks = (await f.items<Task>(['task']))
        .map((r) => r.data)
        .filter((t) => !member || t.assignedTo.includes(member.id))
        .filter((t) => (status === 'all' ? true : status === 'completed' ? t.status === 'completed' : t.status !== 'completed'))
        .filter((t) => (!from || t.dueDate >= from) && (!to || t.dueDate <= to))
        .sort((a, b) => `${a.dueDate} ${a.dueTime || ''}`.localeCompare(`${b.dueDate} ${b.dueTime || ''}`));
      return { count: tasks.length, tasks: tasks.slice(0, limit).map((t) => taskOut(f, t)) };
    },
  },
  {
    name: 'create_task',
    title: 'Add a task',
    description:
      'Add a task or chore. Assign it to yourself or, if you are a parent or allowed to assign tasks, to other members. It appears in the app for everyone right away.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'What needs doing (max 200 characters).' },
        due_date: { type: 'string', description: `${DATE_HINT} Defaults to today (UTC).` },
        due_time: { type: 'string', description: 'Optional 24-hour time, e.g. "16:30".' },
        assignees: { type: 'array', items: { type: 'string' }, description: 'Member names (or "me"). Defaults to you.' },
        priority: { type: 'string', enum: [...PRIORITIES], description: 'Default "medium".' },
        category: { type: 'string', enum: TASK_CATEGORIES, description: 'Default "Personal", or "Family" when assigned to others.' },
        recurrence: { type: 'string', enum: ['none', 'daily', 'weekly', 'monthly'], description: 'Default "none".' },
        notes: { type: 'string', description: 'Optional details (max 2000 characters).' },
      },
      required: ['title'],
      additionalProperties: false,
    },
    annotations: write('Add a task'),
    handler: async (f, args) => {
      const title = str(args, 'title', { required: true, max: 200 })!;
      const assignees = (list(args, 'assignees') || ['me']).map((n) => f.resolve(n).id);
      const others = assignees.some((id) => id !== f.me.id);
      if (others && !f.isParent && !f.me.permissions?.canAssignTasks) {
        throw new ToolError('Only parents, or members a parent has allowed, can assign tasks to other people.');
      }
      const id = newId('task');
      const task: Task = {
        id,
        familyId: f.membership.familyId,
        title,
        description: '',
        assignedTo: [...new Set(assignees)],
        createdBy: f.me.id,
        dueDate: date(args, 'due_date', todayUTC())!,
        dueTime: time(args, 'due_time'),
        priority: oneOf(args, 'priority', PRIORITIES, 'medium')!,
        category: oneOf(args, 'category', TASK_CATEGORIES, others ? 'Family' : 'Personal')!,
        status: 'not_started',
        recurrence: oneOf(args, 'recurrence', ['none', 'daily', 'weekly', 'monthly'], 'none')!,
        subtasks: [],
        notes: str(args, 'notes', { max: 2000 }) || '',
        attachments: [],
        createdAt: nowISO(),
      };
      await f.save('task', id, task);
      await f.activity('task_created', 'task', `${f.me.displayName} added task "${title}"`, id);
      return { created: taskOut(f, task) };
    },
  },
  {
    name: 'update_task',
    title: 'Update a task',
    description:
      'Change a task: mark it done or in progress, reschedule it, rename it, change priority, notes or who it is assigned to. Use list_tasks to find the id.',
    inputSchema: {
      type: 'object',
      properties: {
        task_id: { type: 'string' },
        status: { type: 'string', enum: ['not_started', 'in_progress', 'completed'] },
        title: { type: 'string' },
        due_date: { type: 'string', description: DATE_HINT },
        due_time: { type: 'string', description: '24-hour time, or "" to clear.' },
        priority: { type: 'string', enum: [...PRIORITIES] },
        notes: { type: 'string' },
        assignees: { type: 'array', items: { type: 'string' }, description: 'Replaces who it is assigned to.' },
      },
      required: ['task_id'],
      additionalProperties: false,
    },
    annotations: write('Update a task', true),
    handler: async (f, args) => {
      const id = str(args, 'task_id', { required: true, max: 100 })!;
      const task = await f.item<Task>('task', id);
      if (!task) throw new ToolError(`No task with id "${id}". Use list_tasks to find it.`);
      const next: Task = { ...task };
      const title = str(args, 'title', { max: 200 });
      if (title) next.title = title;
      const due = date(args, 'due_date');
      if (due) next.dueDate = due;
      if (args.due_time === '') next.dueTime = undefined;
      else if (args.due_time !== undefined) next.dueTime = time(args, 'due_time');
      const priority = oneOf(args, 'priority', PRIORITIES);
      if (priority) next.priority = priority;
      if (args.notes !== undefined) next.notes = str(args, 'notes', { max: 2000 }) || '';
      const assignees = list(args, 'assignees');
      if (assignees) {
        const ids = [...new Set(assignees.map((n) => f.resolve(n).id))];
        const changed = ids.join() !== task.assignedTo.join();
        if (changed && ids.some((x) => x !== f.me.id) && !f.isParent && !f.me.permissions?.canAssignTasks) {
          throw new ToolError('Only parents, or members a parent has allowed, can assign tasks to other people.');
        }
        next.assignedTo = ids;
      }
      const status = oneOf(args, 'status', ['not_started', 'in_progress', 'completed'] as const);
      if (status) {
        next.status = status;
        next.completedAt = status === 'completed' ? task.completedAt || nowISO() : undefined;
      }
      await f.save('task', id, next);
      if (status === 'completed' && task.status !== 'completed') {
        await f.activity('task_completed', 'task', `${f.me.displayName} completed "${next.title}"`, id);
      } else {
        await f.activity('task_updated', 'task', `${f.me.displayName} updated "${next.title}"`, id);
      }
      return { updated: taskOut(f, next) };
    },
  },
  {
    name: 'list_events',
    title: 'List calendar events',
    description: 'List calendar events you can see between two dates (inclusive). Defaults to the next 7 days.',
    inputSchema: {
      type: 'object',
      properties: {
        from: { type: 'string', description: `${DATE_HINT} Defaults to today (UTC).` },
        to: { type: 'string', description: `${DATE_HINT} Defaults to 6 days after "from".` },
      },
      additionalProperties: false,
    },
    annotations: read('List calendar events'),
    handler: async (f, args) => {
      const from = date(args, 'from', todayUTC())!;
      const to = date(args, 'to', addDays(from, 6))!;
      if (to < from) throw new ToolError('"to" is before "from".');
      if (Date.parse(to) - Date.parse(from) > 366 * 86400000) throw new ToolError('Ask for at most one year at a time.');
      const events = (await f.items<CalEvent>(['event']))
        .map((r) => r.data)
        .filter((e) => canSeeEvent(f, e))
        .filter((e) => e.eventDate >= from && e.eventDate <= to)
        .sort((a, b) => `${a.eventDate} ${a.startTime}`.localeCompare(`${b.eventDate} ${b.startTime}`));
      return { from, to, count: events.length, events: events.map((e) => eventOut(f, e)) };
    },
  },
  {
    name: 'create_event',
    title: 'Add a calendar event',
    description:
      'Add an event to the family calendar. Family-wide events are visible to everyone; otherwise only to the people you list (and parents).',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        date: { type: 'string', description: DATE_HINT },
        start_time: { type: 'string', description: '24-hour start time, e.g. "17:00".' },
        duration_minutes: { type: 'number', description: 'Default 60.' },
        family_wide: { type: 'boolean', description: 'Default true.' },
        attendees: { type: 'array', items: { type: 'string' }, description: 'Member names, for events that are not family-wide.' },
        location: { type: 'string' },
        category: { type: 'string', enum: EVENT_CATEGORIES, description: 'Default "Family".' },
        notes: { type: 'string' },
      },
      required: ['title', 'date', 'start_time'],
      additionalProperties: false,
    },
    annotations: write('Add a calendar event'),
    handler: async (f, args) => {
      const familyWide = bool(args, 'family_wide', true);
      if (familyWide && !f.isParent && f.me.permissions?.canCreateFamilyEvents === false) {
        throw new ToolError('A parent has not allowed you to add family-wide events. Add it just for yourself instead (family_wide: false).');
      }
      const attendees = (list(args, 'attendees') || []).map((n) => f.resolve(n).id);
      const id = newId('evt');
      const evt: CalEvent = {
        id,
        familyId: f.membership.familyId,
        title: str(args, 'title', { required: true, max: 200 })!,
        description: str(args, 'notes', { max: 2000 }) || '',
        location: str(args, 'location', { max: 200 }) || '',
        eventDate: date(args, 'date')!,
        startTime: time(args, 'start_time')!,
        durationMinutes: num(args, 'duration_minutes', { min: 5, max: 24 * 60, fallback: 60 })!,
        isFamilyWide: familyWide,
        assignedMembers: familyWide ? [] : [...new Set(attendees.length ? attendees : [f.me.id])],
        category: oneOf(args, 'category', EVENT_CATEGORIES, 'Family')!,
        recurrence: 'none',
        reminderMinutes: 30,
        createdBy: f.me.id,
        createdAt: nowISO(),
      };
      if (!evt.eventDate || !evt.startTime) throw new ToolError('"date" and "start_time" are required.');
      await f.save('event', id, evt);
      if (familyWide) await f.activity('event_added', 'event', `${f.me.displayName} added family event "${evt.title}"`, id);
      return { created: eventOut(f, evt) };
    },
  },
  {
    name: 'list_goals_and_habits',
    title: 'Goals and habits',
    description:
      'List goals (with progress) and habits (with the last 7 days of check-ins). Filter to one member, or omit to see the whole family.',
    inputSchema: {
      type: 'object',
      properties: {
        member: { type: 'string', description: 'A member’s name, or "me".' },
        date: { type: 'string', description: `The last day of the 7-day habit window. ${DATE_HINT}` },
      },
      additionalProperties: false,
    },
    annotations: read('Goals and habits'),
    handler: async (f, args) => {
      const who = str(args, 'member');
      const member = who ? f.resolve(who) : null;
      const end = date(args, 'date', todayUTC())!;
      const start = addDays(end, -6);
      const [goals, habits, logs] = await Promise.all([
        f.items<Goal>(['goal']),
        f.items<Habit>(['habit']),
        f.items<HabitLog>(['habit_log'], { 'data->>loggedDate': `gte.${start}` }),
      ]);
      const owned = (ownerId: string) => !member || ownerId === member.id || (ownerId === 'family' && !!member);
      return {
        goals: goals
          .map((r) => r.data)
          .filter((g) => g.status !== 'archived' && owned(g.ownerId))
          .map((g) => ({
            id: g.id,
            title: g.title,
            owner: f.name(g.ownerId),
            scope: g.scope,
            progress: `${g.currentValue}/${g.targetValue} ${g.unit}`.trim(),
            currentValue: g.currentValue,
            targetValue: g.targetValue,
            due: g.dueDate,
            status: g.status,
          })),
        habits: habits
          .map((r) => r.data)
          .filter((h) => owned(h.ownerId))
          .map((h) => ({
            id: h.id,
            title: h.title,
            owner: f.name(h.ownerId),
            target: `${h.targetCount}× ${h.targetFrequency}`,
            ...(h.linkedApp && LEARNING_APP_NAMES[h.linkedApp]
              ? { checksOffAutomatically: `after 5 minutes in ${LEARNING_APP_NAMES[h.linkedApp]}` }
              : {}),
            doneOn: logs
              .map((l) => l.data)
              .filter((l) => l.habitId === h.id && l.completed && l.loggedDate <= end)
              .map((l) => l.loggedDate)
              .sort(),
          })),
        habitWindow: { from: start, to: end },
      };
    },
  },
  {
    name: 'log_habit',
    title: 'Check off a habit',
    description: 'Mark one of your habits as done (or not done) for a day.',
    inputSchema: {
      type: 'object',
      properties: {
        habit: { type: 'string', description: 'The habit’s name (e.g. "Read 20 minutes") or its id.' },
        date: { type: 'string', description: `${DATE_HINT} Defaults to today (UTC).` },
        done: { type: 'boolean', description: 'Default true. Use false to undo.' },
      },
      required: ['habit'],
      additionalProperties: false,
    },
    annotations: write('Check off a habit', true),
    handler: async (f, args) => {
      const wanted = str(args, 'habit', { required: true, max: 200 })!;
      const day = date(args, 'date', todayUTC())!;
      const done = bool(args, 'done', true);
      const habit = findHabit(f, (await f.items<Habit>(['habit'])).map((r) => r.data), wanted);
      if (habit.ownerId !== f.me.id && !f.isParent) throw new ToolError('You can only check off your own habits.');
      const habitId = habit.id;
      const existing = (await f.items<HabitLog>(['habit_log'], { 'data->>habitId': `eq.${habitId}`, 'data->>loggedDate': `eq.${day}` }))[0];
      if (done && !existing) {
        const id = newId('hl');
        await f.save('habit_log', id, {
          id,
          habitId,
          familyId: f.membership.familyId,
          ownerId: habit.ownerId,
          loggedDate: day,
          completed: true,
          count: 1,
        } satisfies HabitLog);
      } else if (!done && existing) {
        await f.db.remove('fam_items', {
          family_id: `eq.${f.membership.familyId}`,
          kind: 'eq.habit_log',
          item_id: `eq.${existing.item_id}`,
        });
      }
      return { habit: habit.title, date: day, done };
    },
  },
  {
    name: 'update_goal_progress',
    title: 'Update goal progress',
    description: 'Set how far along a goal is. Reaching the target marks it complete.',
    inputSchema: {
      type: 'object',
      properties: {
        goal_id: { type: 'string' },
        current_value: { type: 'number', description: 'The new progress value (not an increment).' },
      },
      required: ['goal_id', 'current_value'],
      additionalProperties: false,
    },
    annotations: write('Update goal progress', true),
    handler: async (f, args) => {
      const id = str(args, 'goal_id', { required: true, max: 100 })!;
      const value = num(args, 'current_value', { min: 0, max: 1e9 })!;
      if (value === undefined) throw new ToolError('"current_value" is required.');
      const goal = await f.item<Goal>('goal', id);
      if (!goal) throw new ToolError(`No goal with id "${id}". Use list_goals_and_habits to find it.`);
      if (goal.ownerId !== f.me.id && goal.ownerId !== 'family' && !f.isParent) {
        throw new ToolError('You can only update your own goals or family goals.');
      }
      const isDone = value >= goal.targetValue;
      const next: Goal = {
        ...goal,
        currentValue: value,
        status: isDone ? 'completed' : 'active',
        completedAt: isDone ? goal.completedAt || nowISO() : undefined,
      };
      await f.save('goal', id, next);
      if (isDone && goal.status !== 'completed') {
        await f.activity('goal_completed', 'goal', `${f.me.displayName} achieved goal "${goal.title}"! 🎉`, id);
      }
      return { goal: goal.title, progress: `${value}/${goal.targetValue} ${goal.unit}`.trim(), status: next.status };
    },
  },
  {
    name: 'list_journal_entries',
    title: 'Read journal entries',
    description:
      'Read journal entries you are allowed to see: your own, entries shared with the family, and (for parents) entries shared with parents. Private entries by others are never returned.',
    inputSchema: {
      type: 'object',
      properties: {
        author: { type: 'string', description: 'A member’s name, or "me". Omit for all you can see.' },
        limit: { type: 'number', description: 'Default 10, max 50. Newest first.' },
      },
      additionalProperties: false,
    },
    annotations: read('Read journal entries'),
    handler: async (f, args) => {
      const who = str(args, 'author');
      const author = who ? f.resolve(who) : null;
      const limit = num(args, 'limit', { min: 1, max: 50, fallback: 10 })!;
      const entries = (await f.items<Journal>(['journal']))
        .map((r) => r.data)
        .filter((j) => !author || j.authorId === author.id)
        .sort((a, b) => b.entryDate.localeCompare(a.entryDate) || b.createdAt.localeCompare(a.createdAt))
        .slice(0, limit);
      return {
        entries: entries.map((j) => ({
          id: j.id,
          date: j.entryDate,
          author: f.name(j.authorId),
          sharedWith: j.visibility === 'private' ? 'only the author' : j.visibility === 'parent_accessible' ? 'parents' : 'family',
          mood: j.mood,
          content: j.content,
          highlights: j.highlights || undefined,
          learned: j.learned || undefined,
          gratitude: j.gratitude || undefined,
          tomorrow: j.tomorrowPriorities || undefined,
        })),
      };
    },
  },
  {
    name: 'write_journal_entry',
    title: 'Write a journal entry',
    description:
      'Add a journal entry as yourself. Entries are private unless you choose to share them with parents or the whole family. Only write what the user asked you to write.',
    inputSchema: {
      type: 'object',
      properties: {
        content: { type: 'string', description: 'The entry (max 5000 characters).' },
        date: { type: 'string', description: `${DATE_HINT} Defaults to today (UTC).` },
        mood: { type: 'string', enum: MOODS, description: 'Default "okay".' },
        visibility: { type: 'string', enum: [...VISIBILITIES], description: 'Default "private".' },
        gratitude: { type: 'string' },
        highlights: { type: 'string' },
        learned: { type: 'string' },
        tomorrow: { type: 'string', description: 'Priorities for tomorrow.' },
      },
      required: ['content'],
      additionalProperties: false,
    },
    annotations: write('Write a journal entry'),
    handler: async (f, args) => {
      const id = newId('j');
      const now = nowISO();
      const entry: Journal = {
        id,
        familyId: f.membership.familyId,
        authorId: f.me.id,
        entryDate: date(args, 'date', todayUTC())!,
        visibility: oneOf(args, 'visibility', VISIBILITIES, 'private')!,
        mood: oneOf(args, 'mood', MOODS, 'okay')!,
        energy: 3,
        content: str(args, 'content', { required: true, max: 5000 })!,
        highlights: str(args, 'highlights', { max: 2000 }) || '',
        learned: str(args, 'learned', { max: 2000 }) || '',
        gratitude: str(args, 'gratitude', { max: 2000 }) || '',
        tomorrowPriorities: str(args, 'tomorrow', { max: 2000 }) || '',
        createdAt: now,
        updatedAt: now,
      };
      await f.save('journal', id, entry, entry.visibility);
      await f.activity('journal_created', 'journal', `${f.me.displayName} created a journal entry`, id);
      return { created: { id, date: entry.entryDate, visibility: entry.visibility } };
    },
  },
  {
    name: 'read_messages',
    title: 'Read chat messages',
    description:
      'Read recent messages from the family group chat, or from your one-to-one chat with a member. One-to-one chats between other people are never visible.',
    inputSchema: {
      type: 'object',
      properties: {
        with: { type: 'string', description: '"family" for the group chat (default), or a member’s name for your one-to-one chat.' },
        limit: { type: 'number', description: 'Default 30, max 100. Returned oldest first.' },
      },
      additionalProperties: false,
    },
    annotations: read('Read chat messages'),
    handler: async (f, args) => {
      const conversation = conversationFor(f, str(args, 'with'));
      const limit = num(args, 'limit', { min: 1, max: 100, fallback: 30 })!;
      const rows = await f.db.select<{ sender_member: string; body: string; created_at: string }>(
        'fam_messages',
        {
          select: 'sender_member,body,created_at',
          family_id: `eq.${f.membership.familyId}`,
          conversation: `eq.${conversation}`,
          order: 'created_at.desc',
          limit: String(limit),
        },
        'read messages'
      );
      return {
        chat: conversation === 'family' ? `${f.familyName} (everyone)` : `you and ${f.name(dmOther(f, conversation))}`,
        messages: rows.reverse().map((m) => ({ from: m.sender_member === f.me.id ? 'you' : f.name(m.sender_member), at: m.created_at, text: m.body })),
      };
    },
  },
  {
    name: 'send_message',
    title: 'Send a chat message',
    description:
      'Send a chat message as yourself to the family group chat or to one member. Recipients may get a phone notification. Only send what the user asked you to send.',
    inputSchema: {
      type: 'object',
      properties: {
        to: { type: 'string', description: '"family" for everyone, or a member’s name.' },
        text: { type: 'string', description: 'The message (max 2000 characters).' },
      },
      required: ['to', 'text'],
      additionalProperties: false,
    },
    annotations: { ...write('Send a chat message'), openWorldHint: true },
    handler: async (f, args) => {
      const conversation = conversationFor(f, str(args, 'to', { required: true }));
      const text = str(args, 'text', { required: true, max: 2000 })!;
      const saved = await f.db.insert<{ id: string; created_at: string }>(
        'fam_messages',
        { family_id: f.membership.familyId, conversation, sender_member: f.me.id, body: text },
        'send this message'
      );
      return {
        sent: { to: conversation === 'family' ? 'the whole family' : f.name(dmOther(f, conversation)), at: saved?.created_at, text },
      };
    },
  },
];

function findHabit(f: Family, habits: Habit[], wanted: string): Habit {
  const byId = habits.find((h) => h.id === wanted);
  if (byId) return byId;
  const q = wanted.toLowerCase();
  // Prefer the caller's own habits when names are shared ("Read" for two kids).
  for (const pool of [habits.filter((h) => h.ownerId === f.me.id), habits]) {
    const exact = pool.filter((h) => h.title.toLowerCase() === q);
    if (exact.length === 1) return exact[0];
    const partial = pool.filter((h) => h.title.toLowerCase().includes(q));
    if (partial.length === 1) return partial[0];
    if (exact.length > 1 || partial.length > 1) {
      throw new ToolError(`More than one habit matches "${wanted}": ${partial.map((h) => `${h.title} (${f.name(h.ownerId)}, id ${h.id})`).join('; ')}. Pass the id.`);
    }
  }
  throw new ToolError(`No habit called "${wanted}". Use list_goals_and_habits to see them.`);
}

function conversationFor(f: Family, who?: string): string {
  if (!who || ['family', 'everyone', 'all', 'group'].includes(who.trim().toLowerCase())) return 'family';
  const m = f.resolve(who);
  if (m.id === f.me.id) throw new ToolError('You can’t message yourself. Use "family" or another member’s name.');
  return `dm:${[f.me.id, m.id].sort().join('|')}`;
}

function dmOther(f: Family, conversation: string): string {
  const [a, b] = conversation.slice(3).split('|');
  return a === f.me.id ? b : a;
}
