/// <reference types="vite/client" />
import { createClient } from '@supabase/supabase-js';

const DEFAULT_SUPABASE_URL = 'https://rqrncajjwzsvvguvglxq.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InJxcm5jYWpqd3pzdnZndXZnbHhxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODc5NDI2NTMsImV4cCI6MjEwMzUxODY1M30.hAAVzaDW6lUtVECVTUs5CSSRADMhLKOxAR01tYL_jdA';

const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env || {};
const supabaseUrl = env.VITE_SUPABASE_URL || DEFAULT_SUPABASE_URL;
const supabaseAnonKey = env.VITE_SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY;

export const ZEN_AUTH_ORIGIN = 'https://auth.zenstudios.io';
export const ZEN_STORAGE_KEY = 'zen-studios-auth';

const COOKIE_PREFIX = '__Secure-zen_sb';
const COOKIE_MAX_CHUNKS = 12;
const COOKIE_CHUNK_SIZE = 3000;
const COOKIE_MAX_AGE = 60 * 60 * 24 * 365;
const LEGACY_KEYS = [
  'zen-studios-auth',
  'sb-rqrncajjwzsvvguvglxq-auth-token',
  'zenhindi-supabase-auth',
];

function isProdZenDomain(): boolean {
  if (typeof window === 'undefined' || !window.location) return false;
  const host = (window.location.hostname || '').toLowerCase();
  return (
    window.location.protocol === 'https:' &&
    (host === 'zenstudios.io' || host.endsWith('.zenstudios.io'))
  );
}

function parseCookies(): Record<string, string> {
  if (typeof document === 'undefined') return {};
  const out: Record<string, string> = {};
  for (const part of document.cookie.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      out[part.slice(0, idx).trim()] = part.slice(idx + 1).trim();
    }
  }
  return out;
}

function writeCookieChunks(value: string): void {
  if (typeof document === 'undefined' || !isProdZenDomain()) return;
  const encoded = encodeURIComponent(value);
  let idx = 0;
  for (let offset = 0; offset < encoded.length && idx < COOKIE_MAX_CHUNKS; offset += COOKIE_CHUNK_SIZE) {
    const slice = encoded.slice(offset, offset + COOKIE_CHUNK_SIZE);
    document.cookie = `${COOKIE_PREFIX}.${idx}=${slice}; Domain=.zenstudios.io; Path=/; Secure; SameSite=Lax; Max-Age=${COOKIE_MAX_AGE}`;
    idx++;
  }
  for (let i = idx; i < COOKIE_MAX_CHUNKS; i++) {
    document.cookie = `${COOKIE_PREFIX}.${i}=; Domain=.zenstudios.io; Path=/; Secure; SameSite=Lax; Max-Age=0`;
  }
}

export const zenCookieStorage = {
  getItem(key: string): string | null {
    if (typeof window === 'undefined') return null;
    if (isProdZenDomain()) {
      const cookies = parseCookies();
      let combined = '';
      for (let i = 0; i < COOKIE_MAX_CHUNKS; i++) {
        const chunk = cookies[`${COOKIE_PREFIX}.${i}`];
        if (chunk === undefined) break;
        combined += chunk;
      }
      if (combined) {
        try {
          return decodeURIComponent(combined);
        } catch {
          return null;
        }
      }
      for (const legacyKey of [key, ...LEGACY_KEYS]) {
        try {
          const val = window.localStorage.getItem(legacyKey);
          if (val) {
            writeCookieChunks(val);
            return val;
          }
        } catch {
          // Ignore storage error
        }
      }
      return null;
    }

    for (const candidate of [key, ...LEGACY_KEYS]) {
      try {
        const val = window.localStorage.getItem(candidate);
        if (val) return val;
      } catch {
        // Ignore storage error
      }
    }
    return null;
  },

  setItem(key: string, value: string): void {
    if (typeof window === 'undefined') return;
    writeCookieChunks(value);
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // Ignore quota errors
    }
  },

  removeItem(key: string): void {
    if (typeof window === 'undefined') return;
    if (isProdZenDomain() && typeof document !== 'undefined') {
      for (let i = 0; i < COOKIE_MAX_CHUNKS; i++) {
        document.cookie = `${COOKIE_PREFIX}.${i}=; Domain=.zenstudios.io; Path=/; Secure; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`;
        document.cookie = `${COOKIE_PREFIX}.${i}=; Path=/; Secure; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`;
      }
    }
    const keysToRemove = new Set([key, ...LEGACY_KEYS]);
    try {
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (k && k.startsWith('sb-')) keysToRemove.add(k);
      }
    } catch {
      // Ignore storage error
    }
    for (const k of keysToRemove) {
      try {
        window.localStorage.removeItem(k);
      } catch {
        // Ignore storage error
      }
    }
  },
};

export const isSupabaseConfigured = Boolean(
  supabaseUrl && supabaseAnonKey && supabaseUrl !== 'https://placeholder.supabase.co'
);

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    storageKey: ZEN_STORAGE_KEY,
    storage: zenCookieStorage,
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

export const APP_NAME = 'Functional Family';

/** Zen Auth sign-in page; it returns the user here with a session cookie shared by all Zen apps. */
export function getZenAuthUrl(returnTo?: string): string {
  const redirectTo =
    returnTo ||
    (typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin + window.location.search
      : 'https://functionalfamily.zenstudios.io');
  const u = new URL(ZEN_AUTH_ORIGIN + '/');
  u.searchParams.set('redirect_to', redirectTo);
  u.searchParams.set('app', APP_NAME);
  return u.toString();
}

export async function signOutSupabase() {
  try {
    await supabase.auth.signOut({ scope: 'local' });
  } catch {
    // Local state is cleared by the caller either way.
  }
}
