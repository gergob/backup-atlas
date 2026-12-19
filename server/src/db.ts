import fs from 'node:fs'
import path from 'node:path'
import Database from 'better-sqlite3'

// One SQLite file holds the whole catalog. In Docker it lives on a mounted volume.
export const dataDir = process.env.DATA_DIR ?? path.resolve('data')
fs.mkdirSync(dataDir, { recursive: true })
export const dbPath = path.join(dataDir, 'catalog.db')

// The container doesn't run as root, so a folder made by an older version may not be writable.
for (const file of [dataDir, dbPath]) {
  try {
    if (fs.existsSync(file)) fs.accessSync(file, fs.constants.W_OK)
  } catch {
    const owner = `${process.getuid?.()}:${process.getgid?.()}`
    console.error(`Can't write to ${file}. Make the catalog folder on the host belong to the app: sudo chown -R ${owner} data`)
    process.exit(1)
  }
}

// Every connection goes through here. A database file can carry its own code (triggers, views): don't let
// that call anything that isn't known to be harmless.
export function connect(file: string, options?: Database.Options) {
  const conn = new Database(file, options)
  conn.pragma('trusted_schema = OFF')
  // As a file it can't be cut short in a folder that Docker on a Mac shares, and then saving a scan fails. It only
  // holds what changes in the temporary tables; the tables themselves stay on disk (SQLITE_TMPDIR).
  conn.pragma('temp.journal_mode = MEMORY')
  return conn
}

function open(file: string) {
  const conn = connect(file)
  conn.pragma('journal_mode = WAL')
  conn.pragma('foreign_keys = ON')
  return conn
}

// A live binding: importing modules always see the current connection, also after an import
// replaced the catalog file (reopen).
export let db = open(dbPath)

// Bumped on every change to discs or entries, so derived results can be cached until then.
export let catalogVersion = 0
// Pass the one source whose entries changed, or 'no entries' for a change to names and the like, so
// what was worked out from the entries of the other sources can be kept.
export const catalogChanged = (entriesOf: number | 'any' | 'no entries' = 'any') => {
  catalogVersion++
  if (entriesOf === 'any') anyEntries = catalogVersion
  else if (entriesOf !== 'no entries') entriesChanged.set(entriesOf, catalogVersion)
}

let anyEntries = 0
const entriesChanged = new Map<number, number>()
// The version of the catalog in which a source's entries last changed.
export const entriesVersion = (discId: number) => Math.max(anyEntries, entriesChanged.get(discId) ?? 0)

