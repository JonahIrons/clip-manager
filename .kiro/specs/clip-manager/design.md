# Design Document: Clip Manager

## Overview

Clip Manager is a local desktop application (Electron + React + TypeScript) that turns a folder of raw game-capture files into a browsable, searchable, taggable clip library. It indexes a watched library root, detects which game each clip belongs to, parses the human-written description in the filename into a real title, resolves a trustworthy capture date, lets the user tag clips and record which people appear, and presents everything in a virtualized thumbnail grid.

From the grid the user opens a built-in player to watch a clip, favorite or rate it, drop timestamped markers on the good parts, and trim-and-export a shareable cut. A statistics view summarizes the library by game, by person, over time, by storage, and by capture tool.

The library lives on a roaming exFAT external SSD (`E:\OBS Recordings` on Windows), so all portable metadata is stored next to the media in a `.clipmanager/` directory at the library root, and the app is explicitly designed around a drive that can be unplugged at any moment, carried to another machine, and plugged back in. The app is read-only with respect to the user's media by default: it never renames, moves, or deletes a clip unless the user asks for an assisted organize operation, which is previewed, journaled, and undoable.

The design's hardest problem is not UI; it is interpreting a decade of inconsistent filenames produced by OBS (two different formats), NVIDIA ShadowPlay, Windows Game Bar, Medal, and Clipchamp, mixed with macOS AppleDouble junk files that are name-identical to real clips. That interpretation is isolated into a pure, table-tested parsing and detection layer so it can be measured against the real library before anything is written to the database.

---

## Source Media and Library Facts

These are observed facts about the user's actual capture setup and library. The design depends on them, so they are recorded here rather than inferred later.

### Capture settings (OBS replay buffer)

| Property | Value |
|---|---|
| Video codec | H.264 via NVENC, preset P6 |
| Audio codec | AAC, multiple audio tracks recorded |
| Bitrate | 6000 kbps video / 160 kbps audio |
| Resolution / rate | 2560x1440 @ 60 fps |
| Clip limit | 75 seconds or 1000 MB, whichever comes first |
| Filename formatting | `%MM-%DD-%CCYY %HH-%mm-%SS` |
| Replay buffer prefix | `GAME` |
| Containers | `.mkv` historically, `.mp4` currently |

The user's current manual workflow is to replace or prefix the literal `GAME` token with the game name and move the clip into a per-game subfolder. Automating that manual step is a core goal of this product.

Two consequences for playback and export:

- Chromium plays only the first audio track of a multi-track file. The player maps track 1. Exports preserve all tracks by default, with explicit track selection available in the export dialog.
- Audio-based detection of which people appear is explicitly out of scope.

Chromium/Electron supports Matroska and ships an FFmpeg build with proprietary codecs enabled, so native `<video>` playback is the primary path. An ffmpeg stream-copy remux to fragmented MP4 is the automatic fallback when the element reports a media error or stalls indefinitely.

### Observed library structure

`E:\OBS Recordings` contains 25 top-level folders, flat, with no nesting below them:

`COD BO3`, `DESTINY 2`, `FORTNITE`, `MARVEL RIVALS`, `OVERWATCH 2`, `PHASMAPHOBIA`, `VALORANT`, `SPLITGATE`, `PEAK`, `NBA2K`, `CHALLENGES`, `CS2`, `Captures`, `Rocket League`, `The FINALS`, `BATTLEFIELD`, `AMONG US`, `Miscellaneous`, `SKATE`, `RAINBOW 6 SIEGE`, `GMOD`, `Valorant (Old)`, `Minecraft`, `Fifa`, `Meccha Chameleon`.

Folder typing:

| Folder | Kind | Notes |
|---|---|---|
| Most folders | `game` | Folder name is authoritative for the game |
| `Captures` | `mixed` | Windows Game Bar dump spanning ~20 different games |
| `Miscellaneous` | `mixed` | Folder must not claim a game; filename detection takes over |
| `CHALLENGES` | `category` | Becomes a tag, not a game |
| `Valorant (Old)` | `game` | Aliases to the canonical VALORANT game |
| `PHASMAPHOBIA` | `game` | Misspelled on disk; canonical name is Phasmophobia |

Every filename carries an uppercase prefix derived from its folder, for example `VALORANT `, `CAPTURES `, `MISCELLANEOUS `, `VALORANT (OLD) `, `MECCHA CHAMELEON `. The prefix is stripped before description parsing.

### Junk filtering (critical)

The SSD has been mounted on macOS, so every folder contains `._`-prefixed AppleDouble stub files that are name-identical to real clips, for example `._MARVEL RIVALS 01-05-25.mkv` sitting beside `MARVEL RIVALS 01-05-25.mkv`. They are roughly 4 KB and unplayable. Without exclusion, the library roughly doubles in size with broken entries.

The scanner excludes, by name:

- any entry whose name starts with `._`
- `.DS_Store`, `.Spotlight-V100`, `.fseventsd`, `.Trashes`
- `$RECYCLE.BIN`, `System Volume Information`, `desktop.ini`
- the `.clipmanager/` directory itself

and additionally applies a video-extension allowlist, because `Captures` also holds `.png` and `.jxr` screenshots.

Excluded files are recorded in an `ignored_files` table with a reason and surfaced in the UI as an "ignored N non-clip files" count. The app never deletes them.

---

## Architecture

### Process model

Electron runs with `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true`. The renderer never touches the filesystem. Everything crosses one typed IPC surface exposed through a single namespaced `contextBridge` API. The main process owns the filesystem, SQLite, and ffmpeg.

```mermaid
graph TB
    subgraph Renderer["Renderer (React + TS) - no Node access"]
        UI[Library Grid / Player / Stats / Settings]
        Q[TanStack Query + Zustand]
    end
    Preload["Preload: contextBridge, typed IPC surface only"]
    subgraph Main["Main process (Node)"]
        IPC[IPC handlers]
        Scanner[Scanner + chokidar watcher]
        Detect[Detection ladder + AliasResolver]
        Media[ffprobe / ffmpeg job queue]
        Files[Organize + undo journal]
        DB[(SQLite via better-sqlite3)]
    end
    SSD[/"E:\OBS Recordings"/]
    LibCache[/".clipmanager/ : library.db, thumbs"/]
    Local[/"userData: mount path, settings, db backup"/]

    UI <--> Q <--> Preload <--> IPC
    IPC --> Scanner & Detect & Media & Files & DB
    Scanner --> SSD
    Media --> SSD & LibCache
    Files --> SSD
    DB --- LibCache
    IPC --- Local
```

### Portable vs machine-local state

| Location | Contents | Rationale |
|---|---|---|
| `<library root>/.clipmanager/library.db` | All portable metadata: clips, games, aliases, tags, people, markers, collections, exports, journal, scan history | Travels with the drive, so the library is portable between machines |
| `<library root>/.clipmanager/thumbs/` | Generated thumbnail cache, content-keyed | Regenerable, but expensive; travels with the media |
| App `userData` | Current mount path, window and UI preferences, export destination, rolling `library.db` backup | Machine-specific; the drive letter differs per machine |

