// The house bot. It looks one move ahead and asks two questions about each
// candidate: "what does the board look like after it?" and "what would I leave
// hanging?". That's enough to take free pieces, avoid giving them away, and find
// mate in one, and it's cheap. It plays like a beginner, with a little noise so
// it never plays the same game twice. It exists so a brand-new client always
// has someone to play.

import { Chess } from 'chess.js';

const VALUE = { p: 100, n: 310, b: 330, r: 500, q: 900, k: 0 };
const FILES = 'abcdefgh';

/** Material and placement from White's point of view, in centipawns. */
function evaluate(board, moveNumber) {
  let score = 0;
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const sq = board[r][f];
      if (!sq) continue;
      let v = VALUE[sq.type];
      const centre = 3.5 - Math.max(Math.abs(3.5 - r), Math.abs(3.5 - f)); // 0 at the edge, 3 in the middle
      if (sq.type === 'n' || sq.type === 'b') v += centre * 8;
      if (sq.type === 'p') v += (sq.color === 'w' ? 6 - r : r - 1) * 5 + (centre >= 2 ? 8 : 0);
      if (sq.type === 'k' && moveNumber < 30) v += (3 - centre) * 6;
      if (sq.type === 'q' && moveNumber < 8) v -= centre * 6; // don't bring the queen out early
      score += sq.color === 'w' ? v : -v;
    }
  }
  return score;
}

/** The most `us` stands to lose to one capture by `them`, roughly (no full exchange search). */
function worstHanging(chess, board, us, them) {
  let worst = 0;
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const sq = board[r][f];
      if (!sq || sq.color !== us || sq.type === 'k') continue;
      const square = FILES[f] + (8 - r);
      const attackers = chess.attackers(square, them);
      if (attackers.length === 0) continue;
      const cheapest = Math.min(...attackers.map((a) => VALUE[chess.get(a).type] || 1000));
      const defended = chess.attackers(square, us).length > 0;
      const loss = defended ? VALUE[sq.type] - cheapest : VALUE[sq.type];
      if (loss > worst) worst = loss;
    }
  }
  return worst;
}

/** A UCI move for the side to move in `fen`. `noise` is in centipawns. */
export function pickMove(fen, { noise = 35 } = {}) {
  const chess = new Chess(fen);
  const us = chess.turn();
  const them = us === 'w' ? 'b' : 'w';
  const sign = us === 'w' ? 1 : -1;
  let best = null;
  let bestScore = -Infinity;

  for (const m of chess.moves({ verbose: true })) {
    chess.move(m);
    let score;
    if (chess.isCheckmate()) {
      score = 1_000_000;
    } else if (chess.isStalemate() || chess.isInsufficientMaterial()) {
      score = 0;
    } else {
      const board = chess.board();
      score = sign * evaluate(board, chess.moveNumber()) - 0.9 * worstHanging(chess, board, us, them);
      if (chess.inCheck()) score += 15;
      score += Math.random() * noise;
    }
    chess.undo();
    if (score > bestScore) {
      bestScore = score;
      best = m;
    }
  }
  return best && best.from + best.to + (best.promotion ?? '');
}
