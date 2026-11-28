# Fork protocol, version 1

Fork is a chess network. The server is the referee: it owns accounts, pairing,
the rules, the clocks, results and ratings. A client is a view and an input
device. It shows games and sends moves, and it can look and behave however its
owner likes.

**Never trust the client** is the rule the whole design rests on. The server
checks every move and runs every clock, so a buggy client can only confuse its
own screen, never a game.

If you are building a client, you don't need to implement this document by
hand: `sdk/fork-client.js` implements all of it with no dependencies, and the
starter client in `starter/` uses it. Read this to understand what the SDK does,
or to write a client in another language.

---

## Conventions

| Thing | Format |
| --- | --- |
| Transport | HTTP JSON API under `/api`, plus one WebSocket at `/ws` |
| WebSocket frames | UTF-8 JSON text, one message per frame, every message has a type field `t` |
| Moves | UCI: `e2e4`; promotion adds the piece, lowercase: `e7e8q`; castling is the king's move: `e1g1` |
| Colors | `"white"` or `"black"` |
| Time controls | seconds: `{ "initial": 300, "increment": 3 }` |
| Clocks | milliseconds remaining |
| Timestamps | milliseconds since the Unix epoch |
| Usernames | 2 to 20 characters: letters, digits, `_` and `-`. Case-insensitive for uniqueness, displayed as registered |

**Forward compatibility.** Clients must ignore message types and fields they
don't recognise. The server adds fields and message types without bumping the
protocol version; it bumps the version only for changes that would break a
client that follows this rule.

---

## Accounts (HTTP)

All request and response bodies are JSON. Errors look like this:

```json
{ "error": { "code": "username_taken", "message": "That username is taken." } }
```

### `POST /api/register`

```json
{ "username": "alice", "password": "at least 8 chars", "bot": false }
```

Returns `200 { "token": "fk_…", "user": User }`. Errors: `400 bad_username`,
`400 bad_password`, `409 username_taken`, `429 rate_limited`.

