// The live side of the network: WebSocket sessions, pools, challenges and games.
// Every message type here is documented in PROTOCOL.md.

import { randomBytes } from 'node:crypto';
import { Game, Refusal } from './game.js';
import { POOLS, other, speedOf } from './rules.js';
import { PROVISIONAL_RD, rate } from './glicko2.js';
import { pickMove } from './bot.js';

export const PROTOCOL = 1;
const CHALLENGE_TTL = 120_000;
const LOBBY_EVERY = 2_000;
const MAX_FRAME = 4_096;
const MAX_OPEN_CHALLENGES = 5;

const newId = (prefix) => prefix + randomBytes(6).toString('hex');
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

function cleanClient(c) {
  const url = str(c?.url, 200);
  return {
    name: str(c?.name, 40) || 'Unnamed client',
    version: str(c?.version, 20) || null,
    url: /^https?:\/\//.test(url) ? url : null,
  };
}

export class Hub {
  /**
   * @param {object} o
   * @param {import('./db.js').Store} o.store
   * @param {object} o.house   the house bot's user row
   * @param {object} o.options { firstMoveMs, minInitial, botDelay, donate }
   */
  constructor({ store, house, options }) {
    this.store = store;
    this.house = house;
    this.options = options;
    this.conns = new Map(); // userId -> { user, sockets: Set<ws>, ratings }
    this.games = new Map(); // gameId -> Game (live, and recently ended for rematches)
    this.current = new Map(); // userId -> the Game they're playing now
    this.seeks = new Map(); // userId -> { pool, rated, since, rating, client }
    this.challenges = new Map(); // challengeId -> challenge
    this.lobbyDirty = true;
    this.lastLobby = 0;
    this.ticker = setInterval(() => this.tick(), 1000);
    this.ticker.unref?.();
    this.pinger = setInterval(() => this.ping(), 30_000);
    this.pinger.unref?.();
  }

  close() {
    clearInterval(this.ticker);
    clearInterval(this.pinger);
    for (const g of this.games.values()) clearTimeout(g.timer);
  }

  // ------------------------------------------------------------ sockets

  attach(ws) {
    ws.alive = true;
    ws.tokens = 40;
    ws.lastRefill = Date.now();
    ws.on('pong', () => (ws.alive = true));
    ws.on('message', (data, isBinary) => this.onMessage(ws, data, isBinary));
    ws.on('close', () => this.onClose(ws));
    ws.on('error', () => {});
    ws.helloTimer = setTimeout(() => {
      if (!ws.user) ws.close(4001, 'Send hello within 10 seconds.');
    }, 10_000);
  }

  ping() {
    for (const c of this.conns.values()) {
      for (const ws of c.sockets) {
        if (!ws.alive) {
          ws.terminate();
          continue;
        }
        ws.alive = false;
        ws.ping();
      }
    }
  }

  /** 20 messages a second sustained, bursts of 40. */
  allow(ws) {
    const now = Date.now();
    ws.tokens = Math.min(40, ws.tokens + ((now - ws.lastRefill) / 1000) * 20);
    ws.lastRefill = now;
    if (ws.tokens < 1) return false;
    ws.tokens -= 1;
    return true;
  }

  send(ws, msg) {
    if (ws.readyState === 1) ws.send(JSON.stringify(msg));
  }

  sendUser(userId, msg) {
    const c = this.conns.get(userId);
    if (!c) return;
    const text = JSON.stringify(msg);
    for (const ws of c.sockets) if (ws.readyState === 1) ws.send(text);
  }

