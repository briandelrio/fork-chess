// `npm run selftest`: proves the client works end to end, through the real UI.
// It signs in with a throwaway account (made on the first run, then reused), plays
// the house bot by "clicking" moves on the board and pressing the real buttons,
// then visits every screen. Screenshots land in selftest/<theme>/*.png (look at
// them!) next to a report.json.
//
// If you add a screen or change a button, keep this passing. Buttons are found by
// their data-action attribute, so keep those when you restyle.

import { Chess } from 'chess.js';
import { prefs } from './prefs.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function until(what, cond, ms = 8000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = cond();
    if (v) return v;
    await sleep(50);
  }
  throw new Error(`timed out waiting for ${what}`);
}

function click(selector) {
  const el = document.querySelector(selector);
  if (!el) throw new Error(`no element matches ${selector}`);
  el.click();
  return el;
}

/** A move for the self-test: castle if possible, promote if possible, capture if possible, else anything. */
function chooseMove(fen) {
  const moves = new Chess(fen).moves({ verbose: true });
  const quiet = moves.filter((m) => m.piece !== 'k');
  const pick =
    moves.find((m) => m.flags.includes('k') || m.flags.includes('q')) ??
    moves.find((m) => m.promotion === 'q') ??
    moves.find((m) => m.captured && m.piece !== 'k') ??
    quiet[Math.floor(Math.random() * quiet.length)] ??
    moves[0];
  return pick.from + pick.to + (pick.promotion ?? '');
}

export async function runSelftest(app) {
  const report = { ok: false, server: prefs.server, startedAt: new Date().toISOString(), steps: [], screenshots: [] };
  const snap = async (name) => {
    await sleep(350); // let animations settle
    report.screenshots.push(await window.native.snap(name));
  };
  const step = async (name, fn) => {
    try {
      await fn();
      report.steps.push({ name, ok: true });
    } catch (e) {
      report.steps.push({ name, ok: false, error: e.message });
      throw e;
    }
  };

  try {
    await step('sign-in screen renders', async () => {
      app.go('signin');
      await until('the sign-in form', () => document.querySelector('form.signin'));
      await snap('1-signin');
    });

    await step(`sign in with a throwaway account on ${prefs.server}`, async () => {
      const saved = await window.native.selftestAccount(prefs.server);
      if (saved) {
        try {
          return await app.authenticate('login', saved.username, saved.password);
        } catch {
          // The server forgot it (a fresh local database, say): make a new one.
        }
      }
      const account = {
        username: `selftest-${Math.random().toString(36).slice(2, 8)}`,
        password: `pw-${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`,
      };
      await app.authenticate('register', account.username, account.password);
      await window.native.selftestAccount(prefs.server, account);
    });

    await step('connect and reach the lobby', async () => {
      await until('a welcome from the server', () => app.fork.connection === 'online', 10000);
      await until('the lobby pools', () => document.querySelector('.pool[data-pool]'));
      await until('the online list', () => document.querySelector('[data-action="challenge"]'));
      await snap('2-lobby');
    });

    await step('start a game against the house bot', async () => {
      click('[data-action="play-house"]');
      await until('the game screen', () => app.screenName === 'game' && app.screen.game);
      await snap('3-game-start');
    });

    await step('play moves through the board, and the bot answers', async () => {
      const screen = app.screen;
      for (let i = 0; i < 12; i++) {
        let g = screen.game;
        if (g.status !== 'playing') break;
        const me = app.fork.myColor(g);
        g = await until('our turn', () => (screen.game.turn === me || screen.game.status !== 'playing') && screen.game, 6000);
        if (g.status !== 'playing') break;
        const ply = g.moves.length;
        screen.board.playMove(chooseMove(g.fen));
        await until(`the server to accept move ${ply + 1}`, () => screen.game.moves.length > ply || screen.game.status !== 'playing', 4000);
        if (i === 5) await snap('4-game-middle');
      }
      if (screen.game.moves.length < 4) throw new Error('fewer than four moves were played');
    });

    await step('resign with the real button (two clicks) and see the result', async () => {
      if (app.screen.game.status === 'playing') {
        click('[data-action="resign"]');
        if (prefs.settings.confirmResign) click('[data-action="resign"]');
      }
      await until('the game to end', () => app.screen.game.status === 'ended');
      await until('the result card', () => document.querySelector('.result-card'));
      await snap('5-game-over');
    });

    await step('history lists the game', async () => {
      click('[data-action="lobby"]');
      await until('the lobby', () => app.screenName === 'lobby');
      click('[data-action="history"]');
      await until('a game row', () => document.querySelector('.game-row'), 8000);
      await snap('6-history');
    });

    await step('replay opens and steps through moves', async () => {
      click('.game-row');
      await until('the replay screen', () => app.screenName === 'replay');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
      await snap('7-replay');
    });

    await step('the promotion picker opens and closes', async () => {
      const board = app.screen.board;
      const picked = board.pickPromotion('e8', 'white');
      await until('the picker', () => document.querySelector('.promo .promo-btn piece'));
      await snap('8-promotion-picker');
      board.closePicker();
      if ((await picked) !== null) throw new Error('closing the picker should pick nothing');
    });

    await step('settings render', async () => {
      app.go('settings');
      await until('the board swatches', () => document.querySelector('.swatch'));
      await snap('9-settings');
    });

    report.ok = true;
  } catch {
    try {
      await snap('failure');
    } catch {}
  }
  report.finishedAt = new Date().toISOString();
  window.native.selftestDone(report);
}
