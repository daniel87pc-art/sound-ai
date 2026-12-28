/**
 * Gemini calls over REST (no SDK), so a schema change is a one-line fix here.
 * TTS: gemini-3.8-flash-tts. Style goes in speechMetadata.style; text is only the transcript.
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
  return 'API_ERROR';
}

/** Wraps raw 16-bit PCM in a 44-byte WAV header. */
function pcmToWav(pcm: Buffer, rate = 24000): Buffer {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

/** Converts the editor's markers to Gemini inline tags and applies the pronunciation dictionary. */
export function prepareText(text: string, dictionary: { word: string; say: string }[]): string {
  let out = text.replace(/\[הפסקה\]/g, ' <short pause> ');
  for (const { word, say } of dictionary) {
    if (!word.trim()) continue;
    const esc = word.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`(^|[\\s.,!?;:"'()])${esc}(?=$|[\\s.,!?;:"'()])`, 'g'), `$1${say}`);
  }
  return out.replace(/\s+/g, ' ').trim();
}

export async function synthesize(opts: { apiKey: string; model: string; text: string; voice: string; style: string }): Promise<Buffer> {
  const part: any = { text: opts.text };
  if (opts.style.trim()) part.speechMetadata = { style: opts.style.trim() };
  const body = (voiceConfig: unknown) => ({
    contents: [{ role: 'user', parts: [part] }],
    generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig } },
  });

  let json: any;
  try {
    json = await call(opts.model, opts.apiKey, body({ voice: opts.voice }));
  } catch (e) {
    // Older schema fallback (prebuiltVoiceConfig), in case the API rejects the new field.
    if (e instanceof ApiError && e.status === 400 && /voice/i.test(e.message)) {
      json = await call(opts.model, opts.apiKey, body({ prebuiltVoiceConfig: { voiceName: opts.voice } }));
    } else throw e;
  }

  const cand = json?.candidates?.[0];
  const inline = cand?.content?.parts?.find((p: any) => p.inlineData)?.inlineData;
  if (!inline?.data) {
    if (cand?.finishReason === 'SAFETY') throw new ApiError(422, 'blocked', 'SAFETY');
    throw new ApiError(502, 'no audio returned', 'NO_AUDIO');
  }
  const buf = Buffer.from(inline.data, 'base64');
  const isWav = buf.subarray(0, 4).toString('ascii') === 'RIFF';
  if (isWav) return buf;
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
