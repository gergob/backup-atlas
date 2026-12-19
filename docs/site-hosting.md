# Putting the website online

The website (`site/`) is plain files, served by Caddy on the owner's server, next to Umami (`stats.backup-atlas.com`).
It's copied there by hand; nothing in GitHub deploys it.

## 1. Pack it

```sh
npm run site:pack                  # the public files, in site-dist/
```

`scripts/site/pack.mjs` leaves out what isn't part of the website (`README.md`, the tests) and refuses while a page still
has a placeholder in brackets, and lists them. The ones a
visitor fills in themselves in the compose file (`[CHOOSE A PASSWORD]`, `[A LONG RANDOM STRING]`) stay.
`npm run site:pack -- --draft` packs it anyway, to look at it somewhere private first.

## 2. Copy it

```sh
ssh you@server 'sudo mkdir -p /srv/backup-atlas && sudo chown you: /srv/backup-atlas'   # once
rsync -av --delete site-dist/ you@server:/srv/backup-atlas/
```

`--delete` takes away files the site no longer has. The trailing slashes matter: the folder's contents go into
`/srv/backup-atlas`, not a `site-dist` folder inside it. Caddy only reads the files, so there's nothing to restart.
Caddy runs as the `caddy` user: the files must be readable by everyone (rsync keeps the usual `644`/`755`).

## 3. DNS at Cloudflare

`backup-atlas.com` and `www`: a CNAME to the main record, the same as `stats` (Cloudflare flattens it at the apex). If the
records are proxied (orange cloud), SSL/TLS stays on **Full (strict)**; Caddy already takes the visitor's address from
Cloudflare only on requests that really came from Cloudflare (the global options in the Umami setup).

## 4. Caddy

Add to the Caddyfile, beside the `stats` block, then `caddy validate --config /etc/caddy/Caddyfile` and
`systemctl reload caddy`:

```caddyfile
backup-atlas.com {
	root * /srv/backup-atlas
	encode zstd gzip
	file_server

	header {
		Strict-Transport-Security "max-age=31536000"
		X-Content-Type-Options nosniff
		Referrer-Policy strict-origin-when-cross-origin
		# Each page has its own CSP in a <meta>; a <meta> can't stop other sites from framing it.
		Content-Security-Policy "frame-ancestors 'none'"
		X-Frame-Options DENY
		-Server
	}

	# Pictures and fonts keep their names when they change, so a day, not forever. Pages are checked every time.
	@assets path /img/* /fonts/* *.png *.svg
	header @assets Cache-Control "public, max-age=86400"
	@pages path / *.html *.css *.js
	header @pages Cache-Control "no-cache"

	# No access log: the privacy page says nothing about server logs, so the site keeps none
	# (Caddy logs requests only where a site block has a `log` directive).
}

www.backup-atlas.com {
	redir https://backup-atlas.com{uri} permanent
}
```

## 5. Check

- https://backup-atlas.com opens with its pictures and fonts, and http:// and `www.` lead there.
- The browser's console shows no CSP errors, and `backup-atlas.js` loads from `stats.backup-atlas.com`.
- The visit shows in Umami's Realtime, with your own country. With Do Not Track on, it doesn't.
- `https://backup-atlas.com/README.md` and `/site.test.mjs` give 404.
