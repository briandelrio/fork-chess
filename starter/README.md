# Your Fork client

A desktop chess client for the Fork chess network. It started
as the Fork starter; now it's yours. Change anything.

```bash
npm install     # first time only
npm run open    # opens the app and gives the terminal back
```

`npm start` opens it attached to the terminal instead, so you can read its
console output.

## Where things are

| To change… | Edit |
| --- | --- |
| The name opponents see (also the window title), the icon, the default server | `src/config.js` |
| Colours, fonts, spacing, every visual detail | `src/styles.css` |
| Board palettes | `BOARDS` in `src/config.js` |
| Sounds | `src/ui/sound.js` |
| The board itself (drag, highlights, promotion picker) | `src/ui/board.js` |
| A screen | `src/screens/` (`lobby`, `game`, `history`, `replay`, `settings`, `signin`) |
| What happens on connect, challenges, toasts | `src/app.js` |
| Desktop things (window, launch background, file dialogs) | `main.js`, `preload.cjs`, `launch.mjs` |

`src/net/fork-client.js` is the shared network SDK. Leave it as it is, so
protocol updates can drop in.

## Checking your changes

```bash
npm run selftest -- --theme=dark
npm run selftest -- --theme=light
```

It signs in to the server in `src/config.js` with a throwaway account (made on
the first run and kept in `selftest/accounts.json`), plays a short game against
the house bot through the real UI, visits every screen, and saves screenshots to
`selftest/dark/` or `selftest/light/`. Without `--theme` it follows your
system's appearance. Add `--server=http://localhost:8787` to test against a
local server instead (this works with `npm start` and `npm run open` too).

## Rules of the road

Engines, hints and analysis are welcome after a game, never during one. If
you add them, switch them off while `fork.currentGame` isn't `null`.

## License

GPL-3.0-or-later, because the board ([chessground](https://github.com/lichess-org/chessground))
and its cburnett pieces are GPL. That only matters if you distribute the app.
