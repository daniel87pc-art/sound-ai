import { useMemo, useState } from 'react';
import { GEMINI_VOICES, GENDER_LABEL, TRAIT_LABEL, type Gender, type Trait } from './voices';
import { PlayIcon, PauseIcon } from './ui';

export function VoicePicker({ value, onChange, onPreview, previewing }: {
  value: string;
  onChange: (id: string) => void;
  onPreview: (id: string) => void;
  previewing: string | null;
}) {
  const [gender, setGender] = useState<Gender | 'all'>('all');
  const [trait, setTrait] = useState<Trait | null>(null);
  const [showAll, setShowAll] = useState(false);

  const list = useMemo(() => GEMINI_VOICES.filter((v) =>
    (gender === 'all' || v.gender === gender) && (!trait || v.traits.includes(trait))), [gender, trait]);
  const shown = showAll ? list : list.slice(0, 5);
  // Keep the selected voice visible even when it is past the first five.
  const sel = list.find((v) => v.id === value);
  const visible = sel && !shown.includes(sel) ? [sel, ...shown.slice(0, 4)] : shown;

  const chip = (on: boolean) => `rounded-full border px-3 py-1.5 text-[13px] ${on ? 'border-accent bg-accent text-white' : 'border-field bg-white text-[#3D3F48]'}`;

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between">
        <span className="text-[13px] text-muted">קול</span>
        <span className="text-[13px] text-muted">{list.length} קולות</span>
      </div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="סינון קולות">
        <button type="button" className={chip(gender === 'all')} aria-pressed={gender === 'all'} onClick={() => setGender('all')}>הכול</button>
        {(['f', 'm'] as Gender[]).map((g) => (
          <button key={g} type="button" className={chip(gender === g)} aria-pressed={gender === g} onClick={() => setGender(g)}>{GENDER_LABEL[g]}</button>
        ))}
        {(Object.keys(TRAIT_LABEL) as Trait[]).map((t) => (
          <button key={t} type="button" className={chip(trait === t)} aria-pressed={trait === t} onClick={() => setTrait(trait === t ? null : t)}>{TRAIT_LABEL[t]}</button>
        ))}
      </div>
      <div className="flex flex-col gap-1.5" role="radiogroup" aria-label="בחירת קול">
        {visible.map((v) => {
          const on = v.id === value;
          return (
            <div key={v.id} className={`flex items-center gap-2.5 rounded-2xl border p-2.5 ${on ? 'border-accent bg-[#F7F7FE]' : 'border-line bg-white'}`}>
              <button type="button" role="radio" aria-checked={on} onClick={() => onChange(v.id)} className="flex min-w-0 flex-1 items-center gap-2.5 text-start">
                <span className={`flex h-9 w-9 flex-none items-center justify-center rounded-full text-[15px] font-semibold ${v.gender === 'f' ? 'bg-[#FFEFEA] text-[#C2410C]' : 'bg-[#E3F0FF] text-[#1D4ED8]'}`} aria-hidden="true">
                  {v.gender === 'f' ? '♀' : '♂'}
                </span>
                <span className="min-w-0">
                  <span dir="ltr" className="block text-sm font-semibold">{v.label}</span>
                  <span className="block text-xs text-muted">{GENDER_LABEL[v.gender]} · {v.desc} · {v.traits.map((t) => TRAIT_LABEL[t]).join(', ')}</span>
                </span>
              </button>
              <button type="button" aria-label={`השמע דוגמה של ${v.label}`} onClick={() => onPreview(v.id)}
                className="flex h-9 w-9 flex-none items-center justify-center rounded-full bg-accent-soft text-accent">
                {previewing === v.id ? <PauseIcon /> : <PlayIcon />}
              </button>
            </div>
          );
        })}
        {!list.length && <div className="rounded-2xl bg-chip p-3 text-sm text-muted">אין קולות שמתאימים לסינון.</div>}
      </div>
      {list.length > 5 && (
        <button type="button" onClick={() => setShowAll(!showAll)} className="h-10 rounded-xl text-sm font-semibold text-accent hover:bg-accent-soft">
          {showAll ? 'הצג פחות' : `הצג את כל ${list.length} הקולות`}
        </button>
      )}
    </div>
  );
}
