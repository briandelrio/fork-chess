Read [AGENTS.md](AGENTS.md) and follow it.

- If the user wants a chess client ("make me a client", "start", "go", or a link to this repo with little else), follow **Make me a client** in AGENTS.md.
- If you change `make-client.mjs`, run it into a scratch folder outside the repository and run that client's self-test.
- If you change the server, the SDK or the protocol, run `npm test` and keep PROTOCOL.md, `sdk/fork-client.js` and `starter/src/net/fork-client.js` in sync (the last two must be identical).
- If you change `starter/` in this repository, run `npm run selftest -- --theme=dark` and `npm run selftest -- --theme=light` there, and look at the screenshots in `starter/selftest/dark/` and `starter/selftest/light/`. They use the public server; add `--server=http://localhost:8787` to test against a local one.