// Each migration runs once, in order. Add new ones to the end; never edit old ones.
const migrations: string[] = [
  `
  CREATE TABLE discs (
    id          INTEGER PRIMARY KEY,
    name        TEXT    NOT NULL,
    notes       TEXT    NOT NULL DEFAULT '',
    file_count  INTEGER NOT NULL DEFAULT 0,
    dir_count   INTEGER NOT NULL DEFAULT 0,
    total_bytes INTEGER NOT NULL DEFAULT 0,
    scanned_at  TEXT    NOT NULL DEFAULT (datetime('now'))
  );

  -- Every file and folder on every disc. parent_id is NULL for items in the disc root.
  CREATE TABLE entries (
    id        INTEGER PRIMARY KEY,
    disc_id   INTEGER NOT NULL REFERENCES discs(id) ON DELETE CASCADE,
    parent_id INTEGER REFERENCES entries(id) ON DELETE CASCADE,
    name      TEXT    NOT NULL,
    path      TEXT    NOT NULL,           -- full path inside the disc, e.g. "Photos/2024/img.jpg"
    is_dir    INTEGER NOT NULL DEFAULT 0,
    size      INTEGER NOT NULL DEFAULT 0, -- bytes; for folders, the total of everything inside
    modified  INTEGER                     -- last-modified time, ms since epoch
  );
  CREATE INDEX entries_disc_parent ON entries(disc_id, parent_id);

  -- Full-text index over file names. The trigram tokenizer matches any part of a name,
  -- so searching "lord" finds "The.Lord.of.the.Rings.mkv".
  CREATE VIRTUAL TABLE entries_fts USING fts5(
    name, content='entries', content_rowid='id', tokenize='trigram'
  );
  CREATE TRIGGER entries_ai AFTER INSERT ON entries BEGIN
    INSERT INTO entries_fts(rowid, name) VALUES (new.id, new.name);
  END;
  CREATE TRIGGER entries_ad AFTER DELETE ON entries BEGIN
    INSERT INTO entries_fts(entries_fts, rowid, name) VALUES ('delete', old.id, old.name);
  END;
  CREATE TRIGGER entries_au AFTER UPDATE OF name ON entries BEGIN
    INSERT INTO entries_fts(entries_fts, rowid, name) VALUES ('delete', old.id, old.name);
    INSERT INTO entries_fts(rowid, name) VALUES (new.id, new.name);
  END;
  `,
  `
  -- ON DELETE CASCADE on parent_id looks up children by parent_id alone; without this index,
  -- deleting a large disc scans the whole table once per deleted row.
  CREATE INDEX entries_parent ON entries(parent_id);
  `,
  `
  -- A ZIP whose contents were listed during the scan is a file with children (is_archive).
  -- Everything listed from inside it points back at it with archive_id.
  ALTER TABLE entries ADD COLUMN is_archive INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE entries ADD COLUMN archive_id INTEGER;
  -- Details read from the file during the scan. taken (ms since epoch) is a column so it can be
  -- sorted; the rest (camera, size in px, length, audio tags...) is a JSON object.
  ALTER TABLE entries ADD COLUMN taken INTEGER;
  ALTER TABLE entries ADD COLUMN meta TEXT;
  -- Files inside archives are counted apart from the files on the disc itself.
  ALTER TABLE discs ADD COLUMN archive_file_count INTEGER NOT NULL DEFAULT 0;
  `,
  `
  -- File extension in lower case ("jpg"), '' for folders and names without one. Kind filters and
  -- the backup-copies page group files by it.
  ALTER TABLE entries ADD COLUMN ext TEXT NOT NULL DEFAULT '';
  UPDATE entries SET ext = lower(substr(name, length(rtrim(name, replace(name, '.', ''))) + 1))
    WHERE is_dir = 0 AND length(rtrim(name, replace(name, '.', ''))) > 1;
  CREATE INDEX entries_ext ON entries(ext);
  CREATE INDEX entries_taken ON entries(taken);
  -- Copies of a file on other discs: same name (any case) and size.
  CREATE INDEX entries_copies ON entries(size, name COLLATE NOCASE) WHERE is_dir = 0;
  -- Previews are uploaded by path after the disc is saved.
  CREATE INDEX entries_disc_path ON entries(disc_id, path);

  -- Small previews made in the browser during the scan (WebP, 320 px on the long side).
  CREATE TABLE thumbnails (
    entry_id INTEGER PRIMARY KEY REFERENCES entries(id) ON DELETE CASCADE,
    data     BLOB    NOT NULL,
    width    INTEGER,
    height   INTEGER
  );

  -- A search kept in the sidebar: its text and filters (JSON), never its results.
  CREATE TABLE saved_searches (
    id         INTEGER PRIMARY KEY,
    name       TEXT NOT NULL,
    query      TEXT NOT NULL DEFAULT '',
    filters    TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- Small app state, e.g. when the catalog was last backed up.
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `,
  // 5: a source is a Blu-ray disc or a folder (a NAS share, a hard drive). Anything larger than
  // the largest Blu-ray (128 GB) can only have been a folder.
  `
  ALTER TABLE discs ADD COLUMN kind TEXT NOT NULL DEFAULT 'disc' CHECK (kind IN ('disc', 'folder'));
  UPDATE discs SET kind = 'folder' WHERE total_bytes > 128000000000;
  `,
  // 6: backup planning (docs/design/backup-planning.md). A plan is one copy of one source onto one
  // kind of media. Which folders form a set is worked out from the rules (planning.ts).
  `
  CREATE TABLE media_profiles (
    id           INTEGER PRIMARY KEY,
    label        TEXT    NOT NULL,
    usable_bytes INTEGER NOT NULL,
    price_cents  INTEGER,
    position     INTEGER NOT NULL DEFAULT 0
  );
  INSERT INTO media_profiles (label, usable_bytes, position) VALUES
    ('BD-R 25 GB', 25025314816, 1),
    ('BD-R DL 50 GB', 50050629632, 2),
    ('M-DISC BD DL 50 GB', 50050629632, 3),
    ('BD-XL 100 GB', 100103356416, 4),
    ('BD-XL 128 GB', 128001769472, 5),
    ('Flash drive 256 GB', 256000000000, 6);

  CREATE TABLE backup_plans (
    id                INTEGER PRIMARY KEY,
    name              TEXT    NOT NULL,
    source_id         INTEGER NOT NULL REFERENCES discs(id) ON DELETE CASCADE,
    media_id          INTEGER NOT NULL REFERENCES media_profiles(id),
    margin_pct        REAL    NOT NULL DEFAULT 1,          -- kept free on each disc
    split_slack_bytes INTEGER NOT NULL DEFAULT 3000000000, -- what a disc may leave empty
    label_prefix      TEXT    NOT NULL DEFAULT 'BA-',
    skip              TEXT    NOT NULL DEFAULT '[]',       -- JSON list: names ("*.tmp") and paths ("/Scratch")
    rescan_days       INTEGER NOT NULL DEFAULT 7,
    created_at        TEXT    NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX backup_plans_source ON backup_plans(source_id);

  -- Applied in order of position; a folder joins the first rule that matches.
  CREATE TABLE backup_rules (
    id          INTEGER PRIMARY KEY,
    plan_id     INTEGER NOT NULL REFERENCES backup_plans(id) ON DELETE CASCADE,
    position    INTEGER NOT NULL,
    path        TEXT    NOT NULL,           -- a folder in the source: 'Projects', '' for the root
    mode        TEXT    NOT NULL CHECK (mode IN ('each', 'one')),
    name        TEXT    NOT NULL DEFAULT '',
    split       TEXT    NOT NULL DEFAULT 'whole' CHECK (split IN ('whole', 'may_split')),
    when_closed INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX backup_rules_plan ON backup_rules(plan_id);

  -- What was decided about a set, by its folder: confirmed, renamed, closed. origin is where the set
  -- comes from: a rule, or a folder no rule covers, whole ('folder') or only its own files ('loose').
  CREATE TABLE backup_sets (
    id      INTEGER PRIMARY KEY,
    plan_id INTEGER NOT NULL REFERENCES backup_plans(id) ON DELETE CASCADE,
    path    TEXT    NOT NULL,
    name    TEXT    NOT NULL DEFAULT '',    -- '' for the usual name
    origin  TEXT    NOT NULL CHECK (origin IN ('rule', 'folder', 'loose')),
    state   TEXT    NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'closed', 'skipped')),
    UNIQUE (plan_id, path)
  );

  CREATE TABLE plan_discs (
    disc_id    INTEGER PRIMARY KEY REFERENCES discs(id) ON DELETE CASCADE, -- one plan per disc
    plan_id    INTEGER NOT NULL REFERENCES backup_plans(id) ON DELETE CASCADE,
    added_at   TEXT    NOT NULL DEFAULT (datetime('now')),
    offsite_at TEXT,
    location   TEXT    NOT NULL DEFAULT ''
  );
  CREATE INDEX plan_discs_plan ON plan_discs(plan_id);
  `,
  // Where the source is on the computer that burns the discs, such as 'Z:\'. '' when it wasn't said.
  "ALTER TABLE backup_plans ADD COLUMN source_root TEXT NOT NULL DEFAULT ''",
]

