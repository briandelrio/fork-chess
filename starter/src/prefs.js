// Everything the app remembers between launches: server, login token, settings.
// Stored in localStorage, which Electron keeps in the app's own profile folder.

import { BOARDS, DEFAULT_SERVER, DEFAULT_SETTINGS } from './config.js';

const KEY = 'fork.prefs.v1';

function read() {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {};
  } catch {
    return {};
  }
}

const saved = read();

export const prefs = {
  server: saved.server ?? DEFAULT_SERVER,
  token: saved.token ?? null,
  username: saved.username ?? null,
  settings: { ...DEFAULT_SETTINGS, ...saved.settings },

  save() {
    try {
      localStorage.setItem(KEY, JSON.stringify({ server: this.server, token: this.token, username: this.username, settings: this.settings }));
    } catch {
      // Private mode or storage blocked: the app still works, it just won't remember.
    }
  },
};

/** Applies settings that live in CSS (the board palette). */
export function applyLook() {
  const b = BOARDS[prefs.settings.board] ?? BOARDS.mono;
  const root = document.documentElement.style;
  root.setProperty('--sq-light', b.light);
  root.setProperty('--sq-dark', b.dark);
  root.setProperty('--last-move', b.lastMove);
  root.setProperty('--selected', b.selected);
}