Paths are stored as `(root_id, rel_path)` with forward slashes, compared case-insensitively. No absolute path is ever persisted in the portable database.

### Require-library mode

If no library root is attached, the app shows a "connect your library" screen. There is no degraded browse-from-cache mode: stale metadata about files that cannot be played would be worse than an honest empty state.

### Removable-media safety

- A WAL checkpoint followed by an immediate database close when the volume disappears.
- A lock file in `.clipmanager/` recording machine name and PID, so a second machine opening the same drive is detected and warned.
- The `userData` database backup is refreshed on library open and on clean close.

### Startup and scan flow

```mermaid
sequenceDiagram
    participant R as Renderer
    participant M as Main (IPC)
    participant S as Scanner
    participant D as Detection ladder
    participant P as ffprobe queue
    participant DB as SQLite

    R->>M: library.attach(path)
    M->>DB: open .clipmanager/library.db, run migrations
    M-->>R: libraryAttached(rootId, counts)
    R->>M: scan.start(rootId)
    S->>S: walk tree, apply junk filter + extension allowlist
    S->>DB: record ignored_files
    S->>S: fast path match (size, mtime +/- tolerance)
    S->>S: fallback partial content hash -> content_key
    S->>D: detect(game, title, date, source) for new/changed clips
    D-->>S: ranked DetectionResult[] + needs_review flag
    S->>DB: upsert clips in one transaction per batch
    S->>P: enqueue ffprobe + thumbnail jobs
    P->>DB: update duration, codecs, tracks, container date, thumb_status
    S-->>R: scan progress / scan complete (added, updated, removed, ignored)
```

### Playback flow with remux fallback

```mermaid
sequenceDiagram
    participant R as Renderer (player)
    participant M as Main (IPC)
    participant F as ffmpeg queue

    R->>M: playback.resolve(clipId)
    M-->>R: { url: stream://clip/<id>, container, audioTracks }
    R->>R: <video> play, map audio track 1
    alt media error or stall > threshold
        R->>M: playback.requestRemux(clipId)
        M->>F: ffmpeg -c copy -movflags frag_keyframe+empty_moov
        F-->>M: temp fragmented MP4 in .clipmanager/cache
        M-->>R: { url: stream://remux/<id> }
        R->>R: resume playback from last position
    end
```

---

## Components and Interfaces

### Renderer components

| Component | Purpose |
|---|---|
| `LibraryGrid` | Virtualized thumbnail grid (`@tanstack/react-virtual`), filter/sort bar, multi-select, bulk tag and people assignment |
| `ClipCard` | Thumbnail, display name, game chip, date chip with confidence marker, rating, favorite, needs-review badge |
| `ClipDetailPanel` | Title inline rename, game correction, tags, people, date override with source display, technical metadata |
| `PlayerView` | `<video>` host, keyboard scrubbing, frame step, marker rail, favorite/rating controls, "export this range" entry |
| `TrimExportDialog` | In/out selection, keyframe-aware snap preview, fast (stream-copy) vs precise (re-encode) mode, audio track selection, destination |
| `ReviewQueue` | Clips with `needs_review`: unknown game, conflicting detectors, non-game window titles, literal `GAME` description |
| `PeopleRoster` | ~6 recurring people; one-time bulk suggestion review mined from existing titles |
| `StatsView` | `recharts` panels: clips and duration per game, clips over time, per-person counts, storage by game, capture-tool breakdown |
| `SettingsView` | Library root, folder typing, export destination, scan controls, ignored-file report |

State: TanStack Query owns everything IPC-backed (queries keyed by filter state, mutations invalidate narrowly). Zustand owns transient UI state only (selection set, player position, dialog state).

### Main-process services

```ts
interface LibraryService {
  attach(absPath: string): Promise<AttachResult>;
  detach(): Promise<void>;
  status(): Promise<LibraryStatus>;      // attached | missing | locked-by-other-machine
  listFolders(rootId: number): Promise<FolderRow[]>;
  setFolderKind(folderId: number, kind: FolderKind, target?: GameOrTagRef): Promise<void>;
}

interface ScanService {
  start(rootId: number, opts?: { full?: boolean }): Promise<ScanRunId>;
  cancel(runId: ScanRunId): Promise<void>;
  onProgress(cb: (p: ScanProgress) => void): Unsubscribe;
  startWatching(rootId: number): Promise<void>;   // chokidar + awaitWriteFinish
}

interface ClipQueryService {
  list(filter: ClipFilter, page: Page): Promise<Paged<ClipSummary>>;
  get(clipId: number): Promise<ClipDetail>;
  update(clipId: number, patch: ClipPatch): Promise<ClipDetail>;
  bulkAssign(clipIds: number[], patch: BulkPatch): Promise<void>;  // transactional
  stats(query: StatsQuery): Promise<StatsResult>;
}

interface MediaService {
  probe(clipId: number): Promise<ProbeResult>;          // duration, codecs, tracks, creation_time
  thumbnail(clipId: number): Promise<string>;           // cached path under .clipmanager/thumbs
  keyframes(clipId: number, aroundMs: number): Promise<number[]>;
  export(job: ExportJob): Promise<ExportId>;
  onJobProgress(cb: (p: JobProgress) => void): Unsubscribe;
}

interface OrganizeService {
  plan(clipIds: number[], template: NameTemplate): Promise<OrganizePlan>;   // preview only
  apply(plan: OrganizePlan): Promise<FileOperationId>;
  undo(opId: FileOperationId): Promise<void>;
}
```

### Detection interfaces

```ts
type DetectionSourceId = 'folder-type' | 'filename-grammar' | 'container-tag' | 'visual';

interface ClipContext {
  rootId: number;
  relPath: string;          // forward slashes
  filename: string;
  folder: { relPath: string; kind: FolderKind; gameId?: number; tagId?: number };
  stat: { sizeBytes: number; mtimeMs: number };
  probe?: ProbeResult;      // present on second pass only
}

interface DetectionResult {
  rawName: string;              // un-normalized game string as observed
  confidence: number;           // 0..1
  source: DetectionSourceId;
}

interface GameDetector {
  readonly id: DetectionSourceId;
  detect(ctx: ClipContext): Promise<DetectionResult[]>;
}
```

Shipped detectors:

| Detector | Behavior |
|---|---|
| `FolderTypeDetector` | Claims the game only for `game` folders. Silent for `mixed` folders. Emits a tag, not a game, for `category` folders. |
| `FilenameGrammarDetector` | Runs the ordered pattern ladder, extracting game candidate, description/title, date, time, and capture-tool source. |
| `ContainerTagDetector` | Reads ffprobe metadata tags (for example a `title` or custom game tag written by capture software). |

Raw names are normalized, then passed through an `AliasResolver` that maps a raw string to a canonical `games` row and learns from user corrections, so one fix applies permanently to every future match. Confidence ranking reconciles disagreeing detectors. Conflicts, recognized non-games, and the literal `GAME` token set `needs_review`.

```ts
interface AliasResolver {
  resolve(rawName: string): Promise<{ gameId: number; confidence: number } | null>;
  learn(rawName: string, gameId: number, createdByUser: boolean): Promise<void>;
  isKnownNonGame(normalized: string): boolean;   // "New Tab - Google Chrome", "Media Player", ...
}
```

