# Fair play

Everyone on Fork runs software they wrote or had written for them. That only
works if one thing is true of every human account: **the moves are the
player's own.**

## The rules

1. **No outside help during a live game.** No engine, no tablebase, no other
   person, no "hint" button, no evaluation bar, no opening book beyond your own
   memory. This applies to rated and casual games alike.
2. **Everything is allowed once the game is over.** Analysis, engines, trainers,
   puzzles from your mistakes, opening explorers: build all of it. Just keep it
   out of games in progress.
3. **Engines play as bots.** An account driven by software must be registered
   with `"bot": true`. Bots are labelled everywhere, play challenges only, and
   their games are unrated.
4. **One account per person**, plus as many bot accounts as you like.
5. **Be decent in chat.** Clients may hide chat entirely; the server will grow
   tools to mute and report.

## For people building clients

If your client has an engine or any kind of assistance, gate it on the game
state: off whenever `fork.currentGame` isn't `null`. A simple pattern:

```js
const engineAllowed = () => fork.currentGame === null;
```

Don't show evaluation, best moves, threat hints or anything derived from an
engine while a game you're playing is in progress, and don't let a "training
mode" leak into real games.

## What the server does

The server is the referee for the rules of chess. For fair play it's starting
small, and here's what's planned, roughly in order:

- statistical detection on the server (move-quality and timing patterns
  across many games), the same approach every large site relies on, because
  no client-side check can stop someone using a second device;
- reports from players, reviewed by people;
- marking accounts, resetting ratings, and closing accounts that break the rules.

Open clients don't make cheating easier than it already is anywhere else:
anyone can run an engine on a phone next to the screen. What keeps a network
fair is server-side detection and a community that cares, and both are things
Fork can do well.