export const SCHEMA_VERSION = migrations.length

// Brings a database up to date: the catalog itself, or a copy being imported.
export function migrate(target: Database.Database = db, log = true, upTo = migrations.length) {
  const current = target.pragma('user_version', { simple: true }) as number
  for (let v = current; v < upTo; v++) {
    target.transaction(() => {
      target.exec(migrations[v])
      target.pragma(`user_version = ${v + 1}`)
    })()
    if (log) console.log(`Applied database migration ${v + 1}`)
  }
}

// Triggers and views in a database that our own migrations didn't put there.
export function foreignCode(target: Database.Database): string[] {
  type Row = { name: string; sql: string }
  const list = (conn: Database.Database) =>
    conn.prepare("SELECT name, sql FROM sqlite_master WHERE type NOT IN ('table', 'index')").all() as Row[]
  const reference = connect(':memory:')
  try {
    migrate(reference, false, target.pragma('user_version', { simple: true }) as number)
    const ours = new Map(list(reference).map((r) => [r.name, r.sql]))
    return list(target).filter((r) => ours.get(r.name) !== r.sql).map((r) => r.name)
  } finally {
    reference.close()
  }
}

// Closes the catalog, runs `swap` (which may replace the file), and opens it again.
export function reopen(swap: () => void) {
  db.pragma('wal_checkpoint(TRUNCATE)')
  db.close()
  try {
    swap()
  } finally {
    db = open(dbPath)
    migrate()
    catalogChanged()
  }
}
