// The board: chessground (the same board Lichess uses) plus legal-move hints from
// chess.js and a promotion picker. The server checks every move anyway; the hints
// are only there so the board feels right.

import { Chessground } from 'chessground';
import { Chess } from 'chess.js';
import { h } from './dom.js';

const ROLE = { q: 'queen', r: 'rook', b: 'bishop', n: 'knight' };

export class BoardView {
  /** @param {{onMove: (uci: string) => void, coordinates?: boolean}} o */
  constructor({ onMove, coordinates = true }) {
    this.onMove = onMove;
    this.wrap = h('div', { class: 'cg-wrap' });
    this.el = h('div', { class: 'board-frame' }, this.wrap);
    this.chess = new Chess();
    this.fen = this.chess.fen();
    this.key = '';
    this.autoQueen = false;
    this.picker = null;
    this.cg = Chessground(this.wrap, {
      coordinates,
      animation: { enabled: true, duration: 180 },
      highlight: { lastMove: true, check: true },
      movable: { free: false, showDests: true, events: { after: (orig, dest, meta) => this.userMoved(orig, dest, meta) } },
      premovable: { enabled: true, showDests: true },
      draggable: { enabled: true, showGhost: true },
      drawable: { enabled: true },
    });
    this.resize = new ResizeObserver(() => this.cg.redrawAll());
    this.resize.observe(this.el);
  }

  /**
   * Shows a position.
   * @param {object} o
   * @param {string} o.fen
   * @param {string|null} [o.lastMove]     UCI, highlighted
   * @param {boolean} [o.check]            the side to move is in check
   * @param {'white'|'black'} o.orientation
   * @param {'white'|'black'|null} [o.interactive]  the color the user may move and premove; null for view-only
   * @param {boolean} [o.premove]
   * @param {boolean} [o.autoQueen]
   */
  show({ fen, lastMove = null, check = false, orientation, interactive = null, premove = true, autoQueen = false }) {
    this.autoQueen = autoQueen;
    const key = `${fen}|${lastMove}|${orientation}|${interactive}|${premove}`;
    if (key === this.key) return;
    this.key = key;
    this.closePicker();

    this.fen = fen;
    this.chess = new Chess(fen);
    const turn = this.chess.turn() === 'w' ? 'white' : 'black';
    const dests = new Map();
    if (interactive === turn) {
      for (const m of this.chess.moves({ verbose: true })) {
        if (!dests.has(m.from)) dests.set(m.from, []);
        dests.get(m.from).push(m.to);
      }
    }
    this.cg.set({
      fen,
      orientation,
      turnColor: turn,
      lastMove: lastMove ? [lastMove.slice(0, 2), lastMove.slice(2, 4)] : undefined,
      check: check ? turn : false,
      movable: { color: interactive ?? undefined, dests },
      premovable: { enabled: premove },
    });
    if (interactive && interactive === turn) this.cg.playPremove();
  }

  /** chessground calls this after the user drops a piece (or a premove fires). */
  async userMoved(orig, dest, meta = {}) {
    const piece = this.chess.get(orig);
    let promotion = '';
    if (piece?.type === 'p' && (dest[1] === '8' || dest[1] === '1')) {
      const color = piece.color === 'w' ? 'white' : 'black';
      promotion = this.autoQueen || meta.premove ? 'q' : await this.pickPromotion(dest, color);
      if (!promotion) {
        // Cancelled: put the pawn back.
        this.key = '';
        this.cg.set({ fen: this.fen });
        return;
      }
      this.cg.setPieces(new Map([[dest, { role: ROLE[promotion], color, promoted: true }]]));
    }
    this.onMove(orig + dest + promotion);
  }

  /** Plays a move as if the user had made it on the board. Used by the self-test. */
  playMove(uci) {
    const [orig, dest, promotion] = [uci.slice(0, 2), uci.slice(2, 4), uci[4]];
    this.cg.move(orig, dest);
    if (promotion) {
      const color = this.chess.turn() === 'w' ? 'white' : 'black';
      this.cg.setPieces(new Map([[dest, { role: ROLE[promotion], color, promoted: true }]]));
    }
    this.onMove(uci);
  }

  pickPromotion(dest, color) {
    return new Promise((resolve) => {
      const file = dest.charCodeAt(0) - 97;
      const whiteBottom = this.cg.state.orientation === 'white';
      const column = whiteBottom ? file : 7 - file;
      const atTop = (dest[1] === '8') === whiteBottom;
      const done = (p) => {
        overlay.remove();
        this.picker = null;
        resolve(p);
      };
      // The overlay is also a .cg-wrap so chessground's piece images apply inside it.
      const overlay = h('div', { class: 'promo cg-wrap', onclick: (e) => e.target === overlay && done(null) },
        h('div', { class: 'promo-col', style: { left: `${column * 12.5}%`, [atTop ? 'top' : 'bottom']: '0' } },
          ...['q', 'n', 'r', 'b'].map((p) =>
            h('button', { class: 'promo-btn', title: ROLE[p], onclick: () => done(p) }, h('piece', { class: `${ROLE[p]} ${color}` }))),
        ),
      );
      this.picker = { done };
      this.el.append(overlay);
    });
  }

  closePicker() {
    this.picker?.done(null);
  }

  flip() {
    this.cg.toggleOrientation();
  }

  destroy() {
    this.resize.disconnect();
    this.cg.destroy();
  }
}
