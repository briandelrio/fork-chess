# Running a public server

The server is one Node process with one SQLite file. A small VPS is plenty for
a long while: a game is a few hundred bytes of messages per minute.

## Requirements

- Node 22.13 or newer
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
| `FORK_TRUST_PROXY` | `1` behind a reverse proxy, so sign-up limits use the client address it reports (`X-Real-IP`, else `X-Forwarded-For`). Only set it when every request comes through a proxy that overwrites those headers. |

## Example: Railway

The public server (`https://fork-server-production.up.railway.app`) runs this
way. Railway finds the `Dockerfile` at the repository root and builds it as is.
From the repository root, signed in with `railway login`:

```bash
railway init --name fork-chess
railway add --service fork-server --variables "PORT=8787" --variables "FORK_DB=/data/fork.db" --variables "FORK_TRUST_PROXY=1"
railway service fork-server
railway volume add --mount-path /data
railway up --ci
railway domain --port 8787
```

`railway domain` prints the public `https://….up.railway.app` address. Set
`FORK_PUBLIC_URL` to it with `railway variables --set FORK_PUBLIC_URL=…`, which
redeploys. Railway's proxy handles TLS and WebSockets. Keep it to one replica:
live games live in one process's memory, so every deploy ends the games in
progress. Deploy again with `railway up --ci`.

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

If it replaces the main public server:

1. Put the URL in the table at the top of `AGENTS.md`, in step 4 there, and in
   `llms.txt` and `README.md`.
2. Set `DEFAULT_SERVER` in `starter/src/config.js` to it.
3. Set `FORK_DONATE_URL` on the server (and `FORK_REPO_URL` if you forked the repository).
4. Run `npm test`, and the starter's self-test against the public server:
   `FORK_SERVER=https://play.example.org npm run selftest -- --theme=dark` in `starter/`.

## Known limits of this prototype

- Live games are kept in memory; restarting the server ends them (finished games are safe in SQLite).
- One process, so no horizontal scaling. That's fine into the thousands of concurrent players.
- Fair-play detection, reporting and moderation tools don't exist yet (see `FAIR_PLAY.md`).
- There's no password reset. Accounts are username and password only.
- Each client folder's self-test makes one `selftest-…` account, reused on later
  runs, and every run adds an unrated game against the house bot. They're
  harmless, but they pile up.
