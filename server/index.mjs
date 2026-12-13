import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { openDatabase } from './db/index.mjs';
import { createApp } from './app.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_INDEX = path.join(ROOT_DIR, 'dist/client/index.html');

if (!fs.existsSync(DIST_INDEX) && process.env.SKIP_AUTO_BUILD !== '1') {
  console.log('[backpackbrief] dist/client missing — building frontend bundle...');
  const viteBin = path.join(ROOT_DIR, 'node_modules/.bin/vite');
  if (fs.existsSync(viteBin)) {
    execFileSync(viteBin, ['build'], { cwd: ROOT_DIR, stdio: 'inherit' });
  }
}

const PORT = Number(process.env.PORT || process.env.APP_PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';

const db = openDatabase();
const app = createApp({ db });
const server = http.createServer(app);

server.listen(PORT, HOST, () => {
  console.log(`BackpackBrief server listening on http://${HOST}:${PORT}`);
});

function shutdown() {
  server.close(() => {
    try {
      db.close();
    } catch {
      // ignore close errors during shutdown
    }
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
