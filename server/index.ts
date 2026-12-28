import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { initSecret, encrypt, decrypt, verifyPassword, hashPassword, signToken, verifyToken, randomToken, safeEqual } from './crypto.js';
import { initStore, resolveSecret, getSettings, updateSettings, consumeQuota, refundQuota, usageToday, type AccessMode } from './store.js';
import { synthesize, humanize, prepareText, ApiError } from './gemini.js';

const DEV = process.argv.includes('--dev');
const PORT = Number(process.env.PORT) || 3000;
const ADMIN_TTL = 30 * 24 * 3600 * 1000; // admin browser is remembered for 30 days


const app = express();
app.disable('x-powered-by');
app.set('trust proxy', true);
app.use(express.json({ limit: '1mb' }));

// ---------- helpers ----------
const isAdmin = (req: Request) => verifyToken(req.header('x-admin-token') || undefined, getSettings().tokenVersion);

function systemKey(kind: 'gemini' | 'elevenlabs'): string | null {
  const enc = getSettings().keys[kind];
  if (enc) {
    try { return decrypt(enc); } catch { return null; }
  }
  return kind === 'gemini' ? process.env.GEMINI_API_KEY || null : null;
}

/** May this request use the system (owner's) keys? */
function canUseSystem(req: Request): boolean {
  if (isAdmin(req)) return true;
  const s = getSettings();
  if (s.access === 'all') return true;
  if (s.access === 'team') {
    const t = req.header('x-team-token') || '';
    return !!t && safeEqual(t, s.teamToken);
  }
  return false;
}

function fail(res: Response, status: number, code: string, message: string) {
  res.status(status).json({ error: message, code });
}

function mask(key: string | null): string | null {
  if (!key) return null;
  return key.length <= 12 ? '••••' : `${key.slice(0, 6)}••••••••${key.slice(-4)}`;
}

/** Kill switch: when the system is disabled, only the admin gets through. */
function requireEnabled(req: Request, res: Response, next: NextFunction) {
  if (!getSettings().enabled && !isAdmin(req)) return fail(res, 503, 'DISABLED', 'המערכת אינה זמינה כרגע.');
  next();
}

function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (!isAdmin(req)) return fail(res, 401, 'NOT_ADMIN', 'נדרשת התחברות מנהל.');
  next();
}

// Simple in-memory brute-force guard for the admin login.
const attempts = new Map<string, { n: number; until: number }>();
function loginBlocked(ip: string): boolean {
  const a = attempts.get(ip);
  return !!a && a.n >= 5 && a.until > Date.now();
}
function loginFailed(ip: string) {
  const a = attempts.get(ip);
  const fresh = !a || a.until < Date.now();
  attempts.set(ip, { n: fresh ? 1 : a!.n + 1, until: Date.now() + 10 * 60 * 1000 });
}

/** Resolves which Gemini key to use for this request. */
function resolveGeminiKey(req: Request, res: Response, units: number): { key: string; system: boolean; counted: boolean } | null {
  const own = (req.header('x-user-key-gemini') || '').trim();
  if (own) return { key: own, system: false, counted: false };
  if (!canUseSystem(req)) { fail(res, 402, 'NEED_KEY', 'כדי לייצר, יש להזין מפתח API משלך.'); return null; }
  const key = systemKey('gemini');
  if (!key) { fail(res, 402, 'NEED_KEY', 'לא הוגדר מפתח מערכת. יש להזין מפתח API משלך.'); return null; }
  const admin = isAdmin(req);
  if (!admin && !consumeQuota(units)) { fail(res, 429, 'DAILY_LIMIT', 'הגעת למגבלת השימוש היומית במפתחות המערכת.'); return null; }
  return { key, system: true, counted: !admin && units > 0 };
}

function apiErr(res: Response, e: unknown) {
  if (e instanceof ApiError) {
    const msg: Record<string, string> = {
      QUOTA: 'המכסה של מפתח ה-API נגמרה לעכשיו. נסה שוב מאוחר יותר.',
      BAD_KEY: 'מפתח ה-API לא תקין או חסום.',
      SAFETY: 'התוכן נחסם מסיבות בטיחות.',
      NO_AUDIO: 'לא התקבל שמע. נסה שוב או בחר קול אחר.',
    };
    return fail(res, e.status >= 400 && e.status < 600 ? e.status : 502, e.code, msg[e.code] || `שגיאה מהשירות: ${e.message}`);
  }
  console.error(e);
  fail(res, 500, 'SERVER', 'שגיאת שרת.');
}

