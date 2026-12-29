/**
 * Local audio processing, all in the browser (no credits, no server):
 * decode -> trim silence -> time-stretch (pitch kept) -> gain -> peak normalize -> WAV.
 */

let ctx: AudioContext | null = null;
export function audioCtx(): AudioContext {
  if (!ctx) ctx = new AudioContext();
  return ctx;
}

export function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function decode(bytes: Uint8Array): Promise<{ data: Float32Array; rate: number }> {
  const buf = await audioCtx().decodeAudioData(bytes.slice().buffer);
  return { data: buf.getChannelData(0).slice(), rate: buf.sampleRate };
}

/** Removes leading/trailing silence, keeping a short natural margin. */
export function trimSilence(x: Float32Array, rate: number, threshold = 0.008, marginMs = 60): Float32Array {
  const win = Math.max(1, Math.floor(rate * 0.01));
  const loud = (i: number) => {
    let s = 0;
    for (let j = i; j < Math.min(x.length, i + win); j++) s += x[j] * x[j];
    return Math.sqrt(s / win) > threshold;
  };
  let a = 0;
  while (a < x.length && !loud(a)) a += win;
  let b = x.length - win;
  while (b > a && !loud(b)) b -= win;
  if (a >= b) return x;
  const m = Math.floor((rate * marginMs) / 1000);
  return x.slice(Math.max(0, a - m), Math.min(x.length, b + win + m));
}

/** WSOLA time-stretch. rate > 1 = faster. Keeps pitch. */
export function timeStretch(x: Float32Array, rate: number): Float32Array {
  if (Math.abs(rate - 1) < 0.005) return x;
  const N = 1024, Hs = 512, Ha = Hs * rate, delta = 256;
  const w = new Float32Array(N);
  for (let i = 0; i < N; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
  const outLen = Math.ceil(x.length / rate) + N;
  const y = new Float32Array(outLen);
  const norm = new Float32Array(outLen);
  let prev = 0;
  for (let k = 0; ; k++) {
    const ideal = Math.round(k * Ha);
    if (ideal + N + delta >= x.length) break;
    let best = ideal;
    if (k > 0) {
      const tpl = prev + Hs;
      let bestScore = -Infinity;
      const lo = Math.max(0, ideal - delta), hi = Math.min(x.length - N, ideal + delta);
      for (let p = lo; p <= hi; p += 2) {
        let s = 0;
        for (let i = 0; i < N; i += 8) s += x[p + i] * x[tpl + i];
        if (s > bestScore) { bestScore = s; best = p; }
      }
    }
    const o = k * Hs;
    for (let i = 0; i < N; i++) { y[o + i] += x[best + i] * w[i]; norm[o + i] += w[i]; }
    prev = best;
  }
  let end = outLen;
  while (end > 0 && norm[end - 1] === 0) end--;
  for (let i = 0; i < end; i++) if (norm[i] > 1e-3) y[i] /= norm[i];
  return y.slice(0, end);
}

export function applyGainDb(x: Float32Array, db: number): Float32Array {
  if (!db) return x;
  const g = Math.pow(10, db / 20);
  const y = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) y[i] = x[i] * g;
  return y;
}

/** Same loudness for every file: peak to -1 dBFS. */
export function normalizePeak(x: Float32Array, targetDb = -1): Float32Array {
  let peak = 0;
  for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]));
  if (peak < 1e-4) return x;
  const g = Math.pow(10, targetDb / 20) / peak;
  const y = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) y[i] = x[i] * g;
  return y;
}

export function encodeWav(x: Float32Array, rate: number): Blob {
  const buf = new ArrayBuffer(44 + x.length * 2);
  const v = new DataView(buf);
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + x.length * 2, true); str(8, 'WAVE');
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, x.length * 2, true);
  for (let i = 0; i < x.length; i++) {
    const s = Math.max(-1, Math.min(1, x[i]));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buf], { type: 'audio/wav' });
}

export interface Finish { speed: number; gainDb: number; trim: boolean; normalize: boolean }

function processed(src: { data: Float32Array; rate: number }, f: Finish): Float32Array {
  let x = src.data;
  if (f.trim) x = trimSilence(x, src.rate);
  x = timeStretch(x, f.speed);
  x = applyGainDb(x, f.gainDb);
  if (f.normalize) x = normalizePeak(x);
  return x;
}

export function render(src: { data: Float32Array; rate: number }, f: Finish): Blob {
  return encodeWav(processed(src, f), src.rate);
}

export type Format = 'wav' | 'mp3';

/** MP3 at 128 kbps mono, encoded in the browser (no server, no credits). */
export async function encodeMp3(x: Float32Array, rate: number): Promise<Blob> {
  const { Mp3Encoder } = await import('@breezystack/lamejs');
  const enc = new Mp3Encoder(1, rate, 128);
  const pcm = new Int16Array(x.length);
  for (let i = 0; i < x.length; i++) { const s = Math.max(-1, Math.min(1, x[i])); pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff; }
  const parts: BlobPart[] = [];
  for (let i = 0; i < pcm.length; i += 1152) {
    const out = enc.encodeBuffer(pcm.subarray(i, i + 1152));
    if (out.length) parts.push(new Uint8Array(out));
  }
  const end = enc.flush();
  if (end.length) parts.push(new Uint8Array(end));
  return new Blob(parts, { type: 'audio/mpeg' });
}

/** The finished file in the chosen format. */
export async function exportAudio(src: { data: Float32Array; rate: number }, f: Finish, format: Format): Promise<Blob> {
  const x = processed(src, f);
  return format === 'mp3' ? encodeMp3(x, src.rate) : encodeWav(x, src.rate);
}

/** 48 bar heights (0..1) for drawing a waveform. */
export function peaks(x: Float32Array, bars = 48): number[] {
  const step = Math.max(1, Math.floor(x.length / bars));
  const out: number[] = [];
  let max = 0;
  for (let b = 0; b < bars; b++) {
    let s = 0;
    for (let i = b * step; i < Math.min(x.length, (b + 1) * step); i += 4) s = Math.max(s, Math.abs(x[i]));
    out.push(s);
    max = Math.max(max, s);
  }
  return out.map((v) => (max ? v / max : 0));
}

export function duration(samples: number, rate: number, speed = 1): string {
  const sec = samples / rate / speed;
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}
