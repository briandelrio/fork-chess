// The HTTP side: accounts, the public archive, and a few static files
// (the landing page, and the docs an agent needs to build a client).

import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { toPgn } from './pgn.js';
import { SPEEDS } from './rules.js';
import { PROTOCOL } from './hub.js';

const VERSION = '0.1.0';
const NAME = /^[A-Za-z0-9_-]{2,20}$/;
const RESERVED = new Set(['house', 'admin', 'fork', 'system', 'mod', 'moderator', 'anonymous', 'null', 'undefined', 'bot']);
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const STATIC = {
  '/': ['server/public/index.html', 'text/html; charset=utf-8'],
  '/PROTOCOL.md': ['PROTOCOL.md', 'text/markdown; charset=utf-8'],
  '/AGENTS.md': ['AGENTS.md', 'text/markdown; charset=utf-8'],
  '/llms.txt': ['llms.txt', 'text/plain; charset=utf-8'],
};
const registerHits = new Map();

class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

function text(res, body, type, filename) {
  const headers = { 'Content-Type': type };
  if (filename) headers['Content-Disposition'] = `attachment; filename="${filename}"`;
  res.writeHead(200, headers);
  res.end(body);
}

async function readBody(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 8192) throw new HttpError(413, 'too_large', 'Request body too large.');
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString() || '{}');
    if (!body || typeof body !== 'object') throw new Error();
    return body;
  } catch {
    throw new HttpError(400, 'bad_json', 'Send a JSON object.');
  }
}

function clientAddress(req, options) {
  if (options.trustProxy) {
    // Railway's edge sets X-Real-IP; Caddy sets X-Forwarded-For. Both overwrite
    // whatever the caller sent, so neither can be spoofed from outside.
    const real = req.headers['x-real-ip'];
    if (typeof real === 'string' && real) return real.trim();
    const fwd = req.headers['x-forwarded-for'];
    if (typeof fwd === 'string' && fwd) return fwd.split(',')[0].trim();
  }
  return req.socket.remoteAddress ?? 'unknown';
}

function limitRegister(address, limit) {
  const now = Date.now();
  const hits = (registerHits.get(address) ?? []).filter((t) => now - t < 3_600_000);
  if (hits.length >= limit) throw new HttpError(429, 'rate_limited', 'Too many new accounts from here; try again later.');
  hits.push(now);
  registerHits.set(address, hits);
}

function authUser(req, store) {
  const m = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '');
  const user = m && store.userByToken(m[1]);
  if (!user) throw new HttpError(401, 'bad_token', 'Send Authorization: Bearer <token>.');
  return user;
}

function findUser(store, name) {
  const user = store.userByName(decodeURIComponent(name));
  if (!user) throw new HttpError(404, 'no_such_user', 'No such user.');
  return user;
}

function findGame(store, hub, id) {
  const live = hub.games.get(id);
  const game = live ? live.toJSON() : store.game(id);
  if (!game) throw new HttpError(404, 'no_such_game', 'No such game.');
  return game;
}

