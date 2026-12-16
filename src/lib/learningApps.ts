// Zen Studios learning apps that can check off a habit automatically. Each app
// reports active minutes to Supabase (zen_track_usage); 5 minutes in a day ticks
// every habit linked to it (see supabase/learning.sql).
import { useEffect, useState } from 'react';
import { supabase } from './supabase';

export type LearningAppId = 'learntamil' | 'learnhindi' | 'learntelugu' | 'learnkannada' | 'learncoding' | 'testme';

export interface LearningApp {
  id: LearningAppId;
  name: string;
  url: string;
  habit: string;
  icon: string;
}

export const LEARNING_APPS: LearningApp[] = [
  { id: 'learntamil', name: 'Learn Tamil', url: 'https://learntamil.zenstudios.io', habit: 'Practise Tamil', icon: 'அ' },
  { id: 'learnhindi', name: 'Learn Hindi', url: 'https://learnhindi.zenstudios.io', habit: 'Practise Hindi', icon: 'अ' },
  { id: 'learntelugu', name: 'Learn Telugu', url: 'https://learntelugu.zenstudios.io', habit: 'Practise Telugu', icon: 'అ' },
  { id: 'learnkannada', name: 'Learn Kannada', url: 'https://learnkannada.zenstudios.io', habit: 'Practise Kannada', icon: 'ಅ' },
  { id: 'learncoding', name: 'Zen Code', url: 'https://learncoding.zenstudios.io', habit: 'Practise coding', icon: '💻' },
  { id: 'testme', name: 'Zen Test', url: 'https://testme.zenstudios.io', habit: 'Study with Zen Test', icon: '🧠' },
];

export const AUTO_MINUTES = 5;

export const learningApp = (id?: string) => LEARNING_APPS.find((a) => a.id === id);

// ---- Today's minutes per app, shared by every component that asks --------------

type Usage = Partial<Record<LearningAppId, number>>; // seconds today
let usage: Usage = {};
let lastFetch = 0;
let inFlight: Promise<void> | null = null;
const listeners = new Set<(u: Usage) => void>();

/** Ticks any linked habit that has reached 5 minutes today and refreshes today's minutes. */
export function syncLearningHabits(day: string, force = false): Promise<void> {
  if (inFlight) return inFlight;
  if (!force && Date.now() - lastFetch < 60_000) return Promise.resolve();
  inFlight = (async () => {
    try {
      const { data, error } = await supabase.rpc('fam_sync_learning_habits', { p_day: day });
      if (error || !Array.isArray(data)) return;
      const next: Usage = {};
      for (const row of data as { app: LearningAppId; seconds: number }[]) next[row.app] = row.seconds;
      usage = next;
      lastFetch = Date.now();
      listeners.forEach((l) => l(usage));
    } catch {
      // offline: try again next time
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

/**
 * Today's learning minutes for the signed-in person. Pass enabled=false in demo mode.
 * Refreshes when the app comes back to the foreground and once a minute while open.
 */
export function useLearningUsage(day: string, enabled: boolean): Usage {
  const [state, setState] = useState<Usage>(usage);
  useEffect(() => {
    if (!enabled) return;
    listeners.add(setState);
    void syncLearningHabits(day, true);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void syncLearningHabits(day);
    };
    document.addEventListener('visibilitychange', onVisible);
    const timer = window.setInterval(onVisible, 60_000);
    return () => {
      listeners.delete(setState);
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(timer);
    };
  }, [day, enabled]);
  return enabled ? state : {};
}
