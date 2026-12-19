# Plan

The MVP is: scan a disc into the catalog, browse it offline, and search across all discs.
File metadata (EXIF, audio
tags) and looking inside ZIP archives were added in step 5.

## 1. Project setup ✅

Done.

## 2. Add a disc by scanning a drive or folder ✅

- "Add disc" dialog: a name field (the browser cannot read the disc's volume label, so prefill
  with the picked folder's name and let the user type the real label), optional notes, and a
  folder picker.
- Folder picking, both supported:
  - `window.showDirectoryPicker()` (Chrome/Edge), walking handles recursively and reading
    `getFile()` for size and `lastModified`. Chrome may refuse some locations; if it refuses
    the drive root, fall back to the input below.
  - `<input type="file" webkitdirectory>` as the fallback, works in all browsers, uses
    `webkitRelativePath`. Note: it does not list empty folders.
- Only metadata is sent: name, relative path, is_dir, size, modified. Never file contents.
- Show progress while scanning (count of files found), then a summary before saving.
- `POST /api/discs` with `{ name, notes, entries: [{ path, is_dir, size, modified }] }`. Insert
  in one transaction, build parent links from paths, compute folder sizes and disc totals.
  Expect up to a few hundred thousand entries per disc: raise Hono's body limit if needed and
  use prepared statements in a transaction.
- `DELETE /api/discs/:id` (cascade deletes entries) and `PATCH /api/discs/:id` for name and notes.

## 3. Browse and search ✅

- Two panes: discs and their folder tree on the left (lazy-load children via
  `GET /api/discs/:id/entries?parent=<id>`), a sortable file table on the right (name, ext,
  size, date) with a breadcrumb.
- Global search box: `GET /api/search?q=...` using `entries_fts` (trigram, 3+ chars) or `LIKE`
  for shorter terms, limited and paginated. Results show the file, its folder path and the disc
  name; clicking jumps to that folder in the browser.
- Status bar with selected item count and total size.

## 4. Home server ✅

- Simple login for a single user: credentials from env vars (e.g. `APP_USERNAME`,
  `APP_PASSWORD`), a signed session cookie (Hono has cookie and JWT helpers), protecting `/api`.
- Document the compose setup, the env vars, and backing up `./data`.
- `docker build` verified (needed build tools for better-sqlite3 on linux/arm64).

## 5. Redesign, file details and ZIP contents ✅

- New look from `docs/design/`: theme and app shell, disc cards and Library
  overview, folder header, file table and status bar, search results grouped by disc.
- Photo, video and audio details read in the browser while scanning.
- ZIP contents listed from the central directory, browsable and searchable.
- File details panel and photo/video columns.

## 6. Catalog tools ✅

Designs in `docs/design/catalog-tools.md`:

- Backup copies: files on several discs, and files on only one disc.
- Photo previews saved at scan time, a grid view and previews in the details panel.
- Search filters (kind, date taken, camera, size, disc) and saved searches.
- Catalog backup download and CSV export.
- Catalog import: add missing discs from a backup, or replace the catalog.

## 7. Music and folder sources ✅

Designs in `docs/design/music.md`:

- A NAS or other folder as a folder source, without Blu-ray capacity.
- Music details in the file details panel.
- Album folders as a tracklist.
- Albums as a shelf in grid view.
- Album cover art read when scanning.

## 8. Backup planning ✅

Designs in `docs/design/backup-planning.md`, in build
order. The app plans only; burning stays in the admin's own tool.

- Rescan a folder source in place ✅ and send large scans in parts ✅, so a 30 TB NAS fits.
- Backup plans, rules and backup sets ✅.
- Add scanned discs to a plan and work out what is covered ✅.
- Media simulator and suggested discs ✅.
- Suggested disc page: folder list, exports and label ✅.
- The files of a folder that goes only partly, a card on each disc's bar, and both pages on a phone ✅.
- Backup status page ✅.

## 9. Phone layout ✅

Designs in `docs/design/phone.md`: below 640 px wide the app has its own layout, with tabs at the
bottom, two-line rows and bottom sheets, for checking which disc holds a file at the shelf.

## 10. Security hardening ✅

For a catalog that can be reached from the internet: failed logins counted per address, request size
limits, `HTTPS_ONLY`, security headers, sign-out that ends the session, a container without root, checked
imports and a security log. Setting it up: README, "HTTPS and access from outside".

## 11. Website

Designs in `docs/design/landing.md`. Nothing goes live until the launch
checklist is settled.

- The static site in `site/`: header, footer, fonts ✅.
- Home page ✅ with pictures of the real app and a made-up catalog ✅.
- Install guide ✅.
- Privacy and roadmap ✅.
- A ready-made Docker image ✅: built and tried for Intel/AMD and ARM, not uploaded (README, Make a release).
- Counting visits with self-hosted Umami (no cookies), the copy button and the privacy page's wording ✅
  (`docs/design/landing.md`, Analytics). Umami runs, and its address and website ID are in the pages ✅.
- Hosting: Caddy on the owner's server, next to Umami, copied by hand (`docs/site-hosting.md`, `npm run site:pack`) ✅.

## Later

Planned, in no fixed order. The website's roadmap page (`site/roadmap.html`) says the same: keep them
in step.

- Several teams on one server: separate catalogs, plans and users.
- Single sign-on (OpenID Connect).
- Google Drive and OneDrive as sources. The privacy page ("no calls to outside services") and Data safety ("no cloud")
  on the website must change with it.
- Email and webhook alerts: files that waited too long, new folders in no backup set.
- Verify a disc: compare it with its first scan.
- Command-line scanner, for huge shares and folders the browser can't open.
