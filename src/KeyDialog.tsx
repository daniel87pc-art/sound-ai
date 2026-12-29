import { useEffect, useState, type ReactNode } from 'react';
import { api, local, type Engine } from './api';
import { Modal, Segmented } from './ui';

const STEPS: Record<Engine, { title: string; steps: ReactNode[]; note: string }> = {
  gemini: {
    title: 'איך משיגים מפתח Gemini חינמי?',
    steps: [
      <>נכנסים ל-<a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer" className="font-semibold">aistudio.google.com/apikey</a> עם חשבון Google.</>,
      <>לוחצים <b dir="ltr">Create API key</b>. לא צריך כרטיס אשראי.</>,
      <>מעתיקים את המפתח (מתחיל ב-<span dir="ltr">AIza</span>) ומדביקים כאן.</>,
    ],
    note: 'מפתח חינמי מוגבל במספר יצירות בדקה וביום.',
  },
  eleven: {
    title: 'איך משיגים מפתח ElevenLabs?',
    steps: [
      <>נרשמים ב-<a href="https://elevenlabs.io/app/settings/api-keys" target="_blank" rel="noreferrer" className="font-semibold">elevenlabs.io</a> (יש חשבון חינמי).</>,
      <>בתפריט: <b>Developers</b> ⟵ <b dir="ltr">API Keys</b> ⟵ <b dir="ltr">Create API Key</b>.</>,
      <>מעתיקים את המפתח (מתחיל ב-<span dir="ltr">sk_</span>) ומדביקים כאן.</>,
    ],
    note: 'בחשבון החינמי יש 10,000 תווים בחודש.',
  },
};

export function KeySteps({ engine = 'gemini' }: { engine?: Engine }) {
  const d = STEPS[engine];
  return (
    <div className="flex flex-col gap-2 rounded-[18px] bg-[#F7F7FB] p-3.5">
      <div className="text-[15px] font-semibold">{d.title}</div>
      {d.steps.map((t, i) => (
        <div key={i} className="flex items-start gap-3 text-sm leading-normal text-[#3D3F48]">
          <span className="flex h-6 w-6 flex-none items-center justify-center rounded-full border border-[#DCDCF6] bg-white text-xs font-semibold text-accent">{i + 1}</span>
          <span>{t}</span>
        </div>
      ))}
      <div className="text-xs leading-normal text-muted">{d.note}</div>
    </div>
  );
}

/** A client the owner created: pick your name, type the password the owner gave you. */
export function ClientLogin({ onChanged, current }: { onChanged: () => void; current?: string | null }) {
  const [list, setList] = useState<{ id: string; name: string }[] | null>(null);
  const [id, setId] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { api<{ clients: { id: string; name: string }[] }>('/api/clients').then((r) => setList(r.clients)).catch(() => setList([])); }, []);
  if (current) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-line px-3 py-2">
        <div className="text-sm"><b>מחובר כ: {current}</b><div className="text-xs text-muted">עובד עם המפתח שהוגדר לך.</div></div>
        <button type="button" onClick={() => { local.setClientToken(''); onChanged(); }} className="h-9 rounded-lg border border-field px-3 text-sm">התנתק</button>
      </div>
    );
  }
  if (!list?.length) return null;
  const login = async () => {
    setBusy(true); setErr('');
    try { const r = await api<{ token: string }>('/api/client/login', { body: { id, password } }); local.setClientToken(r.token); setPassword(''); onChanged(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <form className="flex flex-col gap-2 rounded-2xl border border-line p-3" onSubmit={(e) => { e.preventDefault(); if (id && password) login(); }}>
      <div className="text-sm font-semibold">כניסה ללקוח קיים</div>
      <select aria-label="השם שלך" value={id} onChange={(e) => setId(e.target.value)} className="h-11 rounded-xl border border-field bg-white px-3 text-base">
        <option value="">בחר את השם שלך…</option>
        {list.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
      <div className="flex gap-2">
        <input type="password" aria-label="סיסמה" placeholder="סיסמה" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)}
          className="h-11 min-w-0 flex-1 rounded-xl border border-field px-3 text-base" />
        <button type="submit" disabled={!id || !password || busy} className="h-11 rounded-xl bg-ink px-4 text-sm font-semibold text-white">{busy ? '…' : 'כניסה'}</button>
      </div>
      {err && <div role="alert" className="text-xs text-[#B4321F]">{err}</div>}
    </form>
  );
}

