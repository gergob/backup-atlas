# Website

The public website for Backup Atlas: plain HTML, one CSS file and one small script, no framework and no build step. The design
is in [`docs/design/landing.md`](../docs/design/landing.md). **Not published yet**: launching is a separate
decision.

Look at it locally with any static file server, from the repository's root:

```sh
npm run dev:site        # http://localhost:4173 (needs Python 3)
```

Check it (links, pictures, nothing from other sites, the same header and footer everywhere):

```sh
node --test site/site.test.mjs
```

- The header and footer are copied into every page: change one, change all four. The test compares them.
- Two scripts only, the same on every page: our own Umami, which counts visits without cookies, and `site.js` (the copy
  button on the compose file, and what is counted besides page views). No inline scripts or styles, and nothing else
  from another site: each page's Content-Security-Policy makes the browser refuse them, so the privacy page stays true.
  The pages work the same without scripts.
- What is counted is in the design's Analytics section. Counting something new changes the privacy page too. Umami
  itself runs on the owner's server, not from this repository; until its address is filled in, nothing is counted.
- The pictures in `img/` are the real app with a made-up catalog (names, files, drawn photos and covers): never
  a real one. `npm run site:pictures` takes them again (needs Chrome): `scripts/site-pictures/sample.mjs` is the
  catalog, `shoot.mjs` the pictures; name one to take only that. Each is under 300 KB.
- The install guide says what the README says: change both. The test compares the settings and the compose file.
- Text in brackets, such as `[CHOOSE A PASSWORD]` in the compose file, is for the visitor to fill in; the test knows which ones there are.
- `README.md` and `site.test.mjs` aren't part of the website: `npm run site:pack` leaves them out. Putting it online (Caddy on
  the owner's server, copied by hand): [`docs/site-hosting.md`](../docs/site-hosting.md).
- Below 640 px (40rem, as in the app) the phone layout takes over.
- `favicon.svg`, `favicon-32.png` and `apple-touch-icon.png` are copies of those in `web/public/`.
- Fonts are in `fonts/`: Inter and JetBrains Mono, variable, Latin letters only, each with its SIL Open Font
  Licence.
