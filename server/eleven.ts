/** ElevenLabs over REST. Works with a free ElevenLabs account key (premade voices + the account's own voices). */
import { ApiError } from './gemini.js';

const BASE = 'https://api.elevenlabs.io/v1';

export interface ElevenVoice {
  id: string;
  name: string;
  gender: 'f' | 'm' | '';
  age: string;
  accent: string;
  desc: string;
  category: string;
  previewUrl: string;
}

function err(status: number, body: string): ApiError {
  let msg = body.slice(0, 300);
  try {
    const j = JSON.parse(body);
    msg = j?.detail?.message || j?.detail?.status || (typeof j?.detail === 'string' ? j.detail : msg);
  } catch { /* not json */ }
  const code = status === 401 ? 'BAD_KEY' : status === 429 ? 'QUOTA' : /quota|credit/i.test(msg) ? 'QUOTA' : 'API_ERROR';
  return new ApiError(status, msg, code);
}

// Voice lists change rarely: cache per key for 10 minutes.
const cache = new Map<string, { at: number; voices: ElevenVoice[] }>();

export async function listVoices(apiKey: string): Promise<ElevenVoice[]> {
  const hit = cache.get(apiKey);
  if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.voices;
  const res = await fetch(`${BASE}/voices`, { headers: { 'xi-api-key': apiKey } });
  const text = await res.text();
  if (!res.ok) throw err(res.status, text);
  const json = JSON.parse(text);
  const voices: ElevenVoice[] = (json.voices || []).map((v: any) => {
    const g = String(v.labels?.gender || '').toLowerCase();
    return {
      id: String(v.voice_id),
      name: String(v.name || ''),
      gender: g.startsWith('f') ? 'f' : g.startsWith('m') ? 'm' : '',
      age: String(v.labels?.age || ''),
      accent: String(v.labels?.accent || v.labels?.language || ''),
      desc: String(v.labels?.description || v.labels?.descriptive || v.labels?.use_case || ''),
      category: String(v.category || ''),
      previewUrl: String(v.preview_url || ''),
    };
  });
  cache.set(apiKey, { at: Date.now(), voices });
  return voices;
}

export async function synthesizeEleven(opts: {
  apiKey: string; voiceId: string; text: string; model: string;
  stability: number; similarity: number; style: number;
}): Promise<Buffer> {
  const url = `${BASE}/text-to-speech/${encodeURIComponent(opts.voiceId)}?output_format=mp3_44100_128`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'xi-api-key': opts.apiKey, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
    body: JSON.stringify({
      text: opts.text,
      model_id: opts.model,
      voice_settings: {
        stability: clamp(opts.stability),
        similarity_boost: clamp(opts.similarity),
        style: clamp(opts.style),
        use_speaker_boost: true,
      },
    }),
  });
  if (!res.ok) throw err(res.status, await res.text());
  return Buffer.from(await res.arrayBuffer());
}

export async function elevenCredits(apiKey: string): Promise<{ used: number; limit: number } | null> {
  try {
    const res = await fetch(`${BASE}/user/subscription`, { headers: { 'xi-api-key': apiKey } });
    if (!res.ok) return null;
    const j = await res.json();
    return { used: Number(j.character_count) || 0, limit: Number(j.character_limit) || 0 };
  } catch { return null; }
}

const clamp = (v: number) => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0.5));