`bot: true` registers a bot account (see [Bots](#bots)).

### `POST /api/login`

```json
{ "username": "alice", "password": "…" }
```

Returns `200 { "token": "fk_…", "user": User }`, or `401 bad_credentials`.
Every login issues a new token, so each of your clients can have its own.

### `GET /api/me`

Needs `Authorization: Bearer <token>`. Returns `User`.

### The `User` object

```json
{
  "name": "alice",
  "kind": "human",
  "createdAt": 1764300000000,
  "ratings": {
    "bullet":    { "rating": 1500, "rd": 350, "games": 0, "provisional": true },
    "blitz":     { "rating": 1532, "rd": 180, "games": 4, "provisional": true },
    "rapid":     { "rating": 1500, "rd": 350, "games": 0, "provisional": true },
    "classical": { "rating": 1500, "rd": 350, "games": 0, "provisional": true }
  }
}
```

`kind` is `"human"` or `"bot"`. Ratings are rounded to integers.

---

## Live play (WebSocket)

### Connecting

1. Open a WebSocket to `/ws` on the server (`ws://` for `http://`, `wss://` for `https://`).
2. Within 10 seconds, send `hello`:

```json
{
  "t": "hello",
  "protocol": 1,
  "token": "fk_…",
  "client": { "name": "Midnight Brutalist", "version": "0.3.0", "url": "https://github.com/someone/midnight" }
}
```

`client` is how your software introduces itself. Its `name` (and `url`, if
given) is shown to your opponents. Pick something you're proud of.

3. The server answers with `welcome`, then sends a `game` message for each game
   you're in that is still being played (this is how reconnecting works), and a
   `challenge` message for each open challenge to or from you.

```json
{
  "t": "welcome",
  "protocol": 1,
  "user": User,
  "pools": [ { "id": "3+2", "initial": 180, "increment": 2, "speed": "blitz" } ],
  "house": "house",
  "donate": "https://…",
  "serverTime": 1764300000000
}
```

`house` is the username of the built-in bot (always online, always accepts).
`donate` is a link that keeps the servers running, or `null`.

You may be connected from several clients at once. Each of them receives every
message about your games and challenges.

### Messages you send

| `t` | Fields | What it does |
| --- | --- | --- |
| `hello` | `protocol`, `token`, `client` | Must be first. See above. |
| `seek` | `pool`, `rated` | Join the pairing pool `pool` (an id from `welcome.pools`). `rated` defaults to `true`. One seek at a time; a new seek replaces the old one. Humans only. |
| `cancelSeek` | | Leave the pool. |
| `challenge` | `to`, `initial`, `increment`, `rated`, `color` | Challenge an online user. `color` is `"white"`, `"black"` or `"random"`. Challenging the house bot starts a game at once. |
| `accept` | `id` | Accept a challenge sent to you. |
| `decline` | `id` | Decline a challenge sent to you. |
| `cancelChallenge` | `id` | Withdraw a challenge you sent. |
| `move` | `game`, `uci`, `ply` | Play a move. `ply` is the number of moves already played in the game (`game.moves.length` as you last saw it). It guards against double sends: a move with a stale `ply` is rejected. |
| `resign` | `game` | Resign. Before both sides have moved, this aborts instead. |
| `abort` | `game` | Abort. Only while one side or the other hasn't moved yet. No result, no rating change. |
| `offerDraw` | `game` | Offer a draw. If your opponent has already offered one, this accepts it. |
| `declineDraw` | `game` | Decline your opponent's offer. Playing a move also clears any offer. |
| `rematch` | `game` | After a game ends: offer a rematch, colors swapped. If your opponent already offered one, the new game starts. |
| `chat` | `game`, `text` | Say something to your opponent (up to 200 characters). |

### Messages you receive

| `t` | Fields | Meaning |
| --- | --- | --- |
| `welcome` | see above | You're in. |
| `lobby` | `online`, `playing`, `pools`, `players` | Who's around. Sent when you connect and every few seconds while something changes. |
| `seeking` | `pool`, `rated` | You're in a pool. |
| `seekCancelled` | `pool` | You left a pool (you cancelled, or you were paired, or you started another game). |
| `challenge` | `challenge` | A challenge to you or from you was created. See [Challenge object](#the-challenge-object). |
| `challengeGone` | `id`, `reason` | A challenge is closed. `reason`: `accepted`, `declined`, `cancelled`, `expired`, `offline`. |
| `game` | `game`, `serverTime` | The full current state of a game you're in. Sent when it starts, after every move, offer and result, and when a player connects or disconnects. Always render from the latest one. |
| `chat` | `game`, `from`, `text`, `at` | A chat line in one of your games (yours included). |
| `me` | `user` | Your `User` object changed (your ratings, after a rated game). |
| `error` | `code`, `message`, `ref` | Something you sent was refused. `ref` echoes the type of the message that caused it. The connection stays open. |

`lobby` in full:

```json
{
  "t": "lobby",
  "online": 41,
  "playing": 12,
  "pools": [ { "id": "3+2", "seeking": 2 } ],
  "players": [
    { "name": "alice", "kind": "human", "playing": false,
      "ratings": { "bullet": 1500, "blitz": 1532, "rapid": 1500, "classical": 1500 } }
  ]
}
```

`players` lists up to 200 people who are connected now, plus the house bot.

### The `game` object

```json
{
  "id": "g_8kd2nq7xw1",
  "rated": true,
  "speed": "blitz",
  "initial": 180,
  "increment": 2,
  "white": { "name": "alice", "kind": "human", "rating": 1532, "provisional": false, "online": true,
             "client": { "name": "Midnight Brutalist", "version": "0.3.0", "url": "https://…" } },
  "black": { "name": "bob", "kind": "human", "rating": 1490, "provisional": true, "online": true,
             "client": { "name": "Fork Starter", "version": "0.1.0" } },
  "moves": ["e2e4", "e7e5", "g1f3"],
  "san": ["e4", "e5", "Nf3"],
  "fen": "rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2",
  "turn": "black",
  "check": false,
  "lastMove": "g1f3",
  "status": "playing",
  "winner": null,
  "reason": null,
  "drawOffer": null,
  "clock": { "white": 178210, "black": 180000, "running": "black", "firstMove": null },
  "ratingDiff": null,
  "rematch": null,
  "createdAt": 1764300000000,
  "endedAt": null
}
```

- `status` is `"playing"` or `"ended"`.
- When it has ended, `winner` is `"white"`, `"black"` or `null` (a draw or an abort), and `reason` is one of
  `checkmate`, `resign`, `timeout`, `stalemate`, `insufficient`, `threefold`, `fifty`, `agreement`, `aborted`.
  A `timeout` with `winner: null` means the player who ran out of time faced a lone king, or a king with one minor piece, which can't deliver mate.
- `drawOffer` is the color that has an offer standing, or `null`.
- `ratingDiff` is `{ "white": +7, "black": -7 }` once a rated game ends.
- `rematch` is the color that has offered a rematch after the game, or `null`.
- `white.online` / `black.online` say whether that player has a client connected right now.

### Clocks

The server runs the clocks. The client only displays them.

- `clock.white` and `clock.black` are the milliseconds left **at the moment the
  server sent the message**. `clock.running` is the color whose time is
  ticking, or `null`.
- To display a running clock, subtract the time since you received the
  message: `remaining = clock[running] - (now - receivedAt)`. Don't try to
  correct for network delay.
- Clocks start once **both** players have made their first move. Before that,
  `clock.running` is `null` and `clock.firstMove` is the milliseconds the side
  to move has left to make its first move (30 seconds). If it runs out, the game
  is aborted.
- The increment is added to a player's clock after each of their moves, once the clocks have started.
- A disconnected player's clock keeps running.

### Time controls and speeds

A game's speed comes from its estimated duration, `initial + 40 × increment` seconds:

| Speed | Estimated duration |
| --- | --- |
| `bullet` | under 3 minutes |
| `blitz` | 3 to under 8 minutes |
| `rapid` | 8 to under 25 minutes |
| `classical` | 25 minutes or more |

Challenges accept any `initial` from 15 seconds to 3 hours and any `increment`
from 0 to 60 seconds. Pools are fixed and listed in `welcome.pools`.

### Pairing

A seek joins a pool. The server pairs two seekers in the same pool with the same
`rated` flag, preferring close ratings and widening the acceptable gap the longer
someone waits. Colors are random. Disconnecting removes your seek.

### The challenge object

```json
{
  "id": "c_k2j4h1",
  "from": { "name": "alice", "rating": 1532 },
  "to": { "name": "bob", "rating": 1490 },
  "initial": 300, "increment": 3, "rated": false, "color": "random",
  "speed": "blitz",
  "rematchOf": null,
  "createdAt": 1764300000000
}
```

Challenges expire after 2 minutes, or when the sender disconnects.

### Error codes

`bad_message`, `unknown_type`, `not_authenticated`, `bad_token`, `protocol_unsupported`,
`no_such_pool`, `no_such_user`, `user_offline`, `no_such_challenge`, `no_such_game`,
`not_your_game`, `not_your_turn`, `illegal_move`, `stale_ply`, `game_over`,
`cannot_abort`, `already_playing`, `bots_cannot_seek`, `bad_time_control`,
`rated_needs_humans`, `cannot_challenge_self`, `rate_limited`, `too_long`.

---

## Rules the server applies

- Standard chess (FIDE). Promotion must name its piece (`e7e8q`); a promotion move without one is illegal.
- Checkmate, stalemate, insufficient material, threefold repetition and the fifty-move rule end the game automatically.
- Running out of time loses, unless the opponent can't possibly mate (lone king, or king and one bishop or knight), which is a draw.
- One live game at a time: while you're playing, you can't seek, send a challenge or accept one (`already_playing`).
- Bot games are always unrated.

## Ratings

Glicko-2, one rating per speed, updated after every rated game. Everyone starts
at 1500 with a deviation of 350. A rating is provisional while its deviation is
above 110 (clients usually show it with a `?`).

---

## Bots

A bot account is registered with `bot: true` and plays with the same protocol.
Bots can't seek in pools; they play challenges, and their games are unrated.
They're shown with `kind: "bot"` everywhere. A human account must never be
driven by an engine: see `docs/FAIR_PLAY.md`.

The server runs one bot of its own, named by `welcome.house`. It's always
online, accepts any challenge instantly, and plays at a beginner's level. It's
there so you always have someone to test your client against.

---

## Reading the archive (HTTP, no auth)

Your games are yours. Everything here is public and needs no token.

| Endpoint | Returns |
| --- | --- |
| `GET /api/status` | `{ "name", "protocol", "version", "online", "playing", "games", "donate" }` |
| `GET /api/online` | the `players` list from `lobby` |
| `GET /api/users/:name` | `User` |
| `GET /api/users/:name/games?max=50&before=<endedAt>` | `{ "games": [Game…] }`, newest first, finished games only, at most 200 per page |
| `GET /api/users/:name/games.pgn` | every finished game of that user, as PGN |
| `GET /api/games/:id` | a `Game` (live or finished) |
| `GET /api/games/:id.pgn` | that game as PGN |
| `GET /api/leaderboard/:speed` | `{ "players": [ { "name", "rating", "games" } ] }`, top 50, non-provisional only |

Finished games from the archive have `clock: null`.

Every response allows cross-origin requests, so browser-based clients work too.

---

## Versioning

This is protocol version **1**. A client says which version it speaks in `hello`;
the server refuses versions it doesn't support with `protocol_unsupported`. When a
version 2 exists, the server will keep accepting version 1 for at least six months,
and `docs/MIGRATING.md` will say exactly what to change, written so a coding agent
can do it in one pass.
