// Fork client SDK, protocol version 1.
//
// One file, no dependencies. Works in browsers, Electron, Deno, Bun and Node 22+.
// It handles accounts, the WebSocket session, reconnecting, and clock maths, so a
// client only has to draw things and send moves. PROTOCOL.md documents every
// message; this file is the reference implementation of the client side.
//
//   import { ForkClient } from './fork-client.js';
//   const fork = new ForkClient({ server: 'http://localhost:8787', client: { name: 'My Board', version: '0.1.0' } });
//   await fork.login('alice', 'hunter2hunter2');   // or fork.register(...), or new ForkClient({ token })
//   fork.on('gameStart', (game) => showBoard(game));
//   fork.on('game', (game) => render(game));
//   await fork.connect();
//   fork.seek('3+2');
//
// Keep this file unmodified in your client if you can: `npm test` in the Fork repo
// checks the canonical copy, and protocol upgrades will ship as a new version of it.

export const PROTOCOL = 1;
export const SDK_VERSION = '1.0.0';

export class ForkError extends Error {
  constructor(code, message, status = null) {
    super(message);
    this.name = 'ForkError';
    this.code = code;
    this.status = status;
  }
}

const FATAL = new Set(['bad_token', 'protocol_unsupported']);

export class ForkClient {
  /**
   * @param {object} o
   * @param {string} o.server  Base URL, e.g. 'https://fork.example.org' or 'http://localhost:8787'
   * @param {string} [o.token] A token from a previous login
   * @param {{name: string, version?: string, url?: string}} [o.client] How your software introduces itself to opponents
   * @param {typeof WebSocket} [o.WebSocket] Override the WebSocket implementation
   */
  constructor({ server, token = null, client = { name: 'Unnamed client' }, WebSocket: WS = globalThis.WebSocket } = {}) {
    if (!server) throw new Error('ForkClient needs a server URL');
    this.server = server.replace(/\/+$/, '');
    this.token = token;
    this.client = client;
    this.WS = WS;

    /** 'offline' | 'connecting' | 'online' */
    this.connection = 'offline';
    this.user = null;
    this.pools = [];
    this.house = null;
    this.donate = null;
    this.lobby = null;
    /** @type {Map<string, object>} every game seen this session, by id; the latest state of each */
    this.games = new Map();
    /** @type {Map<string, object>} open challenges to or from you, by id */
    this.challenges = new Map();
    /** @type {{pool: string, rated: boolean} | null} */
    this.seeking = null;

    this._handlers = new Map();
    this._ws = null;
    this._want = false;
    this._fatal = null;
    this._retry = 0;
    this._timer = null;
    this._resumeSeek = null;
  }

  // ---------------------------------------------------------------- events
  //
  // welcome(msg)            connected and authenticated
  // connection(state)       'connecting' | 'online' | 'offline'
  // lobby(msg)              who's around
  // seeking({pool, rated}) / seekCancelled({pool})
  // challenge(c, {incoming}) / challengeGone({id, reason})
  // game(game, previous)    any change to a game; render from `game`
  // gameStart(game)         a game you're in has started (or you reconnected to one)
  // gameEnd(game)           a game you're in just ended
  // chat(msg)               {game, from, text, at}
  // me(user)                your ratings changed
  // error(msg)              {code, message, ref}: something you sent was refused
  // message(msg)            every raw message, including types this SDK doesn't know

  /** Subscribe. Returns a function that unsubscribes. */
  on(type, fn) {
    if (!this._handlers.has(type)) this._handlers.set(type, new Set());
    this._handlers.get(type).add(fn);
    return () => this._handlers.get(type)?.delete(fn);
  }

  /** Resolves with the next event of `type`. */
  once(type, filter = () => true) {
    return new Promise((resolve) => {
      const off = this.on(type, (...args) => {
        if (!filter(...args)) return;
        off();
        resolve(args[0]);
      });
    });
  }

  _emit(type, ...args) {
    for (const fn of [...(this._handlers.get(type) ?? [])]) {
      try {
        fn(...args);
      } catch (e) {
        console.error(`fork: a "${type}" handler threw`, e);
      }
    }
  }

  // ---------------------------------------------------------------- accounts (HTTP)

  async _http(method, path, body) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    let res;
    try {
      res = await fetch(this.server + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    } catch (e) {
      throw new ForkError('network', `Can't reach ${this.server} (${e.message})`);
    }
    const isJson = (res.headers.get('content-type') ?? '').includes('json');
    const data = isJson ? await res.json() : await res.text();
    if (!res.ok) {
      const err = isJson && data?.error ? data.error : { code: 'http_error', message: `HTTP ${res.status}` };
      throw new ForkError(err.code, err.message, res.status);
    }
    return data;
  }

