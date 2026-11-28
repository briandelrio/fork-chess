// Game object -> PGN.

const pad = (n) => String(n).padStart(2, '0');
const esc = (s) => String(s ?? '?').replace(/\\/g, '\\\\').replace(/"/g, '\\"');

const TERMINATION = {
  checkmate: 'Normal', resign: 'Normal', stalemate: 'Normal', insufficient: 'Normal',
  threefold: 'Normal', fifty: 'Normal', agreement: 'Normal', timeout: 'Time forfeit', aborted: 'Abandoned',
};

export function resultOf(game) {
  if (game.status !== 'ended' || game.reason === 'aborted') return '*';
  if (game.winner === 'white') return '1-0';
  if (game.winner === 'black') return '0-1';
  return '1/2-1/2';
}

export function toPgn(game, site = 'Fork') {
  const d = new Date(game.createdAt);
  const result = resultOf(game);
  const tags = [
    ['Event', `${game.rated ? 'Rated' : 'Casual'} ${game.speed} game`],
    ['Site', `${site}/api/games/${game.id}`],
    ['Date', `${d.getUTCFullYear()}.${pad(d.getUTCMonth() + 1)}.${pad(d.getUTCDate())}`],
    ['UTCTime', `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`],
    ['Round', '-'],
    ['White', game.white.name],
    ['Black', game.black.name],
    ['Result', result],
    ['WhiteElo', game.white.rating],
    ['BlackElo', game.black.rating],
  ];
  if (game.ratingDiff) {
    const sign = (n) => (n > 0 ? `+${n}` : String(n));
    tags.push(['WhiteRatingDiff', sign(game.ratingDiff.white)], ['BlackRatingDiff', sign(game.ratingDiff.black)]);
  }
  tags.push(['TimeControl', `${game.initial}+${game.increment}`]);
  if (game.reason) tags.push(['Termination', TERMINATION[game.reason] ?? 'Normal']);
  if (game.white.client?.name) tags.push(['WhiteClient', game.white.client.name]);
  if (game.black.client?.name) tags.push(['BlackClient', game.black.client.name]);
  tags.push(['Variant', 'Standard']);

  const words = [];
  game.san.forEach((san, i) => {
    if (i % 2 === 0) words.push(`${i / 2 + 1}.`);
    words.push(san);
  });
  words.push(result);

  const lines = [];
  let line = '';
  for (const w of words) {
    if (line && line.length + 1 + w.length > 80) {
      lines.push(line);
      line = w;
    } else {
      line = line ? `${line} ${w}` : w;
    }
  }
  if (line) lines.push(line);

  return `${tags.map(([k, v]) => `[${k} "${esc(v)}"]`).join('\n')}\n\n${lines.join('\n')}\n`;
}
