import { useEffect, useState, type ReactNode } from 'react';
import { api, local, HttpError } from './api';
import { Modal, Toggle, copyText } from './ui';

interface AdminSettings {
  enabled: boolean;
  access: 'team' | 'all' | 'none';
  teamToken: string;
  dailyLimit: number;
  usageToday: number;
  keys: { gemini: string | null; elevenlabs: string | null };
  geminiFromEnv: boolean;
  ttsModel: string;
  textModel: string;
  publicUrl: string;
  dictionary: { word: string; say: string }[];
}

export function clientLink(publicUrl: string) {
  return (publicUrl || window.location.origin) + '/';
}

function Login({ onDone, setup }: { onDone: () => void; setup: boolean }) {
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const mismatch = setup && again.length > 0 && again !== password;
  return (
    <form className="flex flex-col gap-4" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setErr('');
      try {
        const r = await api<{ token: string }>(setup ? '/api/admin/setup' : '/api/admin/login', { body: { password } });
        local.setAdminToken(r.token); onDone();
      } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
    }}>
      {setup && <div className="rounded-xl bg-accent-soft p-3 text-sm leading-normal text-[#3F3E7A]">זו הכניסה הראשונה. בחר סיסמת מנהל (8 תווים לפחות). רק מי שיודע אותה יוכל לשנות הגדרות ולהשבית את המערכת.</div>}
      <label htmlFor="apw" className="text-sm font-semibold">{setup ? 'סיסמת מנהל חדשה' : 'סיסמת מנהל'}</label>
      <input id="apw" type="password" autoComplete={setup ? 'new-password' : 'current-password'} autoFocus value={password} onChange={(e) => setPassword(e.target.value)}
        className="h-[52px] rounded-[14px] border border-field px-3.5 text-base" />
      {setup && (
        <>
          <label htmlFor="apw2" className="text-sm font-semibold">שוב, לאימות</label>
          <input id="apw2" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)}
            className="h-[52px] rounded-[14px] border border-field px-3.5 text-base" />
          {mismatch && <div className="text-sm text-[#B4321F]">הסיסמאות לא זהות.</div>}
        </>
      )}
      {err && <div role="alert" className="rounded-xl bg-[#FDECEA] p-3 text-sm text-[#B4321F]">{err}</div>}
      <button type="submit" disabled={busy || !password || (setup && (password.length < 8 || again !== password))}
        className="h-[52px] rounded-2xl bg-ink text-base font-semibold text-white">{busy ? 'בודק…' : setup ? 'צור סיסמה והיכנס' : 'כניסה'}</button>
    </form>
  );
}

function Section({ title, children, className = '' }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section className={`flex flex-col gap-4 rounded-3xl border border-line bg-white p-5 ${className}`}>
      <h3 className="m-0 text-[18px] font-semibold">{title}</h3>
      {children}
    </section>
  );
}

function KeyRow({ kind, label, masked, note, onSaved }: { kind: 'gemini' | 'elevenlabs'; label: string; masked: string | null; note?: string; onSaved: () => void }) {
  const [edit, setEdit] = useState(false);
  const [value, setValue] = useState('');
  const save = async (v: string) => { await api('/api/admin/keys', { method: 'PUT', body: { kind, value: v } }); setEdit(false); setValue(''); onSaved(); };
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-line p-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-[160px] flex-1">
          <div className="text-[15px] font-semibold">{label}</div>
          <div dir="ltr" className="font-mono text-sm text-muted">{masked || '— לא הוגדר —'}</div>
        </div>
        <span className={`rounded-full px-2.5 py-1 text-[13px] ${masked ? 'bg-ok-soft text-ok' : 'bg-chip text-muted'}`}>{masked ? 'מוגדר' : 'חסר'}</span>
        <button type="button" onClick={() => setEdit(!edit)} className="h-10 rounded-xl border border-field bg-white px-3.5 text-sm">{masked ? 'החלף' : 'הוסף'}</button>
        {masked && <button type="button" onClick={() => confirmRemove() && save('')} className="h-10 rounded-xl border border-[#F3C2BA] bg-white px-3.5 text-sm text-[#B4321F]">מחק</button>}
      </div>
      {note && <div className="text-xs text-muted">{note}</div>}
      {edit && (
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (value.trim()) save(value); }}>
          <input type="password" autoComplete="off" dir="ltr" aria-label={`מפתח ${label}`} value={value} onChange={(e) => setValue(e.target.value)}
            className="h-11 min-w-0 flex-1 rounded-xl border border-field px-3 text-base" />
          <button type="submit" disabled={!value.trim()} className="h-11 rounded-xl bg-accent px-4 text-sm font-semibold text-white">שמור</button>
        </form>
      )}
    </div>
  );
  function confirmRemove() { return window.confirm?.(`למחוק את מפתח ${label} מהמערכת?`) ?? true; }
}