  onMessage(ws, data, isBinary) {
    let msg;
    try {
      if (isBinary || data.length > MAX_FRAME) throw new Error();
      msg = JSON.parse(data.toString());
    } catch {
      return this.send(ws, { t: 'error', code: 'bad_message', message: 'Send JSON text frames under 4 KB.', ref: null });
    }
    const ref = typeof msg?.t === 'string' ? msg.t : null;
    try {
      if (!ref) throw new Refusal('bad_message', 'Every message needs a string "t".');
      if (!this.allow(ws)) throw new Refusal('rate_limited', 'Too many messages; slow down.');
      if (ref === 'hello') return this.hello(ws, msg);
      if (!ws.user) throw new Refusal('not_authenticated', 'Send hello first.');
      const handler = HANDLERS[ref];
      if (!handler) throw new Refusal('unknown_type', `Unknown message type "${ref}".`);
      handler.call(this, ws, msg);
    } catch (e) {
      if (!(e instanceof Refusal)) console.error(e);
      const code = e instanceof Refusal ? e.code : 'bad_message';
      const message = e instanceof Refusal ? e.message : 'The server hit an error handling that.';
      this.send(ws, { t: 'error', code, message, ref });
    }
  }

  hello(ws, msg) {
    if (ws.user) throw new Refusal('bad_message', 'Already said hello.');
    if (msg.protocol !== PROTOCOL) {
      this.send(ws, { t: 'error', code: 'protocol_unsupported', message: `This server speaks protocol ${PROTOCOL}.`, ref: 'hello' });
      return ws.close(4002, 'protocol');
    }
    const user = this.store.userByToken(msg.token);
    if (!user) {
      this.send(ws, { t: 'error', code: 'bad_token', message: 'Unknown token. Log in again.', ref: 'hello' });
      return ws.close(4003, 'bad token');
    }
    clearTimeout(ws.helloTimer);
    ws.user = user;
    ws.client = cleanClient(msg.client);

    let c = this.conns.get(user.id);
    const cameOnline = !c;
    if (!c) {
      c = { user, sockets: new Set(), ratings: this.ratingNumbers(user.id) };
      this.conns.set(user.id, c);
    }
    c.sockets.add(ws);

    this.send(ws, {
      t: 'welcome',
      protocol: PROTOCOL,
      user: this.store.publicUser(user),
      pools: POOLS,
      house: this.house.name,
      donate: this.options.donate ?? null,
      serverTime: Date.now(),
    });

    const game = this.current.get(user.id);
    if (game) {
      if (cameOnline) {
        game[game.colorOf(user.id)].online = true;
        this.broadcastGame(game);
      } else {
        this.send(ws, this.gameMessage(game));
      }
    }
    for (const ch of this.challenges.values()) {
      if (ch.fromId === user.id || ch.toId === user.id) this.send(ws, { t: 'challenge', challenge: this.publicChallenge(ch) });
    }
    const seek = this.seeks.get(user.id);
    if (seek) this.send(ws, { t: 'seeking', pool: seek.pool, rated: seek.rated });
    this.send(ws, this.lobbyMessage());
    this.lobbyDirty = true;
  }

  onClose(ws) {
    clearTimeout(ws.helloTimer);
    if (!ws.user) return;
    const id = ws.user.id;
    const c = this.conns.get(id);
    if (!c) return;
    c.sockets.delete(ws);
    if (c.sockets.size > 0) return;

    // Last client gone: the user is offline.
    this.conns.delete(id);
    this.seeks.delete(id);
    for (const ch of [...this.challenges.values()]) {
      if (ch.fromId === id || ch.toId === id) this.closeChallenge(ch, 'offline');
    }
    const game = this.current.get(id);
    if (game) {
      game[game.colorOf(id)].online = false;
      this.broadcastGame(game);
    }
    this.lobbyDirty = true;
  }

  // ------------------------------------------------------------ pools

  seek(ws, msg) {
    const user = ws.user;
    if (user.kind === 'bot') throw new Refusal('bots_cannot_seek', 'Bots play challenges, not pools.');
    const pool = POOLS.find((p) => p.id === msg.pool);
    if (!pool) throw new Refusal('no_such_pool', `No pool "${msg.pool}". Pools are listed in welcome.pools.`);
    if (this.current.has(user.id)) throw new Refusal('already_playing', 'Finish your game first.');
    const rated = msg.rated !== false;
    const old = this.seeks.get(user.id);
    if (old) this.sendUser(user.id, { t: 'seekCancelled', pool: old.pool });
    this.seeks.set(user.id, {
      pool: pool.id,
      rated,
      since: Date.now(),
      rating: this.store.ratingsOf(user.id)[pool.speed].rating,
      client: ws.client,
    });
    this.sendUser(user.id, { t: 'seeking', pool: pool.id, rated });
    this.lobbyDirty = true;
    this.pair();
  }

