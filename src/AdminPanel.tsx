import { useEffect, useState, type ReactNode } from 'react';
import { api, local, HttpError } from './api';
import { Modal, Segmented, copyText } from './ui';

interface AdminSettings {
  enabled: boolean;
  access: 'team' | 'all' | 'none';
  teamToken: string;
  dailyLimit: number;
  usageToday: number;
  keys: { gemini: string | null; elevenlabs: string | null };
  geminiFromEnv: boolean;
  ttsModel: string;
  elevenModel: string;
  textModel: string;
  publicUrl: string;
  dictionary: { word: string; say: string }[];
  passwordFromEnv: boolean;
}

/** The link to send to clients: the address set in the settings (needed on AI Studio), else this site. */
export function clientLink(publicUrl: string) {
  return publicUrl || window.location.origin + '/';
}

function Login({ onDone, setup }: { onDone: () => void; setup: boolean }) {
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <form className="flex flex-col gap-3" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setErr('');
      try {
        const r = await api<{ token: string }>(setup ? '/api/admin/setup' : '/api/admin/login', { body: { password } });
        local.setAdminToken(r.token); onDone();
      } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
    }}>
      {setup && <div className="rounded-xl bg-accent-soft p-3 text-sm leading-normal text-[#3F3E7A]">כניסה ראשונה: בחר סיסמת מנהל, כל סיסמה שתרצה. רק מי שיודע אותה יוכל לשנות הגדרות ולהשבית את המערכת.</div>}
      <label htmlFor="apw" className="text-sm font-semibold">{setup ? 'סיסמת מנהל חדשה' : 'סיסמת מנהל'}</label>
      <input id="apw" type="password" autoComplete={setup ? 'new-password' : 'current-password'} autoFocus value={password} onChange={(e) => setPassword(e.target.value)}
        className="h-12 rounded-[14px] border border-field px-3.5 text-base" />
      {err && <div role="alert" className="rounded-xl bg-[#FDECEA] p-3 text-sm text-[#B4321F]">{err}</div>}
      <button type="submit" disabled={busy || !password} className="h-12 rounded-2xl bg-ink text-base font-semibold text-white">{busy ? 'בודק…' : setup ? 'צור סיסמה והיכנס' : 'כניסה'}</button>
    </form>
  );
}

function Box({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-line p-4">
      {title && <h3 className="m-0 text-[15px] font-semibold">{title}</h3>}
      {children}
    </section>
  );
}

function TwoStep({ label, confirm, onConfirm, className = '' }: { label: string; confirm: string; onConfirm: () => void; className?: string }) {
  const [sure, setSure] = useState(false);
  return sure
    ? <span className="flex items-center gap-1.5"><button type="button" onClick={() => { setSure(false); onConfirm(); }} className="h-9 rounded-lg bg-[#B4321F] px-3 text-sm text-white">{confirm}</button><button type="button" onClick={() => setSure(false)} className="h-9 rounded-lg border border-field px-3 text-sm">ביטול</button></span>
    : <button type="button" onClick={() => setSure(true)} className={`h-9 rounded-lg border border-[#F3C2BA] bg-white px-3 text-sm text-[#B4321F] ${className}`}>{label}</button>;
}

function KeyRow({ kind, label, masked, note, onSaved }: { kind: 'gemini' | 'elevenlabs'; label: string; masked: string | null; note?: string; onSaved: () => void }) {
  const [edit, setEdit] = useState(false);
  const [value, setValue] = useState('');
  const save = async (v: string) => { await api('/api/admin/keys', { method: 'PUT', body: { kind, value: v } }); setEdit(false); setValue(''); onSaved(); };
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-line p-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-[150px] flex-1">
          <div className="text-[15px] font-semibold">{label}</div>
          <div dir="ltr" className="font-mono text-xs text-muted">{masked || '— לא הוגדר —'}</div>
        </div>
        <span className={`rounded-full px-2.5 py-1 text-xs ${masked ? 'bg-ok-soft text-ok' : 'bg-chip text-muted'}`}>{masked ? 'מוגדר' : 'חסר'}</span>
        <button type="button" onClick={() => setEdit(!edit)} className="h-9 rounded-lg border border-field bg-white px-3 text-sm">{masked ? 'החלף' : 'הוסף'}</button>
        {masked && <TwoStep label="מחק" confirm="כן, מחק" onConfirm={() => save('')} />}
      </div>
      {note && <div className="text-xs text-muted">{note}</div>}
      {edit && (
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (value.trim()) save(value); }}>
          <input type="password" autoComplete="off" dir="ltr" aria-label={`מפתח ${label}`} value={value} onChange={(e) => setValue(e.target.value)} autoFocus
            className="h-10 min-w-0 flex-1 rounded-lg border border-field px-3 text-base" />
          <button type="submit" disabled={!value.trim()} className="h-10 rounded-lg bg-accent px-4 text-sm font-semibold text-white">שמור</button>
        </form>
      )}
    </div>
  );
}

