import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, captureTeamToken, local, HttpError, type Status, type Engine, type SavedStyle } from './api';
import { b64ToBytes, decode, render, exportAudio, peaks, duration, type Finish, type Format } from './audio';
import { GEMINI_VOICES, GENDER_LABEL, fromEleven, type Voice } from './voices';
import { VoicePicker } from './VoicePicker';
import { AdminPanel, clientLink } from './AdminPanel';
import { KeyDialog, ConnectCard } from './KeyDialog';
import { Batch } from './Batch';
import { Logo, Wave, Segmented, Card, Toggle, PlayIcon, PauseIcon, DownIcon, LockIcon, LinkIcon, KeyIcon, SparkIcon, copyText } from './ui';
import { downloadBlob } from './zip';

captureTeamToken();

export interface Version { id: string; src: { data: Float32Array; rate: number }; bars: number[]; url: string }
export interface Prefs {
  engine: Engine; geminiVoice: string; elevenVoice: string; elevenVoiceLabel: string;
  style: string; count: number; trim: boolean; normalize: boolean; speed: number; gainDb: number; robot: boolean;
  stability: number; similarity: number; exaggeration: number; format: Format;
}

const DEFAULT_PREFS: Prefs = {
  engine: 'gemini', geminiVoice: 'Sulafat', elevenVoice: '', elevenVoiceLabel: '',
  style: 'חם, מחייך, כמו נציג שירות אמיתי', count: 3, trim: true, normalize: true, speed: 1, gainDb: 0, robot: true,
  stability: 0.45, similarity: 0.8, exaggeration: 0.2, format: 'mp3',
};
const STYLE_CHIPS = ['חם ושירותי', 'רגוע ובטוח', 'שמח ואנרגטי', 'קריין חדשות', 'לאט ובבירור'];
const SAMPLE = 'שלום! ככה אני נשמע. אשמח לעזור לכם היום.';
const PAUSE = '[הפסקה]';

/** Turns one API answer into playable versions. */
export async function toVersions(r: { versions: string[]; mime: string }): Promise<Version[]> {
  const out: Version[] = [];
  for (const b64 of r.versions) {
    const bytes = b64ToBytes(b64);
    const src = await decode(bytes);
    out.push({ id: Math.random().toString(36).slice(2), src, bars: peaks(src.data), url: URL.createObjectURL(new Blob([bytes.slice().buffer], { type: r.mime })) });
  }
  return out;
}