  cancelSeek(ws) {
    const seek = this.seeks.get(ws.user.id);
    if (!seek) return;
    this.seeks.delete(ws.user.id);
    this.sendUser(ws.user.id, { t: 'seekCancelled', pool: seek.pool });
    this.lobbyDirty = true;
  }

  /** Pair seekers: same pool, same rated flag, close ratings; the gap allowed widens with waiting. */
  pair() {
    const now = Date.now();
    const range = (s) => Math.min(2000, 200 + 50 * ((now - s.since) / 1000));
    const entries = [...this.seeks.entries()].sort((a, b) => a[1].since - b[1].since);
    const taken = new Set();
    for (const [idA, a] of entries) {
      if (taken.has(idA)) continue;
      let best = null;
      let bestGap = Infinity;
      for (const [idB, b] of entries) {
        if (idB === idA || taken.has(idB) || b.pool !== a.pool || b.rated !== a.rated) continue;
        const gap = Math.abs(a.rating - b.rating);
        if (a.rated && gap > Math.min(range(a), range(b))) continue;
        if (gap < bestGap) {
          bestGap = gap;
          best = idB;
        }
      }
      if (best === null) continue;
      taken.add(idA).add(best);
      const b = this.seeks.get(best);
      const pool = POOLS.find((p) => p.id === a.pool);
      const aWhite = Math.random() < 0.5;
      this.createGame({
        white: aWhite ? [idA, a.client] : [best, b.client],
        black: aWhite ? [best, b.client] : [idA, a.client],
        initial: pool.initial,
        increment: pool.increment,
        rated: a.rated,
      });
    }
  }

  // ------------------------------------------------------------ challenges

  challenge(ws, msg) {
    const from = ws.user;
    const target = this.store.userByName(msg.to);
    if (!target) throw new Refusal('no_such_user', `No user "${msg.to}".`);
    if (target.id === from.id) throw new Refusal('cannot_challenge_self', "You can't challenge yourself.");
    const initial = msg.initial;
    const increment = msg.increment;
    const okTc = Number.isInteger(initial) && Number.isInteger(increment) &&
      initial >= this.options.minInitial && initial <= 10_800 && increment >= 0 && increment <= 60;
    if (!okTc) throw new Refusal('bad_time_control', `initial must be ${this.options.minInitial} to 10800 seconds, increment 0 to 60.`);
    const rated = msg.rated === true;
    if (rated && (from.kind === 'bot' || target.kind === 'bot')) throw new Refusal('rated_needs_humans', 'Games with bots are unrated.');
    if (this.current.has(from.id)) throw new Refusal('already_playing', 'Finish your game first.');
    const color = ['white', 'black'].includes(msg.color) ? msg.color : 'random';

    if (target.id === this.house.id) {
      const fromWhite = color === 'white' || (color === 'random' && Math.random() < 0.5);
      this.createGame({
        white: fromWhite ? [from.id, ws.client] : [target.id, this.houseClient()],
        black: fromWhite ? [target.id, this.houseClient()] : [from.id, ws.client],
        initial,
        increment,
        rated: false,
      });
      return;
    }
    if (!this.conns.has(target.id)) throw new Refusal('user_offline', `${target.name} isn't online.`);
    const open = [...this.challenges.values()].filter((c) => c.fromId === from.id).length;
    if (open >= MAX_OPEN_CHALLENGES) throw new Refusal('rate_limited', `At most ${MAX_OPEN_CHALLENGES} open challenges at once.`);
    this.openChallenge({ fromId: from.id, toId: target.id, initial, increment, rated, color, rematchOf: null, fromClient: ws.client });
  }

