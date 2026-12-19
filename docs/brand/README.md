# Backup Atlas brand

Backup Atlas is the product name for this app. It started as "Where Is It", after the old Windows
cataloger that inspired it (that name belongs to that product, so it isn't ours to ship), and was
briefly called Coldshelf, dropped in December 2026 because an open-source drive catalog already
uses that name. An atlas is the book you open to find where things are; this one maps every file
on your backup discs and NAS folders, and shows which ones have only a single copy. The concepts
are on the Claude design canvas "Backup Atlas brand and landing page".

![Backup Atlas lockup](backup-atlas-lockup.png)

## Name

- Write it **Backup Atlas**: two words, capital B and A. Not BackupAtlas, Backup atlas or
  BACKUP ATLAS. In file names and code, `backup-atlas`.
- Tagline when one is needed: "Know where every backup lives, and which ones are the last copy."
- Internal identifiers keep the old name on purpose, so existing installs keep working: the
  repository and Docker service (`whereisit`), the session cookie, localStorage keys
  (`whereisit:*`) and the `X-Where-Is-It: import` header.

## Mark

An open book with a disc on each page: a teal outline on the left page, and on the right page the
disc you were looking for, in amber, the app's "found it" color. Always on its teal tile.

| File | Use |
| --- | --- |
| [backup-atlas-mark.svg](backup-atlas-mark.svg) | The mark on its rounded tile. Same drawing as `web/public/favicon.svg` and `Logo` in `web/src/components/Glyphs.tsx`. |
| [backup-atlas-mark-square.svg](backup-atlas-mark-square.svg) | Full-bleed square with the drawing in the 80% safe zone, for icons the OS masks (Android maskable, iOS). |
| [backup-atlas-lockup.png](backup-atlas-lockup.png), [dark](backup-atlas-lockup-dark.png) | Mark and wordmark, for the README and anything outside the app. |

Rules:

- The tile is `#0F766E` with a 15/64 corner radius; keep it on light and dark grounds alike.
- Leave clear space of at least a quarter of the tile's width around it.
- Smallest size 16 px. Don't recolor, outline, rotate or add a shadow to it.
- The wordmark is Inter ExtraBold (800) with -0.03em tracking, set in text beside the mark, about
  60% of the tile's height. In the app header it's 16 px bold next to the 30 px tile.

Web app icons live in `web/public/` and are linked from `web/index.html`: `favicon.svg`,
`favicon-32.png`, `apple-touch-icon.png` (180), `icon-192.png`, `icon-512.png`,
`icon-maskable-512.png` and `site.webmanifest`. The PNGs are renders of the SVGs above; if the
mark changes, render them again at the same sizes.

## Color

The app's existing palette (`web/src/index.css`), with amber named as a brand color:

| Name | Value | Use |
| --- | --- | --- |
| Teal | `#0F766E` | the tile, primary buttons, links, focus |
| Deep teal | `#0F5F58` | selected text, teal text on light grounds |
| Found amber | `#FDE68A` (edge `#D9A400`) | the found disc in the mark, search highlights |
| Ground | `#F6F5F2` | page background |
| Ink | `#18181B` | text |
| Night | `#1F1E1C` | dark grounds for the lockup |

## Type

Inter for everything you read (800 for the wordmark, 700 for titles, 400 for body), JetBrains
Mono for paths, file badges and key hints.

## Product icons

`web/src/components/icons.tsx` holds eight icons for things only this app has, drawn on Lucide's
24 px grid with its round 1.75 stroke, so they sit beside the Lucide icons used for everything
generic (close, edit, delete, chevrons). They take the same props as a Lucide icon.

| Icon | Used for |
| --- | --- |
| `BlurayDiscIcon` | a Blu-ray source (Add/Edit dialog's "This is a" picker) |
| `NasFolderIcon` | a folder source: a NAS share or a hard drive |
| `ZipArchiveIcon` | the "Inside a ZIP archive" badge |
| `AlbumIcon` | music albums (ready, not placed in the UI yet) |
| `BackupCopiesIcon` | Backup copies in the sidebar |
| `FindOnDiscIcon` | the search field |
| `AddDiscIcon` | Add disc buttons |
| `CatalogBackupIcon` | Back up, Import a catalog |

Draw new ones the same way: 24 px box, 2 px padding, round caps and joins, no fills, a disc
hub (small inner circle) where it helps say "disc".
