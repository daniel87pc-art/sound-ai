import crypto from 'node:crypto';

let secretKey: Buffer | null = null;

export function initSecret(secret: string) {
  if (!secret || secret.length < 16) {
    throw new Error('APP_SECRET is missing or too short (min 16 chars). Run start.bat to create it.');
  }
  secretKey = crypto.createHash('sha256').update(secret).digest();
}

function key(): Buffer {
  if (!secretKey) throw new Error('Secret not initialised');
  return secretKey;
}

/** AES-256-GCM. Output: base64(iv|tag|ciphertext). */
export function encrypt(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), enc]).toString('base64');
}

export function decrypt(blob: string): string {
  const raw = Buffer.from(blob, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key(), raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 32);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [saltHex, hashHex] = stored.split(':');
  if (!saltHex || !hashHex) return false;
  const hash = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), 32);
  const expected = Buffer.from(hashHex, 'hex');
  return expected.length === hash.length && crypto.timingSafeEqual(hash, expected);
}

/** Stateless signed token: "<exp>.<version>.<sig>". version lets "log out everywhere" invalidate tokens. */
export function signToken(exp: number, version: number): string {
  const body = `${exp}.${version}`;
  const sig = crypto.createHmac('sha256', key()).update('admin:' + body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyToken(token: string | undefined, version: number): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const [exp, ver, sig] = parts;
  const good = crypto.createHmac('sha256', key()).update(`admin:${exp}.${ver}`).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(good);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  return Number(ver) === version && Number(exp) > Date.now();
}

export function randomToken(bytes = 12): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** HMAC of a value with the app secret (used for client sessions). */
export function sign(value: string): string {
  return crypto.createHmac('sha256', key()).update(value).digest('base64url');
}