export function KeyForm({ onSaved, initial = 'gemini', steps = false }: { onSaved: () => void; initial?: Engine; steps?: boolean }) {
  const [engine, setEngine] = useState<Engine>(initial);
  const [value, setValue] = useState('');
  const save = () => { local.setUserKey(engine, value); setValue(''); onSaved(); };
  return (
    <form className="flex flex-col gap-2.5" onSubmit={(e) => { e.preventDefault(); if (value.trim()) save(); }}>
      <Segmented label="סוג מפתח" value={engine} onChange={setEngine} options={[{ value: 'gemini', label: 'Gemini · חינמי' }, { value: 'eleven', label: 'ElevenLabs' }]} />
      <div className="flex flex-col gap-1.5">
        <label htmlFor="ukey" className="text-sm font-semibold">מפתח API</label>
        <input id="ukey" type="password" autoComplete="off" dir="ltr" placeholder={engine === 'gemini' ? 'AIzaSy...' : 'sk_...'} value={value} onChange={(e) => setValue(e.target.value)}
          className="h-11 rounded-[14px] border border-field px-3.5 text-base" />
        <div className="text-xs text-muted">המפתח נשמר רק בדפדפן הזה ונשלח רק בזמן יצירה. השרת לא שומר אותו.</div>
      </div>
      <button type="submit" disabled={!value.trim()} className="h-11 rounded-2xl bg-accent text-base font-semibold text-white">חבר</button>
      {steps && <KeySteps engine={engine} />}
    </form>
  );
}

/** Two-step button (no browser confirm dialog: it is blocked inside some hosts). */
function ClearAll({ onDone }: { onDone: () => void }) {
  const [sure, setSure] = useState(false);
  return sure ? (
    <div className="flex items-center gap-2 text-xs">
      <span>לנקות מהדפדפן הזה מפתחות, סגנונות והגדרות?</span>
      <button type="button" onClick={() => { local.clearAll(); setSure(false); onDone(); }} className="rounded-lg bg-[#B4321F] px-2.5 py-1 text-white">כן, נקה</button>
      <button type="button" onClick={() => setSure(false)} className="rounded-lg border border-field px-2.5 py-1">ביטול</button>
    </div>
  ) : (
    <button type="button" onClick={() => setSure(true)} className="self-start text-xs text-muted underline">נקה הכול מהדפדפן הזה</button>
  );
}

export function KeyDialog({ onClose, onChanged, clientName }: { onClose: () => void; onChanged: () => void; clientName?: string | null }) {
  const [, force] = useState(0);
  const changed = () => { force((n) => n + 1); onChanged(); };
  const row = (e: Engine, label: string) => {
    const k = local.userKey(e);
    if (!k) return null;
    return (
      <div key={e} className="flex items-center justify-between gap-3 rounded-2xl border border-line px-3 py-2">
        <div>
          <div className="text-sm font-semibold">{label} · מחובר</div>
          <div dir="ltr" className="font-mono text-xs text-muted">{k.slice(0, 6)}••••••{k.slice(-4)}</div>
        </div>
        <button type="button" onClick={() => { local.setUserKey(e, ''); changed(); }} className="h-9 rounded-lg border border-[#F3C2BA] bg-white px-3 text-sm text-[#B4321F]">הסר</button>
      </div>
    );
  };
  return (
    <Modal title="המפתח שלי" onClose={onClose} wide>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-3">
          <ClientLogin onChanged={changed} current={clientName} />
          {row('gemini', 'Gemini')}
          {row('eleven', 'ElevenLabs')}
          {!clientName && !local.userKey('gemini') && !local.userKey('eleven') && (
            <div className="rounded-2xl bg-[#F7F7FB] p-3 text-sm leading-normal text-[#4A4C56]">קיבלת שם וסיסמה מבעל המערכת? היכנס למעלה. אחרת, חבר מפתח משלך.</div>
          )}
          <ClearAll onDone={changed} />
        </div>
        <KeyForm onSaved={changed} steps initial={local.userKey('gemini') ? 'eleven' : 'gemini'} />
      </div>
    </Modal>
  );
}

/** Welcome card: client login or own key, one at a time so it fits on one screen. */
export function ConnectCard({ hasClients, onChanged }: { hasClients: boolean; onChanged: () => void }) {
  const [mode, setMode] = useState<'client' | 'key'>(hasClients ? 'client' : 'key');
  return (
    <div className="flex flex-col gap-3">
      {hasClients && <Segmented label="איך להתחבר" value={mode} onChange={setMode} options={[{ value: 'client', label: 'יש לי שם וסיסמה' }, { value: 'key', label: 'מפתח משלי' }]} />}
      {mode === 'client' && hasClients ? <ClientLogin onChanged={onChanged} /> : <KeyForm steps onSaved={onChanged} />}
    </div>
  );
}
