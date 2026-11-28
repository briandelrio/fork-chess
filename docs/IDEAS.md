# Ideas for your client

Your client can be anything that speaks the protocol. Some places to start,
with where each would go in the starter. Ask your agent for any of them.

## Make it yours

- **A look of your own.** Colour tokens at the top of `src/styles.css`, a board
  palette in `src/config.js`, a font in `src/assets/`. Try "make it look like a
  1970s chess clock", "Game Boy", "Swiss railway", "newspaper chess column".
- **Your own piece set.** Twelve SVGs and twelve lines of CSS
  (`.cg-wrap piece.knight.black { background-image: url(...) }`).
- **Sound packs.** `src/ui/sound.js`: wooden clacks, typewriter, 8-bit, silence.
- **Animations.** Piece slide speed is `animation.duration` in `src/ui/board.js`;
  add a capture burst, a checkmate shake, a confetti win.
- **Focus mode.** Hide everything but the board and clocks while you play.

## Get better

All of these use your finished games, which you can always fetch with
`fork.getGames(name)` or as PGN. They're allowed because they never run during a
live game (see [FAIR_PLAY.md](FAIR_PLAY.md)).

- **Game review.** Add Stockfish (the `stockfish` npm package runs it as
  WebAssembly) to the replay screen: an eval bar, best moves, your mistakes
  marked. Gate it on `fork.currentGame === null`.
- **Puzzles from your own mistakes.** Find the moves where your evaluation
  dropped, turn each into a puzzle, and bring them back with spaced repetition.
- **Opening trainer.** Collect the openings you actually play and drill the
  lines where you keep going wrong.
- **Threat check.** Show positions from your games right after your move and ask
  "what does the opponent play now?"
- **A stats page.** Results by opening, by time of day, by time control, by
  colour; how often you convert winning positions; where your clock goes.

## Play differently

- **Keyboard moves.** Type `e4` or `Nf3`; chess.js parses SAN for you.
- **Voice.** Say your moves; read the opponent's out loud.
- **Blindfold mode.** Hide the pieces, keep the move list.
- **Accessibility.** Announce moves to screen readers with an `aria-live` region.
- **A physical board.** Bridge a DGT or another USB board to the SDK.
- **A terminal client.** The SDK runs under Node; draw the board in Unicode.

## Build for others

- **Personality bots.** A bot account with a style: always attacks, only plays
  the Bongcloud, trash-talks politely. See `examples/random-bot.mjs`.
- **A client others can fork.** Set `CLIENT.url` to your repository, and every
  opponent sees a link to it.
