// One live game: the board, the clocks, offers, and the result.
// The server is the only authority on all of it (PROTOCOL.md, "Clocks" and "Rules").

import { Chess } from 'chess.js';
import { cannotMate, other, parseUci, speedOf } from './rules.js';

/** A request the server refuses. `code` is one of the error codes in PROTOCOL.md. */
export class Refusal extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export class Game {
  /**
   * @param {object} o
   * @param {string} o.id
   * @param {object} o.white  { id, name, kind, rating, provisional, online, client }
   * @param {object} o.black
   * @param {number} o.initial    seconds
   * @param {number} o.increment  seconds
   * @param {boolean} o.rated
   * @param {number} [o.firstMoveMs]  time each side has to make its first move
   * @param {(g: Game) => void} o.onChange
   * @param {(g: Game) => void} o.onEnd
   */
  constructor(o) {
    this.id = o.id;
    this.white = o.white;
    this.black = o.black;
    this.initial = o.initial;
    this.increment = o.increment;
    this.rated = o.rated;
    this.speed = speedOf(o.initial, o.increment);
    this.firstMoveMs = o.firstMoveMs ?? 30_000;
    this.onChange = o.onChange;
    this.onEnd = o.onEnd;

    this.chess = new Chess();
    this.moves = [];
    this.san = [];
    this.clock = { white: o.initial * 1000, black: o.initial * 1000 };
    this.running = false; // clocks start once both sides have moved
    this.turnStartedAt = Date.now();
    this.status = 'playing';
    this.winner = null;
    this.reason = null;
    this.drawOffer = null;
    this.rematch = null;
    this.ratingDiff = null;
    this.createdAt = Date.now();
    this.endedAt = null;
    this.timer = null;
    this.schedule();
  }

  get turn() {
    return this.chess.turn() === 'w' ? 'white' : 'black';
  }

  colorOf(userId) {
    if (this.white.id === userId) return 'white';
    if (this.black.id === userId) return 'black';
    return null;
  }

  /** Milliseconds `color` has left right now. */
  remaining(color, now = Date.now()) {
    if (this.status === 'playing' && this.running && this.turn === color) {
      return Math.max(0, this.clock[color] - (now - this.turnStartedAt));
    }
    return this.clock[color];
  }

  move(color, uci, ply) {
    this.assertPlaying();
    if (color !== this.turn) throw new Refusal('not_your_turn', "It isn't your turn.");
    if (ply !== undefined && ply !== null && ply !== this.moves.length) {
      throw new Refusal('stale_ply', `That move was sent for ply ${ply}, but the game is at ply ${this.moves.length}.`);
    }
    const parsed = parseUci(uci);
    if (!parsed) throw new Refusal('illegal_move', `"${uci}" isn't a UCI move like e2e4 or e7e8q.`);

    const now = Date.now();
    let left = this.clock[color];
    if (this.running) {
      left = this.clock[color] - (now - this.turnStartedAt);
      if (left <= 0) {
        this.flag(color);
        return;
      }
    }

    let m;
    try {
      m = this.chess.move(parsed);
    } catch {
      throw new Refusal('illegal_move', `${uci} is illegal in this position.`);
    }

    this.moves.push(m.from + m.to + (m.promotion ?? ''));
    this.san.push(m.san);
    if (this.running) this.clock[color] = left + this.increment * 1000;
    if (!this.running && this.moves.length >= 2) this.running = true;
    this.turnStartedAt = now;
    this.drawOffer = null;

    if (this.chess.isCheckmate()) return this.finish(color, 'checkmate');
    if (this.chess.isStalemate()) return this.finish(null, 'stalemate');
    if (this.chess.isInsufficientMaterial()) return this.finish(null, 'insufficient');
    if (this.chess.isThreefoldRepetition()) return this.finish(null, 'threefold');
    if (this.chess.isDrawByFiftyMoves()) return this.finish(null, 'fifty');
    this.schedule();
    this.onChange?.(this);
  }

