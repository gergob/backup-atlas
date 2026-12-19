# Backup Atlas

<img src="docs/brand/backup-atlas-lockup.png" alt="Backup Atlas" width="350">

Know where every backup lives, and which ones are the last copy.

Backup Atlas is a catalog of your backup discs (Blu-ray, DVD) and NAS folders. Scan each one once, then browse and
search every file on all of them from any browser, without putting a disc in the drive. It runs on your own server, for one
person, and only lists of files and small previews are stored, never the files themselves.

![A folder of photos on a disc, with previews and the details of one photo](site/img/hero-desktop.webp)

## What it does

- **Search every disc at once**, by name, kind, date taken, camera or size, also inside ZIP files.
- **Photos, videos and music**: previews, date taken, camera, length and tags, albums as a shelf of covers.
- **Backup copies**: which files are on two discs or more, and which would be gone if one disc broke.
- **Backup plans**: pick a folder on your NAS and see what is safe somewhere else, what isn't, and what to put on the
  next disc. It plans only: you burn with your own tool.
- **Rescan** a folder that changed, and see what is new, changed or gone before it is saved.
- **Yours to keep**: the catalog is one SQLite file. Download a backup, export it as CSV, or import it somewhere else.
- Works on a phone, for finding the right disc at the shelf.

Everything stays on your server: no account, no tracking, no calls to other services.