A future `VisualDetector` implements `GameDetector` with no changes anywhere else.

### IPC surface

One namespaced bridge, one channel per method, all payloads validated at the boundary:

```ts
// preload.ts
contextBridge.exposeInMainWorld('clipManager', {
  library: { attach, detach, status, listFolders, setFolderKind },
  scan:    { start, cancel, onProgress },
  clips:   { list, get, update, bulkAssign, stats },
  media:   { probe, thumbnail, keyframes, export, onJobProgress },
  organize:{ plan, apply, undo },
  app:     { getSettings, setSettings, chooseFolder },
} satisfies ClipManagerApi);
```

---

## Data Models

### SQLite schema

```sql
library_roots(id, label, created_at)

folders(id, root_id, rel_path, kind ENUM(game,mixed,category), game_id, tag_id)

clips(id, root_id, rel_path, content_key, filename,
      title, title_source ENUM(parsed,manual,fallback),
      game_id, detection_confidence, needs_review,
      recorded_at, recorded_at_source ENUM(filename,container,mtime,manual),
      source ENUM(obs,shadowplay,gamebar,medal,other),
      container, size_bytes, duration_ms, width, height, fps,
      vcodec, acodec, audio_tracks,
      rating, is_favorite, thumb_status, created_at, deleted_at)

games(id, canonical_name, sort_name, cover_path)
game_aliases(raw_name UNIQUE, game_id, source, created_by_user)

tags(id, name UNIQUE, color)
clip_tags(clip_id, tag_id)

people(id, name UNIQUE, color)
clip_people(clip_id, person_id, confidence, confirmed)

markers(id, clip_id, t_ms, label, kind)
collections(id, name, filter_json, is_system)
exports(id, clip_id, in_ms, out_ms, mode, audio_map, out_path, status)

file_operations(id, kind, before_json, after_json, applied_at, undone_at)
scan_runs(id, started_at, finished_at, added, updated, removed, ignored)
ignored_files(root_id, rel_path, reason)
```

Indexes and constraints:

- `clips.content_key` is UNIQUE — it is the stable identity across renames and moves.
- `(root_id, rel_path)` indexed for scan reconciliation.
- `clips.deleted_at` soft-deletes, so an unplugged drive or a removed file never destroys metadata.
- `game_aliases.raw_name` UNIQUE, stored normalized and case-folded.
- Foreign keys enabled; `clip_tags` / `clip_people` have composite primary keys, making assignment naturally idempotent.

### Identity

exFAT has no stable inode, so identity is a partial content hash:

```ts
// content_key = sha256 over: sizeBytes || first 1MB || middle 1MB || last 1MB
type ContentKey = string;
```

The rescan fast path is `(size, mtime within tolerance)`; if that misses, the hash is computed. Tolerance exists because exFAT stores local time with no timezone, so mtimes drift across machines and across DST boundaries.

### Display name chain

```ts
function displayName(c: ClipSummary): string {
  return c.title ?? gameName(c.gameId) ?? c.filename;
}
```

The game and the date are never part of the displayed name; they are separate UI elements (a game chip and a date chip). A clip whose title came from the fallback link in that chain renders a subtle marker and offers inline rename.

### Core renderer types

```ts
type FolderKind = 'game' | 'mixed' | 'category';
type TitleSource = 'parsed' | 'manual' | 'fallback';
type DateSource = 'filename' | 'container' | 'mtime' | 'manual';
type CaptureSource = 'obs' | 'shadowplay' | 'gamebar' | 'medal' | 'other';

interface ClipSummary {
  id: number;
  title: string | null;
  titleSource: TitleSource;
  filename: string;
  gameId: number | null;
  gameName: string | null;
  needsReview: boolean;
  recordedAt: string | null;        // ISO-8601, local wall clock preserved
  recordedAtSource: DateSource;
  source: CaptureSource;
  durationMs: number | null;
  sizeBytes: number;
  rating: 0 | 1 | 2 | 3 | 4 | 5;
  isFavorite: boolean;
  thumbPath: string | null;
}

interface ClipFilter {
  text?: string;                    // matches title + filename
  gameIds?: number[];
  tagIds?: number[];
  personIds?: number[];
  sources?: CaptureSource[];
  needsReview?: boolean;
  favoritesOnly?: boolean;
  minRating?: number;
  dateRange?: { fromIso?: string; toIso?: string };
  sort: 'recordedAt' | 'addedAt' | 'rating' | 'duration' | 'size' | 'title';
  dir: 'asc' | 'desc';
}
```

### Validation rules

- `rel_path` is non-empty, uses `/`, never starts with `/`, never contains `..`.
- `rating` is an integer 0–5; 0 means unrated.
- `markers.t_ms` is within `[0, clips.duration_ms]` once duration is known.
- `exports.in_ms < exports.out_ms`, both within clip duration.
- `recorded_at` with source `manual` is never overwritten by a rescan.
- A `category` folder may set `tag_id` but must leave `game_id` null; a `game` folder is the inverse; a `mixed` folder sets neither.

---

## Filename Grammar Ladder

All patterns below were observed in the real library. The ladder is ordered; the first match wins. The folder prefix (for example `VALORANT `, `CAPTURES `) is stripped before matching.

| # | Format | Example | Extracted |
|---|---|---|---|
| 1 | Current OBS: `<desc> MM-DD-YYYY HHH-mm-SSS` | `VALORANT Sunset 6K 09-01-2025 23H-02-50S.mkv` | desc, date, time, `obs` |
| 2 | Date, no time: `<desc> MM-DD-YYYY` | `VALORANT Silent Bait 04-07-2025.mkv` | desc, date, `obs` |
| 3 | Two-digit year: `<desc> MM-DD-YY` | `MARVEL RIVALS 01-05-25.mkv`, `VALORANT Ian Spray 12-04-24.mkv` | desc, date, `obs` |
| 4 | No date at all | `VALORANT Tough Flick.mkv`, `MARVEL RIVALS Good Aim.mkv` | desc only |
| 5 | Older OBS default `%CCYY-%MM-%DD %HH-%mm-%SS` | `VALORANT Lag Clutch 2025-12-02 23-56-42.mp4`, `VALORANT 2021-04-15 20-24-36.mkv` | desc, date, time, `obs` |
| 6 | NVIDIA ShadowPlay | `VALORANT (OLD) Valorant 2024.08.16 - 12.45.03.03.DVR.mp4` (some with `_Trim`) | game candidate, date, time, `shadowplay` |
| 7 | Windows Game Bar window title | `CAPTURES Rocket League (64-bit, DX11, Cooked) 2020-11-12 23-39-47 (2).mp4`, `CAPTURES Destiny 2 2020-09-13 15-41-03.mp4` | game candidate, date, time, `gamebar` |
| 8 | Medal-style trailing game | `CAPTURES Raze 50 Bomb - VALORANT.mp4`, `CAPTURES I Suck - VALORANT.mp4` | desc, trailing game, `medal` |
| 9 | Parenthetical game | `MISCELLANEOUS Obliterated this dude (Witcher 3).mkv` | desc, parenthetical game |
| 10 | Clipchamp | `VALORANT (OLD) Untitled video - Made with Clipchamp (2).mp4` | no usable title → fallback, `other` |

