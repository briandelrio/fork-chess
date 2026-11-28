// End-to-end tests: a real server, real WebSockets, driven through the SDK.
// Run from the repo root with `npm test`.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from '../server/src/server.js';
import { ForkClient, ForkError, formatClock } from '../sdk/fork-client.js';

let fork;
let url;
let n = 0;
const clients = [];

before(async () => {
  fork = createServer({ port: 0, host: '127.0.0.1', firstMoveMs: 1500, minInitial: 1, botDelay: 30, registerLimit: 10_000 });
  url = await fork.listen();
});

after(async () => {
  for (const c of clients) c.disconnect();
  await fork.close();
});

function client(token = null) {
  const c = new ForkClient({ server: url, token, client: { name: 'Test Client', version: '1.0', url: 'https://example.org/test' } });
  clients.push(c);
  return c;
}

async function player() {
  const c = client();
  await c.register(`p${++n}_${process.pid % 1000}`, 'password123');
  await c.connect();
  return c;
}

function waitFor(c, type, filter = () => true, ms = 4000) {
  return Promise.race([
    c.once(type, filter),
    new Promise((_, reject) => setTimeout(() => reject(new Error(`timed out waiting for "${type}"`)), ms)),
  ]);
}

/** Starts a game by challenge. Returns { id, white, black } with white/black being clients. */
async function startGame(a, b, { initial = 300, increment = 0, rated = false } = {}) {
  const startedA = waitFor(a, 'gameStart');
  const startedB = waitFor(b, 'gameStart');
  const incoming = waitFor(b, 'challenge', (c, meta) => meta.incoming);
  a.challenge(b.user.name, { initial, increment, rated, color: 'white' });
  b.accept((await incoming).id);
  const [game] = await Promise.all([startedA, startedB]);
  return { id: game.id, white: a, black: b };
}

/** Plays UCI moves alternately, waiting until both players have seen each one. */
async function play({ id, white, black }, ucis) {
  for (const uci of ucis) {
    const g = white.games.get(id);
    const ply = g.moves.length;
    const mover = ply % 2 === 0 ? white : black;
    const seen = (c) => waitFor(c, 'game', (x) => x.id === id && (x.moves.length > ply || x.status === 'ended'));
    const both = Promise.all([seen(white), seen(black)]);
    assert.ok(mover.move(id, uci));
    await both;
  }
  return white.games.get(id);
}

const errorFrom = (c, code) => waitFor(c, 'error', (e) => e.code === code);

// --------------------------------------------------------------------------

test('accounts: register, login, refusals', async () => {
  const c = client();
  const { token, user } = await c.register('alice_acc', 'password123');
  assert.match(token, /^fk_/);
  assert.equal(user.name, 'alice_acc');
  assert.equal(user.ratings.blitz.rating, 1500);
  assert.equal(user.ratings.blitz.provisional, true);

  await assert.rejects(client().register('ALICE_acc', 'password123'), (e) => e instanceof ForkError && e.code === 'username_taken');
  await assert.rejects(client().register('house', 'password123'), (e) => e.code === 'username_taken');
  await assert.rejects(client().register('a', 'password123'), (e) => e.code === 'bad_username');
  await assert.rejects(client().register('bob_acc', 'short'), (e) => e.code === 'bad_password');
  await assert.rejects(client().login('alice_acc', 'wrong-password'), (e) => e.code === 'bad_credentials' && e.status === 401);

  const again = client();
  await again.login('alice_acc', 'password123');
  assert.notEqual(again.token, token, 'each login issues its own token');
  assert.equal((await again.me()).name, 'alice_acc');
});

test('a bad token is refused and connect() rejects', async () => {
  const c = client('fk_not_a_real_token');
  await assert.rejects(c.connect(), (e) => e.code === 'bad_token');
  c.disconnect();
});

test('pool pairing, en passant, promotion, both castles, resignation, ratings', async () => {
  const a = await player();
  const b = await player();
  const startA = waitFor(a, 'gameStart');
  const startB = waitFor(b, 'gameStart');
  a.seek('3+2');
  await waitFor(a, 'seeking');
  b.seek('3+2');
  const [ga, gb] = await Promise.all([startA, startB]);
  assert.equal(ga.id, gb.id);
  assert.equal(ga.rated, true);
  assert.equal(ga.speed, 'blitz');
  assert.equal(ga.white.client.name, 'Test Client', "opponents see each other's client");
  assert.equal(a.seeking, null, 'pairing ends the seek');

  const white = a.myColor(ga) === 'white' ? a : b;
  const black = white === a ? b : a;
  const id = ga.id;
  const line = ['e2e4', 'd7d5', 'e4e5', 'f7f5', 'e5f6', 'b8c6', 'f6g7', 'c8f5', 'g7h8q', 'd8d7', 'g1f3', 'e8c8', 'f1e2', 'e7e5', 'e1g1'];
  const g = await play({ id, white, black }, line);
  assert.deepEqual(g.san, ['e4', 'd5', 'e5', 'f5', 'exf6', 'Nc6', 'fxg7', 'Bf5', 'gxh8=Q', 'Qd7', 'Nf3', 'O-O-O', 'Be2', 'e5', 'O-O']);
  assert.equal(g.clock.running, 'black');
  assert.ok(g.clock.white > 170_000 && g.clock.white <= 180_000 + 7 * 2000, 'increment is added once clocks run');

  const meWhite = waitFor(white, 'me');
  const ended = waitFor(white, 'gameEnd', (x) => x.id === id);
  black.resign(id);
  const final = await ended;
  assert.equal(final.winner, 'white');
  assert.equal(final.reason, 'resign');
  assert.ok(final.ratingDiff.white > 0 && final.ratingDiff.black < 0);
  const me = await meWhite;
  assert.equal(me.ratings.blitz.rating, 1500 + final.ratingDiff.white);
  assert.equal(me.ratings.blitz.games, 1);

  const pgn = await white.getGamePgn(id);
  assert.match(pgn, /\[Result "1-0"\]/);
  assert.match(pgn, /\[WhiteClient "Test Client"\]/);
  assert.match(pgn, /gxh8=Q/);
  assert.match(pgn, /1-0\n$/);
});