**Get started**: [run it on a home server](#run-on-a-home-server), or [work on the code](#develop).

## Run on a home server

Requires Docker with the Compose plugin. Scanning happens in the browser, on the computer that has the disc drive or can open
the folder: Chrome, Edge, Firefox or Safari.

### With the ready-made image

Not published yet: for now, [build it yourself](#build-it-yourself). Once it is, the website's install guide ([site/install.html](site/install.html)) has the compose file: save it
in a folder of its own, run `mkdir -p data`, then `docker compose up -d`. It runs on Intel/AMD and ARM. To update, back up
the catalog, then `docker compose pull` and `docker compose up -d`. `:latest` is the newest release; write a version
instead (`backup-atlas:1.0.0`) to stay on it. The app shows its version at the bottom of the sidebar, and under More on a phone.

### Build it yourself

```sh
git clone <this repo> backup-atlas && cd backup-atlas
cp .env.example .env      # then set APP_USERNAME, APP_PASSWORD and SESSION_SECRET
mkdir -p data             # yourself, or Docker makes it root's and the app can't write to it
docker compose up -d --build
```

On Linux, if `id -u` doesn't say 1000, also set `APP_UID` and `APP_GID` in `.env` to what `id -u` and `id -g` say.

Open http://<server>:3000 and sign in. The catalog lives in `./data/catalog.db` on the host, or in the folder `DATA_PATH` names.

Or let `scripts/dev-server.sh` do it: it checks Docker and `.env`, builds the image, starts the
container and waits until the app answers. Set `PORT` in `.env` to use another host port, and
`DATA_PATH` to keep the catalog in another folder (for example `DATA_PATH=/srv/backup-atlas`).

```sh
scripts/dev-server.sh                   # build and start
scripts/dev-server.sh restart --pull    # git pull, rebuild, replace the container
scripts/dev-server.sh status | logs | stop
```

### Environment variables

| Variable         | Required | Purpose                                                              |
| ---------------- | -------- | -------------------------------------------------------------------- |
| `APP_USERNAME`   | yes      | The login's username.                                                |
| `APP_PASSWORD`   | yes      | The login's password. Changing it signs out every session.           |
| `SESSION_SECRET` | no       | Signs the session cookie (`openssl rand -hex 32`). Without it, a random one is made at startup, so restarts sign you out. |
| `HTTPS_ONLY`     | no       | `true` when the app can be reached from the internet, see below.     |
| `PROXY_ADDRESS`  | no       | The proxy's IP address, if it isn't on the same computer.            |
| `PORT`           | no       | Port inside the container (default 3000).                            |
| `DATA_DIR`       | no       | Database folder inside the container (default `/data`).              |

Compose refuses to start if `APP_USERNAME` or `APP_PASSWORD` is missing, and the server refuses
to start in production without them. Sessions last 30 days, or until you sign out. After 10 failed
logins within 15 minutes, logins from that address are blocked for the rest of that window.

In `.env`, `BIND` and `PORT` say where the port is on the host, and `APP_UID` and `APP_GID` who owns the
catalog folder (1000 unless you say so): the container doesn't run as root. **Updating from an older
version on Linux**, where it did, hand the folder over once: `sudo chown -R 1000:1000 data`.

### HTTPS and access from outside

The app speaks plain HTTP. On your home network that's fine; to reach it from outside, put it
behind a reverse proxy that terminates HTTPS (Caddy, Traefik, nginx, or a tunnel such as
Tailscale or Cloudflare Tunnel) rather than forwarding port 3000. A VPN such as Tailscale, or Cloudflare
Access in front, is the safest: strangers then never see the login page.

When the app can be reached from the internet, set this in `.env`:

```sh
HTTPS_ONLY=true
BIND=127.0.0.1     # if the proxy runs on the same computer
```

If the proxy runs somewhere else (another computer, another container), set `PROXY_ADDRESS` to its IP
address instead of `BIND`: only that address may say who the visitor is. The app doesn't start without one of the two.

With Caddy, the whole proxy configuration is:

```
atlas.example.com {
    reverse_proxy 127.0.0.1:3000
}
```

`HTTPS_ONLY` refuses plain HTTP (also at home), tells browsers to use only HTTPS from then on, ties
the login to the host name, and doesn't start with a password under 16 characters or without
`SESSION_SECRET`. Failed logins are then counted for the last address in `X-Forwarded-For`, so use
one proxy, and let it set that header (the ones above do; for nginx:
`proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`). With two in a row, all visitors
count as one address.

Logins, failed logins, downloads, imports and deletes are in the container's log with their address,
for you or fail2ban: `docker compose logs | grep security:`. Without `HTTPS_ONLY` the address
is the one that connects, which can be Docker's own.

The proxy must send
`X-Forwarded-Proto: https` (all of the above do by default) so the session cookie is marked
`Secure`. File lists and previews are sent in parts of up to 32 MB, but
**Import catalog** uploads the whole backup file at once, so raise the proxy's body size limit above
the size of your backups (nginx: `client_max_body_size 1g;`).

### Rescanning

When files on a NAS folder or disc have changed, open it and choose **Rescan** (also in its Edit
dialog). Pick the same folder again: you see what was added, changed and removed before anything is
saved. The name, notes and the previews of unchanged files stay, and only new and changed files are
read again.

### Updating

```sh
git pull
docker compose up -d --build
```

Database migrations run automatically at startup.

### Backup and restore

The easiest way: **Back up** at the bottom of the sidebar downloads the whole catalog as one
`backup-atlas-YYYY-MM-DD.db` file (with or without photo previews), made safely while the app runs.
The sidebar turns amber when the last backup is over 30 days old or a disc was added since. The
same dialog has **Export CSV** (one row per file, with the backup plan its disc is in) and **Import catalog**, which takes such a file
back: it either adds the discs you don't have, or replaces the whole catalog (keeping the
previous one as `data/catalog-before-import-<date>.db`; delete old ones yourself). A new, empty install offers Import too.

From the host, everything is in `./data`. SQLite keeps recent writes in `catalog.db-wal` next to
the main file, so copy the folder while the app is stopped, or use SQLite's online backup:

```sh
# Option 1: stop, copy, start
docker compose stop
cp -a data "backup-$(date +%F)"
docker compose start

# Option 2: while running (needs the sqlite3 CLI on the host)
sqlite3 data/catalog.db ".backup 'catalog-$(date +%F).db'"
```

To restore, stop the app, replace `data/catalog.db` with the backup (and delete any
`catalog.db-wal` and `catalog.db-shm` left next to it), then start it again.

## How it is built

- **web/**: React + Vite + Tailwind + [shadcn/ui](https://ui.shadcn.com)
- **server/**: [Hono](https://hono.dev) on Node 22, SQLite via better-sqlite3, with an FTS5
  trigram index for fast substring search on file names
- **site/**: the website, plain HTML ([site/README.md](site/README.md))
- One Docker image serves both the API (`/api`) and the built web app.

The Docker service and some names in the code still say `whereisit`, the project's first name, so existing installs keep working.
[CLAUDE.md](CLAUDE.md) describes the parts and the conventions, [docs/design/](docs/design/README.md) the design.

### Built with AI coding agents

Most of Backup Atlas was written by AI coding agents (Claude Code). One person owns it: they set the direction, agree each
feature as a written design first, review and merge every pull request, and decide the releases. Commits made with an agent
carry a `Co-Authored-By: Claude` line. [AI_DISCLOSURE.md](AI_DISCLOSURE.md) has who does what, how a change gets in, and what
it means for you and for contributors.

## Develop

Needs Node 22 or newer.

```sh
npm run install:all
npm run dev:server   # API on http://localhost:3000 (catalog stored in server/data/)
npm run dev:web      # UI on http://localhost:5173, proxies /api to the server
```

Without `APP_USERNAME`/`APP_PASSWORD` the dev server runs with login turned off. Set them in
your shell to try the login screen.

Add shadcn/ui components with `cd web && npx shadcn@latest add <component>`.

Run the tests with `npm test`, or in `server/` or `web/` alone.

## Make a release

`npm run image` is a dry run: it runs the tests, builds `backup-atlas:<version>` for Intel/AMD and ARM, and tries both the
way the install guide says (add discs, restart, back up, import, HTTPS only). It uploads nothing. Needs Docker with the
containerd image store, the default in Docker Desktop.

1. Raise `version` in `server/package.json` (and `npm install` in `server/`, for the lock file): the last number for fixes, the
   middle one for new features, the first when an update needs something done by hand.
2. Commit, then `npm run image` if you want to try it on your own computer first. Also try the update from the last release,
   on each kind of computer: `node scripts/image/check.mjs backup-atlas:1.1.0 linux/arm64 <registry>/backup-atlas:1.0.0`
3. Merge to `main`, then `git fetch --tags`, `git tag v<version>` on that commit and `git push origin v<version>`.

The tag starts the Release workflow on GitHub ([docs/ci.md](docs/ci.md)): the checks, then the image built and tried on
Intel/AMD and ARM, uploaded to `ghcr.io/<owner>/backup-atlas` as its version and, if no tag is newer, as `latest`. It
refuses when the tag doesn't match the version or that version is already there. A trial such as `2.0.0-beta.1` doesn't
become `latest`.

Without GitHub: `docker login` to the registry, then
`npm run image -- --push ghcr.io/<owner>/backup-atlas --source https://github.com/<owner>/<repo>` uploads what it just tried,
with the same rules (it also wants everything committed). The very first time, add `--first`.

**Before the first one**: the code is public (`github.com/gergob/backup-atlas`), and the website shows `ghcr.io/gergob/backup-atlas`.
A new package on GitHub is private until you make it public in its settings.

## What's next

[docs/PLAN.md](docs/PLAN.md) has what is done and what is planned, such as single sign-on, cloud drives and a command-line scanner.

## License

[MIT](LICENSE). You may use, change and share it, also commercially, as long as the notice stays with it; it comes without any
warranty. The components in `web/src/components/ui/` come from shadcn/ui ([MIT](web/licenses/shadcn-ui.txt)). The
licences of the libraries in the web app are in `licenses.md`, made by the build. The website's fonts have their own, the SIL Open Font License, in `site/fonts/`.
