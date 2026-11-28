// A live game: board, clocks, players, moves, offers, result, rematch, chat.
// Everything shown here comes from the latest `game` message; the server decides
// what happened, this screen only draws it.

import { Chess } from 'chess.js';
import { ForkClient } from '../net/fork-client.js';
import { prefs } from '../prefs.js';
import { BoardView } from '../ui/board.js';
import { ClockView } from '../ui/clock.js';
import { sounds } from '../ui/sound.js';
import { h, icon, other, ratingText, resultText, SPEED_LABEL, tcLabel } from '../ui/dom.js';

export function gameScreen(app, { id }) {
  const fork = app.fork;
  const s = prefs.settings;
  let game = fork.games.get(id);
  if (!game) {
    setTimeout(() => app.go('lobby'));
    return { el: h('div') };
  }
  const me = fork.myColor(game); // null if you're only watching
  let orientation = me ?? 'white';
  let viewPly = null; // null: following the live position
  let lowWarned = false;
  let resignArmedUntil = 0;
  const fens = [new Chess().fen()]; // fens[i] is the position after i moves, for browsing
  const offs = [];

  const board = new BoardView({ onMove: (uci) => fork.move(id, uci), coordinates: s.coordinates });
  const bars = { top: playerBar(), bottom: playerBar() };
  const status = h('div', { class: 'g-status' });
  const firstMove = h('span', { class: 'faint' });
  const drawSlot = h('div', { class: 'offer-slot' });
  const moves = h('div', { class: 'moves' });
  const actions = h('div', { class: 'g-actions' });
  const browse = h('div', { class: 'browse' },
    h('button', { class: 'icon-btn', title: 'Start (↑)', onclick: () => goTo(0) }, icon('first')),
    h('button', { class: 'icon-btn', title: 'Back (←)', onclick: () => step(-1) }, icon('prev')),
    h('button', { class: 'icon-btn', title: 'Forward (→)', onclick: () => step(1) }, icon('next')),
    h('button', { class: 'icon-btn', title: 'Live position (↓)', onclick: () => goTo(Infinity) }, icon('last')),
  );

  // ------------------------------------------------------------ players and clocks

  function playerBar() {
    const parts = {
      dot: h('span', { class: 'dot' }),
      name: h('span', { class: 'pb-name' }),
      rating: h('span', { class: 'pb-rating faint' }),
      diff: h('span', { class: 'pb-diff' }),
      tags: h('span', { class: 'pb-tags' }),
      client: h('div', { class: 'pb-client faint' }),
      clock: new ClockView(),
    };
    parts.el = h('div', { class: 'pbar' },
      h('div', { class: 'pb-who' }, h('div', { class: 'pb-line' }, parts.dot, parts.name, parts.rating, parts.diff, parts.tags), parts.client),
      parts.clock.el,
    );
    return parts;
  }

  function fillBar(bar, color) {
    const p = game[color];
    const d = game.ratingDiff?.[color];
    bar.dot.className = `dot ${color === 'white' ? 'w' : 'b'}`;
    bar.name.textContent = p.name;
    bar.rating.textContent = ratingText(p.rating, p.provisional);
    bar.diff.textContent = d == null ? '' : d > 0 ? `+${d}` : String(d);
    bar.diff.className = `pb-diff ${d > 0 ? 'up' : d < 0 ? 'down' : ''}`;
    bar.tags.replaceChildren(
      p.kind === 'bot' ? h('span', { class: 'tag' }, 'BOT') : '',
      game.status === 'playing' && !p.online ? h('span', { class: 'tag warn' }, 'disconnected') : '',
    );
    const c = p.client;
    bar.client.replaceChildren(!c ? '' : c.url ? h('a', { href: c.url, target: '_blank', title: c.url }, `on ${c.name}`) : `on ${c.name}`);
  }

  function renderBars() {
    fillBar(bars.top, other(orientation));
    fillBar(bars.bottom, orientation);
  }

  function tick() {
    const now = Date.now();
    for (const [bar, color] of [[bars.top, other(orientation)], [bars.bottom, orientation]]) {
      const ms = ForkClient.clock(game, color, now);
      const running = game.status === 'playing' && game.clock?.running === color;
      bar.clock.render(ms, { running, low: running && ms < 10_000 });
      if (color === me && running && ms < 10_000 && !lowWarned) {
        lowWarned = true;
        sounds.play('lowTime');
      }
    }
    const first = ForkClient.firstMoveLeft(game, now);
    firstMove.textContent = first != null && me && game.turn === me ? ` · move within ${Math.ceil(first / 1000)}s` : '';
  }

  // ------------------------------------------------------------ board and moves

  function syncFens() {
    while (fens.length <= game.moves.length) {
      const c = new Chess(fens.at(-1));
      const u = game.moves[fens.length - 1];
      c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
      fens.push(c.fen());
    }
  }

  function renderBoard() {
    if (viewPly !== null && viewPly < game.moves.length) {
      syncFens();
      board.show({ fen: fens[viewPly], lastMove: game.moves[viewPly - 1] ?? null, orientation, interactive: null });
    } else {
      viewPly = null;
      board.show({
        fen: game.fen, lastMove: game.lastMove, check: game.check, orientation,
        interactive: game.status === 'playing' ? me : null, premove: s.premove, autoQueen: s.autoQueen,
      });
    }
    board.el.classList.toggle('browsing', viewPly !== null);
  }

  function renderMoves() {
    const current = viewPly ?? game.moves.length;
    const cell = (i) =>
      i >= game.san.length ? h('span') : h('button', { class: `mv${i + 1 === current ? ' cur' : ''}`, onclick: () => goTo(i + 1) }, game.san[i]);
    const rows = [];
    for (let i = 0; i < game.san.length; i += 2) rows.push(h('div', { class: 'mv-row' }, h('span', { class: 'mv-n' }, `${i / 2 + 1}.`), cell(i), cell(i + 1)));
    moves.replaceChildren(...(rows.length ? rows : [h('p', { class: 'mv-empty faint small' }, me && game.turn === me ? 'You have white. Your move.' : 'Waiting for the first move.')]));
    if (viewPly === null) moves.scrollTop = moves.scrollHeight;
  }

  function goTo(ply) {
    viewPly = Math.max(0, Math.min(ply, game.moves.length));
    if (viewPly === game.moves.length) viewPly = null;
    renderBoard();
    renderMoves();
  }
  const step = (d) => goTo((viewPly ?? game.moves.length) + d);

  function flip() {
    orientation = other(orientation);
    renderBars();
    renderBoard();
    tick();
  }

  // ------------------------------------------------------------ status, offers, actions

  function renderStatus() {
    if (game.status === 'ended') {
      status.dataset.turn = 'over';
      return status.replaceChildren(h('span', { class: 'muted' }, `Game over · ${Math.ceil(game.moves.length / 2)} moves`));
    }
    const mine = me && game.turn === me;
    status.dataset.turn = mine ? 'me' : 'them';
    status.replaceChildren(mine ? h('b', {}, 'Your move') : h('span', {}, `${game[game.turn].name} to move`), firstMove);
  }

  function renderDraw() {
    if (game.status !== 'playing' || !me || game.drawOffer !== other(me)) return drawSlot.replaceChildren();
    drawSlot.replaceChildren(
      h('div', { class: 'offer' },
        h('span', {}, h('b', {}, game[other(me)].name), ' offers a draw'),
        h('div', { class: 'offer-actions' },
          h('button', { class: 'btn small primary', 'data-action': 'accept-draw', onclick: () => fork.offerDraw(id) }, 'Accept'),
          h('button', { class: 'btn small', 'data-action': 'decline-draw', onclick: () => fork.declineDraw(id) }, 'Decline'))),
    );
  }

  function resign() {
    if (!s.confirmResign || Date.now() < resignArmedUntil) {
      resignArmedUntil = 0;
      fork.resign(id);
      return;
    }
    resignArmedUntil = Date.now() + 3000;
    renderActions();
    setTimeout(renderActions, 3050);
  }

  async function savePgn() {
    try {
      await app.savePgn(`${game.white.name}-vs-${game.black.name}.pgn`, await fork.getGamePgn(id));
    } catch (e) {
      app.toast(e.message);
    }
  }

  function renderActions() {
    if (!me) return actions.replaceChildren(h('button', { class: 'btn', onclick: () => app.go('lobby') }, 'Lobby'));
    if (game.status === 'playing') {
      const canAbort = game.moves.length < 2;
      const offered = game.drawOffer === me;
      const armed = Date.now() < resignArmedUntil;
      return actions.replaceChildren(
        canAbort
          ? h('button', { class: 'btn', 'data-action': 'abort', onclick: () => fork.abort(id) }, 'Abort')
          : h('button', { class: 'btn', 'data-action': 'offer-draw', disabled: offered, onclick: () => fork.offerDraw(id) }, offered ? 'Draw offered' : 'Offer draw'),
        h('button', { class: `btn${armed ? ' danger' : ''}`, 'data-action': 'resign', onclick: resign }, icon('flag'), armed ? 'Confirm' : 'Resign'),
      );
    }
    const opp = game[other(me)];
    const theyWant = game.rematch === other(me);
    const iWant = game.rematch === me;
    const pool = fork.pools.find((p) => p.initial === game.initial && p.increment === game.increment);
    const diff = game.ratingDiff?.[me];
    actions.replaceChildren(
      h('div', { class: 'result-card' },
        h('div', { class: 'rc-title' }, resultText(game, me)),
        diff != null
          ? h('div', { class: 'rc-rating' }, `Rating ${game[me].rating} → ${game[me].rating + diff} `, h('span', { class: diff > 0 ? 'up' : diff < 0 ? 'down' : '' }, diff > 0 ? `+${diff}` : String(diff)))
          : null,
        h('div', { class: 'rc-buttons' },
          h('button', { class: `btn${theyWant ? ' primary' : ''}`, 'data-action': 'rematch', disabled: iWant, onclick: () => fork.rematch(id) },
            theyWant ? `${opp.name} wants a rematch: accept` : iWant ? 'Rematch offered…' : 'Rematch'),
          opp.kind === 'human' && pool
            ? h('button', { class: 'btn', 'data-action': 'new-opponent', onclick: () => { fork.seek(pool.id, { rated: game.rated }); app.go('lobby'); } }, 'New opponent')
            : null,
          h('button', { class: 'btn', 'data-action': 'save-pgn', onclick: savePgn }, icon('download'), 'PGN'),
          h('button', { class: 'btn', 'data-action': 'lobby', onclick: () => app.go('lobby') }, 'Lobby'),
        ),
      ),
    );
  }

  // ------------------------------------------------------------ chat

  const chatLog = h('div', { class: 'chat-log' });
  const chatInput = h('input', { class: 'input small', placeholder: 'Say something…', maxlength: '200' });
  const chat = s.chat
    ? h('form', { class: 'chat', onsubmit: (e) => { e.preventDefault(); if (chatInput.value.trim()) fork.chat(id, chatInput.value); chatInput.value = ''; } }, chatLog, chatInput)
    : null;
  const onChat = (m) => {
    if (m.game !== id || !chat) return;
    chatLog.append(h('div', { class: 'chat-line' }, h('b', {}, m.from), ' ', m.text));
    chatLog.scrollTop = chatLog.scrollHeight;
  };

  // ------------------------------------------------------------ updates

  function renderAll() {
    renderBars();
    renderBoard();
    renderMoves();
    renderStatus();
    renderDraw();
    renderActions();
    tick();
  }

  function onGame(g, prev) {
    if (g.id !== id) return;
    game = g;
    if (prev && g.moves.length > prev.moves.length) {
      const san = g.san.at(-1) ?? '';
      sounds.play(g.check ? 'check' : san.includes('x') ? 'capture' : 'move');
    }
    if (prev?.status === 'playing' && g.status === 'ended') {
      sounds.play('end');
      window.native?.attention();
    }
    renderAll();
  }

  function onKey(e) {
    if (e.target.closest?.('input, textarea, select')) return;
    if (e.key === 'ArrowLeft') step(-1);
    else if (e.key === 'ArrowRight') step(1);
    else if (e.key === 'ArrowUp' || e.key === 'Home') goTo(0);
    else if (e.key === 'ArrowDown' || e.key === 'End') goTo(Infinity);
    else if (e.key === 'f') flip();
    else return;
    e.preventDefault();
  }

  offs.push(fork.on('game', onGame), fork.on('chat', onChat));
  document.addEventListener('keydown', onKey);
  const timer = setInterval(tick, 100);
  renderAll();

  const el = h('div', { class: 'screen' },
    app.topbar({
      back: () => app.go('lobby'),
      title: `${tcLabel(game.initial, game.increment)} · ${SPEED_LABEL[game.speed]} · ${game.rated ? 'Rated' : 'Casual'}`,
      right: [h('button', { class: 'icon-btn', title: 'Flip board (F)', 'data-action': 'flip', onclick: flip }, icon('flip'))],
    }),
    h('main', { class: 'game' },
      h('div', { class: 'g-board' }, bars.top.el, board.el, bars.bottom.el),
      h('aside', { class: 'g-side' }, status, drawSlot, h('div', { class: 'moves-box' }, moves, browse), actions, chat),
    ),
  );

  return {
    el,
    board,
    get game() { return game; },
    destroy() {
      clearInterval(timer);
      document.removeEventListener('keydown', onKey);
      offs.forEach((off) => off());
      board.destroy();
    },
  };
}
