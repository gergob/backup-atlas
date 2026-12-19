# Phone layout

The designs for using the catalog on a phone (December 2026), for the moment you stand at the
shelf and want to know which disc to pull. The screens below are pictures of the mockups at
390 × 844. They use the
look in [README.md](README.md): nothing new in colors, type or shape. Built; what differs is under
[As built](#as-built). Light theme only is drawn;
dark uses the same tokens as on the desktop.

`source/phone-*.dc.html` is the mockup source (design canvas format): a reference for spacing
and colors, not code to copy. The links inside it use the canvas's own file names.

## Rules

- **When**: below about 640 px wide the app switches to this layout. Nothing changes above it.
- **Bottom bar** with three tabs, Library, Search and More, replaces the sidebar. 64 px tall,
  the current tab in teal.
- **No folder tree**: tap a folder to go in; the breadcrumb (scrolls sideways) and the back
  arrow go up. The top bar shows the disc glyph and name, search and a ⋯ menu.
- **Rows have two lines**: name, then size and date (or what fits the kind). No table columns,
  no status bar, no multi-select. Sorting is one button that opens a menu.
- **Details open as a bottom sheet**, as do dialogs (edit disc, filters, save search). The disc
  name is the largest text on the details sheet.
- **Touch targets** are 44 px or more. Inputs use 16 px text so iOS does not zoom.
- **Not on the phone**: Add disc, Rescan and Add previews. A phone has no drive to scan, so
  these screens point to a computer.

## Main screens

| Library | Browse a folder | Search results | File details | More |
| --- | --- | --- | --- | --- |
| ![Library](screens/phone-main.png) | ![Browse](screens/phone-browse.png) | ![Search](screens/phone-search.png) | ![Details](screens/phone-details.png) | ![More](screens/phone-more.png) |

- **Library**: the search field, then one card per disc or folder source (glyph, name, files and
  size, capacity bar and line for discs).
- **Search results**: the field stays on top with the save (bookmark) button; the filter chips
  scroll sideways; one collapsible card per disc with preview, highlighted name, path and a
  "date · camera · size" line.
- **More**: Backup copies, Only on one disc, the saved searches, the catalog card with Back up,
  the theme choice and Sign out.

## Sign-in, folders and discs

| Sign in | Empty library | Photo grid | Inside a ZIP | Edit disc |
| --- | --- | --- | --- | --- |
| ![Sign in](screens/phone-sign-in.png) | ![Empty](screens/phone-library-empty.png) | ![Grid](screens/phone-grid.png) | ![ZIP](screens/phone-zip.png) | ![Edit](screens/phone-edit-disc.png) |

- **Photo grid**: three columns, 4:3 previews, name and "date · size".
- **Empty library** offers Import a catalog only.
- **Edit disc**: name, notes, Save and Delete.

## Search and backup copies

| Start a search | Filter: Taken | Save search | Backup copies | Only on one disc |
| --- | --- | --- | --- | --- |
| ![Start](screens/phone-search-start.png) | ![Taken](screens/phone-filters.png) | ![Save](screens/phone-save-search.png) | ![Copies](screens/phone-copies.png) | ![Single](screens/phone-single-copy.png) |

- **Start a search** (the Search tab before typing): saved searches and "Browse by kind" tiles
  that run a kind filter.
- **Filter sheets**: Taken is drawn; Kind, Camera, Size and Disc use the same sheet with their
  own options. The primary button says what it will show ("Show 128 photos").
- **Backup copies**: one card per file with a line per copy; each line opens that folder.

## Catalog and music

| Catalog backup | Import catalog | Album shelf | Album tracklist | Track details |
| --- | --- | --- | --- | --- |
| ![Backup](screens/phone-backup.png) | ![Import](screens/phone-import.png) | ![Shelf](screens/phone-shelf.png) | ![Tracklist](screens/phone-tracklist.png) | ![Track](screens/phone-track-details.png) |

- **Album shelf**: two columns of cover tiles, grouped by artist.
- **Tracklist**: number, title with the file name under it, length. Quality and size move to the
  track details sheet.
- The artists and albums are made-up samples, as in [music.md](music.md).

## As built

- **Back** (the phone's own, or a swipe) goes up a folder and closes an open sheet first. The folder is
  in the history entry's state, so a page the phone dropped in the background reopens where it was.
  Every screen keeps its scroll position.
- **Sheets** close with ✕, Back, a tap outside, or by pulling down their top edge. Every dialog of the
  app becomes a sheet below 640 px (`index.css`).
- **Catalog backup and Import** fill the screen, over the tabs: they are dialogs with the class
  `phone-page`, so turning the phone doesn't lose a checked file.
- **Details**: the disc's notes ("Blue case, shelf 2") are under its name. Open folder is there only when
  the sheet was opened from a search; each other copy is a row that opens its folder.
- **⋮** opens Edit disc, and the magnifier searches that disc.
- **Album shelf**: no sort button, it's always by artist.
- **On a computer only**, besides scanning: renaming and deleting saved searches, and everything that
  changes a backup plan (see below).

## Backup plans

Not drawn: made from the desktop design ([backup-planning.md](backup-planning.md)) with this layout's parts,
to check at the burner or the shelf what goes on a disc (`components/phone/PhonePlan.tsx`).

- **More** has a Backup plans section, one row per plan with the discs still to burn ("12 to go").
- **A plan**: how much is offsite, then one card per suggested disc (or run of discs that one set fills)
  with its bar and sets. A tap on the card opens the disc, a tap on the bar a sheet with what's on it.
- **A disc**: its folders as two-line rows; a folder that goes only partly opens up to its files, with
  **Show all N files** in a sheet. The arrows in the top bar go to the previous and next disc. Copy paths,
  List (CSV) and Add discs to plan are there too.
- **On a computer only**: the plan's settings (name, rules, margin, media, its list of discs), the printed label
  and where the source is on the computer that burns. Backup sets, Backup status and New plan open by their
  URL, in their narrow desktop form. A window made narrow keeps what was typed on a plan's page.
