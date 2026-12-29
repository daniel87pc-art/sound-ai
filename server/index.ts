import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { initSecret, encrypt, decrypt, verifyPassword, hashPassword, signToken, verifyToken, randomToken, safeEqual } from './crypto.js';
import { initStore, resolveSecret, envSecret, getSettings, updateSettings, consumeQuota, refundQuota, usageToday, type AccessMode } from './store.js';
import { synthesize, humanize, applyDictionary, pausesToText, ApiError } from './gemini.js';
import { listVoices, synthesizeEleven, elevenCredits } from './eleven.js';
import { clients, saveClients, newId, exportClients, needsSecretUpdate, loadClientsFromEnv, clientToken, clientFromToken, checkClientPassword } from './clients.js';

const DEV = process.argv.includes('--dev');
const PORT = Number(process.env.PORT) || 3000;
const ADMIN_TTL = 30 * 24 * 3600 * 1000; // admin browser is remembered for 30 days
type Engine = 'gemini' | 'eleven';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', true);
app.use(express.json({ limit: '1mb' }));

// ---------- helpers ----------
const clientOf = (req: Request) => clientFromToken(req.header('x-client-token') || undefined);
const isAdmin = (req: Request) => verifyToken(req.header('x-admin-token') || undefined, getSettings().tokenVersion);

/** ADMIN_PASSWORD from the environment (AI Studio: Settings > Secrets) always works, even if storage was reset. */
const envPassword = () => process.env.ADMIN_PASSWORD || '';
const hasAdminPassword = () => !!getSettings().adminHash || !!envPassword();
function checkPassword(p: string): boolean {
  if (envPassword() && safeEqual(p, envPassword())) return true;
  const h = getSettings().adminHash;
  return !!h && verifyPassword(p, h);
}

function systemKey(kind: 'gemini' | 'elevenlabs'): string | null {
  const enc = getSettings().keys[kind];
  if (enc) {
    try { return decrypt(enc); } catch { return null; }
  }
  // SOUNDAI_GEMINI_KEY (a Secret the owner adds) comes before the key the host injects.
  if (kind === 'gemini') return process.env.SOUNDAI_GEMINI_KEY || process.env.GEMINI_API_KEY || null;
  return process.env.ELEVENLABS_API_KEY || null;
}

/** May this request use the system (owner's) keys? */
function canUseSystem(req: Request): boolean {
  if (isAdmin(req)) return true;
  const s = getSettings();
  if (s.access === 'all') return true;
  return false; // everyone else: a client account (name + password) or their own key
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
  return !!a && a.n >= 8 && a.until > Date.now();
}
function loginFailed(ip: string) {
  const a = attempts.get(ip);
  const fresh = !a || a.until < Date.now();
  attempts.set(ip, { n: fresh ? 1 : a!.n + 1, until: Date.now() + 10 * 60 * 1000 });
}

/** Resolves which key to use: the user's own key first, then the system key (if allowed). */
function resolveKey(engine: Engine, req: Request, res: Response, units: number): { key: string; counted: boolean } | null {
  const own = (req.header(engine === 'gemini' ? 'x-user-key-gemini' : 'x-user-key-eleven') || '').trim();
  if (own) return { key: own, counted: false };
  const label = engine === 'gemini' ? 'Gemini' : 'ElevenLabs';
  // A signed-in client works with the key the owner set for them (never sent to the browser).
  const client = clientOf(req);
  if (client) {
    const ck = engine === 'gemini' ? client.gemini : client.eleven;
    if (ck) return { key: ck, counted: false };
    if (!canUseSystem(req)) { fail(res, 402, 'NEED_KEY', `לחשבון "${client.name}" לא הוגדר מפתח ${label}.`); return null; }
  }
  if (!canUseSystem(req)) { fail(res, 402, 'NEED_KEY', `כדי לייצר ב-${label}, יש להזין מפתח API משלך.`); return null; }
  const key = systemKey(engine === 'gemini' ? 'gemini' : 'elevenlabs');
  if (!key) { fail(res, 402, 'NEED_KEY', `לא הוגדר מפתח ${label} במערכת. אפשר להזין מפתח משלך.`); return null; }
  const admin = isAdmin(req);
  if (!admin && !consumeQuota(units)) { fail(res, 429, 'DAILY_LIMIT', 'הגעת למגבלת השימוש היומית במפתחות המערכת.'); return null; }
  return { key, counted: !admin && units > 0 };
}