  resign(color) {
    this.assertPlaying();
    if (this.moves.length < 2) return this.finish(null, 'aborted');
    this.finish(other(color), 'resign');
  }

  abort() {
    this.assertPlaying();
    if (this.moves.length >= 2) throw new Refusal('cannot_abort', 'Both sides have moved; resign instead.');
    this.finish(null, 'aborted');
  }

  offerDraw(color) {
    this.assertPlaying();
    if (this.drawOffer === other(color)) return this.finish(null, 'agreement');
    if (this.drawOffer === color) return;
    this.drawOffer = color;
    this.onChange?.(this);
  }

  declineDraw(color) {
    this.assertPlaying();
    if (this.drawOffer !== other(color)) return;
    this.drawOffer = null;
    this.onChange?.(this);
  }

  assertPlaying() {
    if (this.status !== 'playing') throw new Refusal('game_over', 'This game is over.');
  }

  /** `color` ran out of time. A draw if the other side couldn't ever mate. */
  flag(color) {
    this.clock[color] = 0;
    const opp = other(color);
    this.finish(cannotMate(this.chess, opp) ? null : opp, 'timeout');
  }

  finish(winner, reason) {
    if (this.status !== 'playing') return;
    if (this.running) this.clock[this.turn] = this.remaining(this.turn);
    clearTimeout(this.timer);
    this.status = 'ended';
    this.winner = winner;
    this.reason = reason;
    this.drawOffer = null;
    this.endedAt = Date.now();
    this.onEnd?.(this);
  }

  /** One timer per game: the flag of the side to move, or its first-move deadline. */
  schedule() {
    clearTimeout(this.timer);
    if (this.status !== 'playing') return;
    const now = Date.now();
    const wait = this.running ? this.remaining(this.turn, now) : this.firstMoveMs - (now - this.turnStartedAt);
    this.timer = setTimeout(() => this.onTimer(), Math.max(0, wait) + 5);
    this.timer.unref?.();
  }

  onTimer() {
    if (this.status !== 'playing') return;
    const now = Date.now();
    if (this.running) {
      if (this.remaining(this.turn, now) > 0) return this.schedule();
      this.flag(this.turn);
    } else {
      if (now - this.turnStartedAt < this.firstMoveMs) return this.schedule();
      this.finish(null, 'aborted');
    }
  }

  side(color) {
    const p = this[color];
    return { name: p.name, kind: p.kind, rating: p.rating, provisional: p.provisional, online: p.online, client: p.client };
  }

  /** The `game` object from PROTOCOL.md. */
  toJSON(now = Date.now()) {
    const playing = this.status === 'playing';
    return {
      id: this.id,
      rated: this.rated,
      speed: this.speed,
      initial: this.initial,
      increment: this.increment,
      white: this.side('white'),
      black: this.side('black'),
      moves: [...this.moves],
      san: [...this.san],
      fen: this.chess.fen(),
      turn: this.turn,
      check: this.chess.inCheck(),
      lastMove: this.moves.at(-1) ?? null,
      status: this.status,
      winner: this.winner,
      reason: this.reason,
      drawOffer: this.drawOffer,
      clock: {
        white: Math.round(this.remaining('white', now)),
        black: Math.round(this.remaining('black', now)),
        running: playing && this.running ? this.turn : null,
        firstMove: playing && !this.running ? Math.max(0, this.firstMoveMs - (now - this.turnStartedAt)) : null,
      },
      ratingDiff: this.ratingDiff,
      rematch: this.rematch,
      createdAt: this.createdAt,
      endedAt: this.endedAt,
    };
  }

  /** What goes in the archive: the same object, without live-only details. */
  archived() {
    const g = this.toJSON();
    g.clock = null;
    g.rematch = null;
    g.white.online = false;
    g.black.online = false;
    return g;
  }
}