/** Route table: [method, pattern, handler(match, ctx)]. */
const ROUTES = [
  ['POST', /^\/api\/register$/, async (m, { req, res, store, options }) => {
    const body = await readBody(req);
    const { username, password } = body;
    if (typeof username !== 'string' || !NAME.test(username)) {
      throw new HttpError(400, 'bad_username', 'Usernames are 2 to 20 letters, digits, _ or -.');
    }
    if (RESERVED.has(username.toLowerCase())) throw new HttpError(409, 'username_taken', 'That username is reserved.');
    if (typeof password !== 'string' || password.length < 8 || password.length > 200) {
      throw new HttpError(400, 'bad_password', 'Passwords are at least 8 characters.');
    }
    if (store.userByName(username)) throw new HttpError(409, 'username_taken', 'That username is taken.');
    limitRegister(clientAddress(req, options), options.registerLimit);
    const user = store.createUser(username, password, body.bot === true ? 'bot' : 'human');
    json(res, 200, { token: store.issueToken(user.id), user: store.publicUser(user) });
  }],

  ['POST', /^\/api\/login$/, async (m, { req, res, store }) => {
    const { username, password } = await readBody(req);
    const user = typeof password === 'string' && store.login(username, password);
    if (!user || user.name === 'house') throw new HttpError(401, 'bad_credentials', 'Wrong username or password.');
    json(res, 200, { token: store.issueToken(user.id), user: store.publicUser(user) });
  }],

  ['GET', /^\/api\/me$/, (m, { req, res, store }) => json(res, 200, store.publicUser(authUser(req, store)))],

  ['GET', /^\/api\/status$/, (m, { res, store, hub, options }) =>
    json(res, 200, { name: 'Fork', protocol: PROTOCOL, version: VERSION, ...hub.stats(), games: store.gameCount(), donate: options.donate ?? null })],

  ['GET', /^\/api\/online$/, (m, { res, hub }) => json(res, 200, { players: hub.players() })],

  ['GET', /^\/api\/users\/([^/]+)\/games\.pgn$/, (m, { res, store, options }) => {
    const user = findUser(store, m[1]);
    const pgn = store.gamesOf(user.id, 100_000).map((g) => toPgn(g, options.publicUrl ?? 'Fork')).join('\n');
    text(res, pgn, 'application/x-chess-pgn; charset=utf-8', `${user.name}-fork-games.pgn`);
  }],

  ['GET', /^\/api\/users\/([^/]+)\/games$/, (m, { res, store, url }) => {
    const user = findUser(store, m[1]);
    const max = Math.min(200, Math.max(1, Number.parseInt(url.searchParams.get('max') ?? '50', 10) || 50));
    const before = Number.parseInt(url.searchParams.get('before') ?? '', 10) || Number.MAX_SAFE_INTEGER;
    json(res, 200, { games: store.gamesOf(user.id, max, before) });
  }],

  ['GET', /^\/api\/users\/([^/]+)$/, (m, { res, store }) => json(res, 200, store.publicUser(findUser(store, m[1])))],

  ['GET', /^\/api\/games\/([A-Za-z0-9_]+)\.pgn$/, (m, { res, store, hub, options }) => {
    const game = findGame(store, hub, m[1]);
    text(res, toPgn(game, options.publicUrl ?? 'Fork'), 'application/x-chess-pgn; charset=utf-8', `${game.id}.pgn`);
  }],

  ['GET', /^\/api\/games\/([A-Za-z0-9_]+)$/, (m, { res, store, hub }) => json(res, 200, findGame(store, hub, m[1]))],

  ['GET', /^\/api\/leaderboard\/([a-z]+)$/, (m, { res, store }) => {
    if (!SPEEDS.includes(m[1])) throw new HttpError(404, 'no_such_speed', `Speeds: ${SPEEDS.join(', ')}.`);
    json(res, 200, { players: store.leaderboard(m[1]) });
  }],
];

export async function handleHttp(req, res, { store, hub, options }) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }
  const url = new URL(req.url, 'http://localhost');
  try {
    const file = req.method === 'GET' && STATIC[url.pathname];
    if (file) {
      let body = await readFile(join(ROOT, file[0]), 'utf8');
      if (url.pathname === '/') {
        body = body.replaceAll('{{REPO_URL}}', escapeHtml(options.repoUrl ?? 'https://github.com/briandelrio/fork-chess'))
          .replaceAll('{{DONATE_URL}}', escapeHtml(options.donate ?? ''));
      }
      return text(res, body, file[1]);
    }
    for (const [method, pattern, handler] of ROUTES) {
      const m = pattern.exec(url.pathname);
      if (m && req.method === method) return await handler(m, { req, res, store, hub, options, url });
    }
    throw new HttpError(404, 'not_found', 'Nothing here. The API is described in /PROTOCOL.md.');
  } catch (e) {
    if (e instanceof HttpError) return json(res, e.status, { error: { code: e.code, message: e.message } });
    if (e?.code === 'ENOENT') return json(res, 404, { error: { code: 'not_found', message: 'Nothing here.' } });
    console.error(e);
    json(res, 500, { error: { code: 'server_error', message: 'Something went wrong.' } });
  }
}