test('illegal, out-of-turn, stale and unknown messages are refused without dropping the connection', async () => {
  const game = await startGame(await player(), await player());
  const { id, white, black } = game;

  let err = errorFrom(white, 'illegal_move');
  white.move(id, 'e2e5');
  assert.equal((await err).ref, 'move');

  err = errorFrom(white, 'illegal_move');
  white.move(id, 'castle');
  await err;

  err = errorFrom(black, 'not_your_turn');
  black.move(id, 'e7e5');
  await err;

  err = errorFrom(white, 'stale_ply');
  white._send({ t: 'move', game: id, uci: 'e2e4', ply: 7 });
  await err;

  err = errorFrom(white, 'unknown_type');
  white._send({ t: 'teleport', game: id });
  await err;

  err = errorFrom(white, 'already_playing');
  white.seek('5+0');
  await err;

  const g = await play(game, ['e2e4']);
  assert.deepEqual(g.moves, ['e2e4'], 'the connection still works');
  white.resign(id);
});

test('checkmate ends the game', async () => {
  const game = await startGame(await player(), await player());
  const ended = waitFor(game.white, 'gameEnd');
  await play(game, ['f2f3', 'e7e5', 'g2g4', 'd8h4']);
  const g = await ended;
  assert.equal(g.winner, 'black');
  assert.equal(g.reason, 'checkmate');
  assert.equal(g.check, true);
});

test('draw offers: decline, then accept', async () => {
  const game = await startGame(await player(), await player());
  const { id, white, black } = game;
  await play(game, ['e2e4', 'e7e5']);

  let seen = waitFor(black, 'game', (g) => g.drawOffer === 'white');
  white.offerDraw(id);
  await seen;
  seen = waitFor(white, 'game', (g) => g.drawOffer === null);
  black.declineDraw(id);
  await seen;

  seen = waitFor(black, 'game', (g) => g.drawOffer === 'white');
  white.offerDraw(id);
  await seen;
  const ended = waitFor(white, 'gameEnd');
  black.offerDraw(id); // offering back accepts
  const g = await ended;
  assert.equal(g.winner, null);
  assert.equal(g.reason, 'agreement');
});

test('abort before both sides move; refused after', async () => {
  let game = await startGame(await player(), await player());
  const ended = waitFor(game.black, 'gameEnd');
  game.white.abort(game.id);
  assert.equal((await ended).reason, 'aborted');

  game = await startGame(await player(), await player());
  await play(game, ['d2d4', 'd7d5']);
  const err = errorFrom(game.white, 'cannot_abort');
  game.white.abort(game.id);
  await err;
  game.white.resign(game.id);
});

test('not making a first move aborts the game', async () => {
  const game = await startGame(await player(), await player());
  const g = await waitFor(game.white, 'gameEnd', () => true, 4000);
  assert.equal(g.reason, 'aborted');
  assert.equal(g.winner, null);
});

test('running out of time loses', async () => {
  const game = await startGame(await player(), await player(), { initial: 1, increment: 0 });
  await play(game, ['e2e4', 'e7e5']); // clocks start now; white has one second
  const g = await waitFor(game.black, 'gameEnd', () => true, 4000);
  assert.equal(g.reason, 'timeout');
  assert.equal(g.winner, 'black');
  assert.equal(g.clock.white, 0);
});

test('the house bot accepts at once and replies', async () => {
  const a = await player();
  const err = errorFrom(a, 'rated_needs_humans');
  a.challenge('house', { initial: 60, increment: 0, rated: true });
  await err;

  const started = waitFor(a, 'gameStart');
  a.challenge(a.house, { initial: 60, increment: 0, color: 'white' });
  const g0 = await started;
  assert.equal(g0.black.kind, 'bot');
  assert.equal(g0.black.client.name, 'House bot');
  const replied = waitFor(a, 'game', (g) => g.moves.length === 2);
  a.move(g0.id, 'e2e4');
  const g = await replied;
  assert.equal(g.turn, 'white');
  a.resign(g0.id);
});

