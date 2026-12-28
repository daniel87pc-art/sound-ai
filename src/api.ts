/** Everything the browser remembers lives here, in localStorage only. Nothing user-made is sent to be stored. */
const K = {
  admin: 'sa_admin_token',
  team: 'sa_team_token',
  gemini: 'sa_user_key_gemini',
  prefs: 'sa_prefs',
};

function get(k: string): string { try { return localStorage.getItem(k) || ''; } catch { return ''; } }
function set(k: string, v: string) { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch { /* storage blocked */ } }

export const local = {
  adminToken: () => get(K.admin),
  setAdminToken: (v: string) => set(K.admin, v),
  teamToken: () => get(K.team),
  setTeamToken: (v: string) => set(K.team, v),
  userGeminiKey: () => get(K.gemini),
  setUserGeminiKey: (v: string) => set(K.gemini, v.trim()),
  prefs<T>(fallback: T): T { try { return { ...fallback, ...JSON.parse(get(K.prefs) || '{}') }; } catch { return fallback; } },
  setPrefs: (v: unknown) => set(K.prefs, JSON.stringify(v)),
};

/** Picks up ?team=... from the link, keeps it, and removes it from the address bar. */
export function captureTeamToken() {
  const url = new URL(window.location.href);
  const t = url.searchParams.get('team');
  if (t) {
    local.setTeamToken(t);
    url.searchParams.delete('team');
    window.history.replaceState(null, '', url.pathname + (url.search ? url.search : '') + url.hash);
  }
}

export class HttpError extends Error {
  constructor(public status: number, message: string, public code: string) { super(message); }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const admin = local.adminToken();
  const team = local.teamToken();
  const key = local.userGeminiKey();
  if (admin) headers['x-admin-token'] = admin;
  if (team) headers['x-team-token'] = team;
  if (key) headers['x-user-key-gemini'] = key;
  const res = await fetch(path, {
    method: opts.method || (opts.body ? 'POST' : 'GET'),
    headers,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  let data: any = null;
  try { data = await res.json(); } catch { /* empty */ }
  if (!res.ok) throw new HttpError(res.status, data?.error || 'שגיאה בתקשורת עם השרת.', data?.code || 'HTTP');
  return data as T;
}

export interface Status {
  enabled: boolean;
  isAdmin: boolean;
  canUseSystem: boolean;
  systemEngines: { gemini: boolean; elevenlabs: boolean };
  dictionary: { word: string; say: string }[];
  publicUrl: string;
  needsSetup: boolean;
}
