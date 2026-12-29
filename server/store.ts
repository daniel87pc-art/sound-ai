import fs from 'node:fs';
import path from 'node:path';
import { hashPassword, randomToken } from './crypto.js';

export type AccessMode = 'team' | 'all' | 'none';

export interface PronEntry { word: string; say: string }

export interface ClientRec { id: string; name: string; hash: string; gemini?: string; eleven?: string }

export interface Settings {
  enabled: boolean;
  access: AccessMode;
  teamToken: string;
  dailyLimit: number;
  usage: { date: string; count: number };
  keys: { gemini: string | null; elevenlabs: string | null }; // encrypted
  adminHash: string;
  tokenVersion: number;
  ttsModel: string;
  textModel: string;
  publicUrl: string;
  dictionary: PronEntry[];
  elevenModel: string;
  /** Named clients, each with their own API keys and password. Survives restarts through the SOUNDAI_CLIENTS secret. */
  clients?: ClientRec[];
  /** Used only when no APP_SECRET env var is set (for example on AI Studio hosting). */
  appSecret?: string;
  schema?: number;
}

/**
 * Settings are the ONLY thing the server keeps. No user text or audio is ever stored.
 * Local: a JSON file under ./data. AI Studio (firebase-applet-config.json present): one encrypted Firestore document.
 * Cloud Run runs a single instance (--max-instances 1), so the in-memory copy is the truth.
 */
const APPLET_CONFIG = path.resolve(process.cwd(), 'firebase-applet-config.json');
let USE_FIRESTORE = fs.existsSync(APPLET_CONFIG);
const DATA_DIR = path.resolve(process.cwd(), 'data');
const FILE = path.join(DATA_DIR, 'settings.json');

let cache: Settings | null = null;
let remote: { save: (s: Settings) => Promise<void> } | null = null;

/**
 * Defaults. On hosts that reset their disk (AI Studio), the important values can be fixed with
 * environment secrets, so they survive every restart:
 * SYSTEM_ENABLED=false, ACCESS_MODE=team|all|none, TEAM_CODE, DAILY_LIMIT, PUBLIC_URL, TTS_MODEL, ELEVEN_MODEL.
 */
function defaults(adminPassword: string | undefined): Settings {
  const env = process.env;
  const access = ['team', 'all', 'none'].includes(env.ACCESS_MODE || '') ? (env.ACCESS_MODE as AccessMode) : 'none';
  const limit = Number(env.DAILY_LIMIT);
  return {
    enabled: (env.SYSTEM_ENABLED || '').toLowerCase() !== 'false',
    access,
    teamToken: env.TEAM_CODE || randomToken(6).replace(/[-_]/g, 'x').slice(0, 8).toUpperCase(),
    dailyLimit: Number.isFinite(limit) && limit >= 0 && env.DAILY_LIMIT !== undefined ? Math.floor(limit) : 300,
    usage: { date: today(), count: 0 },
    keys: { gemini: null, elevenlabs: null },
    // Empty hash = no admin yet: the first visit to the settings asks to create the password.
    adminHash: adminPassword ? hashPassword(adminPassword) : '',
    tokenVersion: 1,
    ttsModel: env.TTS_MODEL || 'gemini-3.1-flash-tts-preview',
    elevenModel: env.ELEVEN_MODEL || 'eleven_v3',
    textModel: 'gemini-3.8-flash',
    publicUrl: env.PUBLIC_URL || '',
    dictionary: [],
    schema: 2,
  };
}

export function today(): string {
  // Israel local date, so the daily limit resets at local midnight.
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
}

/**
 * Encryption key for stored settings: APP_SECRET, else the server's own GEMINI_API_KEY
 * (on AI Studio it is a stable server-side secret). Empty = not available yet.
 */
function withTimeout<T>(p: Promise<T>, ms: number, msg: string): Promise<T> {
  return Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error(msg)), ms))]);
}

export function envSecret(): string {
  const a = process.env.APP_SECRET || '';
  if (a.length >= 16) return a;
  return process.env.GEMINI_API_KEY || '';
}

/**
 * Loads settings once at startup. Returns true when they were created now (first run).
 * With firebase-applet-config.json (AI Studio Firebase integration) the settings live in ONE Firestore
 * document, soundai/settings, as a single AES-256-GCM blob: unreadable and unforgeable without the
 * server's secret, so it is safe even though the Firestore web config is public.
 */
