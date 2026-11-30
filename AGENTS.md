# Instructions for coding agents

You're in the Fork repository. Fork is a free chess network: the server is the
referee (accounts, pairing, clocks, rules, ratings), and every player runs a
client they own and can change however they like.

Most of the time, your user wants one thing: **"make me a client."** If they
gave you this repository with little else ("start", "go", just the link), that's
what they mean. That section comes first. The rest of this file covers changing an existing client,
building a bot, and working on the server.

## The network

| | |
| --- | --- |
| Server | `https://fork-server-production.up.railway.app`, the public network. The starter connects to it by default. |
| Protocol | [`PROTOCOL.md`](PROTOCOL.md), version 1 |
| SDK | [`sdk/fork-client.js`](sdk/fork-client.js): one file, no dependencies |
| Starter client | [`starter/`](starter/): Electron + chessground, about 2,000 lines of plain JavaScript and CSS |

To work against your own server instead, run one locally (see "Working on the
server" below) and add `--server=http://localhost:8787` when launching the
client, e.g. `npm start -- --server=http://localhost:8787`.

---

## Make me a client

Your user gave you this repository, maybe with a word like "start", "go", "set
it up" or "make me a client", maybe with nothing else. **They want their own
Fork chess client.** The goal: in about ten minutes, a good-looking desktop
chess app is open on their computer, connected to the network, styled the way
they asked, in a folder they own. Work fast, don't over-ask, and don't stop
until it's open.

Run the commands below one at a time, exactly as written. They work the same in
bash, zsh and PowerShell.

### 1. Check the tools

```bash
node --version
git --version
```

Node must be **v22.13 or newer**.

- **No Node, or an older one:** on a Mac with Homebrew (`brew --version`
  works), run `brew install node` yourself. On Windows, run
  `winget install OpenJS.NodeJS.LTS` (the user may have to approve a prompt).
  Otherwise ask the user to install the LTS from https://nodejs.org and tell
  you when it's done. If `node --version` still fails or shows the old version
  afterwards, the user has to quit and reopen their terminal or agent (in
  Claude Code, `claude --continue` resumes this conversation).
- **No git:** that's fine. Download the repository as an archive in step 2.

### 2. Get the repository

Skip this if you're already inside a clone.

```bash
git clone https://github.com/briandelrio/fork-chess.git
```

Without git, download and unpack it instead (in Windows PowerShell, type
`curl.exe` rather than `curl`). The folder is then `fork-chess-main`, not
`fork-chess`:

```bash
curl -L -o fork-chess.tar.gz https://codeload.github.com/briandelrio/fork-chess/tar.gz/refs/heads/main
tar -xzf fork-chess.tar.gz
```

### 3. Ask three things, in one message

Ask all three at once, each with a sensible default. If the user already said
what they want, or said "just do it", skip the questions and use the defaults.

1. **Name.** What should the client be called? Opponents see it next to their
   name during games (40 characters at most). Default: one short word that
   fits the look (*Graphite* for minimal monochrome, say). Never use their real
   name: every opponent sees it.
2. **Look.** One sentence on the vibe, or pick one: *minimal monochrome* (the
   default), *warm wood and paper*, *dark neon*, *retro pixel*, *soft pastel*.
   The starter is already monochrome, so even the default needs its own board
   palette, mark and tuned colour tokens, or it's just the starter renamed.
3. **Folder.** Where should it live? Default: a folder named after the client
   in their home folder (`~/graphite`).

### 4. Make the client

```bash
node fork-chess/make-client.mjs --name "<Name>" --dir "<folder>"
```

From inside the clone it's `node make-client.mjs …`. Add `--mark "♜"` to set
the glyph shown in the corner. Leave out `--dir` to use the default folder.

This one command copies the starter, names it, installs it (downloading
Electron, about 100 MB), checks that the network answers, and commits. It can
take a few minutes: **if your shell tool has a timeout, give this command 10
minutes (600000 ms).** If it's cut off or fails partway, run the same command
again and it carries on.

It ends by printing the next steps with the exact commands. If it says the
public server didn't answer, do what it prints: start a local server and add
`--server=http://localhost:8787` to the later commands.

Then go into the client's folder (`cd "<folder>"`). Everything below happens
there.

### 5. Personalise it

These are the files to edit, in order of impact:

| File | What to change |
| --- | --- |
| `src/config.js` | `CLIENT.mark` (an emoji or glyph), `CLIENT.url` (if they'll publish it), the `BOARDS` palettes (add one that matches the look and make it the `DEFAULT_SETTINGS.board`). `CLIENT.name` is already set; it's also the window title. |
| `src/styles.css` | The colour tokens at the top (dark and light), fonts, radii, the clock and pool tile styles. This is where most of a look comes from. |
| `main.js` | `backgroundColor`: set it to your `--bg` for dark and light, so the window doesn't flash the starter's colours at launch |
| `src/ui/sound.js` | Synthesised sounds; tune them or swap in sample files |
| `src/screens/*.js` | Layout and wording of each screen |

Rules while personalising:

- **Fonts and images must be local files.** The page's Content Security Policy
  blocks remote fonts and images (put them in `src/assets/` and reference them
  relatively). Only use assets whose licence allows it.
- **Custom piece sets**: override chessground's piece backgrounds in CSS, e.g.
  `.cg-wrap piece.pawn.white { background-image: url('assets/pieces/wP.svg'); }`
  for all 12 pieces.
- **Keep every `data-action` attribute** on buttons, and the classes the
  self-test looks for (`signin`, `pool`, `game-row`, `result-card`, `promo`,
  `promo-btn`, `swatch`).
- **Don't edit `src/net/fork-client.js`.** It's the shared SDK.

### 6. Verify with the self-test, and look at the screenshots

```bash
npm run selftest -- --theme=dark
npm run selftest -- --theme=light
```

Run them one after the other. The self-test signs in with a throwaway
`selftest-…` account (made on the first run, then reused), plays the house bot
(unrated) through the real UI, resigns, and visits every screen. Each run must
print `Self-test passed`.

Then **read the screenshots** in `selftest/dark/` and `selftest/light/` (they're
PNGs: open them and look). Fix anything that looks broken, cramped,
low-contrast or unlike what the user asked for, and run it again. Passing isn't
the bar; looking good is.

When it looks right, commit it: `git add -A`, then
`git commit -m "Make it <name>"`. Skip this if there's no git, or if git doesn't
know the user's name and email. Never change their git settings.

### 7. Open it and hand over

```bash
npm run open
```

It returns after a few seconds and the window stays open. (`npm start` opens it
too, but holds the terminal until the app closes.) Then tell the user, briefly:

- the app is open: create an account, then press a time control to find a game
  against anyone on the network, or **Play** next to the house bot to try it alone;
- where the client lives, and that `npm run open` in that folder opens it again;
- two or three ideas for what to change next (see [`docs/IDEAS.md`](docs/IDEAS.md)).

The network is new, so a pool can take a while to find an opponent. Suggest
challenging a friend by username, or playing the house bot meanwhile.

If you used a local server in step 4, tell them so: only people who can reach
their machine can play them until they switch to the public server.

### If something goes wrong

- **`npm` is blocked in PowerShell** ("running scripts is disabled on this
  system"): type `npm.cmd` instead of `npm`, e.g.
  `npm.cmd run selftest -- --theme=dark`.
- **"Electron failed to install correctly"**, or the install was cut off: run
  the step 4 command again.
- **The self-test times out signing in or connecting**: the server isn't
  reachable from here. Run the step 4 command again; it re-checks the network
  and says what to do.
- **The self-test fails after you changed the UI**: you removed something it
  clicks or waits for (see the rules in step 5). `selftest/<theme>/report.json`
  and `failure.png` next to it show where it stopped.
- **`npm run open` says the app closed right away**: run `npm start` to see the
  error.
- **Linux, Electron exits with a "SUID sandbox helper" error** (Ubuntu 24.04
  and later): the fix needs the user's password, so ask them to run
  `sudo chown root node_modules/electron/dist/chrome-sandbox` and then
  `sudo chmod 4755 node_modules/electron/dist/chrome-sandbox` in the client's
  folder.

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
