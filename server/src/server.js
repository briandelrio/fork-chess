// createServer(): everything wired together. Used by index.js and by the tests.

import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { Store } from './db.js';
import { Hub } from './hub.js';
import { handleHttp } from './http.js';

/**
 * @param {object} [options]
 * @param {number} [options.port=8787]       0 picks a free port
 * @param {string} [options.host='0.0.0.0']
 * @param {string} [options.db=':memory:']   path to the SQLite file
 * @param {string|null} [options.donate]     link shown to every client for keeping the servers up
 * @param {string|null} [options.publicUrl]  e.g. https://fork.example.org, used in PGN Site tags
 * @param {string|null} [options.repoUrl]    the Fork repository, shown on the landing page
 * @param {boolean} [options.trustProxy]     read client addresses from X-Forwarded-For
 * @param {number} [options.firstMoveMs=30000]
 * @param {number} [options.minInitial=15]   shortest initial time a challenge may use, in seconds
 * @param {number} [options.botDelay]        fixed house-bot thinking time in ms (tests)
 * @param {number} [options.registerLimit=10] new accounts per address per hour
 */
export function createServer(options = {}) {
  const opts = {
    port: 8787,
    host: '0.0.0.0',
    db: ':memory:',
    donate: null,
    publicUrl: null,
    repoUrl: null,
    trustProxy: false,
    firstMoveMs: 30_000,
    minInitial: 15,
    botDelay: undefined,
    registerLimit: 10,
    ...options,
  };
  const store = new Store(opts.db);
  const house = store.userByName('house') ?? store.createUser('house', randomBytes(24).toString('hex'), 'bot');
  const hub = new Hub({ store, house, options: opts });

  const server = http.createServer((req, res) => handleHttp(req, res, { store, hub, options: opts }));
  const wss = new WebSocketServer({ noServer: true, maxPayload: 8192 });
  server.on('upgrade', (req, socket, head) => {
    if (new URL(req.url, 'http://localhost').pathname !== '/ws') return socket.destroy();
    wss.handleUpgrade(req, socket, head, (ws) => hub.attach(ws));
  });

  return {
    store,
    hub,
    server,
    /** Starts listening; resolves to the base URL. */
    listen() {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(opts.port, opts.host, () => {
          const { port } = server.address();
          resolve(`http://localhost:${port}`);
        });
      });
    },
    async close() {
      hub.close();
      for (const ws of wss.clients) ws.terminate();
      wss.close();
      await new Promise((resolve) => server.close(resolve));
      store.close();
    },
  };
}
