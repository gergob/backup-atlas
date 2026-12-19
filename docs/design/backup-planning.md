# Backup planning: plans, backup sets and suggested discs

The designs for planning backups of a large folder source (a NAS share of 4 to 30 TB) onto
Blu-ray discs or flash drives, from a brainstorm in December 2026. `source/backup-plan-*.dc.html` is the mockup source
(design canvas format), a reference for spacing and colors, not code to copy. The screens use
the look in [README.md](README.md): nothing new in colors, type or shape. Names, sizes and counts
in the mockups are made-up samples.

## The idea

A small business (or a home) keeps everything on a NAS and follows 3-2-1. The discs or flash
drives are the offsite copy. Backup Atlas already knows what is on the NAS (a scanned folder
source) and what is on every disc (scanned discs), so it can answer:

- What is not on an offsite disc yet?
- How many discs would the rest take on BD-R 25, M-DISC 50, BD-XL 100 or 256 GB flash drives?
- What should go on the next disc, keeping each person's and each project's files together?

**The app only plans.** It never reads file contents, never writes, zips or burns anything. The
admin burns discs with their own tool (Nero Burning ROM on Windows), scans them as usual, and
adds them to the plan. A plan is a suggestion: the admin can burn something else, and the plan
follows what was really burned.

**One admin.** One login, as today. The whole company's state is on one page; read-only logins
for colleagues could come later without changing anything here.

## Words

