// Every game you've finished, from the server's public archive. Yours to keep.

import { prefs } from '../prefs.js';
import { h, icon } from '../ui/dom.js';
import { gameRow } from './lobby.js';

export function historyScreen(app) {
  const fork = app.fork;
  const name = fork.user?.name ?? prefs.username;
  const list = h('div', { class: 'history-list' }, h('p', { class: 'faint' }, 'Loading…'));
  const more = h('button', { class: 'btn', hidden: true, onclick: () => load() }, 'Load more');
  let before = null;
  let first = true;

  async function load() {
    more.disabled = true;
    try {
      const { games } = await fork.getGames(name, { max: 40, before });
      if (first) list.replaceChildren();
      first = false;
      if (!games.length && !before) list.append(h('p', { class: 'faint' }, 'No finished games yet. Go play one!'));
      list.append(...games.map((g) => gameRow(g, name, () => app.go('replay', { game: g, from: 'history' }))));
      before = games.at(-1)?.endedAt ?? before;
      more.hidden = games.length < 40;
    } catch (e) {
      list.replaceChildren(h('p', { class: 'error' }, `Couldn’t load games: ${e.message}`));
    } finally {
      more.disabled = false;
    }
  }

  async function saveAll() {
    try {
      await app.savePgn(`${name}-fork-games.pgn`, await fork.getAllPgn(name));
    } catch (e) {
      app.toast(e.message);
    }
  }

  load();
  return {
    el: h('div', { class: 'screen' },
      app.topbar({ back: () => app.go('lobby'), title: 'Your games' }),
      h('main', { class: 'page' },
        h('div', { class: 'section-head' },
          h('h2', {}, `${name}’s games`),
          h('button', { class: 'btn small', 'data-action': 'save-all', onclick: saveAll }, icon('download'), 'Save all as PGN')),
        list,
        h('div', { class: 'center more' }, more),
      ),
    ),
  };
}
