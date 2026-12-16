// Minimal Supabase REST client that always acts as the signed-in person:
// every request carries their access token, so row-level security applies.

export interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  PUBLIC_ORIGIN?: string;
}

export class ToolError extends Error {}

export interface Membership {
  familyId: string;
  memberId: string;
  role: 'parent' | 'member';
}

export class Db {
  private env: Env;
  private token: string;

  constructor(env: Env, token: string) {
    this.env = env;
    this.token = token;
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return {
      apikey: this.env.SUPABASE_ANON_KEY,
      Authorization: `Bearer ${this.token}`,
      'Content-Type': 'application/json',
      ...extra,
    };
  }

  private async check(res: Response, what: string) {
    if (res.ok) return;
    const body = await res.text().catch(() => '');
    if (res.status === 401 || res.status === 403) throw new ToolError(`Not allowed to ${what}.`);
    let message = body;
    try {
      message = (JSON.parse(body) as { message?: string }).message || body;
    } catch {
      // not JSON
    }
    throw new Error(`Supabase ${res.status} while trying to ${what}: ${message.slice(0, 200)}`);
  }

  async select<T>(table: string, query: Record<string, string>, what = `read ${table}`): Promise<T[]> {
    const url = new URL(`${this.env.SUPABASE_URL}/rest/v1/${table}`);
    for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
    const res = await fetch(url, { headers: this.headers() });
    await this.check(res, what);
    return (await res.json()) as T[];
  }

  async upsert(table: string, rows: unknown[], onConflict: string, what = `save to ${table}`): Promise<void> {
    const url = new URL(`${this.env.SUPABASE_URL}/rest/v1/${table}`);
    url.searchParams.set('on_conflict', onConflict);
    const res = await fetch(url, {
      method: 'POST',
      headers: this.headers({ Prefer: 'resolution=merge-duplicates,return=minimal' }),
      body: JSON.stringify(rows),
    });
    await this.check(res, what);
  }

  async insert<T>(table: string, row: unknown, what = `save to ${table}`): Promise<T> {
    const res = await fetch(`${this.env.SUPABASE_URL}/rest/v1/${table}`, {
      method: 'POST',
      headers: this.headers({ Prefer: 'return=representation' }),
      body: JSON.stringify(row),
    });
    await this.check(res, what);
    return ((await res.json()) as T[])[0];
  }

  async remove(table: string, query: Record<string, string>, what = `delete from ${table}`): Promise<void> {
    const url = new URL(`${this.env.SUPABASE_URL}/rest/v1/${table}`);
    for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
    const res = await fetch(url, { method: 'DELETE', headers: this.headers({ Prefer: 'return=minimal' }) });
    await this.check(res, what);
  }
}

// ---- Token check ---------------------------------------------------------------

const userCache = new Map<string, { userId: string; email: string; until: number }>();

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Returns the signed-in user for a Supabase access token, or null if it isn't valid. */
export async function verifyToken(env: Env, token: string): Promise<{ userId: string; email: string } | null> {
  const key = await sha256(token);
  const cached = userCache.get(key);
  if (cached && cached.until > Date.now()) return cached;
  const res = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return null;
  const user = (await res.json()) as { id?: string; email?: string };
  if (!user.id) return null;
  const entry = { userId: user.id, email: user.email || '', until: Date.now() + 60_000 };
  if (userCache.size > 500) userCache.clear();
  userCache.set(key, entry);
  return entry;
}