function Settings({ onLogout }: { onLogout: () => void }) {
  const [s, setS] = useState<AdminSettings | null>(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [pw, setPw] = useState({ current: '', next: '' });
  const [dict, setDict] = useState<{ word: string; say: string }[]>([]);

  const load = async () => {
    try { const r = await api<AdminSettings>('/api/admin/settings'); setS(r); setDict(r.dictionary); }
    catch (x) { if (x instanceof HttpError && x.status === 401) onLogout(); else setErr((x as Error).message); }
  };
  useEffect(() => { load(); }, []);

  const patch = async (p: Partial<AdminSettings>) => {
    setS((cur) => (cur ? { ...cur, ...p } : cur));
    try { await api('/api/admin/settings', { method: 'PUT', body: p }); flash('נשמר'); } catch (x) { setErr((x as Error).message); load(); }
  };
  const flash = (t: string) => { setMsg(t); setTimeout(() => setMsg(''), 1800); };
  const copy = async (t: string) => flash((await copyText(t)) ? 'הקישור הועתק' : 'לא ניתן להעתיק. סמן והעתק ידנית.');

  if (!s) return <div className="p-6 text-center text-muted">{err || 'טוען…'}</div>;
  const client = clientLink(s.publicUrl);
  const team = `${client}?team=${s.teamToken}`;

  return (
    <div className="flex flex-col gap-4">
      {msg && <div role="status" className="fixed bottom-6 left-1/2 z-[60] -translate-x-1/2 rounded-full bg-ink px-4 py-2 text-sm text-white">{msg}</div>}
      {err && <div role="alert" className="rounded-xl bg-[#FDECEA] p-3 text-sm text-[#B4321F]">{err}</div>}

      <section className={`flex flex-wrap items-center gap-5 rounded-3xl border p-5 ${s.enabled ? 'border-line bg-white' : 'border-[#F3C2BA] bg-[#FFF6F4]'}`}>
        <span className={`flex h-[52px] w-[52px] items-center justify-center rounded-2xl ${s.enabled ? 'bg-ok-soft' : 'bg-[#FDECEA]'}`}>
          <span className={`h-3.5 w-3.5 rounded-full ${s.enabled ? 'bg-[#1F9D55]' : 'bg-danger'}`} />
        </span>
        <div className="min-w-[220px] flex-1">
          <div className="text-xl font-semibold">{s.enabled ? 'המערכת פעילה' : 'המערכת מושבתת'}</div>
          <div className="text-sm text-[#5A5C66]">היום: {s.usageToday} קבצים {s.dailyLimit ? `מתוך מגבלה של ${s.dailyLimit}` : '(ללא מגבלה)'} במפתחות המערכת</div>
        </div>
        {s.enabled
          ? <button type="button" onClick={() => patch({ enabled: false })} className="h-[52px] rounded-[14px] bg-danger px-5 text-base font-semibold text-white">השבת מערכת עכשיו</button>
          : <button type="button" onClick={() => patch({ enabled: true })} className="h-[52px] rounded-[14px] bg-[#1F9D55] px-5 text-base font-semibold text-white">הפעל מחדש</button>}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="מפתחות API ראשיים">
          <KeyRow kind="gemini" label="Gemini" masked={s.keys.gemini} onSaved={load}
            note={s.geminiFromEnv ? 'כרגע בשימוש המפתח מקובץ .env. מפתח שיישמר כאן יקבל עדיפות.' : undefined} />
          <KeyRow kind="elevenlabs" label="ElevenLabs" masked={s.keys.elevenlabs} onSaved={load} note="יופעל במסך היצירה בשלב 2." />
          <div className="text-[13px] text-muted">המפתחות נשמרים מוצפנים בשרת ולעולם לא נשלחים לדפדפן.</div>
          <div className="flex flex-wrap items-center gap-3">
            <label htmlFor="limit" className="text-sm font-semibold">מגבלה יומית במפתחות המערכת</label>
            <input id="limit" type="number" min={0} value={s.dailyLimit} onChange={(e) => setS({ ...s, dailyLimit: Number(e.target.value) })}
              onBlur={() => patch({ dailyLimit: s.dailyLimit })} className="h-11 w-28 rounded-xl border border-field px-3 text-base" />
            <span className="text-sm text-[#5A5C66]">קבצים ביום (0 = ללא מגבלה)</span>
          </div>
        </Section>

        <Section title="מי משתמש במפתחות שלי?">
          {([
            ['team', 'קישור צוות בלבד', 'אתה והעובדים. לקוחות בקישור הציבורי יתבקשו מפתח משלהם.'],
            ['all', 'כולם', 'גם הקישור הציבורי משתמש במפתחות שלך. מתאים לפתיחה זמנית.'],
            ['none', 'אף אחד', 'כולם, כולל העובדים, רק עם מפתח אישי. אתה כמנהל ממשיך להשתמש במפתחות.'],
          ] as const).map(([v, title, text]) => (
            <label key={v} className={`flex cursor-pointer items-start gap-3 rounded-2xl border p-4 ${s.access === v ? 'border-accent bg-[#F7F7FE]' : 'border-line'}`}>
              <input type="radio" name="access" checked={s.access === v} onChange={() => patch({ access: v })} className="mt-1 h-[18px] w-[18px] accent-[#3D3BD9]" />
              <span><span className="block text-[15px] font-semibold">{title}</span><span className="block text-sm leading-normal text-[#5A5C66]">{text}</span></span>
            </label>
          ))}
        </Section>

        <Section title="קישורים">
          {[
            ['לינק ללקוח (ציבורי)', client, 'בלי גישה למפתחות שלך. אפשר לשלוח לכמה לקוחות — כל אחד רואה רק את שלו.'],
            ['לינק צוות (פרטי)', team, 'משתמש במפתחות המערכת. לשליחה לעובדים בלבד.'],
          ].map(([title, url, note]) => (
            <div key={title} className="flex flex-col gap-2">
              <div className="text-sm font-semibold">{title}</div>
              <div className="flex gap-2">
                <div dir="ltr" className="flex h-11 min-w-0 flex-1 items-center overflow-hidden text-ellipsis whitespace-nowrap rounded-xl bg-chip px-3 text-sm text-[#4A4C56]">{url}</div>
                <button type="button" onClick={() => copy(url)} className="h-11 rounded-xl bg-accent px-4 text-sm font-semibold text-white">העתק</button>
              </div>
              <div className="text-[13px] text-muted">{note}</div>
            </div>
          ))}
          <button type="button" onClick={async () => { const r = await api<{ teamToken: string }>('/api/admin/team-token', { body: {} }); setS({ ...s, teamToken: r.teamToken }); flash('נוצר קישור צוות חדש'); }}
            className="h-10 self-start rounded-xl border border-[#F3C2BA] bg-white px-3.5 text-sm text-[#B4321F]">צור קישור צוות חדש (הישן יפסיק לעבוד)</button>
          <div className="flex flex-col gap-2">
            <label htmlFor="purl" className="text-sm font-semibold">כתובת האתר (לקישורים)</label>
            <input id="purl" dir="ltr" placeholder={window.location.origin} value={s.publicUrl} onChange={(e) => setS({ ...s, publicUrl: e.target.value })}
              onBlur={() => patch({ publicUrl: s.publicUrl })} className="h-11 rounded-xl border border-field px-3 text-base" />
            <div className="text-[13px] text-muted">ריק = הכתובת הנוכחית. מלא אחרי ההעלאה לענן.</div>
          </div>
        </Section>

        <Section title="מילון הגייה משותף">
          <div className="flex flex-col gap-2">
            {dict.map((d, i) => (
              <div key={i} className="flex items-center gap-2">
                <input aria-label="מילה" value={d.word} onChange={(e) => setDict(dict.map((x, j) => (j === i ? { ...x, word: e.target.value } : x)))} className="h-10 min-w-0 flex-1 rounded-xl border border-field px-3 text-[15px]" />
                <span className="text-accent" aria-hidden="true">←</span>
                <input aria-label="איך להגות" value={d.say} onChange={(e) => setDict(dict.map((x, j) => (j === i ? { ...x, say: e.target.value } : x)))} className="h-10 min-w-0 flex-1 rounded-xl border border-field px-3 text-[15px]" />
                <button type="button" aria-label="הסר מילה" onClick={() => setDict(dict.filter((_, j) => j !== i))} className="h-10 w-10 flex-none rounded-xl border border-field text-muted">×</button>
              </div>
            ))}
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => setDict([...dict, { word: '', say: '' }])} className="h-10 rounded-xl bg-accent-soft px-3.5 text-sm font-semibold text-accent">+ מילה</button>
            <button type="button" onClick={() => patch({ dictionary: dict.filter((d) => d.word.trim()) })} className="h-10 rounded-xl bg-accent px-4 text-sm font-semibold text-white">שמור מילון</button>
          </div>
          <div className="text-[13px] text-muted">לדוגמה: "OneQ" ← "וואן קיו", "תור" ← "תּוֹר". חל על כל המשתמשים.</div>
        </Section>

        <Section title="מתקדם" className="lg:col-span-2">
          <div className="grid gap-4 md:grid-cols-3">
            <div className="flex flex-col gap-2">
              <label htmlFor="ttsm" className="text-sm font-semibold">מודל דיבור (Gemini)</label>
              <input id="ttsm" dir="ltr" value={s.ttsModel} onChange={(e) => setS({ ...s, ttsModel: e.target.value })} onBlur={() => patch({ ttsModel: s.ttsModel })} className="h-11 rounded-xl border border-field px-3 text-base" />
            </div>
            <div className="flex flex-col gap-2">
              <label htmlFor="txtm" className="text-sm font-semibold">מודל טקסט (האנשה)</label>
              <input id="txtm" dir="ltr" value={s.textModel} onChange={(e) => setS({ ...s, textModel: e.target.value })} onBlur={() => patch({ textModel: s.textModel })} className="h-11 rounded-xl border border-field px-3 text-base" />
            </div>
            <form className="flex flex-col gap-2" onSubmit={async (e) => {
              e.preventDefault();
              try { const r = await api<{ token: string }>('/api/admin/password', { body: pw }); local.setAdminToken(r.token); setPw({ current: '', next: '' }); flash('הסיסמה הוחלפה'); }
              catch (x) { setErr((x as Error).message); }
            }}>
              <span className="text-sm font-semibold">החלפת סיסמה</span>
              <input type="password" autoComplete="current-password" aria-label="סיסמה נוכחית" placeholder="נוכחית" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} className="h-11 rounded-xl border border-field px-3 text-base" />
              <input type="password" autoComplete="new-password" aria-label="סיסמה חדשה" placeholder="חדשה (8+ תווים)" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} className="h-11 rounded-xl border border-field px-3 text-base" />
              <button type="submit" disabled={!pw.current || pw.next.length < 8} className="h-10 rounded-xl bg-ink text-sm font-semibold text-white">החלף (מנתק דפדפנים אחרים)</button>
            </form>
          </div>
        </Section>
      </div>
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
          <div className="-mt-3 mb-4 flex justify-end"><button type="button" onClick={logout} className="h-10 rounded-xl border border-field bg-white px-3.5 text-sm">נעל והתנתק</button></div>
          <Settings onLogout={logout} />
        </>
      ) : <Login setup={needsSetup} onDone={() => { setAuthed(true); onAuthChange(); }} />}
    </Modal>
  );
}
