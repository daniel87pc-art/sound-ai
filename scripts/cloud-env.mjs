// Writes cloud-env.yaml for "gcloud run deploy --env-vars-file". Values come from environment
// variables (SA_SECRET, SA_PW), so special characters in the password are safe.
import fs from 'node:fs';

const q = (v) => JSON.stringify(String(v)); // JSON strings are valid YAML scalars
const lines = [
  `STORE: ${q('firestore')}`,
  `APP_SECRET: ${q(process.env.SA_SECRET || '')}`,
];
if (process.env.SA_PW) {
  if (process.env.SA_PW.length < 8) { console.error('Password must be at least 8 characters.'); process.exit(2); }
  lines.push(`ADMIN_PASSWORD: ${q(process.env.SA_PW)}`);
}
if (!process.env.SA_SECRET) { console.error('Missing secret.'); process.exit(2); }
fs.writeFileSync('cloud-env.yaml', lines.join('\n') + '\n', 'utf8');
