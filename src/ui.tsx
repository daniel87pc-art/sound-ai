import type { ReactNode } from 'react';

export function Logo() {
  return (
    <div className="flex items-center gap-3">
      <div className="flex h-11 w-11 items-center justify-center gap-[3px] rounded-2xl bg-accent" aria-hidden="true">
        {[12, 22, 16, 26, 10].map((h, i) => <span key={i} className="w-[3px] rounded bg-white" style={{ height: h }} />)}
      </div>
      <div>
        <div dir="ltr" className="font-display text-[26px] font-light leading-none">Sound <span className="font-semibold text-accent">AI</span></div>
        <div className="mt-1 text-[13px] text-muted">סטודיו קול בעברית</div>
      </div>
    </div>
  );
}

export function Wave({ bars, progress = 0, active = false, height = 36 }: { bars: number[]; progress?: number; active?: boolean; height?: number }) {
  const cut = Math.round(bars.length * progress);
  return (
    <div dir="ltr" className="flex flex-1 items-center gap-[2px]" style={{ height }} aria-hidden="true">
      {bars.map((b, i) => (
        <span key={i} className="flex-1 rounded-sm" style={{
          height: Math.max(4, b * height),
          background: active ? (i < cut ? 'var(--color-accent)' : 'var(--color-accent-line)') : '#D9D9E3',
        }} />
      ))}
    </div>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: {
  value: T; options: { value: T; label: string; disabled?: boolean; hint?: string }[]; onChange: (v: T) => void; label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="grid gap-1 rounded-xl bg-chip p-1 text-sm" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0,1fr))` }}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} disabled={o.disabled} title={o.hint}
          onClick={() => onChange(o.value)}
          className={`rounded-[9px] px-2 py-2 ${value === o.value ? 'bg-white font-semibold shadow-sm' : 'text-[#5A5C66]'}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-3xl border border-line bg-white ${className}`}>{children}</div>;
}

export function Modal({ title, onClose, children, wide = false }: { title: string; onClose?: () => void; children: ReactNode; wide?: boolean }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(23,24,28,.28)] p-3 sm:p-6" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div role="dialog" aria-modal="true" aria-label={title} className={`flex max-h-[94dvh] w-full flex-col ${wide ? 'max-w-[860px]' : 'max-w-md'} rounded-[24px] bg-white p-5 shadow-2xl sm:p-6`}>
        <div className="mb-4 flex flex-none items-center justify-between gap-4">
          <h2 className="m-0 font-display text-[22px] font-medium leading-tight">{title}</h2>
          {onClose && <button type="button" aria-label="סגור" onClick={onClose} className="h-9 w-9 flex-none rounded-xl border border-field bg-white text-lg text-[#5A5C66]">×</button>}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}
      className={`relative h-[26px] w-11 flex-none rounded-full transition-colors ${on ? 'bg-accent' : 'bg-[#D4D4DC]'}`}>
      <span className={`absolute top-[3px] h-5 w-5 rounded-full bg-white shadow transition-all ${on ? 'left-[3px]' : 'left-[21px]'}`} />
    </button>
  );
}

export const PlayIcon = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4v16l13-8z" /></svg>;
export const PauseIcon = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 4h4v16H6zM14 4h4v16h-4z" /></svg>;
export const DownIcon = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>;
export const LockIcon = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>;
export const LinkIcon = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></svg>;
export const KeyIcon = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="8" cy="15" r="4" /><path d="M11 12l9-9M17 6l3 3M15 8l2 2" /></svg>;
export const SparkIcon = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1" /></svg>;

export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}