  openChallenge(fields) {
    const ch = { id: newId('c_'), createdAt: Date.now(), speed: speedOf(fields.initial, fields.increment), ...fields };
    this.challenges.set(ch.id, ch);
    const msg = { t: 'challenge', challenge: this.publicChallenge(ch) };
    this.sendUser(ch.fromId, msg);
    this.sendUser(ch.toId, msg);
    return ch;
  }

  accept(ws, msg) {
    const ch = this.challenges.get(msg.id);
    if (!ch || ch.toId !== ws.user.id) throw new Refusal('no_such_challenge', 'No such challenge to you.');
    if (this.current.has(ws.user.id)) throw new Refusal('already_playing', 'Finish your game first.');
    if (this.current.has(ch.fromId)) throw new Refusal('already_playing', 'They are playing another game.');
    this.closeChallenge(ch, 'accepted');
    this.startChallenge(ch, ws.client);
  }

  startChallenge(ch, toClient) {
    const fromWhite = ch.color === 'white' || (ch.color === 'random' && Math.random() < 0.5);
    this.createGame({
      white: fromWhite ? [ch.fromId, ch.fromClient] : [ch.toId, toClient],
      black: fromWhite ? [ch.toId, toClient] : [ch.fromId, ch.fromClient],
      initial: ch.initial,
      increment: ch.increment,
      rated: ch.rated,
    });
  }

  decline(ws, msg) {
    const ch = this.challenges.get(msg.id);
    if (!ch || ch.toId !== ws.user.id) throw new Refusal('no_such_challenge', 'No such challenge to you.');
    this.closeChallenge(ch, 'declined');
  }

  cancelChallenge(ws, msg) {
    const ch = this.challenges.get(msg.id);
    if (!ch || ch.fromId !== ws.user.id) throw new Refusal('no_such_challenge', 'No such challenge from you.');
    this.closeChallenge(ch, 'cancelled');
  }

  closeChallenge(ch, reason) {
    if (!this.challenges.delete(ch.id)) return;
    const msg = { t: 'challengeGone', id: ch.id, reason };
    this.sendUser(ch.fromId, msg);
    this.sendUser(ch.toId, msg);
    const old = ch.rematchOf && this.games.get(ch.rematchOf);
    if (old && old.rematch) {
      old.rematch = null;
      if (reason !== 'accepted') this.broadcastGame(old);
    }
  }

  publicChallenge(ch) {
    const side = (id) => {
      const u = this.store.userById(id);
      return { name: u.name, rating: Math.round(this.store.ratingsOf(id)[ch.speed].rating) };
    };
    return {
      id: ch.id, from: side(ch.fromId), to: side(ch.toId),
      initial: ch.initial, increment: ch.increment, rated: ch.rated, color: ch.color,
      speed: ch.speed, rematchOf: ch.rematchOf, createdAt: ch.createdAt,
    };
  }

  // ------------------------------------------------------------ games

  houseClient() {
    return { name: 'House bot', version: '1', url: null };
  }

  /** `white` and `black` are [userId, client]. */
  createGame({ white, black, initial, increment, rated }) {
    const speed = speedOf(initial, increment);
    const side = ([id, client]) => {
      const u = this.store.userById(id);
      const r = this.store.ratingsOf(id)[speed];
      return {
        id, name: u.name, kind: u.kind, rating: Math.round(r.rating), provisional: r.rd > PROVISIONAL_RD,
        online: id === this.house.id || this.conns.has(id), client,
      };
    };
    const game = new Game({
      id: newId('g_'),
      white: side(white),
      black: side(black),
      initial,
      increment,
      rated,
      firstMoveMs: this.options.firstMoveMs,
      onChange: (g) => {
        this.broadcastGame(g);
        this.botTurn(g);
      },
      onEnd: (g) => this.endGame(g),
    });
    this.games.set(game.id, game);
    for (const [id] of [white, black]) {
      if (id === this.house.id) continue;
      this.current.set(id, game);
      const seek = this.seeks.get(id);
      if (seek) {
        this.seeks.delete(id);
        this.sendUser(id, { t: 'seekCancelled', pool: seek.pool });
      }
    }
    this.lobbyDirty = true;
    this.broadcastGame(game);
    this.botTurn(game);
    return game;
  }

