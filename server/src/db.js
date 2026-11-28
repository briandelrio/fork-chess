// Storage: SQLite through Node's built-in node:sqlite. Live games stay in memory;
// a game is written here once it ends.

import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { START, PROVISIONAL_RD } from './glicko2.js';
import { SPEEDS } from './rules.js';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL UNIQUE,
  pass TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'human',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS tokens (
  hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS ratings (
  user_id INTEGER NOT NULL REFERENCES users(id),
  speed TEXT NOT NULL,
  rating REAL NOT NULL,
  rd REAL NOT NULL,
  vol REAL NOT NULL,
  games INTEGER NOT NULL,
  PRIMARY KEY (user_id, speed)
);
CREATE TABLE IF NOT EXISTS games (
  id TEXT PRIMARY KEY,
  white_id INTEGER NOT NULL,
  black_id INTEGER NOT NULL,
  data TEXT NOT NULL,
  rated INTEGER NOT NULL,
  speed TEXT NOT NULL,
  ended_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS games_by_white ON games (white_id, ended_at);
CREATE INDEX IF NOT EXISTS games_by_black ON games (black_id, ended_at);
`;

const sha256 = (s) => createHash('sha256').update(s).digest('hex');

function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 32);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

function checkPassword(password, stored) {
  const [scheme, saltHex, hashHex] = stored.split('$');
  if (scheme !== 'scrypt') return false;
  const want = Buffer.from(hashHex, 'hex');
  const got = scryptSync(password, Buffer.from(saltHex, 'hex'), want.length);
  return timingSafeEqual(want, got);
}

export class Store {
  constructor(path = ':memory:') {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    this.db.exec(SCHEMA);
    this.q = {
      userByKey: this.db.prepare('SELECT * FROM users WHERE name_key = ?'),
      userById: this.db.prepare('SELECT * FROM users WHERE id = ?'),
      insertUser: this.db.prepare('INSERT INTO users (name, name_key, pass, kind, created_at) VALUES (?, ?, ?, ?, ?)'),
      insertToken: this.db.prepare('INSERT INTO tokens (hash, user_id, created_at) VALUES (?, ?, ?)'),
      userByToken: this.db.prepare('SELECT users.* FROM tokens JOIN users ON users.id = tokens.user_id WHERE tokens.hash = ?'),
      ratings: this.db.prepare('SELECT * FROM ratings WHERE user_id = ?'),
      upsertRating: this.db.prepare(`INSERT INTO ratings (user_id, speed, rating, rd, vol, games) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT (user_id, speed) DO UPDATE SET rating = excluded.rating, rd = excluded.rd, vol = excluded.vol, games = excluded.games`),
      insertGame: this.db.prepare('INSERT INTO games (id, white_id, black_id, data, rated, speed, ended_at) VALUES (?, ?, ?, ?, ?, ?, ?)'),
      gameById: this.db.prepare('SELECT data FROM games WHERE id = ?'),
      gamesOf: this.db.prepare(`SELECT data FROM games WHERE (white_id = ? OR black_id = ?) AND ended_at < ?
        ORDER BY ended_at DESC LIMIT ?`),
      countGames: this.db.prepare('SELECT COUNT(*) AS n FROM games'),
      leaderboard: this.db.prepare(`SELECT users.name, ratings.rating, ratings.games FROM ratings JOIN users ON users.id = ratings.user_id
        WHERE ratings.speed = ? AND ratings.rd <= ? AND users.kind = 'human' ORDER BY ratings.rating DESC LIMIT 50`),
    };
  }

  createUser(name, password, kind = 'human') {
    const info = this.q.insertUser.run(name, name.toLowerCase(), hashPassword(password), kind, Date.now());
    return this.userById(Number(info.lastInsertRowid));
  }

  userByName(name) {
    return typeof name === 'string' ? this.q.userByKey.get(name.toLowerCase()) : undefined;
  }

  userById(id) {
    return this.q.userById.get(id);
  }

  login(name, password) {
    const user = this.userByName(name);
    return user && checkPassword(password, user.pass) ? user : undefined;
  }

  issueToken(userId) {
    const token = `fk_${randomBytes(24).toString('base64url')}`;
    this.q.insertToken.run(sha256(token), userId, Date.now());
    return token;
  }

  userByToken(token) {
    return typeof token === 'string' ? this.q.userByToken.get(sha256(token)) : undefined;
  }

  /** All four ratings, filling in the starting rating for speeds never played. */
  ratingsOf(userId) {
    const rows = Object.fromEntries(this.q.ratings.all(userId).map((r) => [r.speed, r]));
    return Object.fromEntries(SPEEDS.map((s) => [s, rows[s] ? { rating: rows[s].rating, rd: rows[s].rd, vol: rows[s].vol, games: rows[s].games } : { ...START }]));
  }

  setRating(userId, speed, r) {
    this.q.upsertRating.run(userId, speed, r.rating, r.rd, r.vol, r.games);
  }

  /** The public User object (PROTOCOL.md, "The User object"). */
  publicUser(user) {
    const ratings = this.ratingsOf(user.id);
    return {
      name: user.name,
      kind: user.kind,
      createdAt: user.created_at,
      ratings: Object.fromEntries(
        Object.entries(ratings).map(([s, r]) => [s, { rating: Math.round(r.rating), rd: Math.round(r.rd), games: r.games, provisional: r.rd > PROVISIONAL_RD }]),
      ),
    };
  }

  saveGame(game, whiteId, blackId) {
    this.q.insertGame.run(game.id, whiteId, blackId, JSON.stringify(game), game.rated ? 1 : 0, game.speed, game.endedAt);
  }

  game(id) {
    const row = this.q.gameById.get(id);
    return row ? JSON.parse(row.data) : undefined;
  }

  gamesOf(userId, max = 50, before = Number.MAX_SAFE_INTEGER) {
    return this.q.gamesOf.all(userId, userId, before, max).map((r) => JSON.parse(r.data));
  }

  gameCount() {
    return this.q.countGames.get().n;
  }

  leaderboard(speed) {
    return this.q.leaderboard.all(speed, PROVISIONAL_RD).map((r) => ({ name: r.name, rating: Math.round(r.rating), games: r.games }));
  }

  close() {
    this.db.close();
  }
}
