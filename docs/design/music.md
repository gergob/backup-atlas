# Music: tracklists, the album shelf and track details

The approved designs for showing music (December 2026), drawn after the first NAS music folder
was added to the catalog. The screens below are pictures of the mockups. They use the look in
[README.md](README.md): nothing new in colors, type or shape.

`source/music-*.dc.html` is the mockup source (design canvas format): a reference for spacing
and colors, not code to copy. The artists, albums and numbers in the mockups are made-up samples.
The header and sidebar in these screens are simplified; only the music parts are the spec.

| Album tracklist | Album shelf | Track details panel |
| --- | --- | --- |
| ![Tracklist](screens/music-tracklist.png) | ![Shelf](screens/music-shelf.png) | ![Track panel](screens/music-track-panel.png) |

## What the data is

Everything here uses what the scan already reads for audio files (`meta`: `title`, `artist`,
`album`, `track`, `duration`), plus a few things worked out from them:

- **Format** is the extension in upper case (FLAC, MP3, M4A, OGG, WAV), with the audio badge color.
- **Quality** is `size × 8 ÷ duration`, rounded to 10 kbps and shown as "~880 kbps". FLAC and WAV
  add "lossless" in the details panel. Hide it when there is no duration.
- **An album** is the audio files that share the same `album` and `artist` tags within one disc
  or folder source. Files without an album tag are not part of any album.

**Cover tiles** are generated: a rounded square in one of six muted colors picked from a hash of
the album name, with the album's initials (first letters of its first two words) in white at the
bottom left. The scan does not read embedded cover art today; that is a later step, and the tile
is the fallback when there is none.

## 1. Track details panel

The file table does not change. For an audio file the details panel shows, top to bottom:

- **Header**: cover tile (72 px), the tag title in bold, artist, album. Without a title tag, the
  file name is the title and the artist and album lines are left out.
- **Three stat tiles**: Length, Format, Size.
- **Track N of M**: shown when the file has a track number and its folder holds other tracks of
  the same album. A segmented bar with one segment per track, sized by length, the current one in
  teal; the album's total length on the right; then the two tracks before and after (number,
  title, length) with the current one in the selected color. Clicking a neighbour selects it.
- **Rows**: Quality, Modified, File (the file name in mono, when it differs from the title).
- **Where it is**: as for other files, one line per disc or folder that holds a copy, with the
  count in the heading ("Where it is · 2 copies") when there is more than one. Then Copy path.

## 2. Album tracklist

A folder turns into a tracklist when at least 80% of its files are audio and they share one album
tag. Other audio folders keep the normal table with Length, Artist and Album columns.

- **Header**: cover tile (96 px), an "ALBUM" label, the album as the page title, then artist (or
  "Various artists" when the tracks disagree), track count, total length, total size and the
  format badge. List / Grid and the edit button stay where they are.
- **Columns**: # (track number, the default sort), Title, Artist, Length, Quality, Size. Title
  shows the tag title with the file name small and mono underneath; files without a title show
  the file name only. Files that are not audio (cover.jpg, a .cue file) are listed after the
  tracks with their usual kind badge and no number.
- **Status bar**: selections and the folder total include length ("1 selected · 6:03 · 40.1 MB",
  "9 tracks · 47:12 · 312 MB").

## 3. Album shelf

Grid view in a disc or folder that is mostly audio shows albums instead of file tiles.

- **Groups**: one group per artist, sorted by name, with the album count. Albums inside sort by
  name. The meta line under the page title counts albums and artists.
- **Album card**: cover tile (square), album name, "N tracks · total length", and a format badge
  (FLAC in the audio color, others neutral; "Mixed" when the album has more than one format).
  Selection is the teal ring and tint, as for photo tiles.
- **Album details panel** (right, for the selected album): cover tile, album, artist, a summary
  line (tracks, length, size, quality), the full tracklist (number, title, length), Where it is
  with the album's folder path, and Open folder (goes to the tracklist) and Copy path.
- Double-click or Enter opens the album's folder. Tracks without an album tag are grouped at the
  end under "Not in an album", as a single card that opens a plain file list.

## NAS and other folders in the library

A catalog entry does not have to be a Blu-ray. One that was added as a folder, or that is larger
than the largest Blu-ray (128 GB), shows as a **folder source**: a slate glyph, "N files · size"
and no capacity bar or "% of BD-R" line, in the sidebar and on the Library page. Its header says
"NAS folder" where a disc says its media, and the edit button reads "Edit folder". The search
field counts them apart ("Search 5,103 files on 4 discs and 1 folder").