| Word | Meaning |
| --- | --- |
| **Source** | A folder source in the catalog (`discs.kind = 'folder'`), e.g. the NAS scanned from `Z:\`. |
| **Plan** | One copy of one source onto one kind of media: a name, the source, rules, media and packing settings, and the discs added to it. Several plans can exist, e.g. "Offsite copy 2026" on M-DISC and "Second copy" on flash drives over the same source. |
| **Backup set** | A logical group of folders in the source: one project, one person's folder, the ebooks. Made by the plan's rules. The unit the planner packs. |
| **Covered** | A source file that is on a disc added to the plan (see Matching). |
| **Suggested disc** | One disc the planner proposes: which sets (or parts of a set) go on it. Recalculated after every change; never stored. |

## 1. New plan

Backup › **New plan**, a wizard with four steps (`source/backup-plan-new.dc.html` shows step 1):

1. **Source.** "Which scanned source should this plan protect?" Lists the folder sources in the
   catalog with path, size, file count and scan date, plus **Scan a new folder** (the existing
   Add disc dialog with "Folder" preselected). Plan name, and a rescan reminder (weekly by
   default): the plan is only as fresh as the last scan.
2. **Backup sets.** The rules (see 2), prefilled with one rule: "one set per folder" for the top
   level of the source.
3. **Media and packing.** Media profile, safety margin, split threshold (see 3).
4. **Review.** The media simulation and the first suggested discs; Create plan.

Everything chosen here can be changed later from the plan page (Plan settings).

## 2. Backup sets

Page Backup › **Backup sets** (`source/backup-plan-sets.dc.html`), per plan.

- **Rules**, applied in order; a folder joins the first rule that matches:
  - **One set per folder** under a path: `/Projects/*` makes each project its own set, named
    after its folder ("Project Harbor 2026" from `2026-Harbor` is a rename the admin can make).
  - **One set** for a path: `/Library/Ebooks`.
  - Each rule has a split mode: **Keep whole** (default; people and projects) or **May split to
    fill gaps** (big, loose collections such as Company events). See 3.
  - Optional per rule: **Plan when closed**, for projects: the set is left out of suggestions
    until the admin marks it closed, so a project in progress is not burned half done.
- **Always skip**: name patterns left out of every set and every count. Defaults: `@eaDir`,
  `#recycle`, `.DS_Store`, `Thumbs.db`, `desktop.ini`, `*.tmp`. The admin can add paths
  (`/Scratch`).
- **Not in any set yet**: folders a rescan found that no rule covers or that a rule just turned
  into a new set, with size and file count. Actions: **Add as new set** / **Make it a set**, or
  **Skip folder** (adds it to Always skip). A new set waits here until confirmed, so nothing new
  joins a plan unseen. Shown as a count in "Needs attention" on the status page.
- Files in the source root and in folders no rule covers, once confirmed, form a set named after
  their folder.

## 3. The plan: media simulation and suggested discs

Page Backup › **Plan: <name>** (`source/backup-plan-plan.dc.html`).

### Media profiles

A small list the admin can edit (Add media): label, usable bytes, optional price per unit.
Defaults, using the standard user-data capacities:

| Media | Usable bytes |
| --- | --- |
| BD-R 25 GB | 25,025,314,816 |
| BD-R DL 50 GB / M-DISC BD DL 50 GB | 50,050,629,632 |
| BD-XL 100 GB | 100,103,356,416 |
| BD-XL 128 GB | 128,001,769,472 |
| Flash drive 256 GB | 256,000,000,000 (edit to the drive's real size) |

`web/src/lib/discs.ts` keeps its nominal sizes for the Library's "N% of BD-R" line; the profiles
are separate.

### Packing settings

- **Safety margin**, default 1%: kept free on each disc for the file system (UDF) and rounding
  of files to 2 KB sectors. Each file counts as its size rounded up to 2,048 bytes.
- **Split threshold**, default 3 GB: how much space a disc may leave empty rather than split a
  set. See the rules below.

### Simulate media

A table over the bytes not covered yet: for each media profile, usable size, **units needed**,
**average fill**, units for a second copy (×2), and cost when a price is set ("add price"
otherwise). The plan's current media is selected; picking another changes the plan's media
(confirm first when discs are already added on another media). Nothing else changes.

### Packing rules

The planner works on the files not covered yet, per set, in this order:

1. **A Keep whole set that fits on one disc is never split.** Sets are blocks; place the
   biggest first, each on the first suggested disc it fits on (first fit decreasing), else on a
   new disc.
2. **Gaps are filled from May split sets.** When a disc has more free space than the split
   threshold, it is topped up with files from May split sets, in path order, cutting at folder
   boundaries where possible and at file boundaries otherwise.
3. **A disc may stay that empty only when nothing can fill it.** If no May split set has files
   left and no whole set fits, the disc keeps its free space and the suggestion says so
   ("2.3 GB left free so Eva is not split").
4. **A set bigger than one disc is split** (it has to be), at folder boundaries, into as few
   discs as possible, in path order; the last part is a block like any other.
5. A single file bigger than the media can't be planned: it's listed under the plan as "too big
   for this media" with the media that would fit it.

As built (`server/src/packing.ts`): the full parts of sets bigger than a disc come first, then the
discs with whole sets, then what's left of the May split sets. A set placed later goes on the discs
with whole sets first, and into the gaps of the big sets' discs only when it fits nowhere else. A big
set takes the fewest discs possible, and is cut inside a folder only when cutting between folders
would cost a disc more. A file that doesn't fit in a gap is passed over for the next one that does.

Suggestions are recalculated whenever the plan, its rules, the source scan or its discs change,
and are never stored. Small changes in the input may move sets between suggested discs; that's
fine because nothing is stored until a real disc is added.

### Suggested next discs

A list under the simulation, numbered after the last disc in the plan (disc 171, 172...): the highest
number in its discs' names after the label prefix (`BA-170`), or how many there are if that's more. Each
row: disc number, its sets, "45.9 of 46.6 GB · 98%", a bar split by set (each set keeps one color
from its id), a legend with sizes, a note when a set continues on the next disc or space is left
free, and **Show disc**. Sets bigger than a disc collapse into one row ("Disc 174–200: Project
Harbor 2026, 27 discs").

The bar and the button (`source/backup-plan-bar-tooltip.dc.html`):

- A collapsed row's button says **Show discs**, not "Show disc 174": it opens the first disc of
  the range, and the disc page's arrows step through the rest. Every button then reads the same.
- Hovering (or focusing) a disc's bar shows one card for the whole disc: the disc number and media,
  one line per set with its color, file count and size, the free space, and "Used 90 of 91 GB · 98%"
  with the safety margin kept. It opens above the bar so it doesn't hide the legend.

As built (`DiscBar` in `web/src/components/DiscParts.tsx`): the card of a collapsed row has the set over all
of its discs and the space on average ("about"). Sets past the 12 the server lists are one line, "and 5 smaller
sets". On a phone the same card is a sheet, opened by tapping the bar.

## 4. A suggested disc

Page **Disc 171** under the plan (`source/backup-plan-disc.dc.html`): what the admin needs to
build the disc in Nero.

- Title "Disc 171: Anna, Bence and Ebooks", meta "Suggested disc · M-DISC BD DL 50 GB · 45.9 GB,
  98% full", and a suggested label `BA-171` (plan prefix plus number; editable in Plan settings).
- **What goes on this disc**: the folders (or, for a split set, the folder ranges) with set,
  file count and size; which scan they come from.
- **Copy folder paths** (one per line, as the source shows them, e.g. `Z:\Users\anna`),
  **Export list (CSV)** (every file: path, size, modified), **Print case inserts**, for a CD case
  (a 12 × 12 cm front and a 15.1 × 11.8 cm back with both spines, on one portrait page; its back
  also in two columns of smaller text, about 60 folders instead of 19) or a DVD case
  (one 27.3 × 18.3 cm cover around it, landscape). The front has the label, disc number, sets and date;
  the back every folder on the disc with its size, and the scan it comes from; the spines the label and
  disc number. Cut along the outline, fold along the dashed lines.
- The steps outside the app: burn in Nero, scan the disc, Add discs to plan.

As built (`server/src/suggestedDisc.ts`): the list has the highest folders that go on the disc with
everything in them. Where only some of a folder goes (a set that was cut, files already on another disc,
one too big, a path the plan skips), it has the files, and the copied list has them one by one. Names the plan skips
(`Thumbs.db`) don't cut a folder up; the page says they come along. When two things on the list have the same
name, the page says to make their folders on the disc first. It says so too for files that go
without their whole folder: a lone file at the top of a disc can't be matched later. A browser never tells where a folder is, so the
admin types it once (`Z:\`, `\\nas\office`); it's kept with the plan. The CSV's sizes are the files' own.
The page's number is the disc's place in the suggestions, so it's gone once that disc is in the plan.

**Which files go on it** (`source/backup-plan-disc-files.dc.html`, `-many`, `-all`). A row for a folder
of which only some files go on the disc says which ones:

- The row opens up, and is open at first: under it, one row per file (kind badge, name, modified date, size
  in the Size column), sorted by name like the copied list. Whole folders stay one row.
- Up to 8 files: all of them. More: the first 5, then **Show all N files** (with "407 more, by name"),
  which opens a dialog with the whole list: a name filter, name, modified and size, **Copy these paths**
  (with a filter typed, only the files it finds).
- The note under the path has the count and, where the plan knows, where the others go: "412 of the 1,280
  files in it, the other 868 go on Disc 8", "274 more go on 126 other discs" when there are many discs or
  some of the files are on none.

The list comes with the page (`list` and `rest` of a row), so the dialog has nothing to fetch. The phone
has the same page: see [phone.md](phone.md#backup-plans).

## 5. Add discs to a plan

The **Add discs to plan** dialog (`source/backup-plan-add-discs.dc.html`), from the plan page,
the status page or a disc's own page.

- Left: discs in the catalog that are in no plan, newest first, with scan date and size.
  Checkboxes. Folder sources come last, as a flash drive is scanned as one; what a plan protects
  isn't offered.
- Right: for the selected disc, **what it covers**: each set it touches with the share covered
  before and after, and the bytes that match nothing in the source. A warning lists files that
  look like source files but differ (same path and name, other size), e.g. changed after the
  plan was made; they stay uncovered.
- A line on what changes: covered and burned-but-not-offsite totals, before and after.
- **Add N discs to plan** confirms. Nothing counts until then: a scanned disc on its own does
  not change any plan.
- A disc belongs to at most one plan, so one disc never counts as two copies. **Remove from
  plan** on the disc's page undoes it; the disc stays in the catalog.

### Matching

A source file is covered by a disc in the plan when the disc has a file with the same name
(ignoring case, as in `duplicates.ts`) and size **and** the disc's path is the end of the
source path. A disc burned from `Z:\Users\anna` holds `anna/2024/a.jpg` or `Users/anna/2024/a.jpg`;
both match `Users/anna/2024/a.jpg` in the source. A path match with another size is "differs".
Files inside ZIPs on the disc count too (`archive_id`), matched by their path inside the ZIP.
Name and size alone (no path) are not enough: the same `IMG_0001.JPG` exists in many folders.

As built (`server/src/matching.ts`): each folder at the top of the disc is compared with every source
folder of that name. The one with the most matches is where it came from. Folders that match more than
half as well, with files of the same date, are copies of it and are covered too; any other folder only gets disc files not matched
yet, so one person's `2024/IMG_0001.JPG` never counts for another's. Files lying at the top of the
disc have only a name and size to go by: they count in the source's root, beside the folder the
disc's other folders came from, or when at least two of them are together in one source folder. Every
ZIP on the disc is matched the same way, as if it were a disc. A ZIP in the source is one file: its
contents aren't matched. Skipped files never count, and a
skipped folder is never taken as the place a disc came from.

## 6. Backup status

Page Backup › **Backup status** (`source/backup-plan-status.dc.html`), the home of the feature,
one plan at a time (a plan picker when there are several).

- Meta line: source, scan date, total size, number of sets.
- **Four stat tiles**: Protected offsite (share and bytes of the source covered by discs marked
  offsite, with a bar), Burned, still here (covered by discs in the plan that aren't offsite),
  Not backed up (bytes, sets, and the oldest change waiting, by `modified`), Discs in the plan
  (with media and "about N more" from the suggestions).
- **Backup sets** table, least protected first: set, size, protected offsite bar and percent,
  discs, status ("protected", "37 GB waiting", "on suggested disc 171", "new, waiting").
- **Needs attention**: new folders not in any set; the next suggested disc; discs burned but not
  offsite; discs not checked for 3 years (from a "last checked" date, a later idea, hidden until
  it exists); "the last scan is N days old" when past the rescan reminder.

As built (`server/src/status.ts`): a set's status is "protected", "burned, still here", "new, not confirmed",
"in progress" (planned once it's closed), "on suggested disc 171" when the next suggested disc takes all that's
left of it, or else "37 GB waiting". Files too big for the plan's media are in Needs attention too.

### Offsite

Each disc in a plan has a state: **in the plan** (added, at the office) or **offsite** with an
optional location ("Bank box 2") and date. **Mark as offsite** works on one or several discs.
"Protected" means covered by an offsite disc.

## Sidebar

Under the Library, above Tools, a **BACKUP** section: Backup status ("82% offsite"), Backup sets
("42 sets"), and one item per plan ("Plan: Offsite copy 2026", "64 to go"), plus New plan. Hidden
until a folder source exists.

## Data

New tables, one migration (the existing ones stay as they are):

```sql
CREATE TABLE media_profiles (
  id INTEGER PRIMARY KEY, label TEXT NOT NULL, usable_bytes INTEGER NOT NULL,
  price_cents INTEGER, position INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE backup_plans (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL,
  source_id INTEGER NOT NULL REFERENCES discs(id) ON DELETE CASCADE,
  media_id INTEGER NOT NULL REFERENCES media_profiles(id),
  margin_pct REAL NOT NULL DEFAULT 1,
  split_slack_bytes INTEGER NOT NULL DEFAULT 3000000000,
  label_prefix TEXT NOT NULL DEFAULT 'BA-',
  source_root TEXT NOT NULL DEFAULT '',     -- where the source is on the computer that burns (migration 7)
  skip TEXT NOT NULL DEFAULT '[]',          -- JSON list of name patterns and paths
  rescan_days INTEGER NOT NULL DEFAULT 7,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE backup_rules (
  id INTEGER PRIMARY KEY,
  plan_id INTEGER NOT NULL REFERENCES backup_plans(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  path TEXT NOT NULL,                       -- 'Projects' (folder inside the source)
  mode TEXT NOT NULL CHECK (mode IN ('each', 'one')),
  name TEXT NOT NULL DEFAULT '',
  split TEXT NOT NULL DEFAULT 'whole' CHECK (split IN ('whole', 'may_split')),
  when_closed INTEGER NOT NULL DEFAULT 0
);
-- What was decided about a set, by its folder: confirmed, renamed, closed, skipped.
CREATE TABLE backup_sets (
  id INTEGER PRIMARY KEY,
  plan_id INTEGER NOT NULL REFERENCES backup_plans(id) ON DELETE CASCADE,
  path TEXT NOT NULL, name TEXT NOT NULL DEFAULT '',   -- '' for the folder's name
  origin TEXT NOT NULL CHECK (origin IN ('rule', 'folder', 'loose')),
  state TEXT NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'closed', 'skipped')),
  UNIQUE (plan_id, path)
);
CREATE TABLE plan_discs (
  disc_id INTEGER PRIMARY KEY REFERENCES discs(id) ON DELETE CASCADE,  -- one plan per disc
  plan_id INTEGER NOT NULL REFERENCES backup_plans(id) ON DELETE CASCADE,
  added_at TEXT NOT NULL DEFAULT (datetime('now')),
  offsite_at TEXT, location TEXT NOT NULL DEFAULT ''
);
```

How sets work, as built: creating a plan or changing its rules confirms the sets those rules make;
folders found by a later rescan have no row in `backup_sets` and wait until confirmed. Files lying
directly in a folder that also has sets below it form a set of their own (`origin = 'loose'`), which
never takes in new folders beside them. Skipping a folder adds its path to the plan's `skip` list;
skipped loose files are a row with state `skipped`. A folder with other sets
inside can't be skipped in one go. Rule changes never confirm folders that were already waiting. A new rule is
placed before the first rule about a folder above it, which would take its folders. Deleting a rule
puts its folders back under "Not in any set yet", and the names given to them are kept in case the rule returns.

Coverage is worked out on the server (`server/src/coverage.ts`) from the matches of each disc with the
source, which are cached until one of the two is scanned again. Suggestions (`server/src/suggestions.ts`) are worked
out each time, as that takes a fraction of a second. Backup, CSV export and
import carry the new tables (`server/src/backup.ts`).

## Scale

A 30 TB NAS can hold a few million files. Two existing limits matter and come first:

- **Rescan**. A plan needs a fresh scan of the source, and deleting and
  re-adding a folder source would drop the plan's link to it. Rescan replaces the entries of a
  source in place, keeping its id, notes and previews, and shows what was added, removed and
  changed.
- **Big scans**: a source of millions of entries is sent in parts, not one
  request.

The packing itself runs on set and folder totals (thousands of blocks), not on files, except for
the folder or file cuts of May split sets and the per-file 2 KB rounding, which is summed per
folder once per scan.

## Later

Not part of this round: the app preparing the data itself (ZIPs, recovery files, a staging
folder), server-side scanning of a mounted share on a schedule (backlog item 11), mixed media in
one plan, disc health checks ("last checked" dates), read-only logins for colleagues.
