# Your Fork client

A desktop chess client for the Fork chess network. It started
as the Fork starter; now it's yours. Change anything.

```bash
npm install     # first time only
npm start
```

## Where things are

| To change… | Edit |
| --- | --- |
| The name opponents see, the icon, the default server | `src/config.js` |
| Colours, fonts, spacing, every visual detail | `src/styles.css` |
| Board palettes | `BOARDS` in `src/config.js` |
| Sounds | `src/ui/sound.js` |
| The board itself (drag, highlights, promotion picker) | `src/ui/board.js` |
| A screen | `src/screens/` (`lobby`, `game`, `history`, `replay`, `settings`, `signin`) |
| What happens on connect, challenges, toasts | `src/app.js` |
| Desktop things (window, file dialogs) | `main.js`, `preload.cjs` |

`src/net/fork-client.js` is the shared network SDK. Leave it as it is, so
protocol updates can drop in.

## Checking your changes

```bash
npm run selftest
```

It creates a throwaway account on the server in `src/config.js`, plays a short
game against the house bot through the real UI, visits every screen, and saves
screenshots to `selftest/`. Add `-- --theme=light` or `-- --theme=dark` to check
a specific appearance. Put `FORK_SERVER=http://localhost:8787` in front to test
against a local server instead.

## Rules of the road

Engines, hints and analysis are welcome after a game, never during one. If
you add them, switch them off while `fork.currentGame` isn't `null`.

## License

GPL-3.0-or-later, because the board ([chessground](https://github.com/lichess-org/chessground))
and its cburnett pieces are GPL. That only matters if you distribute the app.
