// Small chess helpers the server needs on top of chess.js.

export const SPEEDS = ['bullet', 'blitz', 'rapid', 'classical'];

/** Speed from a time control, by estimated duration (initial + 40 × increment seconds). */
export function speedOf(initial, increment) {
  const estimate = initial + 40 * increment;
  if (estimate < 180) return 'bullet';
  if (estimate < 480) return 'blitz';
  if (estimate < 1500) return 'rapid';
  return 'classical';
}

/** The pairing pools. Ids are what clients send in `seek`. */
export const POOLS = [
  [60, 0], [120, 1], [180, 0], [180, 2], [300, 0], [300, 3], [600, 0], [600, 5], [900, 10], [1800, 0],
].map(([initial, increment]) => ({
  id: `${initial / 60}+${increment}`,
  initial,
  increment,
  speed: speedOf(initial, increment),
}));

const UCI = /^[a-h][1-8][a-h][1-8][qrbn]?$/;

/** `e7e8q` -> `{ from: 'e7', to: 'e8', promotion: 'q' }`, or null if it isn't UCI. */
export function parseUci(uci) {
  if (typeof uci !== 'string' || !UCI.test(uci)) return null;
  return { from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] };
}

export const other = (color) => (color === 'white' ? 'black' : 'white');

/**
 * Whether `color` has nothing that could ever mate: a lone king, or a king with a
 * single bishop or knight. Used for "flagged, but the opponent can't win".
 */
export function cannotMate(chess, color) {
  const c = color === 'white' ? 'w' : 'b';
  let minors = 0;
  for (const row of chess.board()) {
    for (const sq of row) {
      if (!sq || sq.color !== c || sq.type === 'k') continue;
      if (sq.type === 'b' || sq.type === 'n') minors++;
      else return false;
    }
  }
  return minors <= 1;
}
