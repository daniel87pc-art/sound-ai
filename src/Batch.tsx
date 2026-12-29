import { useMemo, useRef, useState } from 'react';
import { api, type Engine } from './api';
import { render, exportAudio, duration, type Finish, type Format } from './audio';
import { toVersions, stamp, type Version } from './App';
import { Card, Segmented, Wave, PlayIcon, PauseIcon, DownIcon } from './ui';
import { makeZip, downloadBlob } from './zip';

type Split = 'line' | 'blank';
interface Row { id: string; text: string; status: 'wait' | 'busy' | 'ok' | 'err'; err?: string; v?: Version; checked: boolean }

function splitText(t: string, mode: Split): string[] {
  const parts = mode === 'line' ? t.split(/\n/) : t.split(/\n\s*\n/);
  return parts.map((p) => p.trim()).filter(Boolean);
}

export function Batch({ voiceLabel, engine, finish, format, onFormat, generateBody, play, playing, progress, onError, onPending }: {
  voiceLabel: string; engine: Engine; finish: Finish; format: Format; onFormat: (f: Format) => void;
  generateBody: (t: string, count: number) => unknown;
  play: (id: string, url: string) => void; playing: string | null; progress: number;
  onError: (e: unknown) => void; onPending: (v: boolean) => void;
}) {
  const [input, setInput] = useState('');
  const [split, setSplit] = useState<Split>('blank');
  const [prefix, setPrefix] = useState('robot');
  const [rows, setRows] = useState<Row[]>([]);
  const [running, setRunning] = useState(false);
  const stopRef = useRef(false);

  const pieces = useMemo(() => splitText(input, split), [input, split]);
  const multiLine = pieces.filter((p) => p.includes('\n')).length;
  const fileName = (i: number) => `${(prefix.trim() || 'file').replace(/[^\w\u0590-\u05FF-]+/g, '_')}_${String(i + 1).padStart(2, '0')}.${format}`;
  const done = rows.filter((r) => r.status === 'ok').length;
  const checked = rows.filter((r) => r.checked && r.v);

  const update = (id: string, p: Partial<Row>) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...p } : r)));

  const genRow = async (row: Row) => {
    update(row.id, { status: 'busy', err: undefined });
    try {
      const [v] = await toVersions(await api('/api/generate', { body: generateBody(row.text, 1) }));
      update(row.id, { status: 'ok', v });
      onPending(true);
      return true;
    } catch (e) {
      update(row.id, { status: 'err', err: (e as Error).message });
      const code = (e as { code?: string }).code;
      if (code === 'NEED_KEY' || code === 'DAILY_LIMIT' || code === 'DISABLED') { onError(e); return false; }
      return true;
    }
  };

  const start = async () => {
    if (!pieces.length || running) return;
    const list: Row[] = pieces.map((text) => ({ id: Math.random().toString(36).slice(2), text, status: 'wait', checked: true }));
    setRows(list); setRunning(true); stopRef.current = false;
    for (const r of list) {
      if (stopRef.current) break;
      if (!(await genRow(r))) break;
    }
    setRunning(false);
  };

  const finished = (v: Version) => render(v.src, finish);
  const downloadOne = async (r: Row, i: number) => { if (r.v) downloadBlob(await exportAudio(r.v.src, finish, format), fileName(i)); };
  const downloadZip = async () => {
    const picked = rows.map((r, i) => ({ r, i })).filter(({ r }) => r.checked && r.v);
    const files: { name: string; blob: Blob }[] = [];
    for (const { r, i } of picked) files.push({ name: fileName(i), blob: await exportAudio(r.v!.src, finish, format) });
    if (!files.length) return;
    const map = rows.map((r, i) => `${fileName(i)}\t${r.text.replace(/\s+/g, ' ')}`).join('\r\n');
    files.push({ name: 'files.txt', blob: new Blob(['\ufeff' + map], { type: 'text/plain' }) });
    downloadBlob(await makeZip(files), `sound-ai-${prefix || 'files'}-${stamp()}.zip`);
    onPending(false);
  };
  const allChecked = rows.length > 0 && rows.every((r) => r.checked);

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 lg:flex-row">
      <Card className="flex min-h-0 flex-col gap-3 p-4 lg:w-[380px] lg:flex-none">
        <h1 className="m-0 font-display text-[24px] font-medium leading-none">כל המשפטים, בבת אחת</h1>
        <div className="rounded-xl bg-accent-soft px-3 py-2 text-[13px] text-[#3F3E7A]">כל הקבצים ייצאו באותו קול והגדרות: <b>{voiceLabel || '—'}</b> · {engine === 'gemini' ? 'Gemini' : 'ElevenLabs'}</div>
        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] text-muted">איך לחלק לקבצים</span>
          <Segmented label="חלוקה לקבצים" value={split} onChange={setSplit}
            options={[{ value: 'blank', label: 'שורה ריקה מפרידה' }, { value: 'line', label: 'כל שורה = קובץ' }]} />
        </div>
        <label htmlFor="batch-in" className="sr-only">הטקסטים</label>
        <textarea id="batch-in" value={input} onChange={(e) => setInput(e.target.value)}
          placeholder={split === 'blank' ? 'היי! ברוכים הבאים, אני רובי.\nאני כאן כדי לעזור לכם.\n\nאפשר לקחת מספר תור מהמסך שלידי.\n\nתודה ושיהיה יום נפלא!' : 'שורה ראשונה\nשורה שנייה\nשורה שלישית'}
          className="min-h-[160px] w-full flex-1 resize-none rounded-2xl border border-field px-3 py-2.5 text-[15px] leading-[1.7]" />
        <div className="text-[13px] text-accent">{pieces.length ? `יווצרו ${pieces.length} קבצים${multiLine ? ` · ${multiLine} מהם עם כמה שורות` : ''}` : 'הדבק או כתוב את הטקסטים'}</div>
        <div className="flex items-center gap-2">
          <label htmlFor="prefix" className="flex-none text-[13px] text-muted">שם קבצים</label>
          <input id="prefix" dir="ltr" value={prefix} onChange={(e) => setPrefix(e.target.value)} className="h-9 min-w-0 flex-1 rounded-lg border border-field px-2.5 text-sm" />
          <span dir="ltr" className="flex-none text-xs text-muted">_01.{format}</span>
        </div>
        {running
          ? <button type="button" onClick={() => { stopRef.current = true; }} className="h-12 rounded-2xl border border-[#F3C2BA] bg-white text-base font-semibold text-[#B4321F]">עצור אחרי הקובץ הנוכחי</button>
          : <button type="button" onClick={start} disabled={!pieces.length} className="h-12 rounded-2xl bg-accent text-base font-semibold text-white shadow-[0_8px_24px_rgba(61,59,217,.25)]">צור {pieces.length || ''} קבצים</button>}
      </Card>

      <Card className="flex min-h-[300px] min-w-0 flex-1 flex-col gap-3 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-[180px] flex-1">
            <div className="mb-1.5 flex justify-between text-sm"><b>{rows.length ? `${done} מתוך ${rows.length} מוכנים` : 'הקבצים יופיעו כאן'}</b>{running && <span className="text-muted">יוצר…</span>}</div>
            <div className="h-2 overflow-hidden rounded bg-line"><div className="h-full rounded bg-accent transition-all" style={{ width: rows.length ? `${(done / rows.length) * 100}%` : '0%' }} /></div>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={allChecked} onChange={(e) => setRows((rs) => rs.map((r) => ({ ...r, checked: e.target.checked })))} className="h-[18px] w-[18px] accent-[#3D3BD9]" />סמן הכול
          </label>
          <Segmented label="פורמט" value={format} onChange={onFormat} options={[{ value: 'mp3', label: 'MP3' }, { value: 'wav', label: 'WAV' }]} />
          <button type="button" onClick={downloadZip} disabled={!checked.length} className="flex h-10 items-center gap-2 rounded-xl bg-ink px-4 text-sm font-semibold text-white"><DownIcon />הורד {checked.length || ''} כ-ZIP</button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {rows.map((r, i) => {
            const isPlaying = playing === r.id;
            return (
              <div key={r.id} className={`mb-1.5 flex flex-wrap items-center gap-2.5 rounded-2xl border px-3 py-2 ${isPlaying ? 'border-accent' : 'border-line'} bg-white`}>
                <input type="checkbox" aria-label={`בחר קובץ ${i + 1}`} checked={r.checked} onChange={(e) => update(r.id, { checked: e.target.checked })} className="h-[18px] w-[18px] accent-[#3D3BD9]" />
                <span dir="ltr" className="w-6 flex-none text-xs text-[#8A8C96]">{String(i + 1).padStart(2, '0')}</span>
                <button type="button" aria-label={isPlaying ? 'עצור' : 'השמע'} disabled={!r.v} onClick={() => r.v && play(r.id, URL.createObjectURL(finished(r.v)))}
                  className={`flex h-9 w-9 flex-none items-center justify-center rounded-full ${isPlaying ? 'bg-accent text-white' : 'bg-accent-soft text-accent'}`}>
                  {r.status === 'busy' ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-accent border-t-transparent" /> : isPlaying ? <PauseIcon /> : <PlayIcon />}
                </button>
                <div className="min-w-[140px] flex-1">
                  <div className="truncate text-[14px]" title={r.text}>{r.text.replace(/\n/g, ' ⏎ ')}</div>
                  <div className={`truncate text-xs ${r.status === 'err' ? 'text-[#B4321F]' : 'text-[#8A8C96]'}`} dir={r.status === 'err' ? 'rtl' : 'ltr'}>{r.status === 'err' ? r.err : fileName(i)}</div>
                </div>
                <div className="hidden w-[160px] sm:flex">{r.v ? <Wave bars={r.v.bars} active={isPlaying} progress={isPlaying ? progress : 0} height={26} /> : <div className="h-[26px] w-full rounded bg-[#F4F4F8]" />}</div>
                <span className="w-9 flex-none text-xs text-muted">{r.v ? duration(r.v.src.data.length, r.v.src.rate, finish.speed) : ''}</span>
                <button type="button" aria-label="צור שוב" disabled={running || r.status === 'busy'} onClick={() => genRow(r)}
                  className="flex h-9 w-9 flex-none items-center justify-center rounded-xl border border-field bg-white text-[#5A5C66]">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v4h-4" /></svg>
                </button>
                <button type="button" aria-label="הורד" disabled={!r.v} onClick={() => downloadOne(r, i)}
                  className="flex h-9 w-9 flex-none items-center justify-center rounded-xl border border-field bg-white text-[#5A5C66]"><DownIcon /></button>
              </div>
            );
          })}
          {!rows.length && <div className="flex h-full min-h-[160px] items-center justify-center rounded-2xl border border-dashed border-line text-sm text-muted">כתוב את הטקסטים ולחץ "צור". כל קובץ יופיע כאן עם השמעה, יצירה מחדש והורדה.</div>}
        </div>
        <div className="text-xs text-muted">הקבצים נשמרים רק בדפדפן שלך עד ההורדה. ה-ZIP כולל גם קובץ files.txt עם הטקסט של כל קובץ.</div>
      </Card>
    </section>
  );
}
