/** Everything the browser remembers lives here, in localStorage only. Nothing user-made is sent to be stored. */
const K = {
  admin: 'sa_admin_token',
  team: 'sa_team_token',
  client: 'sa_client_token',
  gemini: 'sa_user_key_gemini',
  eleven: 'sa_user_key_eleven',
  prefs: 'sa_prefs',
  favs: 'sa_fav_voices',
  styles: 'sa_styles',
};

function get(k: string): string { try { return localStorage.getItem(k) || ''; } catch { return ''; } }
function set(k: string, v: string) { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch { /* storage blocked */ } }
function getJson<T>(k: string, fallback: T): T { try { return JSON.parse(get(k)) ?? fallback; } catch { return fallback; } }

export interface SavedStyle {
  id: string;
  name: string;
  engine: Engine;
  voice: string;
  voiceLabel: string;
  style: string;
  stability: number;
  similarity: number;
  exaggeration: number;
  speed: number;
  gainDb: number;
  trim: boolean;
  normalize: boolean;
  isDefault?: boolean;
}

export type Engine = 'gemini' | 'eleven';

export const local = {
  adminToken: () => get(K.admin),
  setAdminToken: (v: string) => set(K.admin, v),
  teamToken: () => get(K.team),
  setTeamToken: (v: string) => set(K.team, v.trim()),
  clientToken: () => get(K.client),
  setClientToken: (v: string) => set(K.client, v),
  userKey: (e: Engine) => get(e === 'gemini' ? K.gemini : K.eleven),
  setUserKey: (e: Engine, v: string) => set(e === 'gemini' ? K.gemini : K.eleven, v.trim()),
  prefs<T>(fallback: T): T { try { return { ...fallback, ...JSON.parse(get(K.prefs) || '{}') }; } catch { return fallback; } },
  setPrefs: (v: unknown) => set(K.prefs, JSON.stringify(v)),
  favs: (): string[] => getJson<string[]>(K.favs, []),
  setFavs: (v: string[]) => set(K.favs, JSON.stringify(v)),
  styles: (): SavedStyle[] => getJson<SavedStyle[]>(K.styles, []),
  setStyles: (v: SavedStyle[]) => set(K.styles, JSON.stringify(v)),
  clearAll: () => Object.values(K).forEach((k) => set(k, '')),
};

/** Picks up ?team=... from the link (when the host passes it), keeps it, and removes it from the address bar. */
export function captureTeamToken() {
  try {
    const url = new URL(window.location.href);
    const t = url.searchParams.get('team');
    if (t) {
      local.setTeamToken(t);
      url.searchParams.delete('team');
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    }
  } catch { /* ignore */ }
}

export class HttpError extends Error {
  constructor(public status: number, message: string, public code: string) { super(message); }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const add = (h: string, v: string) => { if (v) headers[h] = v; };
  add('x-admin-token', local.adminToken());
  add('x-team-token', local.teamToken());
  add('x-client-token', local.clientToken());
  add('x-user-key-gemini', local.userKey('gemini'));
  add('x-user-key-eleven', local.userKey('eleven'));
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
  client: { name: string } | null;
  clientEngines: { gemini: boolean; elevenlabs: boolean };
  hasClients: boolean;
}
