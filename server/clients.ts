import crypto from 'node:crypto';
import { getSettings, updateSettings, type ClientRec } from './store.js';
import { sign, safeEqual, verifyPassword } from './crypto.js';

/**
 * Clients list. The permanent copy lives in the SOUNDAI_CLIENTS secret (host Settings > Secrets),
 * so passwords keep working after every restart. Edits in the admin panel apply at once and produce
 * a new value to paste into that secret.
 * Format: "SA1." + base64url(JSON). Password hashes are scrypt; nothing here depends on the app secret.
 */
const PREFIX = 'SA1.';

export function exportClients(list: ClientRec[]): string {
  return list.length ? PREFIX + Buffer.from(JSON.stringify(list), 'utf8').toString('base64url') : '';
}

export function parseClients(raw: string | undefined): ClientRec[] | null {
  const v = (raw || '').trim();
  if (!v) return null;
  if (!v.startsWith(PREFIX)) return null;
  try {
    const list = JSON.parse(Buffer.from(v.slice(PREFIX.length), 'base64url').toString('utf8'));
    if (!Array.isArray(list)) return null;
    return list.filter((c) => c && typeof c.id === 'string' && typeof c.name === 'string' && typeof c.hash === 'string');
  } catch { return null; }
}

/** At startup the secret is the source of truth. */
export function loadClientsFromEnv(): void {
  const raw = process.env.SOUNDAI_CLIENTS;
  if (!raw) return;
  const list = parseClients(raw);
  if (list) { updateSettings({ clients: list }); console.log(`Clients loaded from secret: ${list.length}`); }
  else console.warn('SOUNDAI_CLIENTS is set but could not be read. Check that the whole value was pasted.');
}

export const clients = (): ClientRec[] => getSettings().clients || [];
export const saveClients = (list: ClientRec[]) => updateSettings({ clients: list });
export const newId = () => crypto.randomBytes(5).toString('hex');

/** True when the running list differs from what is saved in the secret. */
export function needsSecretUpdate(): boolean {
  return exportClients(clients()) !== (process.env.SOUNDAI_CLIENTS || '').trim();
}

// Session token: "<id>.<sig>". The signature covers the password hash, so a new password logs the client out.
export function clientToken(c: ClientRec): string {
  return `${c.id}.${sign(`client:${c.id}:${c.hash}`)}`;
}

export function clientFromToken(token: string | undefined): ClientRec | null {
  if (!token) return null;
  const [id, sig] = token.split('.');
  const c = clients().find((x) => x.id === id);
  if (!c || !sig) return null;
  return safeEqual(sig, sign(`client:${c.id}:${c.hash}`)) ? c : null;
}

export function checkClientPassword(c: ClientRec, password: string): boolean {
  return verifyPassword(password, c.hash);
}