  gameMessage(game) {
    return { t: 'game', game: game.toJSON(), serverTime: Date.now() };
  }

  broadcastGame(game) {
    const msg = this.gameMessage(game);
    this.sendUser(game.white.id, msg);
    this.sendUser(game.black.id, msg);
  }

  endGame(g) {
    if (g.rated && g.reason !== 'aborted') {
      const score = g.winner === 'white' ? 1 : g.winner === 'black' ? 0 : 0.5;
      const w = this.store.ratingsOf(g.white.id)[g.speed];
      const b = this.store.ratingsOf(g.black.id)[g.speed];
      const nw = rate(w, b, score);
      const nb = rate(b, w, 1 - score);
      this.store.setRating(g.white.id, g.speed, nw);
      this.store.setRating(g.black.id, g.speed, nb);
      g.ratingDiff = {
        white: Math.round(nw.rating) - Math.round(w.rating),
        black: Math.round(nb.rating) - Math.round(b.rating),
      };
    }
    for (const id of [g.white.id, g.black.id]) {
      if (this.current.get(id) === g) this.current.delete(id);
    }
    if (g.reason !== 'aborted') this.store.saveGame(g.archived(), g.white.id, g.black.id);
    this.broadcastGame(g);
    if (g.rated && g.reason !== 'aborted') {
      for (const id of [g.white.id, g.black.id]) {
        const c = this.conns.get(id);
        if (!c) continue;
        c.ratings = this.ratingNumbers(id);
        this.sendUser(id, { t: 'me', user: this.store.publicUser(c.user) });
      }
    }
    // Keep it around for ten minutes so either player can ask for a rematch.
    setTimeout(() => this.games.delete(g.id), 10 * 60_000).unref?.();
    this.lobbyDirty = true;
  }

  /** If it's the house bot's move, play one after a human-ish pause. */
  botTurn(g) {
    if (g.status !== 'playing') return;
    const color = g.turn;
    if (g[color].id !== this.house.id || g.botPending) return;
    g.botPending = true;
    const delay = this.options.botDelay ?? 350 + Math.random() * 650;
    setTimeout(() => {
      g.botPending = false;
      if (g.status !== 'playing' || g.turn !== color) return;
      try {
        g.move(color, pickMove(g.chess.fen()), g.moves.length);
      } catch (e) {
        console.error('house bot failed to move', e);
      }
    }, delay).unref?.();
  }

  gameFor(ws, msg) {
    const g = this.games.get(msg.game);
    if (!g) throw new Refusal('no_such_game', `No live game "${msg.game}".`);
    const color = g.colorOf(ws.user.id);
    if (!color) throw new Refusal('not_your_game', "You aren't playing in that game.");
    return [g, color];
  }

  rematch(ws, msg) {
    const [g, color] = this.gameFor(ws, msg);
    if (g.status !== 'ended') throw new Refusal('bad_message', 'The game is still being played.');
    if (this.current.has(ws.user.id)) throw new Refusal('already_playing', 'Finish your game first.');
    const opp = g[other(color)];
    // Colors swap: whoever had black now has white.
    const swapped = (meClient, oppClient) => ({
      white: color === 'black' ? [ws.user.id, meClient] : [opp.id, oppClient],
      black: color === 'black' ? [opp.id, oppClient] : [ws.user.id, meClient],
      initial: g.initial,
      increment: g.increment,
      rated: g.rated,
    });
    if (opp.id === this.house.id) {
      this.createGame(swapped(ws.client, this.houseClient()));
      return;
    }
    if (g.rematch === other(color)) {
      const ch = [...this.challenges.values()].find((c) => c.rematchOf === g.id);
      if (this.current.has(opp.id)) throw new Refusal('already_playing', 'They are playing another game.');
      if (ch) {
        this.closeChallenge(ch, 'accepted');
        this.startChallenge(ch, ws.client);
      } else {
        g.rematch = null;
        this.createGame(swapped(ws.client, g[other(color)].client));
      }
      return;
    }
    if (g.rematch === color) return;
    if (!this.conns.has(opp.id)) throw new Refusal('user_offline', `${opp.name} isn't online.`);
    g.rematch = color;
    this.openChallenge({
      fromId: ws.user.id, toId: opp.id, initial: g.initial, increment: g.increment, rated: g.rated,
      color: other(color), rematchOf: g.id, fromClient: ws.client,
    });
    this.broadcastGame(g);
  }

