/**
 * Gemini calls over REST (no SDK), so a schema change is a one-line fix here.
 * TTS request shape matches the previous Sound AI system, which reads Hebrew well:
 * the style instruction goes in front of the text, and the voice is a prebuilt voice name.
 */
const BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

export class ApiError extends Error {
  constructor(public status: number, message: string, public code = 'API_ERROR') {
    super(message);
  }
}

async function call(model: string, apiKey: string, body: unknown) {
  const res = await fetch(`${BASE}/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* not json */ }
  if (!res.ok) {
    const msg: string = json?.error?.message || text.slice(0, 300) || res.statusText;
    throw new ApiError(res.status, msg, mapCode(res.status, msg));
  }
  return json;
}

function mapCode(status: number, msg: string): string {
  if (status === 429) return 'QUOTA';
  if (status === 400 && /api key/i.test(msg)) return 'BAD_KEY';
  if (status === 401 || status === 403) return 'BAD_KEY';
  if (status === 404) return 'BAD_MODEL';
  return 'API_ERROR';
}

/** Wraps raw 16-bit PCM in a 44-byte WAV header. */
export function pcmToWav(pcm: Buffer, rate = 24000): Buffer {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

/** Applies the pronunciation dictionary (whole words only). */
export function applyDictionary(text: string, dictionary: { word: string; say: string }[]): string {
  let out = text;
  for (const { word, say } of dictionary) {
    if (!word.trim()) continue;
    const esc = word.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`(^|[\\s.,!?;:"'()])${esc}(?=$|[\\s.,!?;:"'()])`, 'g'), `$1${say}`);
  }
  return out;
}

/** The editor's pause marker becomes a natural pause (ellipsis), which every model understands. */
export function pausesToText(text: string): string {
  return text.replace(/\s*\[הפסקה\]\s*/g, ' ... ').replace(/[ \t]+/g, ' ').trim();
}

/** Models tried, in order, when the chosen one is overloaded ("high demand") or unavailable. */
const FALLBACK_TTS = ['gemini-3.1-flash-tts-preview', 'gemini-2.5-flash-preview-tts', 'gemini-3.8-flash-tts'];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const transient = (e: unknown) => e instanceof ApiError && (e.status === 503 || e.status === 500 || /high demand|overloaded|unavailable/i.test(e.message));
// Each model has its own free quota, so a 429 on one model is a reason to try the next one.
const quota = (e: unknown) => e instanceof ApiError && e.code === 'QUOTA';

export async function synthesize(opts: { apiKey: string; model: string; text: string; voice: string; style: string }): Promise<Buffer> {
  const models = [opts.model, ...FALLBACK_TTS.filter((m) => m !== opts.model)];
  let last: unknown;
  for (let i = 0; i < models.length; i++) {
    try {
      return await synthesizeOnce({ ...opts, model: models[i] });
    } catch (e) {
      last = e;
      if (e instanceof ApiError) console.warn(`[tts] ${models[i]} -> ${e.status} ${e.code}: ${e.message.slice(0, 200)}`);
      const tryNext = transient(e) || quota(e) || (e instanceof ApiError && e.code === 'BAD_MODEL');
      if (!tryNext) throw e;
      // Same model once more after a short pause, then move to the next model.
      if (i === 0 && transient(e)) {
        await sleep(1200);
        try { return await synthesizeOnce(opts); } catch (e2) { last = e2; if (!transient(e2)) throw e2; }
      }
    }
  }
  if (transient(last)) throw new ApiError(503, 'busy', 'BUSY');
  if (quota(last)) {
    const m = (last as ApiError).message;
    const daily = /per.?day|PerDay|daily/i.test(m);
    throw new ApiError(429, m, daily ? 'QUOTA_DAY' : 'QUOTA_MIN');
  }
  throw last;
}

async function synthesizeOnce(opts: { apiKey: string; model: string; text: string; voice: string; style: string }): Promise<Buffer> {
  const style = opts.style.trim();
  // The style is a director's note, kept apart from the words to say, so the voice never reads it out loud.
  const prompt = style
    ? `Read the transcript aloud. Speak ONLY the words of the transcript, never the notes.\n` +
      `### DIRECTOR'S NOTES\nStyle: ${style}\n### TRANSCRIPT\n${opts.text}`
    : `Read this text clearly and professionally: ${opts.text}`;
  const body = (voiceConfig: unknown) => ({
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig } },
  });

  let json: any;
  try {
    json = await call(opts.model, opts.apiKey, body({ prebuiltVoiceConfig: { voiceName: opts.voice } }));
  } catch (e) {
    // Newer models may only accept the short form; try it once.
    if (e instanceof ApiError && e.status === 400 && /voice/i.test(e.message)) {
      json = await call(opts.model, opts.apiKey, body({ voice: opts.voice }));
    } else throw e;
  }

  const cand = json?.candidates?.[0];
  const inline = cand?.content?.parts?.find((p: any) => p.inlineData)?.inlineData;
  if (!inline?.data) {
    if (cand?.finishReason === 'SAFETY') throw new ApiError(422, 'blocked', 'SAFETY');
    throw new ApiError(502, 'no audio returned', 'NO_AUDIO');
  }
  const buf = Buffer.from(inline.data, 'base64');
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF') return buf;
  const rate = Number(/rate=(\d+)/.exec(inline.mimeType || '')?.[1]) || 24000;
  return pcmToWav(buf, rate);
}

/** Rewrites formal text into warm, spoken Hebrew for a service robot. */
export async function humanize(opts: { apiKey: string; model: string; text: string }): Promise<string> {
  const instruction =
    'Rewrite the following text into natural, warm, spoken Hebrew, as a friendly human service ' +
    'representative would say it out loud. Keep the meaning and every fact, name and number. ' +
    'Use short sentences and everyday words, no slang, no emojis. Keep any [הפסקה] markers. ' +
    'If the text is English, keep it in English with the same tone. Return ONLY the rewritten text.';
  const json = await call(opts.model, opts.apiKey, {
    systemInstruction: { parts: [{ text: instruction }] },
    contents: [{ role: 'user', parts: [{ text: opts.text }] }],
    generationConfig: { temperature: 0.6 },
  });
  const out: string = (json?.candidates?.[0]?.content?.parts || []).map((p: any) => p.text || '').join('').trim();
  if (!out) throw new ApiError(502, 'empty rewrite', 'NO_TEXT');
  return out;
}