type Tab = 'general' | 'keys' | 'share' | 'dict' | 'advanced';

function Settings({ onLogout }: { onLogout: () => void }) {
  const [s, setS] = useState<AdminSettings | null>(null);
  const [tab, setTab] = useState<Tab>('general');
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [pw, setPw] = useState({ current: '', next: '' });
  const [dict, setDict] = useState<{ word: string; say: string }[]>([]);

  const load = async () => {
    try { const r = await api<AdminSettings>('/api/admin/settings'); setS(r); setDict(r.dictionary); }
    catch (x) { if (x instanceof HttpError && x.status === 401) onLogout(); else setErr((x as Error).message); }
  };
  useEffect(() => { load(); }, []);

  const flash = (t: string) => { setMsg(t); setTimeout(() => setMsg(''), 1800); };
  const patch = async (p: Partial<AdminSettings>) => {
    setS((cur) => (cur ? { ...cur, ...p } : cur));
    try { await api('/api/admin/settings', { method: 'PUT', body: p }); flash('נשמר'); } catch (x) { setErr((x as Error).message); load(); }
  };
  const copy = async (t: string) => flash((await copyText(t)) ? 'הועתק' : 'לא ניתן להעתיק. סמן והעתק ידנית.');

  if (!s) return <div className="p-6 text-center text-muted">{err || 'טוען…'}</div>;
  const client = clientLink(s.publicUrl);
  const tabs: { value: Tab; label: string }[] = [
    { value: 'general', label: 'כללי' }, { value: 'keys', label: 'מפתחות' }, { value: 'share', label: 'שיתוף וצוות' },
    { value: 'dict', label: 'מילון' }, { value: 'advanced', label: 'מתקדם' },
  ];

  return (
    <div className="flex flex-col gap-3">
      {msg && <div role="status" className="fixed bottom-6 left-1/2 z-[60] -translate-x-1/2 rounded-full bg-ink px-4 py-2 text-sm text-white">{msg}</div>}
      <div className="overflow-x-auto"><div className="min-w-[440px]"><Segmented label="אזורי הגדרות" value={tab} onChange={setTab} options={tabs} /></div></div>
      {err && <div role="alert" className="rounded-xl bg-[#FDECEA] p-3 text-sm text-[#B4321F]">{err}</div>}

      {tab === 'general' && (
        <>
          <section className={`flex flex-wrap items-center gap-4 rounded-2xl border p-4 ${s.enabled ? 'border-line' : 'border-[#F3C2BA] bg-[#FFF6F4]'}`}>
            <span className={`h-3.5 w-3.5 flex-none rounded-full ${s.enabled ? 'bg-[#1F9D55] shadow-[0_0_0_6px_rgba(31,157,85,.18)]' : 'bg-danger'}`} />
            <div className="min-w-[200px] flex-1">
              <div className="text-lg font-semibold">{s.enabled ? 'המערכת פעילה' : 'המערכת מושבתת'}</div>
              <div className="text-sm text-[#5A5C66]">היום: {s.usageToday} קבצים {s.dailyLimit ? `מתוך ${s.dailyLimit}` : ''} במפתחות המערכת</div>
            </div>
            {s.enabled
              ? <button type="button" onClick={() => patch({ enabled: false })} className="h-11 rounded-xl bg-danger px-4 font-semibold text-white">השבת מערכת עכשיו</button>
              : <button type="button" onClick={() => patch({ enabled: true })} className="h-11 rounded-xl bg-[#1F9D55] px-4 font-semibold text-white">הפעל מחדש</button>}
          </section>
          <Box title="מי משתמש במפתחות שלי?">
            <div className="grid gap-2 sm:grid-cols-3">
              {([
                ['team', 'צוות בלבד', 'רק מי שהזין קוד צוות. לקוחות מתבקשים מפתח משלהם.'],
                ['all', 'כולם', 'גם לקוחות משתמשים במפתחות שלך.'],
                ['none', 'אף אחד', 'כולם רק עם מפתח אישי. אתה ממשיך כרגיל.'],
              ] as const).map(([v, title, text]) => (
                <label key={v} className={`flex cursor-pointer items-start gap-2 rounded-xl border p-3 ${s.access === v ? 'border-accent bg-[#F7F7FE]' : 'border-line'}`}>
                  <input type="radio" name="access" checked={s.access === v} onChange={() => patch({ access: v })} className="mt-1 h-4 w-4 accent-[#3D3BD9]" />
                  <span><span className="block text-sm font-semibold">{title}</span><span className="block text-xs leading-normal text-[#5A5C66]">{text}</span></span>
                </label>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="limit" className="text-sm font-semibold">מגבלה יומית</label>
              <input id="limit" type="number" min={0} value={s.dailyLimit} onChange={(e) => setS({ ...s, dailyLimit: Number(e.target.value) })}
                onBlur={() => patch({ dailyLimit: s.dailyLimit })} className="h-10 w-24 rounded-lg border border-field px-3 text-base" />
              <span className="text-sm text-[#5A5C66]">קבצים ביום במפתחות שלך (0 = ללא מגבלה). לא חל עליך.</span>
            </div>
          </Box>
        </>
      )}

      {tab === 'keys' && (
        <Box>
          <KeyRow kind="gemini" label="Gemini" masked={s.keys.gemini} onSaved={load}
            note={s.geminiFromEnv ? 'כרגע בשימוש המפתח שהשרת מקבל אוטומטית (למשל מ-AI Studio). מפתח שיישמר כאן יקבל עדיפות.' : undefined} />
          <KeyRow kind="elevenlabs" label="ElevenLabs" masked={s.keys.elevenlabs} onSaved={load} note="גם מפתח של חשבון חינמי עובד (10,000 תווים בחודש)." />
          <div className="text-xs text-muted">המפתחות נשמרים מוצפנים בשרת ולעולם לא נשלחים לדפדפן.</div>
        </Box>
      )}

      {tab === 'share' && (
        <>
          <Box title="לינק ללקוח">
            <div className="flex gap-2">
              <input dir="ltr" aria-label="כתובת האתר" placeholder="הדבק כאן את הלינק הציבורי של המערכת" value={s.publicUrl}
                onChange={(e) => setS({ ...s, publicUrl: e.target.value })} onBlur={() => patch({ publicUrl: s.publicUrl })}
                className="h-10 min-w-0 flex-1 rounded-lg border border-field px-3 text-sm" />
              <button type="button" onClick={() => copy(client)} className="h-10 rounded-lg bg-accent px-4 text-sm font-semibold text-white">העתק</button>
            </div>
            <div className="text-xs leading-normal text-muted">ב-AI Studio: הדבק כאן את הלינק מ-Share. כפתור "לינק ללקוח" למעלה יעתיק אותו. אפשר לשלוח לכמה לקוחות – כל אחד רואה רק את שלו.</div>
          </Box>
          <Box title="קוד צוות">
            <div className="flex flex-wrap items-center gap-2">
              <span dir="ltr" className="rounded-lg bg-chip px-3 py-2 font-mono text-lg tracking-wider">{s.teamToken}</span>
              <button type="button" onClick={() => copy(s.teamToken)} className="h-9 rounded-lg border border-field px-3 text-sm">העתק</button>
              <TwoStep label="צור קוד חדש" confirm="כן, הקוד הישן יפסיק לעבוד" onConfirm={async () => { const r = await api<{ teamToken: string }>('/api/admin/team-token', { body: {} }); setS({ ...s, teamToken: r.teamToken }); flash('נוצר קוד חדש'); }} />
            </div>
            <div className="text-xs leading-normal text-muted">עובד פותח את הלינק, לוחץ "המפתח שלי" ומזין את הקוד פעם אחת. מאז הוא עובד על המפתחות שלך (כשהגישה היא "צוות בלבד").</div>
          </Box>
        </>
      )}

      {tab === 'dict' && (
        <Box title="מילון הגייה משותף">
          <div className="flex max-h-[44dvh] flex-col gap-2 overflow-y-auto">
            {dict.map((d, i) => (
              <div key={i} className="flex items-center gap-2">
                <input aria-label="מילה" value={d.word} onChange={(e) => setDict(dict.map((x, j) => (j === i ? { ...x, word: e.target.value } : x)))} className="h-9 min-w-0 flex-1 rounded-lg border border-field px-3 text-[15px]" />
                <span className="text-accent" aria-hidden="true">←</span>
                <input aria-label="איך להגות" value={d.say} onChange={(e) => setDict(dict.map((x, j) => (j === i ? { ...x, say: e.target.value } : x)))} className="h-9 min-w-0 flex-1 rounded-lg border border-field px-3 text-[15px]" />
                <button type="button" aria-label="הסר מילה" onClick={() => setDict(dict.filter((_, j) => j !== i))} className="h-9 w-9 flex-none rounded-lg border border-field text-muted">×</button>
              </div>
            ))}
            {!dict.length && <div className="text-sm text-muted">אין עדיין מילים. דוגמה: "OneQ" ← "וואן קיו", "תור" ← "תּוֹר".</div>}
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => setDict([...dict, { word: '', say: '' }])} className="h-9 rounded-lg bg-accent-soft px-3 text-sm font-semibold text-accent">+ מילה</button>
            <button type="button" onClick={() => patch({ dictionary: dict.filter((d) => d.word.trim()) })} className="h-9 rounded-lg bg-accent px-4 text-sm font-semibold text-white">שמור מילון</button>
          </div>
        </Box>
      )}

      {tab === 'advanced' && (
        <div className="grid gap-3 md:grid-cols-2">
          <Box title="מודלים">
            {([['ttsModel', 'דיבור (Gemini)'], ['elevenModel', 'דיבור (ElevenLabs)'], ['textModel', 'טקסט (ניסוח לדיבור)']] as const).map(([f, label]) => (
              <div key={f} className="flex items-center gap-2">
                <label htmlFor={f} className="w-32 flex-none text-sm">{label}</label>
                <input id={f} dir="ltr" value={s[f]} onChange={(e) => setS({ ...s, [f]: e.target.value })} onBlur={() => patch({ [f]: s[f] } as Partial<AdminSettings>)}
                  className="h-9 min-w-0 flex-1 rounded-lg border border-field px-3 text-sm" />
              </div>
            ))}
            <div className="text-xs leading-normal text-muted">ברירת מחדל: gemini-3.1-flash-tts-preview (כמו במערכת הקודמת). אם הוא עמוס, המערכת מנסה אוטומטית מודל חלופי. ElevenLabs: eleven_v3 או eleven_multilingual_v2.</div>
          </Box>
          <Box title="סיסמת מנהל">
            {s.passwordFromEnv && <div className="text-xs text-muted">מוגדרת גם סיסמה קבועה בסודות השרת (ADMIN_PASSWORD) – היא תמיד עובדת.</div>}
            <form className="flex flex-col gap-2" onSubmit={async (e) => {
              e.preventDefault();
              try { const r = await api<{ token: string }>('/api/admin/password', { body: pw }); local.setAdminToken(r.token); setPw({ current: '', next: '' }); flash('הסיסמה הוחלפה'); }
              catch (x) { setErr((x as Error).message); }
            }}>
              <input type="password" autoComplete="current-password" aria-label="סיסמה נוכחית" placeholder="סיסמה נוכחית" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} className="h-10 rounded-lg border border-field px-3 text-base" />
              <input type="password" autoComplete="new-password" aria-label="סיסמה חדשה" placeholder="סיסמה חדשה" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} className="h-10 rounded-lg border border-field px-3 text-base" />
              <button type="submit" disabled={!pw.current || !pw.next} className="h-10 rounded-lg bg-ink text-sm font-semibold text-white">החלף (מנתק דפדפנים אחרים)</button>
            </form>
          </Box>
        </div>
      )}
    </div>
  );
}

export function AdminPanel({ onClose, onAuthChange, needsSetup = false }: { onClose: () => void; onAuthChange: () => void; needsSetup?: boolean }) {
  const [authed, setAuthed] = useState(!!local.adminToken() && !needsSetup);
  const logout = () => { local.setAdminToken(''); setAuthed(false); onAuthChange(); };
  return (
    <Modal title={authed ? 'הגדרות מערכת' : needsSetup ? 'הגדרת מנהל ראשונה' : 'כניסת מנהל'} onClose={onClose} wide={authed}>
      {authed ? (
        <>
          <div className="-mt-2 mb-3 flex justify-end"><button type="button" onClick={logout} className="h-9 rounded-lg border border-field bg-white px-3 text-sm">נעל והתנתק</button></div>
          <Settings onLogout={logout} />
        </>
      ) : <Login setup={needsSetup} onDone={() => { setAuthed(true); onAuthChange(); }} />}
    </Modal>
  );
}
