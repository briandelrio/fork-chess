// The things you'll most likely change first.

/**
 * How your client introduces itself. Opponents see `name` (and a link to `url`)
 * next to your name during games. Rename it: it's yours now.
 */
export const CLIENT = {
  name: 'Fork Starter',
  version: '0.1.0',
  url: null, // e.g. 'https://github.com/you/your-client' so people can fork it
  mark: '♞', // shown in the top-left corner and on the sign-in screen
};

/** The Fork server to connect to. FORK_SERVER=... overrides it when launching. */
export const DEFAULT_SERVER = 'https://fork-server-production.up.railway.app';

/** Board palettes. Add your own: a light square, a dark square, and the two highlight colours. */
export const BOARDS = {
  mono: { label: 'Mono', light: '#d6d6d6', dark: '#969696', lastMove: 'rgba(40, 40, 40, 0.28)', selected: 'rgba(40, 40, 40, 0.4)' },
  paper: { label: 'Paper', light: '#efe3cc', dark: '#b89a72', lastMove: 'rgba(205, 170, 40, 0.42)', selected: 'rgba(120, 90, 20, 0.45)' },
  slate: { label: 'Slate', light: '#dfe4e8', dark: '#8b9eab', lastMove: 'rgba(70, 130, 200, 0.38)', selected: 'rgba(40, 90, 160, 0.45)' },
  moss: { label: 'Moss', light: '#e6ead6', dark: '#8aa36b', lastMove: 'rgba(230, 210, 60, 0.45)', selected: 'rgba(80, 110, 30, 0.45)' },
  night: { label: 'Night', light: '#5b6470', dark: '#39414b', lastMove: 'rgba(120, 170, 255, 0.32)', selected: 'rgba(120, 170, 255, 0.45)' },
};

export const DEFAULT_SETTINGS = {
  board: 'mono',
  sound: true,
  premove: true,
  autoQueen: false,
  coordinates: true,
  confirmResign: true,
  chat: true,
  rated: true,
  challengeTc: '5+3',
};
