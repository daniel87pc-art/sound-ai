import { useMemo, useState } from 'react';
import { GENDER_LABEL, TRAIT_LABEL, type Gender, type Trait, type Voice } from './voices';
import { PlayIcon, PauseIcon } from './ui';

/** Scrollable voice list with filters and starred (pinned) voices. Its height comes from the parent. */
export function VoicePicker({ voices, value, onChange, onPreview, previewing, favs, onToggleFav, loading, note }: {
  voices: Voice[];
  value: string;
  onChange: (v: Voice) => void;
  onPreview: (v: Voice) => void;
  previewing: string | null;
  favs: string[];
  onToggleFav: (id: string) => void;
  loading?: boolean;
  note?: string;
}) {
  const [gender, setGender] = useState<Gender | 'all'>('all');
  const [trait, setTrait] = useState<Trait | null>(null);
  const [q, setQ] = useState('');

  const list = useMemo(() => {
    const qq = q.trim().toLowerCase();
    const filtered = voices.filter((v) =>
      (gender === 'all' || v.gender === gender) && (!trait || v.traits.includes(trait)) &&
      (!qq || `${v.label} ${v.desc}`.toLowerCase().includes(qq)));
    // Starred voices first, then the rest in their original order.
    return [...filtered.filter((v) => favs.includes(v.id)), ...filtered.filter((v) => !favs.includes(v.id))];
  }, [voices, gender, trait, q, favs]);

  const chip = (on: boolean) => `shrink-0 rounded-full border px-2.5 py-1 text-xs ${on ? 'border-accent bg-accent text-white' : 'border-field bg-white text-[#3D3F48]'}`;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex items-center gap-2">
        <span className="text-[13px] text-muted">קול</span>
        <input aria-label="חיפוש קול" placeholder="חיפוש…" value={q} onChange={(e) => setQ(e.target.value)}
          className="h-8 min-w-0 flex-1 rounded-lg border border-field px-2.5 text-sm" />
        <span className="text-xs text-muted">{list.length}</span>
      </div>
      <div className="flex flex-wrap gap-1" role="group" aria-label="סינון קולות">
        <button type="button" className={chip(gender === 'all')} aria-pressed={gender === 'all'} onClick={() => setGender('all')}>הכול</button>
        {(['f', 'm'] as Gender[]).map((g) => (
          <button key={g} type="button" className={chip(gender === g)} aria-pressed={gender === g} onClick={() => setGender(gender === g ? 'all' : g)}>{GENDER_LABEL[g]}</button>
        ))}
        {(Object.keys(TRAIT_LABEL) as Trait[]).map((t) => (
          <button key={t} type="button" className={chip(trait === t)} aria-pressed={trait === t} onClick={() => setTrait(trait === t ? null : t)}>{TRAIT_LABEL[t]}</button>
        ))}
      </div>
      <div className="min-h-[160px] flex-1 overflow-y-auto rounded-2xl border border-line bg-[#FCFCFE] p-1.5" role="radiogroup" aria-label="בחירת קול">
        {loading && <div className="p-3 text-sm text-muted">טוען קולות…</div>}
        {!loading && !list.length && <div className="p-3 text-sm text-muted">{note || 'אין קולות שמתאימים לסינון.'}</div>}
        {list.map((v) => {
          const on = v.id === value;
          const fav = favs.includes(v.id);
          return (
            <div key={v.id} className={`mb-1 flex items-center gap-2 rounded-xl border px-2 py-1.5 ${on ? 'border-accent bg-[#F3F3FE]' : 'border-transparent bg-white hover:border-line'}`}>
              <button type="button" aria-label={fav ? `הסר נעיצה של ${v.label}` : `נעץ את ${v.label} בראש הרשימה`} aria-pressed={fav} onClick={() => onToggleFav(v.id)}
                className={`flex h-8 w-7 flex-none items-center justify-center text-lg leading-none ${fav ? 'text-[#E8A400]' : 'text-[#D4D4DC] hover:text-[#E8A400]'}`}>★</button>
              <button type="button" role="radio" aria-checked={on} onClick={() => onChange(v)} className="flex min-w-0 flex-1 items-center gap-2 text-start">
                <span className={`flex h-8 w-8 flex-none items-center justify-center rounded-full text-sm font-semibold ${v.gender === 'f' ? 'bg-[#FFEFEA] text-[#C2410C]' : v.gender === 'm' ? 'bg-[#E3F0FF] text-[#1D4ED8]' : 'bg-chip text-muted'}`} aria-hidden="true">
                  {v.gender === 'f' ? '♀' : v.gender === 'm' ? '♂' : '•'}
                </span>
                <span className="min-w-0">
                  <span dir="auto" className="block truncate text-sm font-semibold">{v.label}</span>
                  <span className="block truncate text-xs text-muted">{[GENDER_LABEL[v.gender], v.desc].filter(Boolean).join(' · ')}</span>
                </span>
              </button>
              <button type="button" aria-label={`השמע דוגמה של ${v.label}`} onClick={() => onPreview(v)}
                className="flex h-8 w-8 flex-none items-center justify-center rounded-full bg-accent-soft text-accent">
                {previewing === v.id ? <PauseIcon /> : <PlayIcon />}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
