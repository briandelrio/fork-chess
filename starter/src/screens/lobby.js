// Home: quick pairing pools, the house bot, who's online, your ratings, recent games.

import { prefs } from '../prefs.js';
import { h, icon, other, ratingText, segmented, SPEED_LABEL, tcLabel, timeAgo } from '../ui/dom.js';

export function lobbyScreen(app) {
  const fork = app.fork;
  const s = prefs.settings;
  const offs = [];

  const userPill = h('div', { class: 'user-pill' });
  const header = app.topbar({
    right: [
      userPill,
      h('button', { class: 'icon-btn', title: 'Your games', 'data-action': 'history', onclick: () => app.go('history') }, icon('history')),
      h('button', { class: 'icon-btn', title: 'Settings', 'data-action': 'settings', onclick: () => app.go('settings') }, icon('settings')),
    ],
  });

  const banner = h('div', { class: 'banner-slot' });
  const pools = h('div', { class: 'pools' });
  const players = h('div', { class: 'players' });
  const ratings = h('div', { class: 'ratings' });
  const recent = h('div', { class: 'recent' });
  const tcSelect = h('select', { class: 'select', title: 'Time control for challenges' });
  const footer = h('div', { class: 'lobby-foot faint' });

  const ratedToggle = segmented([['rated', 'Rated'], ['casual', 'Casual']], s.rated ? 'rated' : 'casual', (v) => {
    s.rated = v === 'rated';
    prefs.save();
    if (fork.seeking) fork.seek(fork.seeking.pool, { rated: s.rated });
  });

  const challengeTc = () => fork.pools.find((p) => p.id === s.challengeTc) ?? fork.pools[0];
  const challenge = (name) => {
    const tc = challengeTc();
    if (!tc) return;
    fork.challenge(name, { initial: tc.initial, increment: tc.increment, rated: s.rated && name !== fork.house, color: 'random' });
  };

  function renderUser() {
    const u = fork.user;
    userPill.replaceChildren(u ? h('span', {}, h('b', {}, u.name), h('span', { class: 'faint' }, ` ${ratingText(u.ratings.blitz.rating, u.ratings.blitz.provisional)}`)) : '');
  }

  function renderBanner() {
    const g = fork.currentGame;
    if (!g) return banner.replaceChildren();
    const opp = g[other(fork.myColor(g) ?? 'white')];
    banner.replaceChildren(
      h('div', { class: 'banner' },
        h('span', {}, 'You have a game in progress against ', h('b', {}, opp.name), '.'),
        h('button', { class: 'btn primary small', onclick: () => app.go('game', { id: g.id }) }, 'Return to game')),
    );
  }

  function renderPools() {
    if (!fork.pools.length) {
      pools.replaceChildren(...Array.from({ length: 10 }, () => h('div', { class: 'pool skeleton' })));
      return;
    }
    const counts = Object.fromEntries((fork.lobby?.pools ?? []).map((p) => [p.id, p.seeking]));
    pools.replaceChildren(
      ...fork.pools.map((p) => {
        const mine = fork.seeking?.pool === p.id;
        const waiting = (counts[p.id] ?? 0) - (mine ? 1 : 0);
        return h('button', {
          class: `pool${mine ? ' on' : ''}`,
          'data-pool': p.id,
          title: mine ? 'Click to stop searching' : `Find a ${tcLabel(p.initial, p.increment)} game`,
          onclick: () => (mine ? fork.cancelSeek() : fork.seek(p.id, { rated: s.rated })),
        },
          h('b', {}, p.id),
          h('small', {}, mine ? 'Searching…' : SPEED_LABEL[p.speed]),
          mine ? h('span', { class: 'spin pool-spin' }) : waiting > 0 ? h('span', { class: 'pool-count' }, `${waiting} waiting`) : null,
        );
      }),
    );
  }

  function renderTcSelect() {
    if (!fork.pools.length || tcSelect.options.length) return;
    for (const p of fork.pools) tcSelect.append(h('option', { value: p.id, selected: p.id === s.challengeTc }, `${p.id} · ${SPEED_LABEL[p.speed]}`));
  }
  tcSelect.addEventListener('change', () => {
    s.challengeTc = tcSelect.value;
    prefs.save();
    renderPlayers();
  });

  function renderPlayers() {
    const speed = challengeTc()?.speed ?? 'blitz';
    const list = (fork.lobby?.players ?? []).filter((p) => !fork.user || p.name.toLowerCase() !== fork.user.name.toLowerCase());
    if (!list.length) {
      players.replaceChildren(h('p', { class: 'faint small' }, fork.connection === 'online' ? 'Nobody else is online yet.' : 'Connecting…'));
      return;
    }
    players.replaceChildren(
      ...list.map((p) =>
        h('div', { class: 'player' },
          h('span', { class: `dot ${p.playing ? 'busy' : 'on'}` }),
          h('span', { class: 'pname' }, p.name),
          p.kind === 'bot' ? h('span', { class: 'tag' }, 'BOT') : null,
          h('span', { class: 'faint prating' }, p.ratings?.[speed] ?? ''),
          p.playing
            ? h('span', { class: 'faint small' }, 'playing')
            : h('button', { class: 'pill', 'data-action': 'challenge', 'data-user': p.name, onclick: () => challenge(p.name) }, p.kind === 'bot' ? 'Play' : 'Challenge'),
        ),
      ),
    );
  }

  function renderRatings() {
    const u = fork.user;
    if (!u) return ratings.replaceChildren();
    ratings.replaceChildren(
      ...Object.entries(u.ratings).map(([speed, r]) =>
        h('div', { class: 'stat' },
          h('div', { class: 'stat-label' }, SPEED_LABEL[speed]),
          h('div', { class: 'stat-value' }, ratingText(r.rating, r.provisional)),
          h('div', { class: 'stat-sub faint' }, `${r.games} game${r.games === 1 ? '' : 's'}`)),
      ),
    );
  }

  async function loadRecent() {
    const name = fork.user?.name ?? prefs.username;
    if (!name) return;
    try {
      const { games } = await fork.getGames(name, { max: 6 });
      if (!games.length) return recent.replaceChildren(h('p', { class: 'faint small' }, 'Your finished games will show up here.'));
      recent.replaceChildren(...games.map((g) => gameRow(g, name, () => app.go('replay', { game: g }))));
    } catch {
      recent.replaceChildren(h('p', { class: 'faint small' }, 'Couldn’t load your games.'));
    }
  }

  function renderFooter() {
    footer.replaceChildren(
      fork.donate
        ? h('span', {}, 'Fork is free, with no ads and no premium tier. ', h('a', { href: fork.donate, target: '_blank' }, 'Donate to keep the servers on'), '.')
        : h('span', {}, 'Fork is free, with no ads and no premium tier.'),
    );
  }

  const renderAll = () => {
    renderUser();
    renderBanner();
    renderPools();
    renderTcSelect();
    renderPlayers();
    renderRatings();
    renderFooter();
  };

  offs.push(
    fork.on('welcome', () => { renderAll(); loadRecent(); }),
    fork.on('lobby', () => { renderPools(); renderPlayers(); }),
    fork.on('seeking', renderPools),
    fork.on('seekCancelled', renderPools),
    fork.on('connection', renderPlayers),
    fork.on('me', () => { renderUser(); renderRatings(); }),
    fork.on('game', renderBanner),
  );
  renderAll();
  loadRecent();

  const el = h('div', { class: 'screen' },
    header,
    h('main', { class: 'lobby' },
      h('section', { class: 'lobby-main' },
        banner,
        h('div', { class: 'section-head' }, h('h2', {}, 'Quick pairing'), ratedToggle),
        pools,
        h('div', { class: 'house-row' },
          h('div', {},
            h('div', { class: 'house-title' }, 'Practice against the house bot'),
            h('div', { class: 'faint small' }, 'Always online. Plays like a beginner. Good for trying out your client.')),
          h('button', { class: 'btn', 'data-action': 'play-house', onclick: () => challenge(fork.house) }, 'Play')),
        h('div', { class: 'section-head' }, h('h2', {}, 'Recent games'), h('button', { class: 'link', onclick: () => app.go('history') }, 'All games')),
        recent,
        footer,
      ),
      h('aside', { class: 'lobby-side' },
        h('div', { class: 'section-head' }, h('h2', {}, 'Online now'), tcSelect),
        players,
        h('div', { class: 'section-head' }, h('h2', {}, 'Your ratings')),
        ratings,
      ),
    ),
  );

  return { el, destroy: () => offs.forEach((off) => off()) };
}

/** One finished game as a clickable row. Shared with the history screen. */
export function gameRow(g, me, onclick) {
  const myColor = g.white.name.toLowerCase() === me.toLowerCase() ? 'white' : 'black';
  const opp = g[other(myColor)];
  const result = !g.winner ? 'draw' : g.winner === myColor ? 'win' : 'loss';
  const diff = g.ratingDiff?.[myColor];
  return h('button', { class: 'game-row', onclick },
    h('span', { class: `result ${result}` }, result === 'win' ? 'W' : result === 'loss' ? 'L' : '½'),
    h('span', { class: 'gr-opp' }, h('span', { class: `dot ${myColor === 'white' ? 'b' : 'w'}` }), opp.name, h('span', { class: 'faint' }, ` ${opp.rating}`)),
    h('span', { class: 'gr-tc faint' }, `${tcLabel(g.initial, g.increment)} · ${g.rated ? 'Rated' : 'Casual'}`),
    h('span', { class: `gr-diff ${diff > 0 ? 'up' : diff < 0 ? 'down' : 'faint'}` }, diff == null ? '' : diff > 0 ? `+${diff}` : String(diff)),
    h('span', { class: 'gr-when faint' }, timeAgo(g.endedAt)),
  );
}
