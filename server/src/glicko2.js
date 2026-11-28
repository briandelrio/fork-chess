// Glicko-2 (Glickman, 2012), one game per rating period, the way Lichess applies it.
// http://www.glicko.net/glicko/glicko2.pdf

const SCALE = 173.7178;
const TAU = 0.75;
const EPSILON = 0.000001;

export const START = { rating: 1500, rd: 350, vol: 0.06, games: 0 };
export const PROVISIONAL_RD = 110;

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

/**
 * The player's new rating after one game against `opponent`.
 * `score` is 1 for a win, 0.5 for a draw, 0 for a loss.
 */
export function rate(player, opponent, score) {
  const mu = (player.rating - 1500) / SCALE;
  const phi = player.rd / SCALE;
  const sigma = player.vol;
  const muJ = (opponent.rating - 1500) / SCALE;
  const phiJ = opponent.rd / SCALE;

  const g = 1 / Math.sqrt(1 + (3 * phiJ * phiJ) / (Math.PI * Math.PI));
  const e = 1 / (1 + Math.exp(-g * (mu - muJ)));
  const v = 1 / (g * g * e * (1 - e));
  const delta = v * g * (score - e);

  // New volatility, by the Illinois algorithm (step 5 of the paper).
  const a = Math.log(sigma * sigma);
  const f = (x) => {
    const ex = Math.exp(x);
    const d = phi * phi + v + ex;
    return (ex * (delta * delta - phi * phi - v - ex)) / (2 * d * d) - (x - a) / (TAU * TAU);
  };
  let A = a;
  let B;
  if (delta * delta > phi * phi + v) {
    B = Math.log(delta * delta - phi * phi - v);
  } else {
    let k = 1;
    while (f(a - k * TAU) < 0) k++;
    B = a - k * TAU;
  }
  let fA = f(A);
  let fB = f(B);
  for (let i = 0; i < 100 && Math.abs(B - A) > EPSILON; i++) {
    const C = A + ((A - B) * fA) / (fB - fA);
    const fC = f(C);
    if (fC * fB <= 0) {
      A = B;
      fA = fB;
    } else {
      fA /= 2;
    }
    B = C;
    fB = fC;
  }
  const newSigma = Math.exp(A / 2);

  const phiStar = Math.sqrt(phi * phi + newSigma * newSigma);
  const newPhi = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
  const newMu = mu + newPhi * newPhi * g * (score - e);

  return {
    rating: clamp(newMu * SCALE + 1500, 400, 4000),
    rd: clamp(newPhi * SCALE, 45, 350),
    vol: clamp(newSigma, 0.01, 0.1),
    games: player.games + 1,
  };
}