test('reconnecting picks the game back up', async () => {
  const a = await player();
  const b = await player();
  const game = await startGame(a, b);
  await play(game, ['e2e4']);

  const sawOffline = waitFor(b, 'game', (g) => g.white.online === false);
  a.disconnect();
  await sawOffline;

  const a2 = client(a.token);
  const sawOnline = waitFor(b, 'game', (g) => g.white.online === true);
  const resumed = waitFor(a2, 'gameStart');
  await a2.connect();
  const g = await resumed;
  await sawOnline;
  assert.equal(g.id, game.id);
  assert.deepEqual(g.moves, ['e2e4']);
  assert.equal(a2.myColor(g), 'white');
  a2.resign(g.id);
});

test('challenges can be declined and cancelled', async () => {
  const a = await player();
  const b = await player();

  let incoming = waitFor(b, 'challenge', (c, meta) => meta.incoming);
  a.challenge(b.user.name, { initial: 180, increment: 2 });
  let c = await incoming;
  assert.equal(c.speed, 'blitz');
  assert.equal(c.from.name, a.user.name);
  let gone = waitFor(a, 'challengeGone');
  b.decline(c.id);
  assert.equal((await gone).reason, 'declined');

  incoming = waitFor(b, 'challenge', (x, meta) => meta.incoming);
  a.challenge(b.user.name, { initial: 600, increment: 0 });
  c = await incoming;
  gone = waitFor(b, 'challengeGone');
  a.cancelChallenge(c.id);
  assert.equal((await gone).reason, 'cancelled');
  assert.equal(b.challenges.size, 0);

  const err = errorFrom(a, 'user_offline');
  const ghost = client();
  await ghost.register(`ghost${process.pid % 1000}`, 'password123');
  a.challenge(ghost.user.name, { initial: 300, increment: 0 });
  await err;
});

test('rematch swaps colors', async () => {
  const game = await startGame(await player(), await player());
  const { id, white, black } = game;
  await play(game, ['e2e4', 'e7e5']);
  const ended = waitFor(white, 'gameEnd');
  white.resign(id);
  await ended;

  const offered = waitFor(black, 'game', (g) => g.id === id && g.rematch === 'white');
  white.rematch(id);
  await offered;
  const startedW = waitFor(white, 'gameStart');
  const startedB = waitFor(black, 'gameStart');
  black.rematch(id);
  const [next] = await Promise.all([startedW, startedB]);
  assert.notEqual(next.id, id);
  assert.equal(next.white.name, black.user.name);
  assert.equal(next.black.name, white.user.name);
  black.abort(next.id);
});

test('chat reaches both players', async () => {
  const game = await startGame(await player(), await player());
  const heard = waitFor(game.black, 'chat');
  game.white.chat(game.id, '  good luck  ');
  const m = await heard;
  assert.equal(m.text, 'good luck');
  assert.equal(m.from, game.white.user.name);
  game.white.abort(game.id);
});

test('the archive: status, history, PGN export, leaderboard', async () => {
  const a = await player();
  const game = await startGame(a, await player(), { rated: true });
  const ended = waitFor(a, 'gameEnd');
  await play(game, ['f2f3', 'e7e5', 'g2g4', 'd8h4']);
  await ended;

  const status = await a.serverStatus();
  assert.equal(status.protocol, 1);
  assert.ok(status.games >= 1);

  const { games } = await a.getGames(a.user.name);
  assert.equal(games[0].id, game.id);
  assert.equal(games[0].clock, null);
  assert.equal(games[0].reason, 'checkmate');

  const all = await a.getAllPgn(a.user.name);
  assert.match(all, /2\. g4 Qh4# 0-1/);
  assert.ok(Array.isArray((await a.leaderboard('blitz')).players));
  await assert.rejects(a.getUser('nobody_at_all'), (e) => e.code === 'no_such_user');

  const res = await fetch(`${url}/PROTOCOL.md`);
  assert.equal(res.status, 200);
  assert.match(await res.text(), /Fork protocol, version 1/);
});

test('formatClock', () => {
  assert.equal(formatClock(312_400), '5:13');
  assert.equal(formatClock(9_400), '0:09.4');
  assert.equal(formatClock(3_723_000), '1:02:03');
  assert.equal(formatClock(0), '0:00.0');
});

test('the starter client ships the canonical SDK', { skip: !existsSync(new URL('../starter/src/net/fork-client.js', import.meta.url)) }, () => {
  const canonical = readFileSync(fileURLToPath(new URL('../sdk/fork-client.js', import.meta.url)), 'utf8');
  const copy = readFileSync(fileURLToPath(new URL('../starter/src/net/fork-client.js', import.meta.url)), 'utf8');
  assert.equal(copy, canonical, 'starter/src/net/fork-client.js must be identical to sdk/fork-client.js');
});
