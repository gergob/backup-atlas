# UI redesign

The approved look for Backup Atlas, from the December 2026 design round. The screens below are
pictures of the mockups in `source/`; names and numbers in all of them are made up.

| Browse a disc | Search across discs | File details |
| --- | --- | --- |
| ![Browse](screens/browse.png) | ![Search](screens/search.png) | ![Details](screens/details.png) |

The second round (backup copies, photo previews, search filters, catalog backup and import) is in
[catalog-tools.md](catalog-tools.md).
Music (album tracklists, the album shelf, the track details panel and folder sources such as a
NAS) is in [music.md](music.md).
The phone layout (bottom tabs, two-line rows, details as a bottom sheet) is in [phone.md](phone.md).
Backup planning (plans, backup sets, the media simulator and suggested discs) is in
[backup-planning.md](backup-planning.md).

`source/*.dc.html` is the mockup source. It only renders in the design canvas, so treat it as a
reference for exact spacing and colors, not as code to copy.

## Look

A warm off-white ground, white cards, and one teal accent. Calm and dense, like a good file
manager, with color used only to carry meaning (disc identity, file kind, selection).

### Colors (light)

| Token | Value | Use |
| --- | --- | --- |
| background | `#F6F5F2` | page ground, sidebar |
| card | `#FFFFFF` | header, tables, panels |
| border | `#E7E5E0` (dividers `#EFEDE8`, row lines `#F3F1EC`) | |
| foreground | `#18181B` | text |
| muted text | `#6B6A72` | secondary text, column headers |
| primary | `#0F766E` (hover `#115E59`) | Add disc, links, focus ring |
| selected | `#E6F2F0` bg, `#0F5F58` text | selected rows, current folder |
| search highlight | `#FDE68A` | matched text in results |

Dark mode follows the system setting with the same roles (dark neutral ground, teal `oklch(0.72
0.11 182)` primary). Keep text at 4.5:1 contrast or better.

### Type

Inter (falls back to the system UI font), `JetBrains Mono` or the system mono for paths, file
badges and keyboard hints. Sizes: page title 26 px bold, tight tracking; body 14 px; meta and
column headers 12 to 13 px; numbers use `tabular-nums`.

### Shape

Radius 10 px for buttons and inputs, 12 to 14 px for cards and the table container. Header 60 px.
Table rows about 48 px with a 30 px kind badge.

## Pieces

- **Header**: the Backup Atlas mark (see [docs/brand](../brand/README.md)), app name, a wide search field that shows
  "Search N files on M discs" and a `/` key hint (pressing `/` focuses it, Esc clears), the
  primary Add disc button, and an outlined sign-out icon button.
- **Library sidebar**: "LIBRARY" label with disc count and total size. Each disc is a card with a
  disc glyph in the disc's own color, name, "N files · size", and a capacity bar with
  "88% of BD-R DL 50 GB". The capacity is the smallest Blu-ray that fits: BD-R 25, BD-R DL 50,
  BD-XL 100, BD-XL 128 GB (decimal GB). The current disc's card is white with a border and holds
  its folder tree; the current folder is highlighted in the selected color.
- **Folder header**: breadcrumb starting at Library, the folder name as the page title, and a meta
  line ("on disc · media · scanned date · N items, size"). Edit disc is an outlined button.
- **File table**: in a rounded white card. Columns Name, Kind, Size, Modified. Each name has a
  tinted badge with the extension (archive amber, image violet, video rose, audio sky, document
  green, disk image slate, other stone), folders show a folder icon. Size shows a small bar
  relative to the largest item in the folder. The "List / Sizes" toggle in the mockup is a later
  idea; leave it out for now.
- **Status bar**: selection chip ("1 selected · 22 GB"), item count and size, and the selected
  file's full path in mono.
- **Search**: a results page instead of the folder view. Title "N files match "q"", then one card
  per disc (disc glyph, name, match count) listing the matches with the matched text highlighted,
  the folder path in mono, size, date, and an "Open folder" link. Enter or double-click opens.
- **Library overview**: when no disc is picked, a grid of disc cards with totals. With no discs,
  an empty state with an Add your first disc button.
- **Sign-in**: a centered white card with the logo tile.

## More data per file

Collected during the scan in the browser; still only metadata is sent to the server.

- **Photos** (JPEG, HEIC, TIFF, camera RAW): date taken, camera make and model, lens, exposure
  (shutter, aperture, ISO), width and height. Read from the EXIF block at the start of the file.
- **Videos** (MP4, MOV, MKV and the like): length, width and height. Read from the container
  header, or by loading the file's metadata in a `<video>` element.
- **Audio** (MP3, FLAC, M4A, OGG): length, artist, album, title, track number.
- **ZIP archives**: the list of files inside (path, size, modified), read from the ZIP's central
  directory at the end of the file, so the whole archive is not read. These become browsable as a
  folder ("Inside a ZIP archive" badge) and are found by search.

Shown in the **file details panel** on the right of the browse view for the selected file (kind,
size, the fields above, which disc it is on, its full path with Copy path), and as extra table
columns (Taken, Camera, Size in px or Length) when a folder is mostly photos or videos.
