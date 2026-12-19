# Backup Atlas: personal disc catalog

Backup Atlas (formerly "Where Is It", briefly "Coldshelf"; internal identifiers keep the original name): a web app that
catalogs the contents of Blu-ray backup discs, to find which disc holds a file without inserting it. Inspired by the old Windows tool
"Where Is It?", but it's our own app with its own look. Single user, self-hosted on a home
server with Docker.

## Stack and layout

- `web/`: React 19 + Vite + TypeScript + Tailwind v4 + shadcn/ui (new-york style, neutral
  theme, lucide icons). Path alias `@/` maps to `web/src/`. API client in `web/src/lib/api.ts`.
- `server/`: Hono on Node 22, SQLite via better-sqlite3. Entry `src/index.ts`, routes in
  `src/app.ts` (mounted under `/api`), schema and migrations in `src/db.ts`. Built with esbuild.
- One Docker image: the server serves `/api` and the built web app (`WEB_DIR`). The database is
  `$DATA_DIR/catalog.db` (`/data` in the container, `./data` via docker-compose).

## Commands

```sh
npm run install:all          # install server and web deps
npm run dev:server           # API on :3000
npm run dev:web              # UI on :5173, proxies /api to :3000
cd server && npm test && npm run typecheck && npm run build
cd web && npm test && npm run build && npm run lint
```

## Conventions

- Migrations: append a new SQL string to the `migrations` array in `server/src/db.ts`. Never
  edit an existing one; `PRAGMA user_version` tracks what has run.
- `entries` holds every file and folder. `parent_id` is NULL for root items; `path` is the full
  path inside the disc; folder `size` is the total size of its contents; `modified` is ms since
  epoch. `entries_fts` is an FTS5 index with the trigram tokenizer (substring match on names),
  kept in sync by triggers. Trigram queries need at least 3 characters; fall back to `LIKE` for
  shorter terms.
- `entries.ext` is the lower-case extension ('' for folders); kinds by extension are in
  `server/src/kinds.ts`, a copy of the lists in `web/src/lib/kinds.ts` (keep them in step).
- ZIP contents are `entries` too: the ZIP is a file with `is_archive = 1` and children, and
  everything inside points at it with `archive_id`. Paths run through it
  (`photos/a.zip/2024/img.jpg`). Archive contents count in `discs.archive_file_count`, not in
  `file_count`/`total_bytes`, and their sizes roll up to folders inside the ZIP but stop at it.
- File details: `taken` (ms since epoch, sortable) and `meta` (JSON: camera, size in px, length,
  audio tags; the server keeps only whitelisted keys). They're read in the browser during the scan
  by the parsers in `web/src/lib/meta/` (EXIF, HEIC, MP4/MOV, MP3/FLAC/M4A/Ogg/WAV, ZIP central
  directory), which read small slices of each file, never whole files.
- Photo previews: made in the browser during the scan (`web/src/lib/thumbs.ts`, `lib/previews.ts`:
  embedded EXIF/HEIC thumbnails, `createImageBitmap`, a video frame), WebP at 320 px, stored in the
  `thumbnails` table and sent after the disc is saved (`POST /api/discs/:id/thumbs`, by path).
- Search: `GET /api/search` takes the text plus filters (kind, taken, camera, size, disc, sort);
  the same keys live in the URL and in `saved_searches` (`web/src/lib/filters.ts`,
  `server/src/search.ts`). Backup copies (same name and size on 2+ discs) are worked out in
  `server/src/duplicates.ts` and cached until the catalog changes (`catalogChanged()` in `db.ts`).
- Sources: `discs.kind` is `disc` (a Blu-ray) or `folder` (a NAS share, a hard drive: no
  capacity, slate glyph, "NAS folder"). `isFolderSource`, `sourceLabel` and `countSources` in
  `web/src/lib/discs.ts`; `SourcesContext` lets `DiscGlyph` tell them apart by id.
- Saving a scan (`web/src/lib/sendScan.ts`, `server/src/scans.ts`), for Add disc and Rescan:
  `POST /api/scans` starts it, `/scans/:id/entries` takes parts (50,000 entries or 8 MB) into a
  temporary table, `/scans/:id/finish` saves them in one transaction. Every step can be repeated, so
  the browser retries. Only folders and ZIPs are held in memory on the server, never all files.
- Rescan: `components/RescanDialog.tsx` compares a new scan with the last one (`GET
  /api/discs/:id/scan`) using `web/src/lib/rescan.ts`, reuses the details of unchanged files (same
  path, size and date), then saves it (see Saving a scan); the entries are updated in one transaction. The
  source keeps its id, name and notes; entries still there keep their ids, unchanged files their previews.