// ---------- public ----------
app.get('/api/status', (req, res) => {
  const s = getSettings();
  const admin = isAdmin(req);
  res.json({
    enabled: s.enabled,
    isAdmin: admin,
    canUseSystem: s.enabled || admin ? canUseSystem(req) : false,
    systemEngines: { gemini: !!systemKey('gemini'), elevenlabs: !!systemKey('elevenlabs') },
    dictionary: s.dictionary,
    publicUrl: admin ? s.publicUrl : '',
    needsSetup: !s.adminHash,
  });
});

app.post('/api/generate', requireEnabled, async (req, res) => {
  const text = String(req.body?.text || '').trim();
  const voice = String(req.body?.voice || 'Kore');
  const style = String(req.body?.style || '').slice(0, 500);
  const count = Math.min(3, Math.max(1, Number(req.body?.count) || 1));
  if (!text) return fail(res, 400, 'EMPTY', 'אין טקסט ליצירה.');
  if (text.length > 5000) return fail(res, 400, 'TOO_LONG', 'הטקסט ארוך מדי (עד 5,000 תווים).');
  if (!/^[A-Za-z]{2,30}$/.test(voice)) return fail(res, 400, 'BAD_VOICE', 'קול לא תקין.');

  const k = resolveGeminiKey(req, res, count);
  if (!k) return;
  const s = getSettings();
  try {
    const prepared = prepareText(text, s.dictionary);
    const results = await Promise.allSettled(
      Array.from({ length: count }, () => synthesize({ apiKey: k.key, model: s.ttsModel, text: prepared, voice, style })),
    );
    const ok = results.filter((r): r is PromiseFulfilledResult<Buffer> => r.status === 'fulfilled');
    if (k.counted) refundQuota(count - ok.length);
    if (!ok.length) throw (results[0] as PromiseRejectedResult).reason;
    res.json({ versions: ok.map((r) => r.value.toString('base64')), system: k.system });
  } catch (e) { apiErr(res, e); }
});

app.post('/api/humanize', requireEnabled, async (req, res) => {
  const text = String(req.body?.text || '').trim();
  if (!text) return fail(res, 400, 'EMPTY', 'אין טקסט.');
  if (text.length > 5000) return fail(res, 400, 'TOO_LONG', 'הטקסט ארוך מדי.');
  const k = resolveGeminiKey(req, res, 0);
  if (!k) return;
  try {
    res.json({ text: await humanize({ apiKey: k.key, model: getSettings().textModel, text }) });
  } catch (e) { apiErr(res, e); }
});

// ---------- admin ----------
/** First visit only: creates the admin password when none exists yet. */
app.post('/api/admin/setup', (req, res) => {
  if (getSettings().adminHash) return fail(res, 409, 'ALREADY_SET', 'כבר הוגדרה סיסמת מנהל.');
  const password = String(req.body?.password || '');
  if (password.length < 8) return fail(res, 400, 'WEAK', 'הסיסמה חייבת להיות באורך 8 תווים לפחות.');
  updateSettings({ adminHash: hashPassword(password) });
  res.json({ token: signToken(Date.now() + ADMIN_TTL, getSettings().tokenVersion) });
});

app.post('/api/admin/login', (req, res) => {
  const ip = req.ip || 'unknown';
  if (!getSettings().adminHash) return fail(res, 409, 'NEEDS_SETUP', 'עדיין לא הוגדרה סיסמת מנהל.');
  if (loginBlocked(ip)) return fail(res, 429, 'LOCKED', 'יותר מדי ניסיונות. נסה שוב בעוד 10 דקות.');
  const password = String(req.body?.password || '');
  if (!verifyPassword(password, getSettings().adminHash)) {
    loginFailed(ip);
    return fail(res, 401, 'BAD_PASSWORD', 'סיסמה שגויה.');
  }
  attempts.delete(ip);
  res.json({ token: signToken(Date.now() + ADMIN_TTL, getSettings().tokenVersion) });
});

app.get('/api/admin/settings', requireAdmin, (req, res) => {
  const s = getSettings();
  res.json({
    enabled: s.enabled,
    access: s.access,
    teamToken: s.teamToken,
    dailyLimit: s.dailyLimit,
    usageToday: usageToday(),
    keys: { gemini: mask(systemKey('gemini')), elevenlabs: mask(systemKey('elevenlabs')) },
    geminiFromEnv: !s.keys.gemini && !!process.env.GEMINI_API_KEY,
    ttsModel: s.ttsModel,
    textModel: s.textModel,
    publicUrl: s.publicUrl,
    dictionary: s.dictionary,
  });
});

