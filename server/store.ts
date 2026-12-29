import fs from 'node:fs';
import path from 'node:path';
import { hashPassword, randomToken } from './crypto.js';

export type AccessMode = 'team' | 'all' | 'none';

export interface PronEntry { word: string; say: string }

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
  /** Used only when no APP_SECRET env var is set (for example on AI Studio hosting). */
  appSecret?: string;
  schema?: number;
}

/**
 * Settings are the ONLY thing the server keeps. No user text or audio is ever stored.
 * Local: a JSON file under ./data. Cloud Run (STORE=firestore): one Firestore document.
 * Cloud Run runs a single instance (--max-instances 1), so the in-memory copy is the truth.
 */
const APPLET_CONFIG = path.resolve(process.cwd(), 'firebase-applet-config.json');
let USE_FIRESTORE = process.env.STORE === 'firestore' || fs.existsSync(APPLET_CONFIG);
const DATA_DIR = path.resolve(process.cwd(), 'data');
const FILE = path.join(DATA_DIR, 'settings.json');

let cache: Settings | null = null;
let fsDoc: any = null; // Firestore DocumentReference

function defaults(adminPassword: string | undefined): Settings {
  return {
    enabled: true,
    access: 'team',
    teamToken: randomToken(),
    dailyLimit: 300,
    usage: { date: today(), count: 0 },
    keys: { gemini: null, elevenlabs: null },
    // Empty hash = no admin yet: the first visit to the settings asks to create the password.
    adminHash: adminPassword ? hashPassword(adminPassword) : '',
    tokenVersion: 1,
    ttsModel: 'gemini-3.1-flash-tts-preview',
    elevenModel: 'eleven_v3',
    textModel: 'gemini-3.8-flash',
    publicUrl: '',
    dictionary: [],
    schema: 2,
  };
}

export function today(): string {
  // Israel local date, so the daily limit resets at local midnight.
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
}

/** Loads settings once at startup. Returns true when they were created now (first run). */
export async function initStore(adminPassword: string | undefined): Promise<boolean> {
  let stored: Partial<Settings> | null = null;
  if (USE_FIRESTORE) {
    try {
      const { Firestore } = await import('@google-cloud/firestore');
      // On AI Studio the Firebase integration writes firebase-applet-config.json (projectId + database id).
      const cfg = fs.existsSync(APPLET_CONFIG) ? JSON.parse(fs.readFileSync(APPLET_CONFIG, 'utf8')) : {};
      const db = new Firestore({
        ...(cfg.projectId ? { projectId: cfg.projectId } : {}),
        ...(cfg.firestoreDatabaseId ? { databaseId: cfg.firestoreDatabaseId } : {}),
      });
      fsDoc = db.collection('soundai').doc('settings');
      const snap = await fsDoc.get();
      if (snap.exists) stored = snap.data();
      console.log('Settings storage: Firestore');
    } catch (e) {
      console.error('Firestore not reachable, falling back to a local file:', e instanceof Error ? e.message : e);
      USE_FIRESTORE = false;
    }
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

/** APP_SECRET from the environment, or a random one kept in the settings (created once). */
export function resolveSecret(): string {
  const env = process.env.APP_SECRET || '';
  if (env.length >= 16) return env;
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
  if (USE_FIRESTORE) {
    await fsDoc.set(JSON.parse(JSON.stringify(s)));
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
