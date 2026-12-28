// Creates .env on first run. Reads the admin password from the SA_PW environment variable.
import fs from 'node:fs';
import crypto from 'node:crypto';

if (fs.existsSync('.env')) process.exit(0);
const pw = process.env.SA_PW || '';
if (pw.length < 8) {
  console.error('Password must be at least 8 characters.');
  process.exit(2);
}
const lines = [
  `APP_SECRET=${crypto.randomBytes(32).toString('base64url')}`,
  `ADMIN_PASSWORD=${pw}`,
  'PORT=3000',
  'GEMINI_API_KEY=',
  '',
];
fs.writeFileSync('.env', lines.join('\n'), 'utf8');
console.log('.env created.');