export async function initStore(adminPassword: string | undefined, encryptFn?: (s: string) => string, decryptFn?: (s: string) => string): Promise<boolean> {
  let stored: Partial<Settings> | null = null;
  if (USE_FIRESTORE && encryptFn && decryptFn) {
    try {
      const cfg = JSON.parse(fs.readFileSync(APPLET_CONFIG, 'utf8'));
      const { initializeApp } = await import('firebase/app');
      const { initializeFirestore, doc, getDoc, setDoc } = await import('firebase/firestore');
      const fbApp = initializeApp(cfg);
      // Long polling works through proxies that block gRPC streams.
      const db = initializeFirestore(fbApp, { experimentalForceLongPolling: true }, cfg.firestoreDatabaseId || '(default)');
      const ref = doc(db, 'soundai', 'settings');
      remote = {
        save: async (data: Settings) => { await withTimeout(setDoc(ref, { blob: encryptFn(JSON.stringify(data)), at: Date.now() }), 15000, 'Firestore write timed out'); },
      };
      const snap = await withTimeout(getDoc(ref), 15000, 'Firestore read timed out');
      const blob = snap.exists() ? (snap.data() as { blob?: string }).blob : undefined;
      if (blob) {
        try { stored = JSON.parse(decryptFn(blob)); }
        catch { console.error('Stored settings could not be decrypted (secret changed or data tampered). Starting fresh.'); }
      }
      console.log('Settings storage: Firestore');
    } catch (e) {
      console.error('Firestore not reachable, falling back to a local file:', e instanceof Error ? e.message : e);
      remote = null;
      USE_FIRESTORE = false;
    }
  } else {
    USE_FIRESTORE = false;
  }
  if (!USE_FIRESTORE && fs.existsSync(FILE)) {
    stored = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  }
  if (stored) {
    cache = { ...defaults(undefined), ...stored } as Settings;
    if ((cache.schema || 1) < 2) {
      // v2: back to the TTS model of the previous system (better Hebrew).
      cache = { ...cache, ttsModel: 'gemini-3.1-flash-tts-preview', schema: 2 };
      await persist(cache);
    }
    return false;
  }
  cache = defaults(adminPassword);
  await persist(cache);
  return true;
}

/** APP_SECRET / server key, or (local file mode only) a random one kept in the settings. */
export function resolveSecret(): string {
  const env = envSecret();
  if (env) return env;
  const s = getSettings();
  if (s.appSecret) return s.appSecret;
  const appSecret = randomToken(32);
  updateSettings({ appSecret });
  return appSecret;
}

export function getSettings(): Settings {
  if (!cache) throw new Error('Settings not loaded');
  return cache;
}

async function persist(s: Settings) {
  if (USE_FIRESTORE && remote) {
    await remote.save(s);
    return;
  }
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(s, null, 2), 'utf8');
  fs.renameSync(tmp, FILE);
}

let chain: Promise<void> = Promise.resolve();
export function saveSettings(s: Settings) {
  cache = s;
  // Writes go out one after another, so an older write never lands after a newer one.
  chain = chain.then(() => persist(s)).catch((e) => console.error('Saving settings failed:', e));
}

export function updateSettings(patch: Partial<Settings>): Settings {
  const next = { ...getSettings(), ...patch };
  saveSettings(next);
  return next;
}

/** Counts generations on the system keys. Returns false when the daily limit is reached. */
export function consumeQuota(units: number): boolean {
  const s = getSettings();
  const d = today();
  const usage = s.usage.date === d ? { ...s.usage } : { date: d, count: 0 };
  if (s.dailyLimit > 0 && usage.count + units > s.dailyLimit) return false;
  usage.count += units;
  updateSettings({ usage });
  return true;
}

/** Gives back units when a generation on the system keys failed. */
export function refundQuota(units: number) {
  const s = getSettings();
  if (s.usage.date !== today() || units <= 0) return;
  updateSettings({ usage: { date: s.usage.date, count: Math.max(0, s.usage.count - units) } });
}

export function usageToday(): number {
  const s = getSettings();
  return s.usage.date === today() ? s.usage.count : 0;
}