  chat(ws, msg) {
    const [g] = this.gameFor(ws, msg);
    const text = typeof msg.text === 'string' ? msg.text.trim() : '';
    if (!text) return;
    if (text.length > 200) throw new Refusal('too_long', 'Chat lines are at most 200 characters.');
    const out = { t: 'chat', game: g.id, from: ws.user.name, text, at: Date.now() };
    this.sendUser(g.white.id, out);
    this.sendUser(g.black.id, out);
  }

  // ------------------------------------------------------------ lobby

  ratingNumbers(userId) {
    return Object.fromEntries(Object.entries(this.store.ratingsOf(userId)).map(([s, r]) => [s, Math.round(r.rating)]));
  }

  players() {
    const list = [{ name: this.house.name, kind: 'bot', playing: false, ratings: { bullet: 1500, blitz: 1500, rapid: 1500, classical: 1500 } }];
    for (const c of this.conns.values()) {
      if (list.length > 200) break;
      list.push({ name: c.user.name, kind: c.user.kind, playing: this.current.has(c.user.id), ratings: c.ratings });
    }
    return list;
  }

  stats() {
    let playing = 0;
    for (const g of this.games.values()) if (g.status === 'playing') playing++;
    return { online: this.conns.size, playing };
  }

  lobbyMessage() {
    const counts = {};
    for (const s of this.seeks.values()) counts[s.pool] = (counts[s.pool] ?? 0) + 1;
    return {
      t: 'lobby',
      ...this.stats(),
      pools: POOLS.map((p) => ({ id: p.id, seeking: counts[p.id] ?? 0 })),
      players: this.players(),
    };
  }

  tick() {
    const now = Date.now();
    for (const ch of [...this.challenges.values()]) {
      if (now - ch.createdAt > CHALLENGE_TTL) this.closeChallenge(ch, 'expired');
    }
    if (this.seeks.size > 1) this.pair();
    if (this.lobbyDirty && now - this.lastLobby >= LOBBY_EVERY) {
      this.lobbyDirty = false;
      this.lastLobby = now;
      const text = JSON.stringify(this.lobbyMessage());
      for (const c of this.conns.values()) for (const ws of c.sockets) if (ws.readyState === 1) ws.send(text);
    }
  }
}

const HANDLERS = {
  seek: Hub.prototype.seek,
  cancelSeek: Hub.prototype.cancelSeek,
  challenge: Hub.prototype.challenge,
  accept: Hub.prototype.accept,
  decline: Hub.prototype.decline,
  cancelChallenge: Hub.prototype.cancelChallenge,
  rematch: Hub.prototype.rematch,
  chat: Hub.prototype.chat,
  move(ws, msg) {
    const [g, color] = this.gameFor(ws, msg);
    g.move(color, msg.uci, msg.ply);
  },
  resign(ws, msg) {
    const [g, color] = this.gameFor(ws, msg);
    g.resign(color);
  },
  abort(ws, msg) {
    const [g] = this.gameFor(ws, msg);
    g.abort();
  },
  offerDraw(ws, msg) {
    const [g, color] = this.gameFor(ws, msg);
    g.offerDraw(color);
  },
  declineDraw(ws, msg) {
    const [g, color] = this.gameFor(ws, msg);
    g.declineDraw(color);
  },
};