export default function App() {
  const [status, setStatus] = useState<Status | null>(null);
  const [statusErr, setStatusErr] = useState('');
  const [view, setView] = useState<'create' | 'batch'>('create');
  const [prefs, setPrefsState] = useState<Prefs>(() => {
    const p = local.prefs(DEFAULT_PREFS);
    const def = local.styles().find((s) => s.isDefault);
    return def ? applyStyle(p, def) : p;
  });
  const [text, setText] = useState('');
  const [original, setOriginal] = useState<string | null>(null);
  const [versions, setVersions] = useState<Version[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState<'gen' | 'human' | null>(null);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [showAdmin, setShowAdmin] = useState(false);
  const [showKey, setShowKey] = useState(false);
  // Finished (speed/volume applied) copy of every version: the play buttons play these.
  const [finishedUrls, setFinishedUrls] = useState<Record<string, string>>({});
  const [pendingDownload, setPendingDownload] = useState(false);
  const [playing, setPlaying] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [elevenVoices, setElevenVoices] = useState<Voice[] | null>(null);
  const [elevenNote, setElevenNote] = useState('');
  const [favs, setFavs] = useState<string[]>(() => local.favs());
  const [keysVersion, setKeysVersion] = useState(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const previewCache = useRef(new Map<string, string>());
  const textRef = useRef<HTMLTextAreaElement>(null);

  const setPrefs = (p: Partial<Prefs>) => setPrefsState((cur) => { const n = { ...cur, ...p }; local.setPrefs(n); return n; });
  const flash = (t: string) => { setToast(t); setTimeout(() => setToast(''), 2200); };

  const refresh = useCallback(async () => {
    try { setStatus(await api<Status>('/api/status')); setStatusErr(''); }
    catch (e) { setStatusErr((e as Error).message); }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);

  const hasOwn = (e: Engine) => !!local.userKey(e);
  const engineReady = (e: Engine) => !!status && (hasOwn(e) || (e === 'gemini' ? status.systemEngines.gemini || status.clientEngines?.gemini : status.systemEngines.elevenlabs || status.clientEngines?.elevenlabs));
  const canGenerate = !!status && (status.enabled || status.isAdmin) && (engineReady('gemini') || engineReady('eleven'));

  // If the chosen engine is not available, switch to the one that is.
  useEffect(() => {
    if (!status) return;
    const other: Engine = prefs.engine === 'gemini' ? 'eleven' : 'gemini';
    if (!engineReady(prefs.engine) && engineReady(other)) setPrefs({ engine: other });
  }, [status, keysVersion]);

  // Load ElevenLabs voices when that engine is usable.
  useEffect(() => {
    if (!status || !engineReady('eleven')) { setElevenVoices(null); return; }
    let live = true;
    setElevenVoices(null); setElevenNote('');
    api<{ voices: any[] }>('/api/eleven/voices')
      .then((r) => { if (live) setElevenVoices(r.voices.map(fromEleven)); })
      .catch((e) => { if (live) { setElevenVoices([]); setElevenNote((e as Error).message); } });
    return () => { live = false; };
  }, [status, keysVersion]);

  // Warn before leaving with audio that was not downloaded (nothing is kept on the server).
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => { if (pendingDownload) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [pendingDownload]);

  // ---------- playback ----------
  const play = (id: string, url: string) => {
    if (!audioRef.current) {
      const a = new Audio();
      a.addEventListener('timeupdate', () => setProgress(a.duration ? a.currentTime / a.duration : 0));
      a.addEventListener('ended', () => { setPlaying(null); setProgress(0); });
      audioRef.current = a;
    }
    const a = audioRef.current;
    if (playing === id && !a.paused) { a.pause(); setPlaying(null); return; }
    a.src = url; a.currentTime = 0;
    a.play().then(() => setPlaying(id)).catch(() => setError('הדפדפן חסם את ההשמעה. לחץ שוב.'));
  };

  // ---------- finishing (live, local, no credits) ----------
  const finish: Finish = { speed: prefs.speed, gainDb: prefs.gainDb, trim: prefs.trim, normalize: prefs.normalize };
  const sel = versions.find((v) => v.id === selected) || null;
  useEffect(() => {
    if (!versions.length) { setFinishedUrls({}); return; }
    const t = setTimeout(() => {
      const next: Record<string, string> = {};
      for (const v of versions) next[v.id] = URL.createObjectURL(render(v.src, finish));
      setFinishedUrls((old) => { Object.values(old).forEach((u) => URL.revokeObjectURL(u)); return next; });
      // Keep playing the same version, at the same spot, with the new settings.
      const a = audioRef.current;
      if (a && playing && next[playing] && !a.paused) {
        const p = a.currentTime / (a.duration || 1);
        a.src = next[playing];
        a.onloadedmetadata = () => { a.currentTime = p * a.duration; a.play(); a.onloadedmetadata = null; };
      }
    }, 140);
    return () => clearTimeout(t);
  }, [versions, prefs.speed, prefs.gainDb, prefs.trim, prefs.normalize]);

  // ---------- generation ----------
  const voiceId = prefs.engine === 'gemini' ? prefs.geminiVoice : prefs.elevenVoice;
  const generateBody = (t: string, count: number, voice = voiceId) => ({
    engine: prefs.engine, text: t, voice, style: prefs.style, count,
    stability: prefs.stability, similarity: prefs.similarity, exaggeration: prefs.exaggeration,
  });

  const handleErr = (e: unknown) => {
    const err = e as HttpError;
    if (err.code === 'NEED_KEY') setShowKey(true);
    if (err.code === 'DISABLED') refresh();
    setError(err.message || 'שגיאה.');
  };

  const generate = async () => {
    if (!text.trim() || busy) return;
    if (!voiceId) { setError('בחר קול מהרשימה.'); return; }
    setBusy('gen'); setError('');
    try {
      const r = await api<{ versions: string[]; mime: string; note?: string }>('/api/generate', { body: generateBody(text, prefs.count) });
      const list = await toVersions(r);
      versions.forEach((v) => URL.revokeObjectURL(v.url));
      setVersions(list); setSelected(list[0]?.id || null); setPendingDownload(true);
      if (r.note) setError(r.note);
    } catch (e) { handleErr(e); } finally { setBusy(null); }
  };

  const doHumanize = async () => {
    if (!text.trim() || busy) return;
    setBusy('human'); setError('');
    try { const r = await api<{ text: string }>('/api/humanize', { body: { text } }); setOriginal(text); setText(r.text); }
    catch (e) { handleErr(e); } finally { setBusy(null); }
  };

  const preview = async (v: Voice) => {
    const key = `${prefs.engine}:${v.id}`;
    if (v.previewUrl) return play('pv-' + v.id, v.previewUrl); // ElevenLabs sample: free, no credits
    const cached = previewCache.current.get(key);
    if (cached) return play('pv-' + v.id, cached);
    setError('');
    try {
      const [ver] = await toVersions(await api('/api/generate', { body: generateBody(SAMPLE, 1, v.id) }));
      previewCache.current.set(key, ver.url);
      play('pv-' + v.id, ver.url);
    } catch (e) { handleErr(e); }
  };

  const insertPause = () => {
    const el = textRef.current;
    const pos = el ? el.selectionStart : text.length;
    setText(text.slice(0, pos) + ` ${PAUSE} ` + text.slice(el ? el.selectionEnd : pos));
    requestAnimationFrame(() => { el?.focus(); const c = pos + PAUSE.length + 2; el?.setSelectionRange(c, c); });
  };

  const download = async () => {
    if (!sel) return;
    try {
      downloadBlob(await exportAudio(sel.src, finish, prefs.format), `sound-ai-${stamp()}.${prefs.format}`);
      setPendingDownload(false);
    } catch { setError('ההמרה לקובץ נכשלה. נסה WAV.'); }
  };

  const toggleFav = (id: string) => setFavs((f) => { const n = f.includes(id) ? f.filter((x) => x !== id) : [id, ...f]; local.setFavs(n); return n; });

  const voices: Voice[] = prefs.engine === 'gemini' ? GEMINI_VOICES : elevenVoices || [];
  const currentVoice = voices.find((v) => v.id === voiceId);
  const estimate = useMemo(() => Math.max(1, Math.round(text.replace(/\[הפסקה\]/g, '').length / 14)), [text]);

  // ---------- screens ----------
  if (!status) return <div className="flex min-h-[100dvh] items-center justify-center p-8 text-muted">{statusErr || 'טוען…'}</div>;

  const header = (
    <Header status={status} view={view} onView={setView} onAdmin={() => setShowAdmin(true)} onKey={() => setShowKey(true)}
      ownKey={hasOwn('gemini') || hasOwn('eleven')}
      onCopy={async () => flash((await copyText(clientLink(status.publicUrl))) ? 'הלינק ללקוח הועתק' : 'לא ניתן להעתיק')} />
  );
  const modals = (
    <>
      {toast && <div role="status" className="fixed bottom-6 left-1/2 z-[60] -translate-x-1/2 rounded-full bg-ink px-4 py-2 text-sm text-white">{toast}</div>}
      {showAdmin && <AdminPanel needsSetup={status.needsSetup} onClose={() => { setShowAdmin(false); refresh(); }} onAuthChange={refresh} />}
      {showKey && <KeyDialog clientName={status?.client?.name} onClose={() => setShowKey(false)} onChanged={() => { setError(''); setKeysVersion((v) => v + 1); refresh(); }} />}
    </>
  );

  if (!status.enabled && !status.isAdmin) {
    return (
      <div className="flex min-h-[100dvh] flex-col">{header}
        <main className="flex flex-1 items-center justify-center p-6">
          <Card className="max-w-md p-8 text-center">
            <h1 className="m-0 font-display text-3xl font-medium">המערכת אינה זמינה כרגע</h1>
            <p className="mt-3 text-[#5A5C66]">נסו שוב מאוחר יותר.</p>
          </Card>
        </main>{modals}
      </div>
    );
  }

  if (!canGenerate) {
    return (
      <div className="flex min-h-[100dvh] flex-col">{header}
        <main className="flex flex-1 items-center justify-center px-4 py-8 sm:px-8">
          <div className="flex w-full max-w-[1060px] flex-wrap items-center gap-8">
            <div className="flex min-w-[260px] flex-[1_1_380px] flex-col gap-4">
              <div className="[@media(max-height:760px)]:hidden"><Wave bars={Array.from({ length: 40 }, (_, i) => 0.12 + Math.abs(Math.sin(i * 0.55) * Math.cos(i * 0.21 + 0.6)) * 0.88)} active progress={0.65} height={90} /></div>
              <h1 className="m-0 font-display text-[34px] font-medium leading-[1.05] sm:text-[44px]">קול אנושי, בעברית,<br />בלחיצה אחת.</h1>
              <p className="m-0 max-w-[460px] text-base leading-relaxed text-[#4A4C56]">{status.hasClients ? 'היכנסו עם השם והסיסמה שקיבלתם, או חברו מפתח API משלכם.' : 'כדי להתחיל, חברו מפתח API משלכם. המפתח נשמר רק בדפדפן שלכם ואינו נשמר אצלנו.'}</p>
            </div>
            <Card className="flex min-w-[260px] flex-[1_1_380px] flex-col gap-4 p-5 shadow-[0_16px_48px_rgba(23,24,28,.07)] sm:p-6">
              <h2 className="m-0 text-xl font-semibold">התחברות</h2>
              <ConnectCard hasClients={status.hasClients} onChanged={() => { setKeysVersion((v) => v + 1); refresh(); }} />
            </Card>
          </div>
        </main>{modals}
      </div>
    );
  }

  const engineOptions = [
    { value: 'gemini' as Engine, label: 'Gemini', disabled: !engineReady('gemini'), hint: engineReady('gemini') ? '' : 'אין מפתח Gemini' },
    { value: 'eleven' as Engine, label: 'ElevenLabs', disabled: !engineReady('eleven'), hint: engineReady('eleven') ? '' : 'צריך מפתח ElevenLabs (יש גם חינמי) – דרך "המפתח שלי"' },
  ];

  const settingsPanel = (
    <aside className="order-2 flex min-h-0 w-full flex-col lg:order-none lg:w-[340px] lg:flex-none">
      <Card className="flex min-h-0 flex-1 flex-col gap-3 p-4">
        <StylesBar prefs={prefs} voiceLabel={currentVoice?.label || prefs.elevenVoiceLabel || voiceId}
          onApply={(s) => setPrefsState((cur) => { const n = applyStyle(cur, s); local.setPrefs(n); return n; })} flash={flash} />
        <Segmented label="מנוע" value={prefs.engine} onChange={(e) => setPrefs({ engine: e })} options={engineOptions} />
        <div className="flex h-[340px] min-h-0 flex-col lg:h-auto lg:flex-1">
          <VoicePicker voices={voices} value={voiceId} favs={favs} onToggleFav={toggleFav}
            loading={prefs.engine === 'eleven' && elevenVoices === null}
            note={elevenNote}
            onChange={(v) => setPrefs(prefs.engine === 'gemini' ? { geminiVoice: v.id } : { elevenVoice: v.id, elevenVoiceLabel: v.label })}
            onPreview={preview} previewing={playing?.startsWith('pv-') ? playing.slice(3) : null} />
        </div>
        {prefs.engine === 'gemini' ? (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="style" className="text-[13px] text-muted">הוראות סגנון</label>
            <input id="style" value={prefs.style} onChange={(e) => setPrefs({ style: e.target.value })} maxLength={500}
              className="h-10 rounded-xl border border-field px-3 text-[15px]" />
            <div className="flex gap-1.5 overflow-x-auto pb-0.5">
              {STYLE_CHIPS.map((c) => (
                <button key={c} type="button" onClick={() => setPrefs({ style: c })} className="shrink-0 rounded-full border border-field bg-white px-2.5 py-1 text-xs text-[#3D3F48] hover:border-accent">{c}</button>
              ))}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-3">
            <MiniSlider label="יציבות" value={prefs.stability} onChange={(v) => setPrefs({ stability: v })} />
            <MiniSlider label="דמיון" value={prefs.similarity} onChange={(v) => setPrefs({ similarity: v })} />
            <MiniSlider label="הבעה" value={prefs.exaggeration} onChange={(v) => setPrefs({ exaggeration: v })} />
          </div>
        )}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <span className="flex items-center gap-2"><Toggle on={prefs.normalize} onChange={(v) => setPrefs({ normalize: v })} label="השוואת עוצמה" />השוואת עוצמה</span>
          <span className="flex items-center gap-2"><Toggle on={prefs.trim} onChange={(v) => setPrefs({ trim: v })} label="חיתוך שקט" />חיתוך שקט</span>
        </div>
      </Card>
    </aside>
  );

  return (
    <div className="flex min-h-[100dvh] flex-col lg:h-[100dvh] lg:overflow-hidden">
      {header}
      <main className="flex min-h-0 flex-1 flex-col gap-4 p-3 sm:p-4 lg:flex-row">
        {settingsPanel}
        {view === 'batch' ? (
          <Batch voiceLabel={currentVoice?.label || prefs.elevenVoiceLabel} engine={prefs.engine} finish={finish} format={prefs.format} onFormat={(f) => setPrefs({ format: f })} generateBody={generateBody}
            play={play} playing={playing} progress={progress} onError={handleErr} onPending={setPendingDownload} />
        ) : (
          <section className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
            <Card className="flex flex-col gap-3 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h1 className="m-0 font-display text-[24px] font-medium leading-none">מה הקול יגיד?</h1>
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" onClick={insertPause} className="h-9 rounded-[10px] border border-field bg-white px-3 text-sm">הוסף הפסקה ‖</button>
                  {prefs.robot && (
                    <button type="button" onClick={doHumanize} title="מנסח את הטקסט מחדש לעברית מדוברת, חמה וקצרה – כדי שיישמע כמו אדם ולא כמו הודעה כתובה" disabled={!text.trim() || !!busy} className="flex h-9 items-center gap-1.5 rounded-[10px] bg-accent-soft px-3 text-sm font-semibold text-accent">
                      <SparkIcon />{busy === 'human' ? 'מנסח…' : 'נסח לדיבור טבעי'}
                    </button>
                  )}
                  <Segmented label="מצב" value={prefs.robot ? 'robot' : 'plain'} onChange={(v) => setPrefs({ robot: v === 'robot' })}
                    options={[{ value: 'plain', label: 'רגיל' }, { value: 'robot', label: 'רובוט שירות' }]} />
                </div>
              </div>
              <label htmlFor="txt" className="sr-only">הטקסט להקראה</label>
              <textarea id="txt" ref={textRef} value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={5000}
                placeholder="היי! ברוכים הבאים, אני רובי, ואני כאן בשבילכם…"
                className="h-[104px] w-full resize-none rounded-2xl border-[1.5px] border-accent px-4 py-3 text-lg leading-[1.6] outline-none" />
              {original !== null && (
                <div className="flex items-center gap-2 rounded-xl bg-[#F7F7FB] px-3 py-2 text-sm text-[#3D3F48]">
                  <span className="text-accent"><SparkIcon /></span>
                  <span className="min-w-0 flex-1 truncate">שוכתב לעברית מדוברת. במקור: "{original}"</span>
                  <button type="button" onClick={() => { setText(original); setOriginal(null); }} className="flex-none rounded-lg px-2 py-1 font-semibold text-accent hover:bg-accent-soft">החזר מקור</button>
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-[13px] text-muted">{text.length.toLocaleString('he-IL')} תווים · ~{estimate} שניות</span>
                <div className="flex items-center gap-2">
                  <Segmented label="מספר גרסאות" value={String(prefs.count)} onChange={(v) => setPrefs({ count: Number(v) })}
                    options={[{ value: '1', label: '1' }, { value: '2', label: '2' }, { value: '3', label: '3' }]} />
                  <button type="button" onClick={generate} disabled={!text.trim() || !!busy}
                    className="flex h-11 items-center justify-center gap-2 rounded-2xl bg-accent px-5 text-[16px] font-semibold text-white shadow-[0_8px_24px_rgba(61,59,217,.25)] hover:bg-accent-dark">
                    {busy === 'gen' ? <><span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" aria-hidden="true" />יוצר…</> : prefs.count > 1 ? `צור ${prefs.count} גרסאות` : 'צור קובץ שמע'}
                  </button>
                </div>
              </div>
            </Card>

            {error && <div role="alert" className="rounded-2xl border border-[#F3C2BA] bg-[#FFF6F4] px-4 py-3 text-[15px] text-[#B4321F]">{error}</div>}

            {versions.length > 0 ? (
              <div className="flex min-h-0 flex-col gap-3">
                <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))' }}>
                  {versions.map((v, i) => {
                    const on = v.id === selected;
                    const isPlaying = playing === v.id;
                    return (
                      <div key={v.id} className={`flex flex-col gap-2 rounded-[18px] bg-white p-3 ${on ? 'border-2 border-accent' : 'border border-line'}`}>
                        <div className="flex items-center justify-between text-sm">
                          <b>גרסה {i + 1}</b>
                          {on ? <span className="font-semibold text-accent">✓ נבחרה</span>
                            : <button type="button" onClick={() => setSelected(v.id)} className="rounded-lg px-2 py-0.5 font-semibold text-accent hover:bg-accent-soft">בחר</button>}
                        </div>
                        <div className="flex items-center gap-2">
                          <button type="button" aria-label={isPlaying ? 'עצור' : 'השמע'} onClick={() => play(v.id, finishedUrls[v.id] || v.url)}
                            className={`flex h-9 w-9 flex-none items-center justify-center rounded-full ${on ? 'bg-accent text-white' : 'bg-accent-soft text-accent'}`}>
                            {isPlaying ? <PauseIcon /> : <PlayIcon />}
                          </button>
                          <Wave bars={v.bars} active={on || isPlaying} progress={isPlaying ? progress : on ? 1 : 0} height={30} />
                          <span className="text-xs text-muted">{duration(v.src.data.length, v.src.rate)}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
                {sel && (
                  <Card className="flex flex-wrap items-center gap-x-5 gap-y-3 p-4">
                    <div className="flex items-center gap-2">
                      <b className="text-[15px]">כיוון עדין</b>
                      <span className="rounded-full bg-ok-soft px-2 py-0.5 text-xs text-ok">חל על כל הגרסאות · ▶ משמיע עם השינוי</span>
                    </div>
                    <div className="grid min-w-[240px] flex-1 grid-cols-2 gap-4">
                      <Slider label="מהירות" value={prefs.speed} min={0.8} max={1.2} step={0.01} show={`${prefs.speed.toFixed(2)}×`} onChange={(v) => setPrefs({ speed: v })} />
                      <Slider label="עוצמה" value={prefs.gainDb} min={-6} max={6} step={0.5} show={`${prefs.gainDb > 0 ? '+' : ''}${prefs.gainDb}dB`} onChange={(v) => setPrefs({ gainDb: v })} />
                    </div>
                    <div className="flex items-center gap-2">
                      <Segmented label="פורמט" value={prefs.format} onChange={(f) => setPrefs({ format: f })} options={[{ value: 'mp3', label: 'MP3' }, { value: 'wav', label: 'WAV' }]} />
                      <button type="button" onClick={download} className="flex h-10 items-center gap-2 rounded-xl bg-ink px-4 text-sm font-semibold text-white"><DownIcon />הורד גרסה נבחרת</button>
                    </div>
                  </Card>
                )}
              </div>
            ) : (
              !busy && !error && (
                <div className="flex min-h-[120px] flex-1 items-center justify-center rounded-3xl border border-dashed border-line p-6 text-center text-sm text-muted">
                  {currentVoice ? `${currentVoice.label}${currentVoice.gender ? ' · ' + GENDER_LABEL[currentVoice.gender] : ''} · ` : ''}כתוב טקסט ולחץ "צור". הקבצים יופיעו כאן.
                </div>
              )
            )}
          </section>
        )}
      </main>
      {modals}
    </div>
  );
}

export function applyStyle(p: Prefs, s: SavedStyle): Prefs {
  return {
    ...p, engine: s.engine, style: s.style, stability: s.stability, similarity: s.similarity, exaggeration: s.exaggeration,
    speed: s.speed, gainDb: s.gainDb, trim: s.trim, normalize: s.normalize,
    ...(s.engine === 'gemini' ? { geminiVoice: s.voice } : { elevenVoice: s.voice, elevenVoiceLabel: s.voiceLabel }),
  };
}

export const stamp = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
};

/** Saved styles: pick, save the current settings under a name, mark one as default. */
function StylesBar({ prefs, voiceLabel, onApply, flash }: { prefs: Prefs; voiceLabel: string; onApply: (s: SavedStyle) => void; flash: (t: string) => void }) {
  const [styles, setStyles] = useState<SavedStyle[]>(() => local.styles());
  const [cur, setCur] = useState<string>(() => local.styles().find((s) => s.isDefault)?.id || '');
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const save = (list: SavedStyle[]) => { setStyles(list); local.setStyles(list); };
  const current = styles.find((s) => s.id === cur);
  const snapshot = () => ({
    engine: prefs.engine, voice: prefs.engine === 'gemini' ? prefs.geminiVoice : prefs.elevenVoice, voiceLabel,
    style: prefs.style, stability: prefs.stability, similarity: prefs.similarity, exaggeration: prefs.exaggeration,
    speed: prefs.speed, gainDb: prefs.gainDb, trim: prefs.trim, normalize: prefs.normalize,
  });

  const add = () => {
    if (!name.trim()) return;
    const s: SavedStyle = { id: Math.random().toString(36).slice(2), name: name.trim(), ...snapshot(), isDefault: styles.length === 0 };
    save([...styles, s]); setCur(s.id); setNaming(false); setName('');
    flash(s.isDefault ? 'הסגנון נשמר וסומן כברירת מחדל' : 'הסגנון נשמר');
  };

  if (naming) {
    return (
      <form className="flex gap-1.5" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <input autoFocus aria-label="שם הסגנון" placeholder="שם, למשל: רובוט – קבלה" value={name} onChange={(e) => setName(e.target.value)}
          className="h-9 min-w-0 flex-1 rounded-lg border border-accent px-2.5 text-sm" />
        <button type="submit" disabled={!name.trim()} className="h-9 rounded-lg bg-accent px-3 text-sm font-semibold text-white">שמור</button>
        <button type="button" onClick={() => setNaming(false)} className="h-9 rounded-lg border border-field px-2.5 text-sm">ביטול</button>
      </form>
    );
  }
  return (
    <div className="flex items-center gap-1.5">
      <select aria-label="סגנון שמור" value={cur} onChange={(e) => { setCur(e.target.value); const s = styles.find((x) => x.id === e.target.value); if (s) onApply(s); }}
        className="h-9 min-w-0 flex-1 rounded-lg border border-field bg-white px-2 text-sm">
        <option value="">{styles.length ? 'הסגנונות שלי…' : 'אין עדיין סגנונות שמורים'}</option>
        {styles.map((s) => <option key={s.id} value={s.id}>{s.isDefault ? '★ ' : ''}{s.name}</option>)}
      </select>
      {current && (
        <>
          <button type="button" title="ייטען אוטומטית בכל כניסה" aria-label="קבע כברירת מחדל" aria-pressed={!!current.isDefault}
            onClick={() => save(styles.map((s) => ({ ...s, isDefault: s.id === cur ? !s.isDefault : false })))}
            className={`h-9 w-9 rounded-lg border border-field text-lg ${current.isDefault ? 'text-[#E8A400]' : 'text-[#C9C9D2]'}`}>★</button>
          <button type="button" title="שמור את ההגדרות הנוכחיות בסגנון הזה" onClick={() => { save(styles.map((s) => (s.id === cur ? { ...s, ...snapshot() } : s))); flash('הסגנון עודכן'); }}
            className="h-9 rounded-lg border border-field px-2 text-xs">עדכן</button>
          <button type="button" aria-label="מחק סגנון" onClick={() => { save(styles.filter((s) => s.id !== cur)); setCur(''); }}
            className="h-9 w-9 rounded-lg border border-field text-muted">×</button>
        </>
      )}
      <button type="button" onClick={() => setNaming(true)} className="h-9 flex-none rounded-lg bg-accent-soft px-2.5 text-xs font-semibold text-accent">+ שמור סגנון</button>
    </div>
  );
}

function Header({ status, view, onView, onAdmin, onKey, onCopy, ownKey }: {
  status: Status; view: 'create' | 'batch'; onView: (v: 'create' | 'batch') => void;
  onAdmin: () => void; onKey: () => void; onCopy: () => void; ownKey: boolean;
}) {
  const badge = status.client ? { t: status.client.name, c: 'bg-accent-soft text-accent' } : ownKey ? { t: 'המפתח שלך', c: 'bg-accent-soft text-accent' } : status.isAdmin ? { t: 'מנהל', c: 'bg-ok-soft text-ok' } : status.canUseSystem ? { t: 'מפתח מערכת', c: 'bg-ok-soft text-ok' } : null;
  const tab = (v: 'create' | 'batch', label: string) => (
    <button type="button" aria-current={view === v ? 'page' : undefined} onClick={() => onView(v)}
      className={`rounded-[10px] px-3 py-2 text-sm sm:px-4 ${view === v ? 'bg-white font-semibold shadow-sm' : 'text-[#5A5C66]'}`}>{label}</button>
  );
  return (
    <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line bg-white px-3 py-2.5 sm:px-5">
      <Logo />
      <nav aria-label="מסכים" className="order-3 flex w-full justify-center gap-1 rounded-[14px] bg-chip p-1 sm:order-none sm:w-auto">
        {tab('create', 'יצירה')}
        {tab('batch', 'ייצור כמותי')}
        <span title="בשלב הבא" className="px-3 py-2 text-sm text-[#A0A2AC] sm:px-4">ספריית קולות · בקרוב</span>
      </nav>
      <div className="flex items-center gap-2">
        {badge && <span className={`hidden rounded-full px-3 py-1.5 text-xs font-medium md:inline-block ${badge.c}`}>● {badge.t}</span>}
        {status.isAdmin && (
          <button type="button" onClick={onCopy} aria-label="העתק לינק ללקוח" className="flex h-10 items-center gap-2 rounded-xl border border-field bg-white px-3 text-sm font-medium"><LinkIcon /><span className="hidden sm:inline">לינק ללקוח</span></button>
        )}
        <button type="button" onClick={onKey} aria-label="המפתח שלי" className="flex h-10 items-center gap-2 rounded-xl border-[1.5px] border-accent bg-white px-3 text-sm font-semibold text-accent"><KeyIcon /><span className="hidden sm:inline">המפתח שלי</span></button>
        <button type="button" onClick={onAdmin} aria-label="הגדרות מערכת" className="flex h-10 w-10 items-center justify-center rounded-xl bg-ink text-white"><LockIcon /></button>
      </div>
    </header>
  );
}

export function Slider({ label, value, min, max, step, show, onChange }: { label: string; value: number; min: number; max: number; step: number; show: string; onChange: (v: number) => void }) {
  const id = 'sl-' + label;
  return (
    <div>
      <div className="flex justify-between text-[13px]"><label htmlFor={id}>{label}</label><span className="font-semibold text-accent" dir="ltr">{show}</span></div>
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  );
}

function MiniSlider({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return <Slider label={label} value={value} min={0} max={1} step={0.05} show={`${Math.round(value * 100)}%`} onChange={onChange} />;
}
