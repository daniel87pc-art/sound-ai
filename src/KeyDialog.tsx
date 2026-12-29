import { useState } from 'react';
import { local, type Engine } from './api';
import { Modal, Segmented } from './ui';

export function KeySteps() {
  return (
    <div className="flex flex-col gap-2.5 rounded-[18px] bg-[#F7F7FB] p-4">
      <div className="text-[15px] font-semibold">איך משיגים מפתח Gemini חינמי?</div>
      {[
        <>נכנסים ל-<a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer" className="font-semibold">aistudio.google.com/apikey</a> עם חשבון Google.</>,
        <>לוחצים <b dir="ltr">Create API key</b>. לא צריך כרטיס אשראי.</>,
        <>מעתיקים את המפתח ומדביקים כאן.</>,
      ].map((t, i) => (
        <div key={i} className="flex items-start gap-3 text-sm leading-normal text-[#3D3F48]">
          <span className="flex h-6 w-6 flex-none items-center justify-center rounded-full border border-[#DCDCF6] bg-white text-xs font-semibold text-accent">{i + 1}</span>
          <span>{t}</span>
        </div>
      ))}
      <div className="text-xs leading-normal text-muted">ב-ElevenLabs יש גם חשבון חינמי (10,000 תווים בחודש): elevenlabs.io ⟵ Developers ⟵ API Keys.</div>
    </div>
  );
}

export function KeyForm({ onSaved, initial = 'gemini' }: { onSaved: () => void; initial?: Engine }) {
  const [engine, setEngine] = useState<Engine>(initial);
  const [value, setValue] = useState('');
  const save = () => { local.setUserKey(engine, value); setValue(''); onSaved(); };
  return (
    <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); if (value.trim()) save(); }}>
      <Segmented label="סוג מפתח" value={engine} onChange={setEngine} options={[{ value: 'gemini', label: 'Gemini · חינמי' }, { value: 'eleven', label: 'ElevenLabs' }]} />
      <div className="flex flex-col gap-1.5">
        <label htmlFor="ukey" className="text-sm font-semibold">מפתח API</label>
        <input id="ukey" type="password" autoComplete="off" dir="ltr" placeholder={engine === 'gemini' ? 'AIzaSy...' : 'sk_...'} value={value} onChange={(e) => setValue(e.target.value)}
          className="h-12 rounded-[14px] border border-field px-3.5 text-base" />
        <div className="text-xs text-muted">המפתח נשמר רק בדפדפן הזה ונשלח רק בזמן יצירה. השרת לא שומר אותו.</div>
      </div>
      <button type="submit" disabled={!value.trim()} className="h-12 rounded-2xl bg-accent text-base font-semibold text-white">חבר</button>
    </form>
  );
}

function TeamCode({ onChanged }: { onChanged: () => void }) {
  const [code, setCode] = useState('');
  const has = !!local.teamToken();
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-line p-3">
      <div className="text-sm font-semibold">קוד צוות {has && <span className="font-normal text-ok">· מחובר</span>}</div>
      <div className="text-xs text-muted">עובדים מקבלים מהמנהל קוד צוות, ואז עובדים על מפתחות המערכת בלי מפתח משלהם.</div>
      {has ? (
        <button type="button" onClick={() => { local.setTeamToken(''); onChanged(); }} className="h-9 self-start rounded-lg border border-field px-3 text-sm">נתק קוד צוות</button>
      ) : (
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (code.trim()) { local.setTeamToken(code); setCode(''); onChanged(); } }}>
          <input aria-label="קוד צוות" dir="ltr" value={code} onChange={(e) => setCode(e.target.value)} className="h-10 min-w-0 flex-1 rounded-lg border border-field px-3 text-base" />
          <button type="submit" disabled={!code.trim()} className="h-10 rounded-lg bg-ink px-4 text-sm font-semibold text-white">חבר</button>
        </form>
      )}
    </div>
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

export function KeyDialog({ onClose, onChanged }: { onClose: () => void; onChanged: () => void }) {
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
    <Modal title="המפתח שלי" onClose={onClose}>
      <div className="flex flex-col gap-3">
        {row('gemini', 'Gemini')}
        {row('eleven', 'ElevenLabs')}
        <KeyForm onSaved={changed} initial={local.userKey('gemini') ? 'eleven' : 'gemini'} />
        <TeamCode onChanged={changed} />
        <details className="text-sm"><summary className="cursor-pointer text-accent">איך משיגים מפתח חינמי?</summary><div className="mt-2"><KeySteps /></div></details>
        <ClearAll onDone={changed} />
      </div>
    </Modal>
  );
}
