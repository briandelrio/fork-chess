// Runs the Fork server. Configuration is by environment variable:
//
//   PORT              port to listen on (default 8787)
//   HOST              address to bind (default 0.0.0.0)
//   FORK_DB           SQLite file (default server/data/fork.db)
//   FORK_DONATE_URL   link every client shows for keeping the servers up
//   FORK_PUBLIC_URL   the server's public address, used in PGN Site tags
//   FORK_REPO_URL     the Fork repository, shown on the landing page
//   FORK_TRUST_PROXY  set to 1 behind a reverse proxy, to rate-limit by X-Forwarded-For

import { fileURLToPath } from 'node:url';
import { createServer } from './server.js';

const fork = createServer({
  port: Number(process.env.PORT ?? 8787),
  host: process.env.HOST ?? '0.0.0.0',
  db: process.env.FORK_DB ?? fileURLToPath(new URL('../data/fork.db', import.meta.url)),
  donate: process.env.FORK_DONATE_URL || null,
  publicUrl: process.env.FORK_PUBLIC_URL || null,
  repoUrl: process.env.FORK_REPO_URL || null,
  trustProxy: process.env.FORK_TRUST_PROXY === '1',
});

const url = await fork.listen();
console.log(`Fork server listening on ${url}  (WebSocket: ${url.replace('http', 'ws')}/ws)`);

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    await fork.close();
    process.exit(0);
  });
}
