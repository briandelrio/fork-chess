// A complete Fork bot in about 40 lines: it accepts every challenge and plays
// random legal moves. Copy it and make it smarter.
//
//   npm --prefix server install          # for chess.js
//   node examples/random-bot.mjs <botname> <password> [server]
//
// The first run registers the account as a bot; later runs log in.

import { Chess } from '../server/node_modules/chess.js/dist/esm/chess.js';
import { ForkClient } from '../sdk/fork-client.js';

const [name, password, server = 'http://localhost:8787'] = process.argv.slice(2);
if (!name || !password) {
  console.error('usage: node examples/random-bot.mjs <botname> <password> [server]');
  process.exit(1);
}

const fork = new ForkClient({ server, client: { name: 'Random Bot', version: '1.0' } });
try {
  await fork.login(name, password);
} catch {
  await fork.register(name, password, { bot: true });
}

fork.on('challenge', (c, { incoming }) => {
  if (incoming) fork.accept(c.id);
});

fork.on('game', (game) => {
  const me = fork.myColor(game);
  if (game.status !== 'playing' || game.turn !== me) return;
  const moves = new Chess(game.fen).moves({ verbose: true });
  const m = moves[Math.floor(Math.random() * moves.length)];
  setTimeout(() => fork.move(game.id, m.from + m.to + (m.promotion ?? '')), 300);
});

fork.on('gameEnd', (game) => console.log(`${game.white.name} vs ${game.black.name}: ${game.winner ?? 'draw'} (${game.reason})`));

await fork.connect();
console.log(`${fork.user.name} is online at ${server}. Challenge it from any client.`);
