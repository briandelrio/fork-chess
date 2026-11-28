import { BOARDS, CLIENT } from '../config.js';
import { PROTOCOL } from '../net/fork-client.js';
import { applyLook, prefs } from '../prefs.js';
import { h } from '../ui/dom.js';
import { sounds } from '../ui/sound.js';

const TOGGLES = [
  ['sound', 'Sounds', 'Moves, captures, checks, low time.'],
  ['premove', 'Premoves', 'Queue a move while your opponent is thinking.'],
  ['autoQueen', 'Always promote to a queen', 'Skip the promotion picker.'],
  ['coordinates', 'Board coordinates', 'Files and ranks along the edges.'],
  ['confirmResign', 'Confirm before resigning', 'Resign needs a second click.'],
  ['chat', 'Game chat', 'Talk to your opponent during games.'],
];

export function settingsScreen(app) {
  const s = prefs.settings;

  const swatches = h('div', { class: 'swatches' });
  const renderSwatches = () =>
    swatches.replaceChildren(
      ...Object.entries(BOARDS).map(([key, b]) =>
        h('button', {
          class: `swatch${s.board === key ? ' on' : ''}`,
          'data-board': key,
          onclick: () => { s.board = key; prefs.save(); applyLook(); renderSwatches(); },
        },
          h('span', { class: 'swatch-squares', style: { background: `conic-gradient(${b.dark} 0 90deg, ${b.light} 90deg 180deg, ${b.dark} 180deg 270deg, ${b.light} 270deg)` } }),
          h('span', {}, b.label)),
      ),
    );
  renderSwatches();

  const toggles = TOGGLES.map(([key, label, sub]) =>
    h('label', { class: 'toggle-row' },
      h('div', {}, h('div', {}, label), h('div', { class: 'faint small' }, sub)),
      h('input', {
        type: 'checkbox', class: 'switch', checked: !!s[key],
        onchange: (e) => { s[key] = e.target.checked; prefs.save(); if (key === 'sound') sounds.enabled = s.sound; },
      })),
  );

  const server = h('input', { class: 'input', value: prefs.server, spellcheck: 'false' });
  const saveServer = () => {
    const next = server.value.trim().replace(/\/+$/, '');
    if (!next || next === prefs.server) return;
    prefs.server = next;
    prefs.save();
    app.signOut(`Server changed to ${next}. Sign in there.`);
  };

  return {
    el: h('div', { class: 'screen' },
      app.topbar({ back: () => app.go('lobby'), title: 'Settings' }),
      h('main', { class: 'page narrow' },
        h('h2', {}, 'Board'),
        swatches,
        h('h2', {}, 'Play'),
        h('div', { class: 'card' }, ...toggles),
        h('h2', {}, 'Server'),
        h('div', { class: 'card pad' },
          h('div', { class: 'row' }, server, h('button', { class: 'btn', onclick: saveServer }, 'Switch')),
          h('p', { class: 'faint small' }, 'Any server that speaks the Fork protocol works. Switching signs you out.')),
        h('h2', {}, 'Account'),
        h('div', { class: 'card pad row' },
          h('div', {}, 'Signed in as ', h('b', {}, app.fork?.user?.name ?? prefs.username ?? '–')),
          h('button', { class: 'btn', 'data-action': 'sign-out', onclick: () => app.signOut() }, 'Sign out')),
        h('p', { class: 'faint small about' }, `${CLIENT.name} ${CLIENT.version} · Fork protocol ${PROTOCOL}`),
      ),
    ),
  };
}