  /** Creates an account and keeps its token. Resolves to {token, user}. */
  async register(username, password, { bot = false } = {}) {
    const r = await this._http('POST', '/api/register', { username, password, bot });
    this.token = r.token;
    this.user = r.user;
    return r;
  }

  /** Logs in and keeps the new token. Resolves to {token, user}. */
  async login(username, password) {
    const r = await this._http('POST', '/api/login', { username, password });
    this.token = r.token;
    this.user = r.user;
    return r;
  }

  me() { return this._http('GET', '/api/me'); }
  serverStatus() { return this._http('GET', '/api/status'); }
  online() { return this._http('GET', '/api/online'); }
  getUser(name) { return this._http('GET', `/api/users/${encodeURIComponent(name)}`); }
  getGame(id) { return this._http('GET', `/api/games/${encodeURIComponent(id)}`); }
  getGamePgn(id) { return this._http('GET', `/api/games/${encodeURIComponent(id)}.pgn`); }
  getAllPgn(name) { return this._http('GET', `/api/users/${encodeURIComponent(name)}/games.pgn`); }
  leaderboard(speed) { return this._http('GET', `/api/leaderboard/${encodeURIComponent(speed)}`); }
  /** Finished games, newest first. `before` is an endedAt timestamp, for paging. */
  getGames(name, { max = 50, before } = {}) {
    const q = new URLSearchParams({ max: String(max) });
    if (before) q.set('before', String(before));
    return this._http('GET', `/api/users/${encodeURIComponent(name)}/games?${q}`);
  }

  // ---------------------------------------------------------------- live session (WebSocket)

  /**
   * Connects and stays connected (reconnecting with backoff) until disconnect().
   * Resolves on the first `welcome`; rejects if the token is refused.
   */
  connect() {
    if (!this.token) return Promise.reject(new ForkError('not_authenticated', 'Log in or register first.'));
    this._want = true;
    this._fatal = null;
    const ready = new Promise((resolve, reject) => {
      const offWelcome = this.on('welcome', (m) => {
        offWelcome();
        offFatal();
        resolve(m);
      });
      const offFatal = this.on('_fatal', (err) => {
        offWelcome();
        offFatal();
        reject(err);
      });
    });
    if (!this._ws) this._open();
    return ready;
  }

  disconnect() {
    this._want = false;
    clearTimeout(this._timer);
    this._ws?.close(1000);
    this._ws = null;
    this._setConnection('offline');
  }

  _setConnection(state) {
    if (this.connection === state) return;
    this.connection = state;
    this._emit('connection', state);
  }

  _open() {
    this._setConnection('connecting');
    const ws = new this.WS(`${this.server.replace(/^http/, 'ws')}/ws`);
    this._ws = ws;
    ws.onopen = () => {
      ws.send(JSON.stringify({ t: 'hello', protocol: PROTOCOL, token: this.token, client: this.client }));
    };
    ws.onmessage = (e) => {
      let msg;
      try {
        msg = JSON.parse(typeof e.data === 'string' ? e.data : String(e.data));
      } catch {
        return;
      }
      this._receive(msg);
    };
    ws.onerror = () => {};
    ws.onclose = () => {
      if (this._ws !== ws) return;
      this._ws = null;
      this._setConnection('offline');
      if (!this._want || this._fatal) return;
      const delay = Math.min(15_000, 500 * 2 ** this._retry) + Math.random() * 300;
      this._retry++;
      this._timer = setTimeout(() => this._want && !this._ws && this._open(), delay);
    };
  }

  _send(msg) {
    if (this._ws?.readyState !== 1 || this.connection !== 'online') {
      this._emit('error', { t: 'error', code: 'offline', message: 'Not connected to the server.', ref: msg.t });
      return false;
    }
    this._ws.send(JSON.stringify(msg));
    return true;
  }