- Backup plans: `server/src/plans.ts` has the tables and routes (`/api/plans`,
  `/api/media-profiles`), `server/src/planning.ts` works out the sets from a plan's rules, per folder,
  cached until the catalog or the plan changes; the folder totals underneath only until that source is
  scanned again (`catalogChanged(id)`, `entriesVersion` in `db.ts`). `backup_sets` holds only what was decided about a set.
  In the web app: `NewPlan.tsx` (the wizard), `BackupSets.tsx`, `PlanSettings.tsx` (a plan's page),
  `RuleDialog.tsx`, the cards they share in `PlanParts.tsx`, wording and helpers in `lib/plans.ts`.
  Discs in a plan: `server/src/matching.ts` finds which source files a disc holds (rules in
  `docs/design/backup-planning.md`, Matching), cached per disc, source and skip list by `entriesVersion`;
  `server/src/coverage.ts` has the routes and adds it up per set (offsite / still here). In the web app:
  `AddDiscsDialog.tsx`, `OffsiteDialog.tsx`, `PlanDiscs.tsx`.
  Suggested discs: `server/src/packing.ts` packs the files on no disc yet (the rules only, no
  database), `server/src/suggestions.ts` feeds it and simulates every media; never stored. In the web
  app: `PlanSuggestions.tsx`, `MediaDialog.tsx`.
  Backup status: `server/src/status.ts` puts coverage and the next disc together; `usePlanStatuses.ts` fetches
  it for every plan (the sidebar shows it too). In the web app: `BackupStatus.tsx`, wording in `lib/planStatus.ts`.
  One suggested disc: `server/src/suggestedDisc.ts` (its folders, the CSV; `backup_plans.source_root` is where the
  source is on the computer that burns, for paths such as `Z:\Users`). In the web app: `SuggestedDisc.tsx` (the printed
  case inserts are `CaseInsert.tsx`, styled in `index.css`), wording in `lib/suggestedDisc.ts`.
  A folder that goes only partly has its files (`list`) and where the others go (`rest`). Shared by the computer and the
  phone: `DiscParts.tsx` (the bar with its card, the dialog with all files), `lib/useSuggested.ts`; the phone's screens
  are in `components/phone/PhonePlan.tsx`.
  The page and the plan are in the URL (`?view=sets&plan=3`).
- Phone layout (under 640 px, Tailwind's `max-sm:`): `usePhone()` picks between the two in `App.tsx`; the
  screens are in `components/phone/`. Dialogs are shared: `index.css` turns them into bottom sheets
  (class `phone-page`: the whole screen). `lib/route.ts` has the URL, the history (on a phone each folder is
  an entry) and the tabs; `lib/folder.ts` what a folder holds and its sorting, for both layouts.
- Tests: `*.test.ts` next to the code. The server uses Node's test runner against a throwaway
  database (import `./testing.js` first); the web app uses Vitest for the logic in `lib/`.
- Music: helpers in `web/src/lib/music.ts` (format, quality, album folders, generated cover tiles).
  A folder is an album when 80% of its files (not counting cover pictures and .cue/.log sidecars)
  are audio with one album tag: it shows as a tracklist. Grid view shows the album shelf from
  `GET /api/discs/:id/albums` (`server/src/music.ts`, grouped by tags). Album covers come from
  the first track's embedded picture (`findCoverArt` in `lib/meta/audio.ts`) or cover.jpg, saved
  as that track's preview.
- Catalog backup, CSV export and import are in `server/src/backup.ts`. `POST /api/import` is the
  one write that isn't JSON: raw bytes plus the `X-Where-Is-It: import` header.
- Brand (name, mark, app icons, colors, the product icons in `components/icons.tsx`): `docs/brand/README.md`.
- UI: design spec in `docs/design/README.md`, `docs/design/catalog-tools.md`, `docs/design/music.md`, `docs/design/phone.md` (phone layout) and `docs/design/backup-planning.md`; the public website's design is `docs/design/landing.md`. Theme tokens in `web/src/index.css` (`selected`,
  `highlight`, `sidebar`... with a dark set). Theme choice (system, light, dark) is
  in `lib/theme.ts`, saved in localStorage and applied before first paint by `index.html`. File kinds and their
  badge colors live in `web/src/lib/kinds.ts`, formatting in `lib/format.ts`, Blu-ray capacity and
  disc colors in `lib/discs.ts`.
- Add UI components with `npx shadcn@latest add <name>`; don't hand-edit `components/ui/*`
  unless needed.
- Auth: everything under `/api` except `/health`, `/session`, `/login`, `/logout` needs the
  signed session cookie. Write requests must be `Content-Type: application/json` (the CSRF
  protection), so the web client always sends a JSON body on non-GET requests. Env vars:
  `APP_USERNAME`, `APP_PASSWORD`, `SESSION_SECRET`; with no credentials, dev runs without login.
  Failed logins are counted per address; signed-out sessions are kept in `$DATA_DIR/signed-out.json`.
- Security: `server/src/security.ts` (the visitor's address, `logSecurity` for anything worth noticing,
  `HTTPS_ONLY` for a catalog on the internet, with `BIND` or
  `PROXY_ADDRESS` to know the proxy), `server/src/site.ts` (headers with a strict CSP: no scripts,
  fonts or pictures from elsewhere; inline scripts in `index.html` are hashed at startup). Requests are limited
  to 1 MB; a route that needs more goes in the list in `app.ts` with a `bodyLimit` of its own. Open databases
  with `connect()`; an import with triggers or views that aren't ours is refused (`foreignCode` in `db.ts`),
  so never change the text of an old migration. The container isn't root and can write only to `/data` and `/tmp`.
- Website (`site/`, not published): plain HTML pages and `style.css`, no build step. The only scripts are `site.js` (copy button,
  what is counted) and the owner's self-hosted Umami; nothing else from other sites (each page's CSP enforces it). Counting something new
  changes the privacy page too. Header and footer are copied into every page; `site/site.test.mjs`
  compares them and checks every link. `npm run dev:site` serves it. Its pictures show the real app with a made-up catalog, never
  data from a real one: `npm run site:pictures` (`scripts/site-pictures/`). Design: `docs/design/landing.md`. Hosting: Caddy on the owner's server, copied by hand from `npm run site:pack`
  (`scripts/site/pack.mjs`, refuses while a launch placeholder is left), `docs/site-hosting.md`.