function apiErr(res: Response, e: unknown) {
  if (e instanceof ApiError) {
    const msg: Record<string, string> = {
      QUOTA: 'המכסה של מפתח ה-API נגמרה לעכשיו. נסה שוב מאוחר יותר.',
      QUOTA_MIN: 'יותר מדי בקשות בדקה האחרונה למפתח הזה. חכה כדקה ונסה שוב (או צור גרסה אחת בכל פעם).',
      QUOTA_DAY: 'המכסה היומית של המפתח הזה נגמרה (מפתח חינמי). היא מתאפסת מחר, או שימוש במפתח בתשלום מסיר את המגבלה.',
      BAD_KEY: 'מפתח ה-API לא תקין או חסום.',
      BAD_MODEL: 'המודל שהוגדר לא קיים. בדוק את שם המודל בהגדרות > מתקדם.',
      SAFETY: 'התוכן נחסם מסיבות בטיחות.',
      NO_AUDIO: 'לא התקבל שמע. נסה שוב או בחר קול אחר.',
      BUSY: 'שרתי Google עמוסים כרגע. ניסיתי גם מודלים חלופיים – נסה שוב בעוד דקה.',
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
  const sys = s.enabled || admin ? canUseSystem(req) : false;
  const client = clientOf(req);
  res.json({
    client: client ? { name: client.name } : null,
    clientEngines: { gemini: !!client?.gemini, elevenlabs: !!client?.eleven },
    hasClients: clients().length > 0,
    enabled: s.enabled,
    isAdmin: admin,
    canUseSystem: sys,
    systemEngines: { gemini: sys && !!systemKey('gemini'), elevenlabs: sys && !!systemKey('elevenlabs') },
    dictionary: s.dictionary,
    publicUrl: admin ? s.publicUrl : '',
    needsSetup: !hasAdminPassword(),
  });
});

app.get('/api/eleven/voices', requireEnabled, async (req, res) => {
  const k = resolveKey('eleven', req, res, 0);
  if (!k) return;
  try { res.json({ voices: await listVoices(k.key), credits: await elevenCredits(k.key) }); }
  catch (e) { apiErr(res, e); }
});

app.post('/api/generate', requireEnabled, async (req, res) => {
  const engine: Engine = req.body?.engine === 'eleven' ? 'eleven' : 'gemini';
  const raw = String(req.body?.text || '').trim();
  const voice = String(req.body?.voice || '');
  const style = String(req.body?.style || '').slice(0, 500);
  const count = Math.min(3, Math.max(1, Number(req.body?.count) || 1));
  if (!raw) return fail(res, 400, 'EMPTY', 'אין טקסט ליצירה.');
  if (raw.length > 5000) return fail(res, 400, 'TOO_LONG', 'הטקסט ארוך מדי (עד 5,000 תווים).');
  if (!/^[A-Za-z0-9]{2,40}$/.test(voice)) return fail(res, 400, 'BAD_VOICE', 'קול לא תקין.');

  const k = resolveKey(engine, req, res, count);
  if (!k) return;
  const s = getSettings();
  const text = pausesToText(applyDictionary(raw, s.dictionary));
  try {
    const one = () => engine === 'gemini'
      ? synthesize({ apiKey: k.key, model: s.ttsModel, text, voice, style })
      : synthesizeEleven({
        apiKey: k.key, voiceId: voice, text, model: s.elevenModel,
        stability: Number(req.body?.stability ?? 0.45), similarity: Number(req.body?.similarity ?? 0.8), style: Number(req.body?.exaggeration ?? 0.2),
      });
    // One after another, not in parallel: free keys allow only a few requests per minute.
    const ok: Buffer[] = [];
    let firstErr: unknown = null;
    for (let i = 0; i < count; i++) {
      try { ok.push(await one()); }
      catch (e) { firstErr = firstErr || e; if (e instanceof ApiError && /^QUOTA|BAD_KEY|SAFETY/.test(e.code)) break; }
    }
    if (k.counted) refundQuota(count - ok.length);
    if (!ok.length) throw firstErr;
    res.json({
      versions: ok.map((b) => b.toString('base64')), mime: engine === 'gemini' ? 'audio/wav' : 'audio/mpeg',
      note: ok.length < count ? `נוצרו ${ok.length} מתוך ${count} גרסאות – המכסה של המפתח הגבילה את השאר.` : undefined,
    });
  } catch (e) { apiErr(res, e); }
});

app.post('/api/humanize', requireEnabled, async (req, res) => {
  const text = String(req.body?.text || '').trim();
  if (!text) return fail(res, 400, 'EMPTY', 'אין טקסט.');
  if (text.length > 5000) return fail(res, 400, 'TOO_LONG', 'הטקסט ארוך מדי.');
  const k = resolveKey('gemini', req, res, 0);
  if (!k) return;
  try { res.json({ text: await humanize({ apiKey: k.key, model: getSettings().textModel, text }) }); }
  catch (e) { apiErr(res, e); }
});

// ---------- admin ----------
/** First visit only: creates the admin password when none exists yet. Any password is allowed. */
app.post('/api/admin/setup', (req, res) => {
  if (hasAdminPassword()) return fail(res, 409, 'ALREADY_SET', 'כבר הוגדרה סיסמת מנהל.');
  const password = String(req.body?.password || '');
  if (!password) return fail(res, 400, 'EMPTY', 'יש להזין סיסמה.');
  updateSettings({ adminHash: hashPassword(password) });
  res.json({ token: signToken(Date.now() + ADMIN_TTL, getSettings().tokenVersion) });
});

app.post('/api/admin/login', (req, res) => {
  const ip = req.ip || 'unknown';
  if (!hasAdminPassword()) return fail(res, 409, 'NEEDS_SETUP', 'עדיין לא הוגדרה סיסמת מנהל.');
  if (loginBlocked(ip)) return fail(res, 429, 'LOCKED', 'יותר מדי ניסיונות. נסה שוב בעוד 10 דקות.');
  if (!checkPassword(String(req.body?.password || ''))) {
    loginFailed(ip);
    return fail(res, 401, 'BAD_PASSWORD', 'סיסמה שגויה.');
  }
  attempts.delete(ip);
  res.json({ token: signToken(Date.now() + ADMIN_TTL, getSettings().tokenVersion) });
});

app.get('/api/admin/settings', requireAdmin, (_req, res) => {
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
    elevenModel: s.elevenModel,
    textModel: s.textModel,
    publicUrl: s.publicUrl,
    dictionary: s.dictionary,
    passwordFromEnv: !!envPassword(),
  });
});

