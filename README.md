# ♞ Fork

**A free chess network. The server is the referee. The client is yours.**

> **AI coding agents:** if your user gave you this link, whether with "start",
> "go", "make me a client" or nothing else, they want their own Fork chess
> client. Clone it (`git clone https://github.com/briandelrio/fork-chess.git`),
> then follow "Make me a client" in [`AGENTS.md`](AGENTS.md). The setup itself
> is one command: `node fork-chess/make-client.mjs --name "<Name>"`.

Chess sites bundle two things: the network (other players, ratings, fair games)
and the software (the board, the look, the trainers, the analysis). The network
is the part you can't build alone. The software is the part they charge you for,
and the part you can't change.

Fork splits them. The network is free, open, and small: accounts, pairing,
clocks, rules, results, ratings and your full game archive. The software is
whatever you want it to be. Open Claude Code, or any coding agent, and say:

```text
Make me a Fork chess client: https://github.com/briandelrio/fork-chess
```

(Pasting the link and saying "start" works too.)

A few minutes later you have a desktop app that's yours: name it, theme it,
add sounds, trainers, stats, a puzzle mode built from your own losses, anything.
Then play everyone else, whatever they built.

## How it works

```text
 your client ─┐                     ┌─ their client
 (Electron,   │   WebSocket + JSON  │  (a terminal app,
  your look,  ├──── Fork server ────┤   a web page,
  your tools) │   the referee       │   a physical board…)
              │                     │
              └── same protocol ────┘
```

- **The server** owns everything that has to be shared and trusted: who you are,
  who you play, legal moves, clocks, results and Glicko-2 ratings. It never trusts
  a client, so a buggy client can only confuse its own screen.
- **A client** shows games and sends moves. Everything else is up to its owner.
- **Opponents see each other's client name** ("playing on *Midnight Brutalist*"),
  so every game shows off someone's work.
- **Your games are yours**: every game you finish is downloadable as PGN, with no login needed.

## What's in this repository

| Path | What it is |
| --- | --- |
| [`PROTOCOL.md`](PROTOCOL.md) | The whole protocol: about one page of messages |
| [`server/`](server/) | The reference server. Node, SQLite, two dependencies |
| [`sdk/fork-client.js`](sdk/fork-client.js) | The client SDK: one file, no dependencies, runs anywhere |
| [`starter/`](starter/) | A complete desktop client that agents copy and customise |
| [`make-client.mjs`](make-client.mjs) | Copies, names and installs the starter as a new client in one command |
| [`AGENTS.md`](AGENTS.md) | Step-by-step instructions for coding agents |
| [`docs/`](docs/) | Fair play rules, ideas for clients, deploying a server |
| [`examples/`](examples/) | A minimal bot |
| [`test/`](test/) | End-to-end protocol tests |

## Try it

The public network is at **https://fork-server-production.up.railway.app**.
Needs Node 22.13 or newer. To make a client of your own without an agent:

```bash
node make-client.mjs --name "My Client"
```

It prints the folder it made and the commands to run next.

Create an account and press **Play** next to the house bot, a built-in beginner
bot that's always online, or press a time control to find a human opponent.

## Run your own server

```bash
npm run setup
```

```bash
npm run server
```

The server is at http://localhost:8787 (open it in a browser for the landing
page). Point a client at it with `npm start -- --server=http://localhost:8787`,
or type the address on the sign-in screen. Run a second copy of the client with
another account to play yourself.

## Tests

```bash
npm test
```

That runs the protocol tests: a real server and real WebSockets, driven through
the SDK. For the client, `npm run selftest -- --theme=dark` (or `light`) in
`starter/` plays a real game through the UI and saves screenshots of every
screen to `starter/selftest/dark/` (or `light/`).

## Free forever

No ads, no premium tier, no paywalled analysis. Running a chess network is
cheap: clients run on players' own computers, and the server only passes small
messages and stores PGN. Donations keep the servers on (`FORK_DONATE_URL` shows a
donate link in every client).

## Status

A working prototype, with one public server running on Railway. Everything above
is tested. To run a server of your own, see [`docs/DEPLOY.md`](docs/DEPLOY.md).

## License

MIT for the server, SDK, protocol and docs. The starter client is
GPL-3.0-or-later because it bundles [chessground](https://github.com/lichess-org/chessground)
(GPL-3.0) and its cburnett pieces (GPL-2.0+). Swap the board for a
permissively-licensed one if you need to.
