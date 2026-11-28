# Instructions for coding agents

You're in the Fork repository. Fork is a free chess network: the server is the
referee (accounts, pairing, clocks, rules, ratings), and every player runs a
client they own and can change however they like.

Most of the time, your user wants one thing: **"make me a client."** That
section comes first. The rest of this file covers changing an existing client,
building a bot, and working on the server.

## The network

| | |
| --- | --- |
| Server | `http://localhost:8787`. **No public server is deployed yet**, so run one locally (step 4 below). |
| Protocol | [`PROTOCOL.md`](PROTOCOL.md), version 1 |
| SDK | [`sdk/fork-client.js`](sdk/fork-client.js): one file, no dependencies |
| Starter client | [`starter/`](starter/): Electron + chessground, about 2,000 lines of plain JavaScript and CSS |

When a public server exists, its URL goes in the table above and in
`starter/src/config.js` (`DEFAULT_SERVER`), and you should use it.

---

## Make me a client

The goal: in about ten minutes, your user has a good-looking desktop chess app
running, signed in to the network, styled the way they asked, in a folder they
own. Work fast, don't over-ask, and don't stop until it runs.

### 1. Check the tools

```bash
node --version   # needs 22.12 or newer
git --version
```

If Node is missing or old, tell the user how to get it (https://nodejs.org, or
`brew install node` on a Mac with Homebrew) and wait.

If you were given this repository as a link and you're not inside a clone yet,
clone it first (`git clone <url> fork`) and work from there.

### 2. Ask three things, in one message

Ask all three at once, each with a sensible default. If the user already said
what they want, or said "just do it", skip the questions and use the defaults.

1. **Name.** What should the client be called? Opponents see it next to their
   name during games. Default: something short you make up from their username
   or the look they pick.
2. **Look.** One sentence on the vibe, or pick one: *minimal monochrome* (the
   default), *warm wood and paper*, *dark neon*, *retro pixel*, *soft pastel*.
3. **Folder.** Where should it live? Default: `~/<name-in-kebab-case>`.

### 3. Copy the starter and install

```bash
rsync -a --exclude node_modules --exclude dist --exclude selftest starter/ "<folder>/"
cd "<folder>"
npm install          # also downloads Electron (about 100 MB, a minute or so)
git init && git add -A && git commit -qm "Start from the Fork starter client"
```

The copy is the user's own project. It doesn't depend on this repository after
the copy.

### 4. Make sure a server is reachable

```bash
curl -s http://localhost:8787/api/status
```

If that fails, start the reference server from this repository and leave it
running in the background:

```bash
npm --prefix server install
npm run server       # from the repo root; listens on :8787
```

If port 8787 is taken, start it with `PORT=8788` and use that address everywhere below.

### 5. Personalise it

These are the files to edit, in order of impact:

| File | What to change |
| --- | --- |
| `src/config.js` | `CLIENT.name` (required: give it the name from step 2), `CLIENT.mark` (an emoji or glyph), `CLIENT.url` (if they'll publish it), the `BOARDS` palettes (add one that matches the look and make it the `DEFAULT_SETTINGS.board`) |
| `src/styles.css` | The colour tokens at the top (dark and light), fonts, radii, the clock and pool tile styles. This is where most of a look comes from. |
| `src/ui/sound.js` | Synthesised sounds; tune them or swap in sample files |
| `src/screens/*.js` | Layout and wording of each screen |

Rules while personalising:

- **Fonts and images must be local files.** The page's Content Security Policy
  blocks remote fonts and images (put them in `src/assets/` and reference them
  relatively). Only use assets whose licence allows it.
- **Custom piece sets**: override chessground's piece backgrounds in CSS, e.g.
  `.cg-wrap piece.pawn.white { background-image: url('assets/pieces/wP.svg'); }`
  for all 12 pieces.
- **Keep every `data-action` attribute** on buttons; the self-test clicks them.
- **Don't edit `src/net/fork-client.js`.** It's the shared SDK.
- **Change `package.json`'s `name` and `productName`** to match the client.

### 6. Verify with the self-test, and look at the screenshots

```bash
FORK_SERVER=http://localhost:8787 npm run selftest
FORK_SERVER=http://localhost:8787 npm run selftest -- --theme=light
```

The self-test creates a throwaway account, plays the house bot through the real
UI, resigns, and visits every screen. It must print `Self-test passed`.

Then **read the screenshots** in `selftest/` (they're PNGs: open them and look).
Check both themes. Fix anything that looks broken, cramped, low-contrast or
unlike what the user asked for, and run it again. Passing isn't the bar; looking
good is.

### 7. Launch it and hand over

```bash
npm start
```

Run it in the background so the window stays open. Then tell the user, briefly:

- the app is open: create an account, then press a time control to find a game,
  or **Play** next to the house bot to try it alone;
- where the client lives and that `npm start` in that folder opens it again;
- two or three ideas for what to change next (see [`docs/IDEAS.md`](docs/IDEAS.md)).

If a public server isn't deployed yet, also tell them that they're on a local
server: only people on their machine (or network, if they share the address) can
play them until there's a public one.

---

## Changing an existing client

The user's client is a normal web app inside Electron. Everything shown comes
from `fork.games.get(id)` and the events in the SDK; screens are plain
functions in `src/screens/`.

- Want something the protocol doesn't offer? Check `PROTOCOL.md` first. If it
  really isn't there, it has to be built locally (analysis, puzzles, stats from
  the archive API) or proposed for the server.
- Replacing the board is fine: keep `BoardView`'s interface (`show`, `onMove`,
  `playMove`, `pickPromotion`, `closePicker`, `flip`, `destroy`) and the self-test
  keeps working.
- When you add a screen, add a step for it to `src/selftest.js`.
- Writing a client in another language or framework is fine: `PROTOCOL.md` is
  complete. Mirror what `sdk/fork-client.js` does (it's ~400 lines).

## Fair play (read this before building trainers or analysis)

A human account must never get engine help during a live game, rated or casual.
Analysis, engines, hints and trainers are welcome **after** a game ends and
outside live games. If you build engine features into a client, switch them off
whenever `fork.currentGame` isn't `null`. Engine-driven accounts must register
as bots. Details: [`docs/FAIR_PLAY.md`](docs/FAIR_PLAY.md).

## Building a bot

Register with `{ "bot": true }` and play through the SDK from Node. A complete
example is [`examples/random-bot.mjs`](examples/random-bot.mjs). Bots play
challenges only, and their games are unrated.

## Working on the server

```bash
npm --prefix server install
npm test             # end-to-end protocol tests, about 10 seconds
```

- `server/src/hub.js`: sessions, pools, challenges, rematches, lobby
- `server/src/game.js`: one game's rules, clocks and result
- `server/src/http.js`: accounts and the public archive
- `server/src/bot.js`: the house bot

Any change to messages must update `PROTOCOL.md`, the SDK, and the tests
together. Never break protocol version 1 clients: add fields and message types,
don't change or remove them.
