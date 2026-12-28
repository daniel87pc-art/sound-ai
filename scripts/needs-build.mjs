// Exit 1 when the client must be (re)built: no build yet, or a source file is newer than the build.
import fs from 'node:fs';
import path from 'node:path';

const out = 'dist/client/index.html';
if (!fs.existsSync(out) || !fs.existsSync('dist/server.cjs')) process.exit(1);
const built = Math.min(fs.statSync(out).mtimeMs, fs.statSync('dist/server.cjs').mtimeMs);

function newest(p) {
  const st = fs.statSync(p);
  if (!st.isDirectory()) return st.mtimeMs;
  return Math.max(0, ...fs.readdirSync(p).map((f) => newest(path.join(p, f))));
}
const latest = Math.max(newest('src'), newest('server'), newest('server.ts'), newest('index.html'), newest('vite.config.ts'), newest('package.json'));
process.exit(latest > built ? 1 : 0);