Patterns 5, 6 and 7 share the `YYYY-MM-DD HH-mm-SS` shape, so folder kind disambiguates: in a `game` folder the leading text is a description (pattern 5); in a `mixed` folder it is a window title and therefore a game candidate (patterns 6–7). Game Bar split suffixes ` 01` / ` 02` and Windows copy suffixes ` (1)` / ` (2)` / ` (3)` are stripped before matching and do not become part of the title.

### Edge cases that must be handled and tested

| Case | Example | Required behavior |
|---|---|---|
| Windows copy suffix | ` (1)`, ` (2)`, ` (3)` | Stripped; not part of the title |
| Double spaces | `VALORANT Haven GOAT Sheriff  01-30-2025 (3).mkv` | Collapsed to single spaces |
| Literal `GAME` survives | `VALORANT GAME 08-10-2025 15H-41-11S.mp4` | Game known, description missing → fallback title + `needs_review` |
| Zero-width characters | `CAPTURES T<ZWSP>H<ZWNBSP>E F<...>IN<...>AL<...>S 2025-09-02 23-28-16.mp4` | Stripped before matching and before alias lookup |
| Trailing spaces in Game Bar titles | `VALORANT   `, `Fortnite   `, `THE FINALS   ` | Trimmed |
| Build junk parenthetical | `(64-bit, DX11, Cooked)` | Stripped from the game candidate |
| Trademark symbols | `™`, `®`, `©` | Stripped |
| `®_` sequence | `Call of Duty®_ Black Ops Cold War` | `®_` maps to `:` |
| Non-game window titles | `New Tab - Google Chrome`, `Media Player`, `MathQuiz - Replit - Google Chrome` | Routed to Needs Review; never silently accepted as a game |

Without this normalization, `VALORANT`, `Valorant`, `VALORANT   ` and `VALORANT (OLD)` become four distinct games. Case is folded for comparison only; display casing is preserved.

---

## Key Functions with Formal Specifications

### `normalizeGameName(raw: string): string`

```ts
function normalizeGameName(raw: string): string
```

**Preconditions**

- `raw` is a string (may be empty, may contain zero-width or trademark characters).

**Postconditions**

- Result contains no zero-width characters (U+200B, U+200C, U+200D, U+FEFF).
- Result contains no `™`, `®`, `©`.
- `®_` in the input has become `:` in the result.
- Result contains no build-junk parenthetical such as `(64-bit, DX11, Cooked)`.
- Result has no leading or trailing whitespace and no internal run of two or more spaces.
- Display casing of remaining characters is unchanged (case folding happens only in the comparison key).
- `normalizeGameName(normalizeGameName(x)) === normalizeGameName(x)` for all `x` (idempotent).
- No side effects.

**Loop invariants**

- The character-filter loop preserves relative order of all retained characters.

### `isJunk(entry: DirEntry): JunkVerdict`

```ts
type JunkVerdict = { ignored: false } | { ignored: true; reason: IgnoreReason };

function isJunk(entry: DirEntry): JunkVerdict
```

**Preconditions**

- `entry.name` is a single path segment, not a full path.

**Postconditions**

- Returns `ignored: true` when the name starts with `._`, or equals one of `.DS_Store`, `.Spotlight-V100`, `.fseventsd`, `.Trashes`, `$RECYCLE.BIN`, `System Volume Information`, `desktop.ini`, or `.clipmanager`.
- Returns `ignored: true` with reason `extension` when the extension is not in the video allowlist.
- Returns `ignored: false` for every entry with an allowlisted video extension whose name is not on the exclusion list.
- Pure: no filesystem access, no mutation.

**Loop invariants** — N/A.

### `parseFilename(filename: string, folder: FolderInfo): ParsedName`

```ts
interface ParsedName {
  title: string | null;          // normalized description, null when absent
  gameCandidate: string | null;  // un-resolved raw game string
  dateParts: DateParts | null;   // y/m/d [+ h/mi/s]
  source: CaptureSource;
  matchedPattern: number;        // ladder index, for the parser report
  flags: ParseFlag[];            // 'literal-game', 'copy-suffix', 'zero-width', ...
}

function parseFilename(filename: string, folder: FolderInfo): ParsedName
```

**Preconditions**

- `filename` is a basename including extension.
- `folder.kind` is a valid `FolderKind`.

**Postconditions**

- Exactly one ladder pattern is recorded in `matchedPattern`, or `0` for "no pattern matched".
- `title`, when non-null, is normalized (trimmed, whitespace-collapsed, zero-width-free) and contains no date, no time, no copy suffix, no split suffix, and no extension.
- `dateParts`, when non-null, denotes a calendar-valid date; a two-digit year maps into 2000–2099.
- `gameCandidate` is null for `game` folders in patterns 1–5 (the folder is authoritative) and non-null for window-title and trailing-game patterns.
- `flags` includes `literal-game` exactly when the description slot is the literal token `GAME`.
- Pure and deterministic: the same inputs always yield the same `ParsedName`, with no I/O.

**Loop invariants**

- While iterating the ladder, no pattern earlier in the order matched the input.

### `resolveRecordedAt(parsed, probe, stat, manual): ResolvedDate`

```ts
interface ResolvedDate { atIso: string; source: DateSource; lowConfidence: boolean }

function resolveRecordedAt(
  parsed: ParsedName,
  probe: ProbeResult | undefined,
  stat: FileStat,
  manual?: string,
): ResolvedDate
```

**Preconditions**

- `stat.mtimeMs` is a finite positive number (there is always a filesystem fallback).

**Postconditions**

- Source priority is strict: `manual` > `filename` > `container` > `mtime`. The highest-priority available source always wins.
- `source === 'mtime'` implies `lowConfidence === true`.
- A `manual` value is returned unchanged and is never overwritten by a later scan.
- `atIso` is a valid ISO-8601 string.
- Deterministic and side-effect-free.

**Loop invariants** — N/A.

### `reconcileDetections(results: DetectionResult[]): Reconciled`

```ts
interface Reconciled { gameId: number | null; confidence: number; needsReview: boolean }

function reconcileDetections(results: DetectionResult[]): Promise<Reconciled>
```

**Preconditions**

- Every `result.confidence` is in `[0, 1]`.

**Postconditions**

- Returns the highest-confidence result that resolves to a canonical game through `AliasResolver`.
- `needsReview === true` when: no result resolves; two results resolve to different games with comparable confidence; the resolved raw name is a known non-game; or the parse carried the `literal-game` flag.
- Never invents a game: a null `gameId` is always paired with `needsReview === true`.
- Reads aliases; writes nothing (learning is a separate explicit call).

### `scanLibrary(rootId: number, opts): Promise<ScanSummary>`

```ts
function scanLibrary(rootId: number, opts: ScanOptions): Promise<ScanSummary>
```

**Preconditions**

- The library root is attached and `library.db` is open with migrations applied.

**Postconditions**