  _receive(m) {
    this._emit('message', m);
    switch (m.t) {
      case 'welcome':
        this._retry = 0;
        this.user = m.user;
        this.pools = m.pools;
        this.house = m.house;
        this.donate = m.donate;
        this.challenges.clear(); // the server resends the open ones right after
        this._setConnection('online');
        this._emit('welcome', m);
        if (this._resumeSeek) this._send({ t: 'seek', ...this._resumeSeek });
        break;
      case 'lobby':
        this.lobby = m;
        this._emit('lobby', m);
        break;
      case 'seeking':
        this.seeking = { pool: m.pool, rated: m.rated };
        this._emit('seeking', this.seeking);
        break;
      case 'seekCancelled':
        if (this.seeking?.pool === m.pool) this.seeking = null;
        if (this._resumeSeek?.pool === m.pool) this._resumeSeek = null;
        this._emit('seekCancelled', { pool: m.pool });
        break;
      case 'challenge': {
        const c = m.challenge;
        this.challenges.set(c.id, c);
        this._emit('challenge', c, { incoming: this._isMe(c.to.name) });
        break;
      }
      case 'challengeGone':
        this.challenges.delete(m.id);
        this._emit('challengeGone', { id: m.id, reason: m.reason });
        break;
      case 'game': {
        const game = m.game;
        game.receivedAt = Date.now();
        const prev = this.games.get(game.id);
        this.games.set(game.id, game);
        this._emit('game', game, prev);
        if (!prev && game.status === 'playing') this._emit('gameStart', game);
        if (game.status === 'ended' && prev && prev.status !== 'ended') this._emit('gameEnd', game);
        break;
      }
      case 'chat':
        this._emit('chat', m);
        break;
      case 'me':
        this.user = m.user;
        this._emit('me', m.user);
        break;
      case 'error':
        if (FATAL.has(m.code)) {
          this._fatal = new ForkError(m.code, m.message);
          this._emit('_fatal', this._fatal);
        }
        this._emit('error', m);
        break;
      default:
        this._emit(m.t, m);
    }
  }

  // ---------------------------------------------------------------- actions
  // Each returns false (and emits an `offline` error) if not connected.

  seek(pool, { rated = true } = {}) {
    this._resumeSeek = { pool, rated };
    return this._send({ t: 'seek', pool, rated });
  }
  cancelSeek() {
    this._resumeSeek = null;
    return this._send({ t: 'cancelSeek' });
  }
  challenge(to, { initial = 300, increment = 0, rated = false, color = 'random' } = {}) {
    return this._send({ t: 'challenge', to, initial, increment, rated, color });
  }
  accept(id) { return this._send({ t: 'accept', id }); }
  decline(id) { return this._send({ t: 'decline', id }); }
  cancelChallenge(id) { return this._send({ t: 'cancelChallenge', id }); }
  /** Plays a UCI move (`e2e4`, `e7e8q`). The ply guard is filled in from the latest state. */
  move(gameId, uci) {
    const g = this.games.get(gameId);
    return this._send({ t: 'move', game: gameId, uci, ply: g ? g.moves.length : undefined });
  }
  resign(gameId) { return this._send({ t: 'resign', game: gameId }); }
  abort(gameId) { return this._send({ t: 'abort', game: gameId }); }
  offerDraw(gameId) { return this._send({ t: 'offerDraw', game: gameId }); }
  declineDraw(gameId) { return this._send({ t: 'declineDraw', game: gameId }); }
  rematch(gameId) { return this._send({ t: 'rematch', game: gameId }); }
  chat(gameId, text) { return this._send({ t: 'chat', game: gameId, text }); }

  // ---------------------------------------------------------------- helpers

  _isMe(name) {
    return !!this.user && typeof name === 'string' && name.toLowerCase() === this.user.name.toLowerCase();
  }

  /** 'white' | 'black' | null: your color in `game`. */
  myColor(game) {
    if (this._isMe(game.white.name)) return 'white';
    if (this._isMe(game.black.name)) return 'black';
    return null;
  }

  /** The game you're playing right now, if any. */
  get currentGame() {
    for (const g of this.games.values()) if (g.status === 'playing') return g;
    return null;
  }

  /** Milliseconds `color` has left in `game` right now (counts down between messages). */
  static clock(game, color, now = Date.now()) {
    if (!game.clock) return null;
    const base = game.clock[color];
    if (game.status !== 'playing' || game.clock.running !== color) return base;
    return Math.max(0, base - (now - (game.receivedAt ?? now)));
  }
  clock(game, color, now) {
    return ForkClient.clock(game, color, now);
  }

  /** Milliseconds left to make the first move, or null once the clocks are running. */
  static firstMoveLeft(game, now = Date.now()) {
    if (!game.clock || game.clock.firstMove == null || game.status !== 'playing') return null;
    return Math.max(0, game.clock.firstMove - (now - (game.receivedAt ?? now)));
  }
}

/** 312400 -> "5:12"; 9400 -> "0:09.4"; 3723000 -> "1:02:03". */
export function formatClock(ms) {
  if (ms == null) return '–';
  const tenths = ms < 10_000;
  const total = tenths ? Math.floor(ms / 100) / 10 : Math.ceil(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = tenths ? s.toFixed(1).padStart(4, '0') : String(Math.floor(s)).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}
