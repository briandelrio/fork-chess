// The app: one ForkClient, a handful of screens, and toasts for challenges.
//
//   src/config.js        name, server, board palettes, default settings
//   src/styles.css       the whole look
//   src/screens/*.js     sign-in, lobby, game, history, replay, settings
//   src/ui/*.js          board, clocks, sounds, DOM helpers
//   src/net/fork-client.js   the network (don't edit; it's the shared SDK)

import { ForkClient } from './net/fork-client.js';
import { CLIENT } from './config.js';
import { applyLook, prefs } from './prefs.js';
import { h, icon, tcLabel } from './ui/dom.js';
import { sounds } from './ui/sound.js';
import { signinScreen } from './screens/signin.js';
import { lobbyScreen } from './screens/lobby.js';
import { gameScreen } from './screens/game.js';
import { historyScreen } from './screens/history.js';
import { replayScreen } from './screens/replay.js';
import { settingsScreen } from './screens/settings.js';
import { runSelftest } from './selftest.js';

const SCREENS = {
  signin: signinScreen,
  lobby: lobbyScreen,
  game: gameScreen,
  history: historyScreen,
  replay: replayScreen,
  settings: settingsScreen,
};

class App {
  constructor(root) {
    this.root = root;
    this.fork = null;
    this.screen = null;
    this.screenName = null;
    this.view = h('div', { class: 'view' });
    this.toasts = h('div', { class: 'toasts' });
    this.status = h('div', { class: 'conn' });
    this.challengeToasts = new Map();
    root.append(this.view, this.toasts);
  }

  async start() {
    document.title = CLIENT.name;
    const flags = (await window.native?.flags()) ?? {};
    this.flags = flags;
    if (flags.platform === 'darwin') document.body.classList.add('mac');
    if (flags.server) prefs.server = flags.server;
    applyLook();
    sounds.enabled = prefs.settings.sound;
    if (flags.selftest) return runSelftest(this);
    if (prefs.token) this.connect();
    else this.go('signin');
  }

  // ------------------------------------------------------------ session

  newClient(token) {
    this.fork?.disconnect();
    const fork = new ForkClient({ server: prefs.server, token, client: { name: CLIENT.name, version: CLIENT.version, url: CLIENT.url } });
    this.fork = fork;
    fork.on('connection', () => this.renderStatus());
    fork.on('lobby', () => this.renderStatus());
    fork.on('gameStart', (game) => {
      sounds.play('start');
      window.native?.attention();
      this.go('game', { id: game.id });
    });
    fork.on('challenge', (c, { incoming }) => this.showChallenge(c, incoming));
    fork.on('challengeGone', ({ id, reason }) => this.closeChallenge(id, reason));
    fork.on('error', (e) => {
      if (e.code === 'bad_token') return this.signOut('Your session has expired. Please sign in again.');
      if (e.code === 'stale_ply') return; // a double-click: harmless
      this.toast(e.message);
    });
    return fork;
  }

  /** Sign in or create an account, then connect. Throws with a readable message on failure. */
  async authenticate(mode, username, password) {
    const fork = this.newClient(null);
    const r = mode === 'register' ? await fork.register(username, password) : await fork.login(username, password);
    prefs.token = r.token;
    prefs.username = r.user.name;
    prefs.save();
    this.connect();
  }

  connect() {
    const fork = this.newClient(prefs.token);
    this.go('lobby');
    this.renderStatus();
    fork.connect().catch((e) => {
      if (e.code === 'bad_token') this.signOut('Your session has expired. Please sign in again.');
    });
    return fork;
  }

  signOut(message) {
    prefs.token = null;
    prefs.save();
    this.fork?.disconnect();
    this.fork = null;
    for (const id of [...this.challengeToasts.keys()]) this.closeChallenge(id);
    this.go('signin', { message });
  }

  // ------------------------------------------------------------ screens

  go(name, params = {}) {
    this.screen?.destroy?.();
    this.screen = SCREENS[name](this, params);
    this.screenName = name;
    this.view.replaceChildren(this.screen.el);
    window.scrollTo(0, 0);
  }

  /** The bar across the top of every screen except sign-in. */
  topbar({ back = null, title = null, right = [] } = {}) {
    const left = back
      ? h('button', { class: 'icon-btn', title: 'Back', onclick: back }, icon('back'))
      : h('div', { class: 'brand' }, h('span', { class: 'brand-mark' }, CLIENT.mark), CLIENT.name);
    this.renderStatus();
    return h('header', { class: 'topbar' },
      h('div', { class: 'tb-left' }, left, title ? h('div', { class: 'tb-title' }, title) : null),
      h('div', { class: 'tb-center' }, this.status),
      h('div', { class: 'tb-right' }, ...right),
    );
  }

  renderStatus() {
    const fork = this.fork;
    if (!fork) return this.status.replaceChildren();
    const state = fork.connection;
    if (state === 'online') {
      const n = fork.lobby?.online ?? 1;
      const playing = fork.lobby?.playing ?? 0;
      this.status.replaceChildren(h('span', { class: 'live-dot' }), `${n} online`, h('span', { class: 'faint' }, ` · ${playing} playing`));
    } else {
      this.status.replaceChildren(h('span', { class: 'spin' }), state === 'connecting' ? 'Connecting…' : 'Offline, retrying…');
    }
    this.status.dataset.state = state;
  }

  // ------------------------------------------------------------ toasts

  toast(text, { actions = [], ms = 4000, sticky = false } = {}) {
    const el = h('div', { class: 'toast' },
      h('div', { class: 'toast-text' }, text),
      actions.length ? h('div', { class: 'toast-actions' }, ...actions) : null,
    );
    this.toasts.append(el);
    if (!sticky) setTimeout(() => el.remove(), ms);
    return el;
  }

  showChallenge(c, incoming) {
    if (c.rematchOf && this.screenName === 'game') return; // the game screen shows rematch offers itself
    this.closeChallenge(c.id);
    const tc = `${tcLabel(c.initial, c.increment)} ${c.rated ? 'rated' : 'casual'}`;
    let el;
    if (incoming) {
      sounds.play('notify');
      window.native?.attention();
      el = this.toast(h('span', {}, h('b', {}, c.from.name), ` (${c.from.rating}) challenges you · ${tc}`), {
        sticky: true,
        actions: [
          h('button', { class: 'btn primary small', 'data-action': 'accept', onclick: () => this.fork.accept(c.id) }, 'Accept'),
          h('button', { class: 'btn small', onclick: () => this.fork.decline(c.id) }, 'Decline'),
        ],
      });
    } else {
      el = this.toast(h('span', {}, `Challenging `, h('b', {}, c.to.name), ` · ${tc}`), {
        sticky: true,
        actions: [h('button', { class: 'btn small', onclick: () => this.fork.cancelChallenge(c.id) }, 'Cancel')],
      });
    }
    this.challengeToasts.set(c.id, el);
  }

  closeChallenge(id, reason) {
    const el = this.challengeToasts.get(id);
    if (!el) return;
    el.remove();
    this.challengeToasts.delete(id);
    if (reason === 'declined') this.toast('Challenge declined.');
    if (reason === 'expired') this.toast('Challenge expired.');
  }

  // ------------------------------------------------------------ files

  async savePgn(filename, text) {
    if (window.native) return window.native.savePgn(filename, text);
    const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'application/x-chess-pgn' })), download: filename });
    a.click();
    URL.revokeObjectURL(a.href);
    return true;
  }
}

const app = new App(document.getElementById('app'));
window.app = app; // handy in DevTools (View → Toggle Developer Tools)
app.start();