- Every non-junk video file under the root is represented by exactly one live `clips` row.
- Every excluded entry is represented in `ignored_files` with a reason.
- A clip renamed or moved outside the app keeps its row, its metadata, and its `id`; only `rel_path` and `filename` change.
- A clip no longer present gets `deleted_at` set; no metadata row is hard-deleted.
- Manual overrides (`title_source = 'manual'`, `recorded_at_source = 'manual'`, user-set game, tags, people, markers, rating, favorite) are preserved.
- Running the scan twice with no filesystem change produces zero adds, zero updates, zero removes (idempotence).
- A cancelled or crashed scan leaves the database consistent: writes are batched in transactions, and a partial run never produces half-written clips.

**Loop invariants**

- At every iteration, `seenContentKeys` contains exactly the content keys of files visited so far, and every clip row touched so far is either inserted or updated but never duplicated.

### `planOrganize` / `applyOrganize` / `undoOrganize`

```ts
function planOrganize(clipIds: number[], template: NameTemplate): Promise<OrganizePlan>;
function applyOrganize(plan: OrganizePlan): Promise<FileOperationId>;
function undoOrganize(opId: FileOperationId): Promise<void>;
```

**Preconditions**

- `planOrganize`: all clip ids exist and are live; the root is attached.
- `applyOrganize`: the plan was produced from the current library state and every source path still matches its recorded `content_key`.
- `undoOrganize`: the operation exists and `undone_at` is null.

**Postconditions**

- `planOrganize` performs no filesystem mutation. It returns, for each clip, the source path, the proposed destination path, and any conflict or path-length warning.
- `applyOrganize` writes a `file_operations` row with complete `before_json` / `after_json` before touching the filesystem.
- Cross-device moves use copy, verify (size plus content key), then delete; a verification failure aborts and leaves the source intact.
- Paths exceeding the Windows 260-character limit are either long-path-prefixed or reported as a plan error; a clip is never written to a truncated path.
- After `undoOrganize`, every affected file is back at its exact original path, and `undone_at` is set.
- Renaming a file currently open in the player is preceded by an explicit `<video>` handle release (Windows file locking blocks the rename; macOS silently permits it).

### `exportClip(job: ExportJob)`

```ts
interface ExportJob {
  clipId: number;
  inMs: number;
  outMs: number;
  mode: 'fast' | 'precise';      // stream copy vs re-encode
  audioMap: number[];            // defaults to all tracks
  destDir: string;               // defaults to a local-machine folder, not the SSD
}

function exportClip(job: ExportJob): Promise<ExportId>
```

**Preconditions**

- `0 <= inMs < outMs <= durationMs`.
- `audioMap` is non-empty and every index exists in the source.
- `destDir` is writable.

**Postconditions**

- `fast` mode stream-copies and therefore cuts at keyframes; the realized in/out points are recorded and were previewed to the user before the job ran.
- `precise` mode re-encodes and lands on the requested millisecond boundaries.
- All requested audio tracks are present in the output.
- A failed or cancelled job leaves no partial file at the destination path.
- The `exports` row ends in a terminal status (`done`, `failed`, or `cancelled`).

---

## Algorithmic Pseudocode

### Scan and reconcile

```pascal
ALGORITHM scanLibrary(rootId, opts)
INPUT: rootId, opts { full: boolean }
OUTPUT: summary { added, updated, removed, ignored }

BEGIN
  ASSERT libraryAttached(rootId) AND migrationsApplied()

  run    ← db.insertScanRun(rootId, now())
  seen   ← empty set of ContentKey
  queue  ← [rootRelPath("")]

  WHILE queue is not empty DO
    ASSERT every clip touched so far is inserted-or-updated exactly once

    dir ← queue.pop()
    FOR each entry IN fs.readDir(dir) DO
      verdict ← isJunk(entry)
      IF verdict.ignored THEN
        db.upsertIgnoredFile(rootId, entry.relPath, verdict.reason)
        CONTINUE
      END IF

      IF entry.isDirectory THEN
        queue.push(entry.relPath)
        CONTINUE
      END IF

      // Fast path: unchanged file, avoid hashing
      existing ← db.findClipByPath(rootId, entry.relPath)
      IF existing ≠ NULL
         AND existing.size_bytes = entry.size
         AND abs(existing.mtime_ms − entry.mtimeMs) ≤ MTIME_TOLERANCE_MS
         AND NOT opts.full THEN
        seen.add(existing.content_key)
        CONTINUE
      END IF

      key ← contentKey(entry)            // size + first/middle/last 1MB
      seen.add(key)
      clip ← db.findClipByContentKey(key)

      IF clip = NULL THEN
        parsed ← parseFilename(entry.name, folderInfo(dir))
        det    ← reconcileDetections(runDetectors(contextFor(entry, parsed)))
        date   ← resolveRecordedAt(parsed, NULL, entry.stat, NULL)
        db.insertClip(entry, key, parsed, det, date)     // batched transaction
        mediaQueue.enqueue(probeJob(key), thumbJob(key))
        summary.added ← summary.added + 1
      ELSE
        // Same bytes, new location or new mtime: move/rename detected
        db.updateClipPath(clip.id, entry.relPath, entry.name, entry.stat)
        IF clip.title_source ≠ 'manual' THEN
          reparseAndUpdateNonManualFields(clip, entry)
        END IF
        summary.updated ← summary.updated + 1
      END IF
    END FOR
  END WHILE

  // Anything live in the DB but not seen on disk is soft-deleted
  FOR each clip IN db.liveClips(rootId) WHERE clip.content_key ∉ seen DO
    db.softDelete(clip.id, now())
    summary.removed ← summary.removed + 1
  END FOR

  db.finishScanRun(run, summary)
  ASSERT db.liveClipCount(rootId) = count of non-junk video files on disk
  RETURN summary
END
```

**Preconditions:** root attached; database open and migrated.
**Postconditions:** as specified for `scanLibrary` above.
**Loop invariants:** `seen` holds exactly the content keys of files visited; no clip row is duplicated; manual fields are never overwritten.

### Filename ladder

```pascal
ALGORITHM parseFilename(filename, folder)
INPUT: filename, folder { kind, gameId, tagId }
OUTPUT: parsed { title, gameCandidate, dateParts, source, matchedPattern, flags }

BEGIN
  base ← stripExtension(filename)
  base ← stripFolderPrefix(base, folder.relPath)        // "VALORANT ", "CAPTURES ", ...
  base ← stripCopySuffix(base)                          // " (1)", " (2)", " (3)"
  base ← stripSplitSuffix(base)                          // trailing " 01", " 02"
  base ← normalizeGameName(base)                         // zero-width, ™/®, ®_→:, spaces

  FOR i ← 1 TO LADDER.length DO
    ASSERT no pattern with index < i matched base

    m ← LADDER[i].match(base)
    IF m = NULL THEN CONTINUE END IF

    parsed.matchedPattern ← i
    parsed.source         ← LADDER[i].captureSource
    parsed.dateParts      ← normalizeDateParts(m.date, m.time)   // 2-digit year → 20YY

    IF LADDER[i].leadingTextIsWindowTitle AND folder.kind = 'mixed' THEN
      parsed.gameCandidate ← stripBuildJunk(m.leading)
      parsed.title         ← NULL
    ELSE IF LADDER[i].hasTrailingGame THEN
      parsed.gameCandidate ← m.trailingGame
      parsed.title         ← normalizeTitle(m.leading)
    ELSE
      parsed.gameCandidate ← m.parentheticalGame OR NULL
      parsed.title         ← normalizeTitle(m.leading)
    END IF

    IF parsed.title = "GAME" THEN
      parsed.title ← NULL
      parsed.flags.add('literal-game')
    END IF

    RETURN parsed
  END FOR

  // Nothing matched: whole remaining string is the description
  parsed.matchedPattern ← 0
  parsed.title          ← normalizeTitle(base) OR NULL
  parsed.source         ← 'other'
  RETURN parsed
END
```

