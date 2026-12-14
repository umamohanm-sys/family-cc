import React, { useMemo, useState } from 'react';
import { Eye, Home, Lock, Save, Sparkles, Trash2, Users } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { JournalVisibility, MoodType } from '../types';
import { formatFriendlyDate, todayISO } from '../utils/dateUtils';

const MOODS: { id: MoodType; label: string }[] = [
  { id: 'amazing', label: 'Amazing' },
  { id: 'good', label: 'Good' },
  { id: 'okay', label: 'Okay' },
  { id: 'tired', label: 'Tired' },
  { id: 'stressed', label: 'Stressed' },
];

export const JournalView: React.FC = () => {
  const {
    state,
    currentMember,
    getVisibleJournalEntries,
    saveJournalEntry,
    deleteJournalEntry,
  } = useApp();

  const [selectedDate, setSelectedDate] = useState(todayISO());
  const [tab, setTab] = useState<'write' | 'history' | 'shared'>('write');

  const visibleEntries = useMemo(
    () => getVisibleJournalEntries(currentMember),
    [getVisibleJournalEntries, currentMember]
  );

  const myEntries = useMemo(
    () =>
      visibleEntries
        .filter((j) => j.authorId === currentMember.id)
        .sort((a, b) => b.entryDate.localeCompare(a.entryDate)),
    [visibleEntries, currentMember.id]
  );

  const familySharedEntries = useMemo(
    () =>
      visibleEntries
        .filter((j) => j.authorId !== currentMember.id)
        .sort((a, b) => b.entryDate.localeCompare(a.entryDate)),
    [visibleEntries, currentMember.id]
  );

  const existingForDate = myEntries.find((j) => j.entryDate === selectedDate);

  const [visibility, setVisibility] = useState<JournalVisibility>(
    existingForDate?.visibility || 'private'
  );
  const [mood, setMood] = useState<MoodType>(existingForDate?.mood || 'good');
  const [energy, setEnergy] = useState<number>(existingForDate?.energy || 4);
  const [content, setContent] = useState(existingForDate?.content || '');
  const [highlights, setHighlights] = useState(existingForDate?.highlights || '');
  const [learned, setLearned] = useState(existingForDate?.learned || '');
  const [gratitude, setGratitude] = useState(existingForDate?.gratitude || '');
  const [tomorrowPriorities, setTomorrowPriorities] = useState(
    existingForDate?.tomorrowPriorities || ''
  );
  const [savedToast, setSavedToast] = useState(false);
  const [showMore, setShowMore] = useState(
    Boolean(existingForDate?.highlights || existingForDate?.learned || existingForDate?.gratitude || existingForDate?.tomorrowPriorities)
  );

  const loadDate = (dateStr: string) => {
    setSelectedDate(dateStr);
    const found = myEntries.find((j) => j.entryDate === dateStr);
    setVisibility(found?.visibility || 'private');
    setMood(found?.mood || 'good');
    setEnergy(found?.energy || 4);
    setContent(found?.content || '');
    setHighlights(found?.highlights || '');
    setLearned(found?.learned || '');
    setGratitude(found?.gratitude || '');
    setTomorrowPriorities(found?.tomorrowPriorities || '');
    setShowMore(Boolean(found?.highlights || found?.learned || found?.gratitude || found?.tomorrowPriorities));
    setTab('write');
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    saveJournalEntry({
      id: existingForDate?.id,
      authorId: currentMember.id,
      entryDate: selectedDate,
      visibility,
      mood,
      energy,
      content,
      highlights,
      learned,
      gratitude,
      tomorrowPriorities,
    });
    setSavedToast(true);
    setTimeout(() => setSavedToast(false), 2500);
  };

  return (
    <div className="space-y-5 max-w-4xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h1 className="text-3xl font-extrabold">Journal</h1>
          <p className="text-sm text-slate-500 mt-1">Private unless you share it.</p>
        </div>
        <div className="seg" role="group" aria-label="Journal view">
          {[
            { id: 'write', label: 'Write' },
            { id: 'history', label: 'Mine' },
            { id: 'shared', label: 'Shared' },
          ].map((t) => (
            <button key={t.id} aria-pressed={tab === t.id} onClick={() => setTab(t.id as typeof tab)}>
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'write' && (
        <form
          onSubmit={handleSave}
          className="surface-card p-6 space-y-5"
        >
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-stone-100">
            <div className="flex items-center gap-2">
              
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => loadDate(e.target.value)}
                aria-label="Entry date"
                className="px-3 py-2 border border-slate-300 bg-white text-sm font-semibold tabular-nums"
              />
            </div>

            <div className="seg" role="group" aria-label="Who can read this">
              {(
                [
                  { id: 'private', label: 'Only me', icon: Lock },
                  { id: 'parent_accessible', label: 'Parents', icon: Users },
                  { id: 'family_shared', label: 'Family', icon: Home },
                ] as const
              ).map((v) => {
                const Icon = v.icon;
                return (
                  <button
                    type="button"
                    key={v.id}
                    aria-pressed={visibility === v.id}
                    onClick={() => setVisibility(v.id)}
                    className="inline-flex items-center gap-1.5"
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {v.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="text-sm font-semibold mb-2">How was today?</div>
            <div className="flex flex-wrap gap-2">
              {MOODS.map((m) => (
                <button
                  type="button"
                  key={m.id}
                  aria-pressed={mood === m.id}
                  onClick={() => setMood(m.id)}
                  className={`btn-tactile px-4 py-2 rounded-full text-sm font-medium ${
                    mood === m.id ? 'bg-zen-ink text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label htmlFor="journal-content" className="block text-sm font-semibold mb-2">
              Reflection
            </label>
            <textarea
              id="journal-content"
              rows={5}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Write freely about your day…"
              className="w-full px-4 py-3 border border-slate-300 bg-slate-50 text-sm leading-relaxed"
            />
          </div>

          <button
            type="button"
            onClick={() => setShowMore((v) => !v)}
            aria-expanded={showMore}
            className="text-sm font-semibold accent-text hover:underline underline-offset-4"
          >
            {showMore ? 'Fewer prompts' : 'More prompts'}
          </button>

          {showMore && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-stone-600 mb-1">
                Highlight
              </label>
              <input
                value={highlights}
                onChange={(e) => setHighlights(e.target.value)}
                placeholder="Best moment of the day..."
                className="w-full px-3.5 py-2 rounded-2xl border border-slate-200 bg-slate-50 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-600 mb-1">
                Learned
              </label>
              <input
                value={learned}
                onChange={(e) => setLearned(e.target.value)}
                placeholder="A new skill, fact, or insight..."
                className="w-full px-3.5 py-2 rounded-2xl border border-slate-200 bg-slate-50 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-600 mb-1">
                Grateful For
              </label>
              <input
                value={gratitude}
                onChange={(e) => setGratitude(e.target.value)}
                placeholder="Who or what are you thankful for?"
                className="w-full px-3.5 py-2 rounded-2xl border border-slate-200 bg-slate-50 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-600 mb-1">
                Tomorrow
              </label>
              <input
                value={tomorrowPriorities}
                onChange={(e) => setTomorrowPriorities(e.target.value)}
                placeholder="Top 1–2 things for tomorrow..."
                className="w-full px-3.5 py-2 rounded-2xl border border-slate-200 bg-slate-50 text-sm"
              />
            </div>
          </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-1">
            {savedToast && (
              <span className="text-sm font-semibold text-teal-700 flex items-center gap-1" role="status">
                <Sparkles className="w-4 h-4" /> Saved
              </span>
            )}
            <button type="submit" className="btn-tactile accent-bg px-6 py-2.5 text-sm font-semibold inline-flex items-center gap-1.5">
              <Save className="w-4 h-4" /> Save
            </button>
          </div>
        </form>
      )}

      {tab === 'history' && (
        <div className="space-y-3">
          {myEntries.length === 0 ? (
            <div className="surface-card rounded-2xl p-8 text-center text-sm text-slate-500">
              No journal entries yet. Start writing today.
            </div>
          ) : (
            myEntries.map((entry) => (
              <div
                key={entry.id}
                className="surface-card rounded-2xl p-5 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold">{formatFriendlyDate(entry.entryDate)}</span>
                    <span className="text-xs px-2 py-0.5 rounded-full bg-[#F4F2ED] capitalize">
                      {entry.mood}
                    </span>
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-zen-sand text-slate-700 font-medium capitalize">
                      {entry.visibility.replace('_', ' ')}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => loadDate(entry.entryDate)}
                      className="text-xs font-semibold accent-text hover:underline"
                    >
                      Edit
                    </button>
                    <button
                      onClick={() => deleteJournalEntry(entry.id)}
                      className="text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                {entry.content && (
                  <p className="text-sm text-stone-700 max-w-[68ch] leading-relaxed">
                    {entry.content}
                  </p>
                )}
                {entry.highlights && (
                  <p className="text-xs text-slate-500">Highlight: {entry.highlights}</p>
                )}
                {entry.gratitude && (
                  <p className="text-xs text-slate-500">Gratitude: {entry.gratitude}</p>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'shared' && (
        <div className="space-y-3">
          {familySharedEntries.length === 0 ? (
            <div className="surface-card rounded-2xl p-8 text-center text-sm text-slate-500">
              No shared family journal entries visible to you yet.
            </div>
          ) : (
            familySharedEntries.map((entry) => {
              const author = state.members.find((m) => m.id === entry.authorId);
              return (
                <div
                  key={entry.id}
                  className="surface-card rounded-2xl p-5 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold text-white"
                        style={{ backgroundColor: author?.avatarColor || '#D9572B' }}
                      >
                        {author?.displayName.slice(0, 2).toUpperCase()}
                      </span>
                      <span className="text-sm font-bold">{author?.displayName}</span>
                      <span className="text-xs text-slate-400">
                        · {formatFriendlyDate(entry.entryDate)}
                      </span>
                    </div>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-zen-sand text-slate-700 font-semibold flex items-center gap-1 capitalize">
                      <Eye className="w-3 h-3" /> {entry.visibility.replace('_', ' ')}
                    </span>
                  </div>
                  {entry.content && (
                    <p className="text-sm text-stone-700 max-w-[68ch] leading-relaxed">
                      {entry.content}
                    </p>
                  )}
                  {entry.highlights && (
                    <p className="text-xs text-slate-500">Highlight: {entry.highlights}</p>
                  )}
                  {entry.gratitude && (
                    <p className="text-xs text-slate-500">Gratitude: {entry.gratitude}</p>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};
