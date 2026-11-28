# Running a public server

The server is one Node process with one SQLite file. A small VPS is plenty for
a long while: a game is a few hundred bytes of messages per minute.

## Requirements

- Node 22.12 or newer
- A persistent disk for the SQLite file
- TLS in front of it (clients connect with `wss://` to an `https://` server)
- WebSocket support in whatever proxies requests to it

## Configuration

| Variable | Meaning |
| --- | --- |
| `PORT` | Port to listen on (default 8787) |
| `HOST` | Address to bind (default `0.0.0.0`) |
| `FORK_DB` | Path to the SQLite file (default `server/data/fork.db`) |
| `FORK_PUBLIC_URL` | The public address, e.g. `https://play.example.org` (used in PGN `Site` tags) |
| `FORK_REPO_URL` | Link to the repository, shown on the landing page |
| `FORK_DONATE_URL` | A donation link; every client shows it |
| `FORK_TRUST_PROXY` | `1` behind a reverse proxy, so sign-up limits use `X-Forwarded-For` |

## Example: a VPS with Caddy

```bash
git clone <repository> fork && cd fork
npm --prefix server install --omit=dev
```

A systemd unit, `/etc/systemd/system/fork.service`:

```ini
[Unit]
Description=Fork chess server
After=network.target

[Service]
WorkingDirectory=/srv/fork
ExecStart=/usr/bin/node --disable-warning=ExperimentalWarning server/src/index.js
Environment=PORT=8787 HOST=127.0.0.1 FORK_DB=/var/lib/fork/fork.db FORK_TRUST_PROXY=1
Environment=FORK_PUBLIC_URL=https://play.example.org
Restart=always
User=fork

[Install]
WantedBy=multi-user.target
```

And Caddy, which handles TLS and WebSockets with no extra configuration:

```text
play.example.org {
  reverse_proxy 127.0.0.1:8787
}
```

## Backups

SQLite in WAL mode can be copied safely with its own backup command:

```bash
sqlite3 /var/lib/fork/fork.db ".backup '/backups/fork-$(date +%F).db'"
```

## After it's live

1. Put the URL in the table at the top of `AGENTS.md` and remove "No public
   server is deployed yet".
2. Set `DEFAULT_SERVER` in `starter/src/config.js` to it.
3. Set `FORK_REPO_URL` and `FORK_DONATE_URL` on the server.
4. Run `npm test`, and the starter's self-test against the public server:
   `FORK_SERVER=https://play.example.org npm run selftest` in `starter/`.

## Known limits of this prototype

- Live games are kept in memory; restarting the server ends them (finished games are safe in SQLite).
- One process, so no horizontal scaling. That's fine into the thousands of concurrent players.
- Fair-play detection, reporting and moderation tools don't exist yet (see `FAIR_PLAY.md`).
- There's no password reset. Accounts are username and password only.