app.put('/api/admin/settings', requireAdmin, (req, res) => {
  const b = req.body || {};
  const patch: Record<string, unknown> = {};
  if (typeof b.enabled === 'boolean') patch.enabled = b.enabled;
  if (['team', 'all', 'none'].includes(b.access)) patch.access = b.access as AccessMode;
  if (Number.isFinite(b.dailyLimit) && b.dailyLimit >= 0) patch.dailyLimit = Math.floor(b.dailyLimit);
  for (const f of ['ttsModel', 'textModel', 'elevenModel']) {
    if (typeof b[f] === 'string' && /^[\w.-]{3,60}$/.test(b[f])) patch[f] = b[f];
  }
  if (typeof b.publicUrl === 'string' && (b.publicUrl === '' || /^https?:\/\/\S+$/.test(b.publicUrl))) patch.publicUrl = b.publicUrl.trim();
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
  // Short, easy to type code for employees.
  const teamToken = randomToken(6).replace(/[-_]/g, 'x').slice(0, 8).toUpperCase();
  updateSettings({ teamToken });
  res.json({ teamToken });
});

app.post('/api/admin/password', requireAdmin, (req, res) => {
  const current = String(req.body?.current || '');
  const next = String(req.body?.next || '');
  if (!checkPassword(current)) return fail(res, 401, 'BAD_PASSWORD', 'הסיסמה הנוכחית שגויה.');
  if (!next) return fail(res, 400, 'EMPTY', 'יש להזין סיסמה חדשה.');
  // Changing the password also logs out every other browser.
  const tokenVersion = getSettings().tokenVersion + 1;
  updateSettings({ adminHash: hashPassword(next), tokenVersion });
  res.json({ token: signToken(Date.now() + ADMIN_TTL, tokenVersion) });
});

