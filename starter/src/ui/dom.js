// Tiny DOM helpers. No framework: every screen is plain functions building elements.

const PROPS = new Set(['value', 'checked', 'disabled', 'selected', 'textContent']);

/** h('button', { class: 'btn', onclick }, 'Play') */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (PROPS.has(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : String(c));
  }
  return el;
}

const svg = (paths) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;

const ICONS = {
  back: svg('<path d="M15 18l-6-6 6-6"/>'),
  settings: svg('<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>'),
  history: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  flip: svg('<path d="M7 20V4M3 8l4-4 4 4M17 4v16M13 16l4 4 4-4"/>'),
  first: svg('<path d="M17 18l-6-6 6-6M7 6v12"/>'),
  prev: svg('<path d="M15 18l-6-6 6-6"/>'),
  next: svg('<path d="M9 18l6-6-6-6"/>'),
  last: svg('<path d="M7 18l6-6-6-6M17 6v12"/>'),
  download: svg('<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>'),
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  flag: svg('<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>'),
  copy: svg('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>'),
};

export const icon = (name) => h('span', { class: 'icon', html: ICONS[name] ?? '' });

/** A row of pill buttons where one is on. Returns the element. */
export function segmented(options, value, onChange) {
  const el = h('div', { class: 'segmented' });
  const render = () =>
    el.replaceChildren(
      ...options.map(([v, label]) =>
        h('button', { type: 'button', class: v === value ? 'on' : '', onclick: () => { value = v; render(); onChange(v); } }, label),
      ),
    );
  render();
  return el;
}

export const SPEED_LABEL = { bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapid', classical: 'Classical' };

/** 180, 2 -> "3+2"; 30, 0 -> "30s+0" */
export function tcLabel(initial, increment) {
  const base = initial < 60 ? `${initial}s` : String(+(initial / 60).toFixed(2));
  return `${base}+${increment}`;
}

export const ratingText = (rating, provisional) => (provisional ? `${rating}?` : String(rating));

export function timeAgo(ts) {
  const s = Math.max(0, (Date.now() - ts) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} d ago`;
  return new Date(ts).toLocaleDateString();
}

/** "You won by checkmate", "Draw by repetition"… from a finished game and your color. */
export function resultText(game, myColor) {
  const why = {
    checkmate: 'by checkmate', resign: 'by resignation', timeout: 'on time', stalemate: 'by stalemate',
    insufficient: 'by insufficient material', threefold: 'by repetition', fifty: 'by the fifty-move rule', agreement: 'by agreement',
  }[game.reason] ?? '';
  if (game.reason === 'aborted') return 'Game aborted';
  if (!game.winner) return `Draw ${why}`.trim();
  if (!myColor) return `${game.winner === 'white' ? 'White' : 'Black'} won ${why}`;
  if (game.winner === myColor) return `You won ${why}`;
  return game.reason === 'timeout' ? 'You lost on time' : game.reason === 'resign' ? 'You resigned' : `You lost ${why}`;
}

export const other = (color) => (color === 'white' ? 'black' : 'white');
