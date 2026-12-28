import { useState } from 'react';
import { local } from './api';
import { Modal } from './ui';

export function KeySteps() {
  return (
    <div className="flex flex-col gap-3 rounded-[18px] bg-[#F7F7FB] p-4">
      <div className="text-[15px] font-semibold">איך משיגים מפתח Gemini חינמי?</div>
      {[
        <>נכנסים ל-<a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer" className="font-semibold">aistudio.google.com/apikey</a> עם חשבון Google.</>,
        <>לוחצים <b dir="ltr">Create API key</b>. לא צריך כרטיס אשראי.</>,
        <>מעתיקים את המפתח ומדביקים כאן.</>,
      ].map((t, i) => (
        <div key={i} className="flex items-start gap-3 text-sm leading-normal text-[#3D3F48]">
          <span className="flex h-[26px] w-[26px] flex-none items-center justify-center rounded-full border border-[#DCDCF6] bg-white text-[13px] font-semibold text-accent">{i + 1}</span>
          <span>{t}</span>
        </div>
      ))}
      <div className="text-xs leading-normal text-muted">במפתח חינמי יש מגבלת שימוש יומית של Google, ו-Google עשויה להשתמש בטקסטים לשיפור המוצרים שלה.</div>
    </div>
  );
}

export function KeyForm({ onSaved }: { onSaved: () => void }) {
  const [value, setValue] = useState('');
  const save = () => { local.setUserGeminiKey(value); setValue(''); onSaved(); };
  return (
    <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); if (value.trim()) save(); }}>
      <div className="flex flex-col gap-2">
        <label htmlFor="ukey" className="text-sm font-semibold">מפתח Gemini API</label>
        <input id="ukey" type="password" autoComplete="off" dir="ltr" placeholder="AIzaSy..." value={value} onChange={(e) => setValue(e.target.value)}
          className="h-[52px] rounded-[14px] border border-field px-3.5 text-base" />
        <div className="text-xs text-muted">המפתח נשמר רק בדפדפן הזה ונשלח רק בזמן יצירה. השרת לא שומר אותו.</div>
      </div>
      <button type="submit" disabled={!value.trim()} className="h-[54px] rounded-2xl bg-accent text-[17px] font-semibold text-white">חבר והתחל</button>
    </form>
  );
}

export function KeyDialog({ onClose, onChanged }: { onClose: () => void; onChanged: () => void }) {
  const current = local.userGeminiKey();
  return (
    <Modal title="המפתח שלי" onClose={onClose}>
      <div className="flex flex-col gap-5">
        {current ? (
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-line p-4">
            <div>
              <div className="text-[15px] font-semibold">Gemini · מחובר</div>
              <div dir="ltr" className="font-mono text-sm text-muted">{current.slice(0, 6)}••••••••{current.slice(-4)}</div>
            </div>
            <button type="button" onClick={() => { local.setUserGeminiKey(''); onChanged(); }}
              className="h-10 rounded-xl border border-[#F3C2BA] bg-white px-3.5 text-sm text-[#B4321F]">הסר מפתח</button>
          </div>
        ) : null}
        <KeyForm onSaved={() => { onChanged(); onClose(); }} />
        {!current && <KeySteps />}
        <div className="rounded-xl bg-chip p-3 text-[13px] text-muted">מפתח ElevenLabs אישי יתווסף בשלב הבא.</div>
      </div>
    </Modal>
  );
}