- Releases: the version is in `server/package.json` (the app shows it, from `/api/backup/info`). `npm run image`
  (`scripts/image/release.sh`) builds the image for amd64 and arm64 and tries it with `scripts/image/check.mjs`; it uploads only with
  `--push`, which is the owner's decision. Run it after changing the Dockerfile, the install guide's compose file or how the server uses
  its data folder: it catches what only goes wrong in a container. Steps: README, "Make a release".
- CI (`.github/workflows/`, `docs/ci.md`): `ci.yml` runs the checks of Commands on every pull request; pushing the tag
  `v<version>` runs `release.yml`, which builds the image on Intel/AMD and ARM, tries it and uploads it to GHCR. Keep the
  jobs in step with Commands, and the release rules in step with `scripts/image/release.sh`.
- Licence: MIT (`LICENSE`, the `license` fields, the image's label). The build writes the licences of the bundled libraries to
  `licenses.md`; `web/licenses/` adds what Vite misses (CSS only, copied code). Before adding a library, check that its licence allows this (no GPL or AGPL).
- Example names in tests, docs, mockups and pictures are made up, never from a real catalog or of real people.
- Keep it simple: this is a one-person app. Prefer plain code over extra libraries.

## Status

Step 1 (setup) is done: app shell, `/api/health`, `/api/discs`, schema, Dockerfile, compose.
Step 2 is done: Add disc dialog (`web/src/lib/scan.ts`, `components/AddDiscDialog.tsx`),
`POST/PATCH/DELETE /api/discs`, and an edit dialog for renaming and deleting discs.
Step 3 is done: folder tree, sortable file table, breadcrumb, search and status bar
(`components/DiscTree.tsx`, `EntryTable.tsx`, `lib/useFolderCache.ts`); `GET /api/discs/:id/entries`,
`GET /api/entries/:id` (entry plus its ancestors) and `GET /api/search`.
Step 4 is done: single-user login (`server/src/auth.ts`, `web/src/AuthGate.tsx`) and home-server
docs in the README. The MVP is complete.
Step 5 is done: the UI redesign, file details, ZIP contents and the
details panel with photo columns.
Step 6 is done: backup copies, photo previews and the grid view, search filters
and saved searches, catalog backup, CSV export and import.
Step 7 is done: folder sources such as a NAS share, the track details panel,
album tracklists, the album shelf and album covers.
Step 8 (backup planning) is done: rescanning a source in place and
sending large scans in parts are done, and so are backup plans with their rules and sets
and adding discs to a plan, with what they cover,
the media simulator with suggested discs, the Backup status page and the page of a
suggested disc.
Step 9 is done: the phone layout.
Step 10 is done: security hardening.
Step 11 (the website) is in progress: the site's skeleton, all four pages and the pictures of the home page are done; so is
the ready-made Docker image, not uploaded; the owner's launch checklist is left.
See `docs/PLAN.md` for the remaining steps.