**Preconditions:** `filename` is a basename; `folder.kind` valid.
**Postconditions:** as specified for `parseFilename`; pure and deterministic.
**Loop invariants:** no earlier ladder pattern matched; `base` is unchanged by the loop body.

### Date resolution

```pascal
ALGORITHM resolveRecordedAt(parsed, probe, stat, manual)
OUTPUT: resolved { atIso, source, lowConfidence }

BEGIN
  IF manual ≠ NULL THEN
    RETURN { atIso: manual, source: 'manual', lowConfidence: false }
  END IF

  IF parsed.dateParts ≠ NULL AND isCalendarValid(parsed.dateParts) THEN
    RETURN { atIso: toIso(parsed.dateParts), source: 'filename', lowConfidence: false }
  END IF

  IF probe ≠ NULL AND probe.creationTime ≠ NULL THEN
    // MP4 mvhd, Matroska DateUTC. Re-encoded, _Trim and Clipchamp files
    // carry an edit date rather than a capture date.
    RETURN { atIso: probe.creationTime, source: 'container', lowConfidence: false }
  END IF

  RETURN { atIso: toIso(stat.mtimeMs), source: 'mtime', lowConfidence: true }
END
```

**Preconditions:** `stat.mtimeMs` finite and positive.
**Postconditions:** strict source priority `manual > filename > container > mtime`; `mtime` always flagged low confidence.
**Loop invariants:** N/A.

### Keyframe-aware trim preview

```pascal
ALGORITHM previewFastCut(clipId, inMs, outMs)
OUTPUT: preview { realizedInMs, realizedOutMs, driftMs }

BEGIN
  keys ← ffprobe.keyframeTimestamps(clipId, window(inMs, outMs))   // -skip_frame nokey

  realizedInMs  ← greatestKeyframe ≤ inMs, or 0 if none
  realizedOutMs ← leastKeyframe ≥ outMs, or clip.durationMs if none
  driftMs       ← (inMs − realizedInMs) + (realizedOutMs − outMs)

  ASSERT realizedInMs ≤ inMs AND realizedOutMs ≥ outMs
  RETURN preview
END
```

With NVENC defaults keyframes are roughly two seconds apart, so a stream-copy cut can drift by up to that much. The export dialog shows the realized boundaries and offers precise re-encode mode as the alternative.

### Organize with journaled undo

```pascal
ALGORITHM applyOrganize(plan)
OUTPUT: operationId

BEGIN
  ASSERT plan.conflicts is empty AND plan.pathLengthErrors is empty
  FOR each step IN plan.steps DO
    ASSERT contentKey(step.from) = step.expectedContentKey
  END FOR

  opId ← db.insertFileOperation(kind: 'organize',
                                before: plan.sourcePaths,
                                after:  plan.destPaths)

  FOR each step IN plan.steps DO
    releasePlayerHandleIfOpen(step.clipId)        // Windows locks open files

    IF sameVolume(step.from, step.to) THEN
      fs.rename(step.from, step.to)
    ELSE
      fs.copy(step.from, step.to)
      IF contentKey(step.to) ≠ step.expectedContentKey THEN
        fs.delete(step.to)
        db.markOperationFailed(opId, step)
        ABORT                                     // source untouched
      END IF
      fs.delete(step.from)
    END IF

    db.updateClipPath(step.clipId, relPathOf(step.to))
  END FOR

  db.markOperationApplied(opId, now())
  RETURN opId
END
```

**Preconditions:** plan is conflict-free and every source still matches its recorded content key.
**Postconditions:** journal written before mutation; cross-device moves are copy-verify-delete; abort leaves sources intact; `undoOrganize(opId)` restores exact original paths.

---

## Example Usage

```ts
// 1. Attach the library and run an initial scan
const { rootId, counts } = await window.clipManager.library.attach('E:\\OBS Recordings');
const unsub = window.clipManager.scan.onProgress(p =>
  setStatus(`${p.added} added, ${p.updated} updated, ${p.ignored} ignored`),
);
await window.clipManager.scan.start(rootId);
unsub();

// 2. Query the grid: Valorant clips with a specific person, best first
const page = await window.clipManager.clips.list(
  {
    gameIds: [valorantId],
    personIds: [jonahId],
    minRating: 4,
    sort: 'recordedAt',
    dir: 'desc',
  },
  { offset: 0, limit: 120 },
);

// 3. Fix a fallback title and correct a misdetected game once, forever
await window.clipManager.clips.update(clipId, {
  title: 'Haven GOAT Sheriff',
  gameId: valorantId,            // also writes a game_aliases row via AliasResolver.learn
});

// 4. Mark a good part, then export that range preserving all audio tracks
await window.clipManager.clips.update(clipId, {
  addMarker: { tMs: 42_300, label: 'triple', kind: 'highlight' },
});
const { realizedInMs, realizedOutMs, driftMs } =
  await window.clipManager.media.keyframes(clipId, 42_300).then(previewFastCut);
await window.clipManager.media.export({
  clipId,
  inMs: realizedInMs,
  outMs: realizedOutMs,
  mode: 'fast',
  audioMap: [0, 1],
  destDir: settings.exportDir,   // local machine, not the SSD
});

// 5. Assisted organize: preview, apply, and undo if it looks wrong
const plan = await window.clipManager.organize.plan(selectedIds, {
  pattern: '{game}/{game} {title} {MM}-{DD}-{YYYY}',
});
renderPreview(plan);                                  // nothing has been touched yet
const opId = await window.clipManager.organize.apply(plan);
await window.clipManager.organize.undo(opId);         // exact original paths restored
```

---

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Each property below is an executable candidate for property-based testing with `fast-check`, generated over synthetic libraries plus the real filename corpus.

### Property 1: Rescan idempotence

For every library state `L`, a second scan with no filesystem change reports zero added, zero updated, and zero removed, and leaves every row byte-identical.

`∀ L: scan(L); s ← scan(L) ⟹ s.added = 0 ∧ s.updated = 0 ∧ s.removed = 0`

**Validates: Requirements 2.1, 2.9, 2.13**

### Property 2: Metadata survives external rename or move

For every clip and every legal destination path within the root, renaming or moving the file outside the app and rescanning preserves the clip id, title, game, tags, people, markers, rating, favorite, and resolved date.

`∀ c, p: move(c, p); rescan() ⟹ clipById(c.id) ≡ c except {rel_path, filename}`

