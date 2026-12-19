# Catalog tools: backup copies, previews, search filters, backup and import

The approved designs from the second design round (December 2026). The screens below are
pictures of the mockups. They use the look in [README.md](README.md): nothing new in colors, type or shape.

`source/*.dc.html` is the mockup source (design canvas format): a reference for spacing and
colors, not code to copy. The photo previews in the mockups are drawn placeholders.

## Sidebar additions

Shown in every screen below. Under the disc list, two new sections and a footer card:

- **TOOLS**: one item, "Backup copies", with the count of files that are on 2+ discs.
- **SAVED SEARCHES**: one item per saved search (bookmark icon, name, match count). Clicking runs
  it. A ⋯ menu (and right-click) renames or deletes it. The section is hidden when there are none.
- **Catalog card** at the bottom: database icon, "Catalog · 46 MB", "Backed up 23 days ago", and
  a Back up button. The line turns amber after 30 days, or when a disc was added after the last
  backup. "Never backed up" before the first one.

## 1. Backup copies (duplicate finder)

| On several discs | Only on one disc |
| --- | --- |
| ![On several discs](screens/duplicates.png) | ![Only on one disc](screens/single-copy.png) |

A page at "Library / Backup copies", with a segmented control for its two tabs.

- **Same file** means same name and same size (case-insensitive name). The app never reads
  whole files, so there is no hash. ZIP contents count, so a photo inside a ZIP on one disc and
  loose on another is a copy (flagged "one copy is inside a ZIP"). Folders are not compared.
- **Stats row**: files with a second copy (and how many copies, total size), files only on one
  disc (size, and how many BD-R DL 50 GB discs they would fill), and the share of the catalog's
  bytes that has 2+ copies, with a bar.
- **On several discs** tab: one row per file: kind badge, name, a "N copies" chip (teal for 3+),
  size, then one line per copy with the disc glyph, disc name, folder path in mono and Open
  folder. Filters: kind, disc, copies (2 or more, 3 or more); sort: largest first, name, most
  copies. Paginated or virtualised, there can be thousands.
- **Only on one disc** tab: one card per disc with the share of its files that have no copy
  elsewhere (percent, "N of M files only here · size", bar in the disc color). Then "Folders
  with no second copy": the folders whose files have no copy, largest first, with disc, count,
  size and Show files (opens the folder). "Copy file list" copies the paths (disc name + path,
  one per line) of the current filter to the clipboard, for planning the next burn.

## 2. Photo previews (thumbnails)

| Grid view and details | Option when adding a disc |
| --- | --- |
| ![Grid](screens/thumbnails-grid.png) | ![Add disc](screens/thumbnails-scan.png) |

- **When scanning**: the Add disc dialog gets a "Save photo previews" box (on by default) with
  two sub-options, "Include a frame from each video" and "Also photos inside ZIP archives",
  plus the count and the estimated catalog size. After listing and details, the scan makes the
  previews with a progress bar, time left and the last few previews, and a Skip previews button.
- **Making a preview** in the browser: use the thumbnail embedded in the EXIF block when there is
  one (JPEG, most RAW, many HEIC), as it needs no full read. Otherwise decode the file with
  `createImageBitmap` (JPEG, PNG, WebP, AVIF; HEIC only where the browser can), and for videos
  seek a `<video>` to 1 s. Draw to a canvas at 320 px on the long side, respect EXIF orientation,
  and encode WebP at about 0.7 quality (about 15 KB). Skip anything that fails.
- **Stored** in the catalog database in its own table (entry id, WebP bytes, width, height), so
  the backup stays one file. Served by `GET /api/entries/:id/thumb` with a long cache header.
- **Browsing**: the folder header gets a List / Grid control (replaces the "List / Sizes" idea
  from the first round), remembered in localStorage. Grid shows 4+ responsive columns of tiles:
  preview (4:3, cover), name, "date · size". Videos get a play icon and the length. Files without
  a preview show their kind badge large on a gray tile. Selection is the teal ring and tint.
- **Details panel**: the preview at the top, full width, rounded. Under "Where it is", list each
  disc that holds a copy of the file (ties in with Backup copies).
- **Search results** show a 44 × 33 preview at the start of each row when there is one.
- Previews for a disc scanned before this feature need that disc again: an "Add previews" action
  in the Edit disc dialog re-reads the folder and only adds previews.

## 3. Search filters and saved searches

| Filter chips | Filter menus and saving |
| --- | --- |
| ![Filters](screens/search-filters.png) | ![Menus](screens/search-menus-saved.png) |

- **Filter bar** above the results: a filter icon, one chip per active filter (teal tint,
  "Label **value** ×"), dashed "+ Taken", "+ Size", "+ Disc"... chips for the rest, then Clear
  all and a Save search button. Each chip opens a popover:
  - **Kind**: Photos, Videos, Audio, Documents, Archives, Folders, with counts. Several allowed.
  - **Taken**: presets (Any time, Last 12 months, the last few years) and From / To dates. Uses
    `taken`, or `modified` when a file has no date taken.
  - **Camera**: a filterable list of the cameras in the catalog with counts (`meta` make + model).
  - **Size**: presets (under 1 MB, 1–100 MB, 100 MB–1 GB, over 1 GB) or a min / max.
  - **Disc**: the discs, several allowed.
- Filters work with or without text: no text plus "Kind: Videos, Size: over 1 GB" is a valid
  search. The title says what matched ("128 photos match "summer""). Sort: relevance, date
  taken, size, name.
- **Typed filters**: `kind:video size:>1gb taken:2024 camera:"sony" disc:pictures-2` in the
  search box turn into chips as you type (on space or Enter).
- The filters live in the URL query, so back / forward and reloads keep them.
- **Save search**: a small dialog with a name (prefilled from the text) and a summary of the
  filters. Saved searches appear in the sidebar with their current match count; they store the
  query and filters, not the results, so they find files on new discs too.

## 4. Catalog backup and import

| Backup | Import | Import on a new install |
| --- | --- | --- |
| ![Backup](screens/backup.png) | ![Import](screens/import.png) | ![Empty library](screens/import-empty.png) |

- **Back up** (sidebar card): a dialog with the file name (`backup-atlas-YYYY-MM-DD.db`), what it
  holds and its size, an "Include photo previews" checkbox (with the size with and without),
  a "To restore" note, links to Import catalog and Export CSV, and Download.
  The server makes a consistent copy with SQLite's online backup (better-sqlite3 `db.backup()`)
  to a temp file, drops the previews table from the copy if asked, `VACUUM`s it, and streams it
  as a download. The last backup time is saved in the database.
- **Export CSV**: one row per file: disc, path, size, modified, taken, camera.
- **Import** (from the backup dialog, and from the empty Library page): pick a `.db` file. The
  server checks it is a Backup Atlas catalog (its tables and `user_version`), runs the migrations
  on a copy if it is older, and returns a summary: its date, size, discs and saved searches.
  The dialog lists each disc in the file next to yours: "Same as yours", "Yours is newer" /
  "The file's is newer", or "Not in your catalog". Discs match by name. Then:
  - **Add what is missing** (default): copies in the discs (with entries, details and previews)
    and saved searches you do not have. Nothing you have changes.
  - **Replace the whole catalog**: your catalog becomes the file. The current database is first
    saved next to it as `catalog-before-import-<date>.db`.
- The empty Library page (no discs) shows "Import a catalog" next to "Add your first disc".
