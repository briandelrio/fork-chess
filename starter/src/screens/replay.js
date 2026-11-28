// Step through a finished game. This is the natural place to grow a trainer:
// hook an engine up to `show()` and you have analysis.

import { Chess } from 'chess.js';
import { prefs } from '../prefs.js';
import { BoardView } from '../ui/board.js';
import { h, icon, other, ratingText, resultText, SPEED_LABEL, tcLabel } from '../ui/dom.js';

export function replayScreen(app, { game, from = 'lobby' }) {
  const fork = app.fork;
  const me = fork.myColor(game);
  let orientation = me ?? 'white';
  let ply = game.moves.length;

  const fens = [new Chess().fen()];
  const c = new Chess();
  for (const u of game.moves) {
    c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
    fens.push(c.fen());
  }

  const board = new BoardView({ onMove: () => {}, coordinates: prefs.settings.coordinates });
  const moves = h('div', { class: 'moves tall' });
  const label = (color) => h('div', { class: 'pbar' },
    h('div', { class: 'pb-who' }, h('div', { class: 'pb-line' },
      h('span', { class: `dot ${color === 'white' ? 'w' : 'b'}` }),
      h('span', { class: 'pb-name' }, game[color].name),
      h('span', { class: 'pb-rating faint' }, ratingText(game[color].rating, game[color].provisional))),
    game[color].client ? h('div', { class: 'pb-client faint' }, `on ${game[color].client.name}`) : null));
  const top = h('div');
  const bottom = h('div');

  function show() {
    board.show({ fen: fens[ply], lastMove: game.moves[ply - 1] ?? null, check: new Chess(fens[ply]).inCheck(), orientation, interactive: null });
    top.replaceChildren(label(other(orientation)));
    bottom.replaceChildren(label(orientation));
    const cell = (i) => (i >= game.san.length ? h('span') : h('button', { class: `mv${i + 1 === ply ? ' cur' : ''}`, onclick: () => goTo(i + 1) }, game.san[i]));
    const rows = [];
    for (let i = 0; i < game.san.length; i += 2) rows.push(h('div', { class: 'mv-row' }, h('span', { class: 'mv-n' }, `${i / 2 + 1}.`), cell(i), cell(i + 1)));
    moves.replaceChildren(...rows);
    moves.querySelector('.cur')?.scrollIntoView({ block: 'nearest' });
  }
  const goTo = (p) => {
    ply = Math.max(0, Math.min(p, game.moves.length));
    show();
  };

  async function pgn(action) {
    try {
      const text = await fork.getGamePgn(game.id);
      if (action === 'copy') {
        await navigator.clipboard.writeText(text);
        app.toast('PGN copied.');
      } else {
        await app.savePgn(`${game.white.name}-vs-${game.black.name}.pgn`, text);
      }
    } catch (e) {
      app.toast(e.message);
    }
  }

  function onKey(e) {
    if (e.key === 'ArrowLeft') goTo(ply - 1);
    else if (e.key === 'ArrowRight') goTo(ply + 1);
    else if (e.key === 'ArrowUp' || e.key === 'Home') goTo(0);
    else if (e.key === 'ArrowDown' || e.key === 'End') goTo(game.moves.length);
    else if (e.key === 'f') { orientation = other(orientation); show(); }
    else return;
    e.preventDefault();
  }
  document.addEventListener('keydown', onKey);
  show();

  const when = new Date(game.createdAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  return {
    el: h('div', { class: 'screen' },
      app.topbar({
        back: () => app.go(from),
        title: `${game.white.name} vs ${game.black.name}`,
        right: [h('button', { class: 'icon-btn', title: 'Flip board (F)', onclick: () => { orientation = other(orientation); show(); } }, icon('flip'))],
      }),
      h('main', { class: 'game' },
        h('div', { class: 'g-board' }, top, board.el, bottom),
        h('aside', { class: 'g-side' },
          h('div', { class: 'g-status' }, h('b', {}, resultText(game, me))),
          h('p', { class: 'faint small replay-meta' }, `${tcLabel(game.initial, game.increment)} · ${SPEED_LABEL[game.speed]} · ${game.rated ? 'Rated' : 'Casual'} · ${when}`),
          h('div', { class: 'moves-box' }, moves,
            h('div', { class: 'browse' },
              h('button', { class: 'icon-btn', title: 'Start (↑)', onclick: () => goTo(0) }, icon('first')),
              h('button', { class: 'icon-btn', title: 'Back (←)', onclick: () => goTo(ply - 1) }, icon('prev')),
              h('button', { class: 'icon-btn', title: 'Forward (→)', onclick: () => goTo(ply + 1) }, icon('next')),
              h('button', { class: 'icon-btn', title: 'End (↓)', onclick: () => goTo(game.moves.length) }, icon('last')))),
          h('div', { class: 'g-actions' },
            h('button', { class: 'btn', onclick: () => pgn('save') }, icon('download'), 'Save PGN'),
            h('button', { class: 'btn', onclick: () => pgn('copy') }, icon('copy'), 'Copy PGN')),
        ),
      ),
    ),
    board,
    destroy() {
      document.removeEventListener('keydown', onKey);
      board.destroy();
    },
  };
}