app.put('/api/admin/settings', requireAdmin, (req, res) => {
  const b = req.body || {};
  const patch: Record<string, unknown> = {};
  if (typeof b.enabled === 'boolean') patch.enabled = b.enabled;
  if (['team', 'all', 'none'].includes(b.access)) patch.access = b.access as AccessMode;
  if (Number.isFinite(b.dailyLimit) && b.dailyLimit >= 0) patch.dailyLimit = Math.floor(b.dailyLimit);
  if (typeof b.ttsModel === 'string' && /^[\w.-]{3,60}$/.test(b.ttsModel)) patch.ttsModel = b.ttsModel;
  if (typeof b.textModel === 'string' && /^[\w.-]{3,60}$/.test(b.textModel)) patch.textModel = b.textModel;
  if (typeof b.publicUrl === 'string' && (b.publicUrl === '' || /^https?:\/\/\S+$/.test(b.publicUrl))) patch.publicUrl = b.publicUrl.replace(/\/+$/, '');
  if (Array.isArray(b.dictionary)) {
    patch.dictionary = b.dictionary
      .filter((d: any) => d && typeof d.word === 'string' && typeof d.say === 'string' && d.word.trim())
      .slice(0, 500)
      .map((d: any) => ({ word: d.word.trim().slice(0, 60), say: d.say.trim().slice(0, 120) }));
  }
  updateSettings(patch);
  res.json({ ok: true });
});

app.put('/api/admin/keys', requireAdmin, (req, res) => {
  const kind = req.body?.kind;
  if (kind !== 'gemini' && kind !== 'elevenlabs') return fail(res, 400, 'BAD_KIND', 'סוג מפתח לא תקין.');
  const value = String(req.body?.value || '').trim();
  const keys = { ...getSettings().keys, [kind]: value ? encrypt(value) : null };
  updateSettings({ keys });
  res.json({ ok: true, masked: mask(value || null) });
});

app.post('/api/admin/team-token', requireAdmin, (_req, res) => {
  const teamToken = randomToken();
  updateSettings({ teamToken });
  res.json({ teamToken });
});

app.post('/api/admin/password', requireAdmin, (req, res) => {
  const current = String(req.body?.current || '');
  const next = String(req.body?.next || '');
  if (!verifyPassword(current, getSettings().adminHash)) return fail(res, 401, 'BAD_PASSWORD', 'הסיסמה הנוכחית שגויה.');
  if (next.length < 8) return fail(res, 400, 'WEAK', 'הסיסמה החדשה חייבת להיות באורך 8 תווים לפחות.');
  // Changing the password also logs out every other browser.
  const tokenVersion = getSettings().tokenVersion + 1;
  updateSettings({ adminHash: hashPassword(next), tokenVersion });
  res.json({ token: signToken(Date.now() + ADMIN_TTL, tokenVersion) });
});

app.post('/api/admin/logout-all', requireAdmin, (_req, res) => {
  updateSettings({ tokenVersion: getSettings().tokenVersion + 1 });
  res.json({ ok: true });
});

app.use('/api', (_req, res) => fail(res, 404, 'NOT_FOUND', 'לא נמצא.'));

// ---------- client ----------
async function start() {
  const firstRun = await initStore(process.env.ADMIN_PASSWORD);
  initSecret(resolveSecret());
  // The initial password is now stored only as a hash; remove the plain copy from a local .env.
  if (firstRun && process.env.STORE !== 'firestore' && fs.existsSync('.env')) {
    const env = fs.readFileSync('.env', 'utf8').replace(/^ADMIN_PASSWORD=.*$/m, 'ADMIN_PASSWORD=');
    fs.writeFileSync('.env', env, 'utf8');
  }
  if (DEV) {
    const { createServer } = await import('vite');
    const vite = await createServer({ server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
  } else {
    const dist = path.resolve(process.cwd(), 'dist/client');
    if (!fs.existsSync(path.join(dist, 'index.html'))) {
      console.error('Client build not found. Run: npm run build');
      process.exit(1);
    }
    app.use(express.static(dist, { index: false, maxAge: '1h' }));
    app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  }
  app.listen(PORT, '0.0.0.0', () => console.log(`Sound AI running on http://localhost:${PORT}`));
}

start().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
