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

type Tab = 'general' | 'clients' | 'keys' | 'share' | 'dict' | 'advanced';

interface ClientsView {
  clients: { id: string; name: string; gemini: string | null; eleven: string | null }[];
  secretValue: string; needsSecretUpdate: boolean; secretSet: boolean;
}

/** Clients: name + password + their own keys. Kept permanently in the SOUNDAI_CLIENTS secret. */
function Clients({ copy, flash }: { copy: (t: string) => void; flash: (t: string) => void }) {
  const [v, setV] = useState<ClientsView | null>(null);
  const [err, setErr] = useState('');
  const empty = { id: '', name: '', password: '', gemini: '', eleven: '' };
  const [f, setF] = useState(empty);
  const load = () => api<ClientsView>('/api/admin/clients').then(setV).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);
  const save = async () => {
    setErr('');
    try { setV(await api<ClientsView>('/api/admin/clients', { method: 'PUT', body: f })); setF(empty); flash('נשמר'); }
    catch (e) { setErr((e as Error).message); }
  };
  const remove = async (id: string) => { try { setV(await api<ClientsView>(`/api/admin/clients/${id}`, { method: 'DELETE' })); } catch (e) { setErr((e as Error).message); } };
  if (!v) return <div className="p-4 text-center text-muted">{err || 'טוען…'}</div>;
  const field = 'h-10 min-w-0 rounded-lg border border-field px-3 text-sm';
  return (
    <>
      {v.needsSecretUpdate && (
        <section className="flex flex-wrap items-center gap-2 rounded-2xl border border-[#F2D38A] bg-[#FFF9EA] px-3 py-2">
          <span className="min-w-[220px] flex-1 text-sm leading-snug text-[#5A4A1E]">
            <b>כדי שיישמר לתמיד:</b> העתק, ואז ב-AI Studio ⚙ ⟵ <b dir="ltr">Secrets</b> {v.secretSet ? 'ערוך את' : 'הוסף'} <b dir="ltr">SOUNDAI_CLIENTS</b> והדבק.
          </span>
          <button type="button" onClick={() => copy(v.secretValue)} disabled={!v.secretValue} className="h-9 rounded-lg bg-accent px-3 text-sm font-semibold text-white">העתק ערך</button>
        </section>
      )}
      {err && <div role="alert" className="rounded-xl bg-[#FDECEA] p-3 text-sm text-[#B4321F]">{err}</div>}
      <div className="grid items-start gap-3 sm:grid-cols-2">
      <Box title={f.id ? `עריכת ${f.name}` : 'לקוח חדש'}>
        <div className="grid gap-2">
          <input aria-label="שם הלקוח" placeholder="שם הלקוח (יופיע ברשימה)" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={field} />
          <input aria-label="סיסמה" placeholder={f.id ? 'סיסמה חדשה (ריק = בלי שינוי)' : 'סיסמה ללקוח'} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} className={field} />
          <input aria-label="מפתח Gemini" dir="ltr" type="password" autoComplete="off" placeholder={f.id ? 'Gemini key (empty = keep, - = remove)' : 'Gemini key (AIza...)'} value={f.gemini} onChange={(e) => setF({ ...f, gemini: e.target.value })} className={field} />
          <input aria-label="מפתח ElevenLabs" dir="ltr" type="password" autoComplete="off" placeholder={f.id ? 'ElevenLabs key (empty = keep, - = remove)' : 'ElevenLabs key (sk_...)'} value={f.eleven} onChange={(e) => setF({ ...f, eleven: e.target.value })} className={field} />
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={save} disabled={!f.name.trim() || (!f.id && !f.password)} className="h-10 rounded-lg bg-ink px-4 text-sm font-semibold text-white">{f.id ? 'שמור שינויים' : 'הוסף לקוח'}</button>
          {f.id && <button type="button" onClick={() => setF(empty)} className="h-10 rounded-lg border border-field px-4 text-sm">ביטול</button>}
        </div>
        <div className="text-xs leading-normal text-muted">הלקוח בוחר את השם שלו ומקליד את הסיסמה. הוא עובד רק עם המפתח שלו, והמפתח לא מגיע לדפדפן.</div>
      </Box>
      <Box title={`לקוחות (${v.clients.length})${v.clients.length && !v.needsSecretUpdate ? ' · ✓ שמור לצמיתות' : ''}`}>
        {!v.clients.length && <div className="text-sm text-muted">עדיין אין לקוחות.</div>}
        <div className="flex max-h-[260px] flex-col gap-2 overflow-y-auto">
          {v.clients.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line px-3 py-2">
              <div><b className="text-sm">{c.name}</b>
                <div dir="ltr" className="text-right font-mono text-xs text-muted">{c.gemini ? `Gemini ${c.gemini}` : 'Gemini –'} · {c.eleven ? `Eleven ${c.eleven}` : 'Eleven –'}</div></div>
              <span className="flex gap-1.5">
                <button type="button" onClick={() => setF({ ...empty, id: c.id, name: c.name })} className="h-9 rounded-lg border border-field px-3 text-sm">ערוך</button>
                <TwoStep label="מחק" confirm="כן, מחק" onConfirm={() => remove(c.id)} />
              </span>
            </div>
          ))}
        </div>
      </Box>
      </div>
    </>
  );
}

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
    { value: 'general', label: 'כללי' }, { value: 'clients', label: 'לקוחות' }, { value: 'keys', label: 'מפתחות' }, { value: 'share', label: 'לינק' },
    { value: 'dict', label: 'מילון' }, { value: 'advanced', label: 'מתקדם' },
  ];

  return (
    <div className="flex flex-col gap-3">
      {msg && <div role="status" className="fixed bottom-6 left-1/2 z-[60] -translate-x-1/2 rounded-full bg-ink px-4 py-2 text-sm text-white">{msg}</div>}
      <div className="overflow-x-auto"><div className="min-w-[500px]"><Segmented label="אזורי הגדרות" value={tab} onChange={setTab} options={tabs} /></div></div>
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
            <div className="grid gap-2 sm:grid-cols-2">
              {([
                ['none', 'רק אני', 'כל אחד אחר נכנס בשם וסיסמה מלשונית "לקוחות" (עם המפתח שהגדרת לו), או מזין מפתח משלו.'],
                ['all', 'כולם', 'כל מי שיש לו את הלינק משתמש במפתחות שלך.'],
              ] as const).map(([v, title, text]) => (
                <label key={v} className={`flex cursor-pointer items-start gap-2 rounded-xl border p-3 ${(s.access === 'all' ? 'all' : 'none') === v ? 'border-accent bg-[#F7F7FE]' : 'border-line'}`}>
                  <input type="radio" name="access" checked={(s.access === 'all' ? 'all' : 'none') === v} onChange={() => patch({ access: v })} className="mt-1 h-4 w-4 accent-[#3D3BD9]" />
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

      {tab === 'clients' && <Clients copy={copy} flash={flash} />}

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