// ---------- clients ----------
app.get('/api/clients', (_req, res) => {
  res.json({ clients: clients().map((c) => ({ id: c.id, name: c.name })).sort((a, b) => a.name.localeCompare(b.name, 'he')) });
});

app.post('/api/client/login', (req, res) => {
  const ip = 'c:' + (req.ip || 'unknown');
  if (loginBlocked(ip)) return fail(res, 429, 'LOCKED', 'יותר מדי ניסיונות. נסה שוב בעוד 10 דקות.');
  const c = clients().find((x) => x.id === String(req.body?.id || ''));
  if (!c || !checkClientPassword(c, String(req.body?.password || ''))) {
    loginFailed(ip);
    return fail(res, 401, 'BAD_PASSWORD', 'השם או הסיסמה לא נכונים.');
  }
  attempts.delete(ip);
  res.json({ token: clientToken(c), name: c.name });
});

const clientView = () => ({
  clients: clients().map((c) => ({ id: c.id, name: c.name, gemini: mask(c.gemini || null), eleven: mask(c.eleven || null) })),
  secretValue: exportClients(clients()),
  needsSecretUpdate: needsSecretUpdate(),
  secretSet: !!process.env.SOUNDAI_CLIENTS,
});

app.get('/api/admin/clients', requireAdmin, (_req, res) => res.json(clientView()));

/** Add or edit one client. Empty password/key fields keep the current value; key "-" removes it. */
app.put('/api/admin/clients', requireAdmin, (req, res) => {
  const b = req.body || {};
  const name = String(b.name || '').trim().slice(0, 60);
  if (!name) return fail(res, 400, 'EMPTY', 'יש להזין שם לקוח.');
  const list = [...clients()];
  const i = b.id ? list.findIndex((c) => c.id === b.id) : -1;
  if (list.some((c, j) => j !== i && c.name === name)) return fail(res, 409, 'DUP', 'כבר יש לקוח בשם הזה.');
  const password = String(b.password || '');
  if (i < 0 && !password) return fail(res, 400, 'EMPTY', 'יש להזין סיסמה ללקוח.');
  const keyVal = (v: unknown, old?: string) => { const t = String(v ?? '').trim(); return t === '-' ? undefined : t || old; };
  const base = i >= 0 ? list[i] : { id: newId(), name, hash: '' };
  const rec = { ...base, name, hash: password ? hashPassword(password) : base.hash, gemini: keyVal(b.gemini, base.gemini), eleven: keyVal(b.eleven, base.eleven) };
  if (i >= 0) list[i] = rec; else list.push(rec);
  saveClients(list);
  res.json(clientView());
});

app.delete('/api/admin/clients/:id', requireAdmin, (req, res) => {
  saveClients(clients().filter((c) => c.id !== req.params.id));
  res.json(clientView());
});

app.use('/api', (_req, res) => fail(res, 404, 'NOT_FOUND', 'לא נמצא.'));

// ---------- client ----------
async function start() {
  // The secret must exist before an encrypted remote store can be read.
  const early = envSecret();
  if (early) initSecret(early);
  const firstRun = await initStore(process.env.ADMIN_PASSWORD, early ? encrypt : undefined, early ? decrypt : undefined);
  if (!early) initSecret(resolveSecret());
  loadClientsFromEnv();
  // The initial password is now stored only as a hash; remove the plain copy from a local .env.
  if (firstRun && fs.existsSync('.env') && /^ADMIN_PASSWORD=.+$/m.test(fs.readFileSync('.env', 'utf8'))) {
    const env = fs.readFileSync('.env', 'utf8').replace(/^ADMIN_PASSWORD=.*$/m, 'ADMIN_PASSWORD=');
    fs.writeFileSync('.env', env, 'utf8');
    delete process.env.ADMIN_PASSWORD;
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