**Validates: Requirements 1.13, 2.10, 2.12, 4.8, 10.6**

### Property 3: Junk filter soundness and completeness

The filter never admits an excluded name or a non-allowlisted extension, and never rejects a file with an allowlisted video extension whose name is not on the exclusion list.

`∀ e: isJunk(e).ignored ⟺ (excludedName(e) ∨ ¬allowlistedExt(e))`

**Validates: Requirements 2.2, 2.3, 2.4**

### Property 4: Parse round-trip

For every filename generated from the ladder grammar, parsing it and re-rendering it from the extracted title, date, and prefix reproduces a string that parses back to the identical `ParsedName`.

`∀ f ∈ grammar: parse(render(parse(f))) = parse(f)`

**Validates: Requirements 3.1, 3.2, 3.11, 3.12, 3.13**

### Property 5: Date resolution is deterministic and monotonic in source priority

Adding a higher-priority source never lowers the resolved source's rank, and removing a lower-priority source never changes the result when a higher-priority source is present.

`∀ inputs: rank(resolve(inputs ∪ {higher})) ≥ rank(resolve(inputs))`

**Validates: Requirements 4.1, 4.2, 4.5, 4.6**

### Property 6: Organize-then-undo is the identity

For every conflict-free plan, applying it and then undoing it restores every affected file to its exact original absolute path, and restores every `rel_path` in the database.

`∀ plan: undo(apply(plan)) ⟹ paths = plan.sourcePaths`

**Validates: Requirements 12.1, 12.8, 12.15**

### Property 7: Path normalization is idempotent and platform-independent

Normalizing a relative path twice equals normalizing it once, and a path normalized on Windows equals the same path normalized on macOS.

`∀ p: norm(norm(p)) = norm(p) ∧ normWin(p) = normPosix(p)`

**Validates: Requirements 1.2, 1.3, 1.4**

### Property 8: Bulk assignment is idempotent and transactional

Applying the same tag or person assignment to the same clip set twice produces the same rows as applying it once, and a failure mid-batch leaves zero rows written.

`∀ ids, patch: bulk(ids, patch); bulk(ids, patch) ⟹ rows = bulk(ids, patch) once`

**Validates: Requirements 8.5, 8.6, 8.7**

### Property 9: Name normalization collapses game variants

`VALORANT`, `Valorant`, `VALORANT   `, `VALORANT (OLD)`, and zero-width-injected variants all resolve to one canonical game id.

`∀ v ∈ variants(g): resolve(normalizeGameName(v)).gameId = canonicalId(g)`

**Validates: Requirements 3.14, 3.18, 3.19, 3.20, 5.19, 5.20**

### Property 10: No invented games

`reconcileDetections` never returns a non-null `gameId` with `needsReview = false` unless some detector produced a result that resolved through `AliasResolver`.

`∀ rs: r ← reconcile(rs); r.gameId ≠ null ∧ ¬r.needsReview ⟹ ∃ x ∈ rs: resolves(x)`

**Validates: Requirements 5.11, 5.12, 5.13, 5.14, 5.15**

### Property 11: Markers and export ranges stay in bounds

For every clip with a known duration, every stored marker satisfies `0 ≤ t_ms ≤ duration_ms`, and every export satisfies `0 ≤ in_ms < out_ms ≤ duration_ms`.

**Validates: Requirements 10.5, 14.1**

### Property 12: Fast cut never loses requested footage

Every keyframe preview satisfies `realizedInMs ≤ requestedInMs` and `realizedOutMs ≥ requestedOutMs`.

**Validates: Requirements 14.2, 14.3**

---

## Error Handling

### Library volume disappears mid-session

**Condition:** The SSD is unplugged while the app is running.
**Response:** Detect the missing root, run a WAL checkpoint and close the database immediately, cancel in-flight ffmpeg jobs, and switch the UI to require-library mode.
**Recovery:** On reattach, verify the lock file, reopen the database, refresh the `userData` backup, and run an incremental scan.

### Database corruption or dirty shutdown

**Condition:** `library.db` fails to open or an integrity check fails.
**Response:** Surface a clear failure with the option to restore from the rolling `userData` backup; never silently recreate an empty database over a damaged one.
**Recovery:** Restore the backup, then run a full scan to reconcile against disk. Worst case, metadata created since the last backup is lost; media is never touched.

### Library opened by another machine

**Condition:** A lock file exists naming a different machine or a live PID.
**Response:** Open read-only and warn, rather than racing writes to the same SQLite file.
**Recovery:** User closes the other instance; the stale lock can be cleared explicitly.

### Playback failure or indefinite stall

**Condition:** The `<video>` element raises a media error, or `readyState` fails to advance past a threshold.
**Response:** Automatically enqueue an ffmpeg stream-copy remux to fragmented MP4 in the cache directory and resume from the last known position.
**Recovery:** Cached remux is reused for subsequent plays. Persistent failure marks the clip unplayable in the UI with the probe output available for inspection.

### Truncated or in-progress capture file

**Condition:** OBS is still writing a replay buffer file when the watcher fires.
**Response:** `chokidar` with `awaitWriteFinish` defers the event until the size stabilizes; ffprobe failure re-enqueues with backoff.
**Recovery:** The clip is indexed once stable; a permanently unprobeable file is flagged rather than silently dropped.

### Rename blocked by Windows file locking

**Condition:** The target file is open in the player (silently permitted on macOS, blocked with `EBUSY`/`EPERM` on Windows).
**Response:** Release the `<video>` handle before any organize step; on failure, abort that step, keep the journal consistent, and report which clip blocked.
**Recovery:** User closes the player and reapplies the plan.

### Path too long

**Condition:** A generated destination exceeds the Windows 260-character limit.
**Response:** Use long-path handling where available, otherwise fail the plan with a per-clip error during preview — before anything is moved.
**Recovery:** User shortens the template or the title.

### Detection conflict or unknown game

**Condition:** Detectors disagree, no alias resolves, the raw name is a known non-game, or the literal `GAME` token survived.
**Response:** Store `needs_review = true` with a null or low-confidence game; never guess.
**Recovery:** The Review Queue lets the user assign a game once; `AliasResolver.learn` makes the fix permanent for all future matches.

### ffmpeg or ffprobe binary not executable

**Condition:** The packaged app cannot spawn the bundled binary (missing `asarUnpack`, or the execute bit stripped on macOS).
**Response:** Fail fast at startup with an actionable diagnostic; disable thumbnails, probing, and export rather than failing silently per-clip.
**Recovery:** Verified early in development and covered by a packaged-build smoke test.

### Export failure or cancellation

**Condition:** ffmpeg exits non-zero, the destination fills up, or the user cancels.
**Response:** Delete the partial output, set the `exports` row to a terminal status, and surface the captured stderr tail.
**Recovery:** Retry with the same or adjusted settings; the source clip is untouched.

---

## Testing Strategy

### Unit testing

Vitest, with the pure layers tested exhaustively because they carry the risk:

- `normalizeGameName`, `isJunk`, `parseFilename`, `resolveRecordedAt`, `reconcileDetections`, and path normalization are pure functions with table-driven tests.
- The filename table includes every example and every edge case listed in this document, drawn from the real library: copy suffixes, double spaces, literal `GAME`, zero-width characters, trailing spaces, build junk, `™`/`®`, `®_` → `:`, and non-game window titles.
- Junk filter tests use the real folder names and the real `._`-prefixed pairs.
- Repository tests run against an in-memory SQLite database with the real migrations, covering upsert-by-content-key, soft delete, manual-field preservation, and transactional bulk assignment.

### Property-based testing

**Library:** `fast-check`.

Every numbered item in Correctness Properties becomes a property test. Generators produce synthetic library trees (random folder kinds, random ladder-conforming filenames, junk siblings, duplicate content, renames, and moves) so that scan idempotence, rename survival, organize/undo, and normalization are checked across thousands of shapes rather than a handful of fixtures.

### Fixtures

Tiny ffmpeg-generated media files committed to the repository: a few seconds of synthetic video in `.mkv` and `.mp4`, one multi-audio-track file, one file with a container `creation_time`, one without, and one deliberately truncated file. Plus a committed filename corpus extracted from the real library (names only, no media).

### Parser report (run before anything depends on it)

A CLI task runs the parser over the real library and emits a report: match counts per ladder pattern, unmatched filenames, extracted titles, resolved dates with their source, and detected games with confidence. Nothing is committed to the database until the report looks right. The same task measures container-`creation_time` coverage across the real library, so no feature is built on a timestamp that turns out to be missing or wrong.

### Integration testing

Main-process services against a temporary library root on a real filesystem: attach, scan, rename outside the app, rescan, verify metadata survival; organize plan, apply, undo, verify exact paths; export a range and probe the output for duration and audio track count.

### End-to-end

Playwright-Electron smoke tests at the end of the build: launch, attach a fixture library, see the grid populate, open a clip, play it, add a marker, export, and confirm the output file exists. One test runs against the packaged build to catch `asarUnpack` and native-module failures that only appear after packaging.

### CI matrix

Typecheck, lint, and tests run on `windows-latest` and `macos-latest` for every pull request. Windows-specific tests cover file locking during rename and long-path handling; macOS-specific tests cover AppleDouble generation and execute permissions on the bundled binaries.

---

## Performance Considerations

| Concern | Approach |
|---|---|
| Library scale | ~600–1,200 clips today; design target is low thousands |
| Grid rendering | Virtualized from day one via `@tanstack/react-virtual`; the grid never mounts more than the visible window plus overscan |
| Scan cost | `(size, mtime ± tolerance)` fast path avoids hashing unchanged files; the partial hash reads only 3 MB regardless of file size |
| ffmpeg load | A single concurrency-limited job queue serializes probe, thumbnail, remux, and export work so a scan cannot saturate the machine or the USB bus |
| Thumbnails | Generated once, content-keyed, cached in `.clipmanager/thumbs`, generated lazily in visible-first order |
| Query cost | Filtering and sorting happen in SQL with supporting indexes and keyset pagination; the renderer never filters a full library in memory |
| USB bandwidth | Media reads are sequential and batched; thumbnail generation yields to active playback |
| Stats | Aggregations run in SQL and are cached per filter signature; stats are explicitly lower priority than playback and organization |

---

## Security Considerations

- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`. The renderer has no Node access and no filesystem access.
- A single narrow `contextBridge` surface. No generic "invoke any channel" escape hatch, no `ipcRenderer` exposure.
- Every IPC payload is validated in the main process at the boundary. Renderer-supplied paths are rejected unless they resolve inside the attached library root or the configured export destination; `..` traversal is rejected.
- ffmpeg and ffprobe are spawned with argument arrays, never through a shell, so filenames containing quotes, spaces, or shell metacharacters cannot inject commands.
- The app is read-only with respect to media by default; destructive capability is confined to the previewed, journaled, undoable organize flow.
- Excluded junk files are recorded, never deleted.
- Remote content is not loaded into the renderer; navigation and new-window creation are blocked.
- No telemetry, no network calls. The library is personal media and stays local.

---

## Dependencies

| Dependency | Role | Notes |
|---|---|---|
| Electron (pinned) + Electron Forge + Vite | App shell, build, packaging | Version pinned so `better-sqlite3` native rebuilds stay reproducible |
| React + TypeScript | Renderer | Strict mode |
| `better-sqlite3` | Portable metadata store | Numbered SQL migrations driven by `PRAGMA user_version`, behind a repository interface so swapping to `node:sqlite` stays contained |
| `ffmpeg-static`, `ffprobe-static` | Probe, thumbnails, remux, export | Spawned directly via `child_process`; progress parsed from stderr; no `fluent-ffmpeg`. Must be listed in `asarUnpack` or the packaged app cannot execute them |
| `chokidar` | Filesystem watching | `awaitWriteFinish` is required because OBS writes progressively and a naive watcher ingests truncated files |
| Tailwind + shadcn/ui | UI | |
| `@tanstack/react-virtual` | Grid virtualization | |
| `@tanstack/react-query` | IPC-backed data | |
| `zustand` | Transient UI state | |
| `recharts` | Statistics charts | |
| `vitest`, `fast-check` | Unit and property tests | |
| `@playwright/test` with Electron | End-to-end smoke tests | Run late, including against the packaged build |

---

## Development Workflow

This project is run like a real product, not a scratch repo.

### Branching

- Trunk-based on `main`, with short-lived feature branches.
- Branch names: `feat/<task-slug>`, `fix/<slug>`, `chore/<slug>`.

### Commits

Conventional Commits (`feat:`, `fix:`, `chore:`, `refactor:`, `test:`, `docs:`), scoped where useful, for example `feat(scanner): junk filter`.

### Pull requests

- One PR per task.
- PR template with three required sections: a summary, how-to-demo steps, and a test checklist.
- `main` is protected: no direct pushes, PR required, CI green required.

### CI/CD (GitHub Actions)

| Workflow | Trigger | Jobs |
|---|---|---|
| `ci.yml` | every PR and push to `main` | typecheck, lint, unit + property tests on `windows-latest` and `macos-latest` |
| `release.yml` | version tag | Build the Windows installer and the macOS `.dmg` on their native runners |

A matrix is mandatory rather than a convenience: native modules (`better-sqlite3`) and the bundled ffmpeg binaries do not cross-compile.

### Repo hygiene

Conventional and boring: `.gitignore` (including build output, `.vite`, `out`, and any local library paths), `.editorconfig`, `README` with setup and run instructions, `CONTRIBUTING` notes covering branch/commit/PR conventions, and a Node version pin via `.nvmrc` plus `engines`.

---

## Out of Scope (Phase 2)

Deliberately excluded now, but enabled by the interfaces defined above:

| Deferred capability | Enabled by |
|---|---|
| Visual game detection from sampled frames using a CLIP-style ONNX model trained on the user's accumulated corrections | `GameDetector` interface plus the correction history in `game_aliases` |
| Fully-managed library mode, where the app owns file naming and placement | `OrganizeService` plan/apply/undo plus the `file_operations` journal |
| Audio-track-based detection of which people appear | Stored `audio_tracks` metadata; explicitly not attempted now |
