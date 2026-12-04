# Implementation Plan: Clip Manager

## Overview

Eighteen tasks, each one a working increment of the Electron + React + TypeScript application that ends wired into the running app. The order is deliberate: the pure interpretation layer (probe, scan, parse, date, detection) is built and measured against the real library before any UI depends on it, and the two riskiest areas — assisted organize with undo, and cross-platform packaging — land late but with room left to fix what they surface.

Nothing in this plan implements the Phase 2 items the design defers (visual detection, fully-managed library mode, audio-based people detection).

Implementation language is TypeScript for both processes, as specified throughout the design document.

### Engineering conventions (apply to every task below)

Stated once here rather than repeated in all eighteen tasks:

- **One branch per task**, named `feat/<slug>` and cut from the current `main` head. Fix-up and chore branches use `fix/<slug>` and `chore/<slug>`. The branch is deleted when its pull request merges. _Requirements: 16.5_
- **Conventional Commits** for every commit subject: `feat`, `fix`, `chore`, `refactor`, `test`, or `docs`, an optional parenthesized scope, then `: ` and a non-empty description. _Requirements: 16.6_
- **One pull request per task**, using the repository template with all three sections filled: summary, how-to-demo steps, and test checklist. The how-to-demo section reproduces that task's **Demo** line. _Requirements: 16.7_
- **CI green before merge** on both `windows-latest` and `macos-latest`: typecheck, lint, unit tests, property tests. `main` is protected against direct pushes. _Requirements: 16.1, 16.2, 16.4_
- **Property-based tests use `fast-check`** with at least 100 generated iterations per run, configured globally so every CI run satisfies the floor. _Requirements: 16.3_
- **Fixtures** are tiny ffmpeg-generated videos committed to the repository (short synthetic `.mkv` and `.mp4`, one multi-audio-track file, one carrying a container `creation_time`, one without, one deliberately truncated, one 4 KB AppleDouble-shaped stub), plus a committed filename corpus extracted from the real library — names only, no media.
- **The real library at `E:\OBS Recordings` is read-only.** Measurement tasks may read it; no test and no automated step may write to it, rename within it, or delete from it. Tests that need a writable tree create a temporary root.
- **Optional sub-tasks** are postfixed with `*`. Property tests and the parser corpus suite are *not* marked optional: Requirement 16.3 makes the property suite a CI gate, and the design names the parsing layer as the project's main correctness risk. Supplementary unit and integration suites are optional.

---

## Tasks

- [ ] 1. Project scaffold and typed IPC spine
  - **Demo:** the app window opens and displays the app, Electron, and Node versions fetched from the main process over the typed bridge, with CI green on both runners for the first pull request.

  - [x] 1.1 Initialize the repository and toolchain
    - Fetch the empty `main` from `https://github.com/JonahIrons/clip-manager.git` and bootstrap Electron Forge + Vite + React + TypeScript in strict mode
    - Add Vitest, ESLint, Prettier, `.gitignore` (build output, `.vite`, `out`, local library paths), `.editorconfig`, `.nvmrc` plus an `engines` Node pin, `README` with setup and run instructions, and `CONTRIBUTING` covering the branch, commit, and PR conventions
    - _Requirements: 16.5, 16.6_

  - [x] 1.2 Harden the Electron shell and the preload bridge
    - Create the `BrowserWindow` with `contextIsolation: true`, `sandbox: true`, and `nodeIntegration: false`
    - Expose exactly one namespaced `clipManager` object through `contextBridge`, with no `ipcRenderer` and no generic invoke-any-channel escape hatch
    - Block navigation and new-window creation; load no remote content
    - _Design: Architecture → Process model; Security Considerations_

  - [ ] 1.3 Build the typed request/response IPC helper
    - Define one shared channel registry mapping channel name to request and response payload types, imported by both main and renderer
    - Implement the main-side `registerHandler` and the preload-side `invoke` over that registry, validating every inbound payload in the main process at the boundary
    - Make an unregistered channel name a compile-time error rather than a runtime failure
    - _Design: Components and Interfaces → IPC surface_

  - [x] 1.4 Add the repository workflow scaffolding
    - Pull request template with the three required sections: summary, how-to-demo, test checklist
    - `ci.yml` running typecheck, lint, unit test, and property test jobs on `windows-latest` and `macos-latest` for every pull request targeting `main` and every push to `main`, configured so each property test runs at least 100 iterations and so a failure identifies the job, the runner, and the failing case
    - Protected-`main` configuration: direct pushes rejected, pull request required, every CI job on both runners required to pass before merge
    - _Requirements: 16.1, 16.2, 16.3, 16.4, 16.7, 16.15_

  - [ ] 1.5 Wire the version panel end to end
    - Register an `app.versions` handler in main and render its result in the React app through the typed bridge, proving the whole spine with no orphaned code
    - _Design: Components and Interfaces → IPC surface_

  - [ ]* 1.6 Write tests for the IPC spine
    - A typed call round-trips request and response through main
    - A type-level test asserts that an unregistered channel fails to compile
    - A malformed payload is rejected by boundary validation rather than reaching the handler
    - _Design: Security Considerations_

- [ ] 2. Portable SQLite with migrations, backup, and locking
  - **Demo:** a diagnostics panel showing the resolved database path, the current schema version, the lock holder, and the row count of every table, for a library root picked at runtime.

  - [ ] 2.1 Add `better-sqlite3` with migrations
    - Wire the Electron native rebuild for `better-sqlite3` and pin the Electron version so rebuilds stay reproducible
    - Put the database behind a repository interface, as the design requires, so the driver can be swapped without touching callers
    - Implement the migration runner on `PRAGMA user_version`, applying in ascending order every migration whose version exceeds the recorded version
    - Write migration `001` creating the full schema from the design: `library_roots`, `folders`, `clips`, `games`, `game_aliases`, `tags`, `clip_tags`, `people`, `clip_people`, `markers`, `collections`, `exports`, `file_operations`, `scan_runs`, `ignored_files`, with the unique `clips.content_key`, the `(root_id, rel_path)` index, the unique normalized `game_aliases.raw_name`, foreign keys enabled, and composite primary keys on `clip_tags` and `clip_people`
    - _Requirements: 1.1_

  - [ ] 2.2 Implement library attach, detach, and machine-local settings
    - Resolve the database at `<library root>/.clipmanager/library.db`, with the documented `userData` fallback
    - Report the library as attached with the root identifier and the recorded clip count; on detach run a WAL checkpoint, close, refresh the backup, delete the lock file, and report detached
    - Store the current mount path, window and interface preferences, and export destination in `userData` only, and none of them in the portable database
    - Gate the interface into require-library mode while nothing is attached, offering only the attach action
    - _Requirements: 1.1, 1.5, 1.6, 1.14_

  - [ ] 2.3 Implement the lock file
    - Write a lock file in `.clipmanager/` recording machine name and process identifier on attach
    - Open read-only and report another machine holding the library when the lock names a different machine or a live local process identifier, performing no portable write
    - Report a lock naming this machine with a dead process identifier as stale, and overwrite it only on explicit user request
    - _Requirements: 1.7, 1.8, 1.9_

  - [ ] 2.4 Implement backup and removable-media safety
    - Refresh the `userData` backup on library open and on clean close, keeping the previous backup readable until the new copy is complete
    - Choose and document the journal mode used for removable media
    - On the root becoming unreadable, run a WAL checkpoint, close the database, cancel in-flight work, and switch to require-library mode within 5 seconds
    - On open failure, integrity-check failure, or migration failure, report the failure, offer restore from the `userData` backup, and leave the existing file on disk unmodified
    - On the recorded root becoming readable again, verify the lock, reopen, refresh the backup, and start an incremental scan
    - _Requirements: 1.10, 1.11, 1.12, 1.15_

  - [ ] 2.5 Wire the diagnostics panel
    - Expose database path, schema version, lock holder, and per-table counts over the typed bridge and render them
    - _Requirements: 1.1, 1.7_

  - [ ]* 2.6 Write tests for the database layer
    - Migrations apply from an empty file and re-run as a no-op
    - A failing migration rolls back and leaves the file byte-unmodified rather than replaced by an empty database
    - Stale versus live lock detection on both platforms
    - Backup and restore round-trip
    - Unmount path performs the checkpoint and close
    - _Requirements: 1.1, 1.8, 1.9, 1.11, 1.12_

- [ ] 3. Media probing and the job queue
  - **Demo:** probe any file picked in the app and see its full technical metadata; then run a batch probe over a sample of the real library and read the reported share of clips that carry a container `creation_time`, which is the measurement the date-resolution chain depends on.

  - [ ] 3.1 Resolve and spawn the bundled binaries
    - Resolve `ffprobe-static` and `ffmpeg-static` paths correctly in development and in a packaged (`asarUnpack`) layout from one code path
    - Spawn exclusively with an argument array, never through a shell, so filenames containing quotes, spaces, or shell metacharacters cannot inject commands
    - Define the typed error taxonomy callers will branch on: binary missing, binary not executable, non-zero exit, unparseable output, timeout
    - _Requirements: 14.12, 16.9_

  - [ ] 3.2 Implement the probe service
    - Probe duration, width, height, frame rate, video codec, audio codec, audio track count, container, and `creation_time`, and persist them to the `clips` columns
    - Leave a field null when the probe does not determine it, so the interface can distinguish unknown from zero
    - _Requirements: 2.16, 6.8_

  - [ ] 3.3 Build the concurrency-limited job queue
    - One queue serializing every ffmpeg and ffprobe job kind — probe, thumbnail, remux, export — so a scan cannot saturate the machine or the USB bus
    - Typed job kinds, priority ordering, per-job cancellation, and progress events
    - Built here rather than later because thumbnails, remux, and export all reuse it
    - _Requirements: 2.16_

  - [ ] 3.4 Wire the probe panel and the library measurement task
    - A panel that probes a picked file and renders the result
    - A read-only batch task over a sample of the real library reporting the count of files carrying a container `creation_time`, the total count, and that count as a percentage
    - _Requirements: 4.11_

  - [ ]* 3.5 Write tests for probing and the queue
    - Probe the `.mp4` and `.mkv` fixtures and assert every extracted field
    - Typed errors for a corrupt file, a `.png`, and a 4 KB AppleDouble stub
    - The queue never exceeds its concurrency cap and cancels an in-flight job
    - _Requirements: 2.16, 6.8_

- [ ] 4. Scanner, junk filtering, and ingest
  - **Demo:** scan the real library and see every genuine clip in a plain table, with an ignored-file count that should closely match the `._` population on the drive.

  - [ ] 4.1 Implement path normalization and the junk filter
    - Normalize a clip location to a relative path with forward slashes only, no drive letter, no volume name, no leading separator, and no `..`, producing a character-identical result on Windows and macOS, compared case-insensitively
    - Implement `isJunk`: exclude any name beginning with `._`, and `.DS_Store`, `.Spotlight-V100`, `.fseventsd`, `.Trashes`, `$RECYCLE.BIN`, `System Volume Information`, `desktop.ini`, and `.clipmanager` case-insensitively; admit only the `.mkv` and `.mp4` extension allowlist and exclude everything else with reason `extension`
    - Keep both functions pure, with no filesystem access
    - _Requirements: 1.2, 1.3, 1.4, 2.2, 2.3_

  - [ ] 4.2 Implement the content key
    - SHA-256 over byte size plus the first, middle, and last 1 MB for a file of 3 MB or more
    - SHA-256 over byte size plus the whole file for a file below 3 MB
    - Identical content produces an identical key at every relative path and on every machine
    - _Requirements: 2.6, 2.18_

  - [ ] 4.3 Implement the walk and reconciliation
    - Recursive walk that never descends into an excluded directory, recording exactly one `ignored_files` row per excluded `(root_id, rel_path)` with a reason distinguishing name-based from extension-based exclusion, and leaving every excluded file on disk
    - The `(size, mtime within MTIME_TOLERANCE_MS)` fast path reusing the stored content key with no content read, the content-hash fallback when it misses, and full-scan mode that hashes every admitted entry
    - New, moved, and missing reconciliation: insert new clips, retain the clip identifier and every metadata row when a known content key appears at a new path, and soft-delete via `deleted_at` only on an uncancelled run
    - Preserve every field whose source is `manual`, including `title_source` and `recorded_at_source`, plus user-assigned game, tags, people, markers, rating, and favorite
    - Commit upserts in transactions of at most `SCAN_BATCH_ROWS` rows; cancel within 1000 ms writing no deletions for that run; leave an unreadable entry's row untouched, set no `deleted_at` for it, continue the walk, and report it as failed
    - Record the run in `scan_runs`, emit progress at intervals no longer than 1000 ms, and enqueue a probe job and a thumbnail job per inserted clip
    - _Requirements: 2.1, 2.4, 2.7, 2.8, 2.9, 2.10, 2.11, 2.12, 2.13, 2.14, 2.15, 2.16, 2.17, 2.19, 2.20_

  - [ ] 4.4 Write the property test for the junk filter
    - **Property 3: Junk filter soundness and completeness**
    - **Validates: Requirements 2.2, 2.3, 2.4**

  - [ ] 4.5 Write the property test for path normalization
    - **Property 7: Path normalization is idempotent and platform-independent**
    - **Validates: Requirements 1.2, 1.3, 1.4**

  - [ ] 4.6 Write the property test for rescan idempotence
    - **Property 1: Rescan idempotence**
    - **Validates: Requirements 2.1, 2.9, 2.13**
    - Generator produces synthetic library trees with random folder shapes, junk siblings, and duplicate content

  - [ ] 4.7 Write the property test for metadata survival
    - **Property 2: Metadata survives external rename or move**
    - **Validates: Requirements 1.13, 2.10, 2.12, 4.8, 10.6**
    - Marker, rating, and favorite retention assertions stay in place and are re-asserted when those fields exist after Task 13

  - [ ] 4.8 Wire scan controls and the results table
    - Start, cancel, full-scan, and live progress in the interface
    - A plain table of live clips plus the ignored-file summary count reported by the completed run
    - _Requirements: 2.5, 2.14, 2.17_

  - [ ]* 4.9 Write integration tests for the scanner
    - Against a temporary root on a real filesystem: ignored count matches a seeded `._` population, cancellation writes no `deleted_at`, an unreadable entry is reported without side effects, and a rename outside the app preserves the clip identifier
    - _Requirements: 2.5, 2.14, 2.20_

- [ ] 5. Filename grammar parser
  - **Demo:** the `Parser_Report` run over the real library, showing per-pattern match counts, the unmatched filenames, and the extracted title per file — reviewed before any of it is written to the database.

  - [ ] 5.1 Implement `Name_Normalizer`
    - Remove U+200B, U+200C, U+200D, and U+FEFF; map `®_` to `:` before removing `™`, `®`, and `©`
    - Remove only parenthetical groups whose content is comma-separated build-descriptor tokens such as `(64-bit, DX11, Cooked)`, retaining every other parenthetical
    - Trim and collapse internal whitespace runs; preserve display casing and fold case only in the comparison key; idempotent under a second pass
    - _Requirements: 3.14, 3.15, 3.16, 3.17, 3.18, 3.19, 3.20_

  - [ ] 5.2 Implement the ten-rung ladder
    - Preparation pipeline in the documented order: strip extension, strip the uppercase folder prefix, strip a Windows copy suffix ` (1)`/` (2)`/` (3)`, strip a Game Bar split suffix ` 01`/` 02`, then normalize
    - First-match-wins evaluation recording `matchedPattern` 1 through 10, or 0 with capture source `other` and the prepared text as the title when nothing matches
    - Folder-kind disambiguation for the shared `YYYY-MM-DD HH-mm-SS` shape: window-title leading text becomes the game candidate with a null title in a `mixed` folder, and becomes the title with a null game candidate in a `game` or `category` folder; trailing and parenthetical game segments become the game candidate with the preceding text as the title
    - Date parts extracted only when calendar-valid and in range, with a two-digit year mapping to 2000–2099, and null date parts retaining the matched pattern, title, game candidate, and capture source when the parts are invalid
    - Exactly one capture source per match from `obs`, `shadowplay`, `gamebar`, `medal`, `other`; the `literal-game` flag set exactly when the description slot is the bare token `GAME`; a null title when normalization leaves no character
    - Pure and deterministic with no filesystem access
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 3.10, 3.11, 3.12, 3.23, 3.24, 3.25_

  - [ ] 5.3 Build the filename corpus and the table-driven suite
    - Commit the filename corpus extracted from the real library, names only
    - The heaviest suite in the project: one case per ladder rung and one per entry in the design's edge-case table — copy suffixes, double spaces, literal `GAME`, zero-width injection, trailing spaces in Game Bar titles, build-junk parentheticals, `™`/`®`/`©`, `®_` to `:`, and non-game window titles
    - _Requirements: 3.1, 3.2, 3.11_

  - [ ] 5.4 Write the property test for the parse round-trip
    - **Property 4: Parse round-trip**
    - **Validates: Requirements 3.1, 3.2, 3.11, 3.12, 3.13**
    - Generator renders ladder-conforming filenames from a title, date, and folder prefix

  - [ ] 5.5 Build the `Parser_Report` task
    - Emit the match count for each of the ten rungs and for `matchedPattern` 0, the list of unmatched filenames, and the extracted title per filename
    - Read the library and write no row to the portable database
    - _Requirements: 3.21, 3.22_

  - [ ] 5.6 Checkpoint — the interpretation layer is measured
    - Ensure all tests pass, ask the user if questions arise.

- [ ] 6. Date resolution
  - **Demo:** the scan table gains a resolved date column with the source shown per clip, and the container-timestamp coverage number from Task 3 becomes a real per-clip value.

  - [ ] 6.1 Implement `Date_Resolver`
    - Strict priority `manual` > `filename` > `container` > `mtime`, treating a source as unavailable when it holds no value or a value that is not a calendar-valid date and moving to the next
    - `lowConfidence` true only for `mtime`; ISO-8601 output that parses to a calendar-valid date and time; `recorded_at_source` stored as exactly one of `manual`, `filename`, `container`, `mtime`
    - Re-selection when a higher-priority source becomes available
    - Pure and deterministic with no filesystem access
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.12_

  - [ ] 6.2 Implement the manual date override
    - Store a committed override unchanged with `recorded_at_source` set to `manual`
    - Reject a value that is not a calendar-valid date and time at or before now, with an error, retaining the existing date and source
    - Retain a `manual` date and source through every later scan including a full rescan
    - _Requirements: 4.7, 4.8, 4.14_

  - [ ] 6.3 Write the property test for date resolution
    - **Property 5: Date resolution is deterministic and monotonic in source priority**
    - **Validates: Requirements 4.1, 4.2, 4.5, 4.6**

  - [ ] 6.4 Wire the resolved date into the scan table and the report
    - Resolved date and its source label per clip in the table and in the detail view
    - Extend `Parser_Report` to emit the resolved date with its source per filename, and the container `creation_time` coverage count, total, and percentage over the real library
    - _Requirements: 3.21, 4.10, 4.11_

  - [ ]* 6.5 Write unit tests for date resolution
    - The full availability-and-validity table across the four sources
    - Override validation boundaries, and `manual` retention across an incremental and a full rescan
    - _Requirements: 4.8, 4.12, 4.14_

- [ ] 7. Folder typing, alias resolution, and the detection pipeline
  - **Demo:** the library grouped by game with real counts — one Valorant rather than four, `PHASMAPHOBIA` folded into Phasmophobia — and the Chrome and Media Player captures sitting in Needs Review rather than inventing games.

  - [ ] 7.1 Build the folder-typing screen and its persistence rules
    - List every non-junk directory under the root with exactly one kind of `game`, `mixed`, or `category` selectable per folder, proposing `game` for the real game folders, `mixed` for `Captures` and `Miscellaneous`, and `category` for `CHALLENGES`
    - A `game` folder stores the resolved canonical `game_id` and a null `tag_id`; a `category` folder stores `tag_id` and a null `game_id`; a `mixed` folder stores neither
    - _Requirements: 5.1, 5.2, 5.3, 5.4_

  - [ ] 7.2 Implement `Alias_Resolver`
    - Store `game_aliases.raw_name` in normalized and case-folded form, seeded with canonical names so `PHASMAPHOBIA` resolves to Phasmophobia and the `VALORANT`, `Valorant`, `VALORANT   `, and `VALORANT (OLD)` variants collapse to one identifier
    - Learn from a user assignment or correction with `created_by_user` true, replacing any existing row for that raw name, and resolve that raw name for every later clip, later scan, and after a restart with no further user action
    - Recognize known non-game window titles such as `New Tab - Google Chrome`, `Media Player`, and `MathQuiz - Replit - Google Chrome`
    - _Requirements: 5.13, 5.17, 5.18, 5.19, 5.20_

  - [ ] 7.3 Implement the three shipped detectors
    - `Folder_Type_Detector`: one result for a `game` folder, zero for `mixed`, a tag assignment and zero game results for `category`, zero for a folder with no stored kind
    - `Filename_Grammar_Detector`: one result carrying the parser's game candidate, confidence, and capture source, and zero results when the candidate is null
    - `Container_Tag_Detector`: one result per game-bearing ffprobe metadata tag, zero when there is no probe or no such tag
    - _Requirements: 5.5, 5.6, 5.7, 5.8, 5.9, 5.23_

  - [ ] 7.4 Implement the `Detection_Ladder`
    - Select the highest-confidence result in `[0, 1]` that resolves through `Alias_Resolver`, recording its confidence as `detection_confidence`
    - Set `needs_review` and return a null `game_id` with confidence 0 when nothing resolves; set `needs_review` for a known non-game and for the `literal-game` flag; set `needs_review` when two results resolve to different games within `DETECTION_CONFIDENCE_COMPARABILITY`, returning the higher-confidence result and breaking an exact tie in detector order
    - Treat a detector that errors as having produced zero results; read aliases and write none; pair every null `game_id` with `needs_review` true
    - _Requirements: 5.10, 5.11, 5.12, 5.13, 5.14, 5.15, 5.16, 5.24, 5.25_

  - [ ] 7.5 Write the property test for invented games
    - **Property 10: No invented games**
    - **Validates: Requirements 5.11, 5.12, 5.13, 5.14, 5.15**

  - [ ] 7.6 Write the property test for game-variant collapse
    - **Property 9: Name normalization collapses game variants**
    - **Validates: Requirements 3.14, 3.18, 3.19, 3.20, 5.19, 5.20**
    - Generator injects case, whitespace, double-space, zero-width, trademark, and parenthetical-suffix variants of one canonical name

  - [ ] 7.7 Wire game grouping and the Review Queue
    - Group the library by resolved game with counts
    - `Review_Queue` listing every `needs_review` clip with one of the four reasons — unresolved game, conflicting detector results, non-game window title, literal `GAME` description — and a game assignment that clears the flag and teaches the alias
    - _Requirements: 5.21, 5.22_

  - [ ]* 7.8 Write unit tests for detection
    - Folder-kind versus filename disagreement flags review rather than guessing
    - A user correction creates a permanent alias that survives an application restart
    - _Requirements: 5.12, 5.18, 5.22_

- [ ] 8. Thumbnails and the library grid
  - **Demo:** the real library as a scrollable thumbnail grid showing the hand-written titles as titles, with the game and date as separate chips, and hover to scrub the filmstrip.

  - [ ] 8.1 Implement the thumbnail service
    - Poster frame and hover-scrub filmstrip generated through the Task 3 queue, cached under `.clipmanager/thumbs` keyed by content key, generated at most once per key, served from cache without regenerating, and generated for cards in the visible window before any card outside it
    - Track `thumb_status` so pending and failed states are distinguishable
    - _Requirements: 6.9_

  - [ ] 8.2 Build the virtualized grid and the clip card
    - `@tanstack/react-virtual` grid mounting only the intersecting cards plus an overscan of 0 to 5 card rows defaulting to 2, so the mounted count depends on viewport and overscan and never on library size
    - Card renders thumbnail, displayed name, game chip for a known game, date chip, rating 0 to 5 with 0 shown as unrated, favorite state, and the needs-review badge, with the game name and recorded date never concatenated into the name text
    - A low-confidence marker on a card whose `recorded_at_source` is `mtime`, and none otherwise; a placeholder in the thumbnail area when the thumbnail is pending or failed, with every other card element rendered unchanged
    - _Requirements: 4.9, 4.13, 6.1, 6.3, 6.6, 6.12_

  - [ ] 8.3 Implement the display-name chain and inline rename
    - Displayed name from the first available value among title, game name, filename, where available means present with at least one non-whitespace character after trimming
    - A fallback-title marker and inline rename offered on a card whose name came from the filename
    - Commit a 1-to-200-character trimmed title with `title_source` set to `manual`; reject empty, whitespace-only, or over-length text, leave the stored title and source unchanged, keep the editor open with the entered text, and show the 1-to-200-character error
    - _Requirements: 6.2, 6.4, 6.5, 6.10, 6.11_

  - [ ] 8.4 Implement sorting in SQL
    - Sort by recorded date, added date, rating, duration, size, or title in either direction, comparing titles case-insensitively, placing clips with no value for the field after all valued clips in both directions, and breaking ties by clip identifier so a repeated query returns the same order
    - _Requirements: 6.7_

  - [ ] 8.5 Build the clip detail panel
    - Title, game, tags, people, recorded date with its source, and the technical metadata of duration, container, resolution, frame rate, video codec, audio codec, audio track count, and byte size, each undetermined field rendering an explicit unknown indicator rather than a blank or a zero
    - _Requirements: 6.8_

  - [ ]* 8.6 Write tests for thumbnails and the grid
    - Thumbnail generation is idempotent per content key and invalidates when the content key changes
    - The grid's mounted-card count is independent of library size across two orders of magnitude
    - Inline rename validation boundaries at 0, 1, 200, and 201 characters
    - _Requirements: 6.1, 6.9, 6.10_

- [ ] 9. Player with remux fallback
  - **Demo:** play any clip from the grid inside the app, including an old `.mkv` that self-heals through a background remux if native playback fails, resuming where it left off.

  - [ ] 9.1 Build the player view
    - Resolve a playback URL, load it into the `<video>` element, and start playback inside the built-in chrome with no external application launched
    - Map audio track 1 and leave every other track of a multi-track clip silent
    - _Requirements: 7.1, 7.2_

  - [ ] 9.2 Implement the keyboard shortcuts
    - Play/pause toggle, 5-second seek back and forward per press, single-frame step back and forward per press while paused, and 5 percent volume steps bounded by 0 and 100 percent
    - _Requirements: 7.3_

  - [ ] 9.3 Implement the remux fallback
    - Trigger a stream-copy to fragmented MP4 in `.clipmanager/cache` on a media error, and on `readyState` failing to advance within `STALL_THRESHOLD_MS` of a playback request
    - Reuse a completed cached output keyed by content key without starting another ffmpeg process; evict in least-recently-used order while the cache exceeds `REMUX_CACHE_CAP_BYTES`
    - Schedule playback-initiated probe and remux jobs ahead of every queued thumbnail job; resume from the pre-fallback position within 1 second
    - On a failed remux or an unplayable output, mark the clip unplayable, show the error, expose the stored ffprobe output for inspection, retain the row and metadata, and start no further automatic attempt for that clip this session
    - _Requirements: 7.4, 7.5, 7.6, 7.7, 7.8, 7.9, 7.10_

  - [ ]* 9.4 Write tests for the fallback
    - Fallback fires on a simulated media error and on a simulated stall
    - Remux produces a playable MP4 from the `.mkv` fixture
    - LRU eviction holds the cache at or below the cap
    - A failed remux marks the clip unplayable and triggers no second automatic attempt
    - _Requirements: 7.4, 7.6, 7.7, 7.9_

  - [ ] 9.5 Checkpoint — the library is browsable and watchable
    - Ensure all tests pass, ask the user if questions arise.

- [ ] 10. Tags, people roster, and bulk editing
  - **Demo:** add the six recurring people once, select a dozen clips in the grid, and assign two people and a tag to all of them in a single action.

  - [ ] 10.1 Build the people roster
    - Create, rename, recolor, and delete people with trimmed names of 1 to 64 characters, unique under case-insensitive comparison
    - Reject an empty, over-length, or duplicate name with an error naming the condition, leaving every existing record unchanged
    - Delete a person and every referencing `clip_people` row in one transaction, leaving the titles, tags, and remaining people of the affected clips unchanged
    - _Requirements: 8.1, 8.11, 8.12, 8.13_

  - [ ] 10.2 Implement tags with autocomplete
    - Suggest every existing tag name containing the typed characters case-insensitively once at least one character is typed
    - Create one tag holding the trimmed 1-to-64-character name when it matches no existing name case-insensitively, and assign it to the clip
    - _Requirements: 8.2, 8.3_

  - [ ] 10.3 Implement multi-select and the bulk action bar
    - A selection set that survives scrolling and card recycling, up to the full count of the current filtered result, with bulk tag and bulk people actions presented for it
    - _Requirements: 8.4_

  - [ ] 10.4 Implement transactional bulk assignment
    - Write every resulting `clip_tags` and `clip_people` row for the selection inside one transaction that commits only after the last row is written
    - A repeat application leaves exactly the first application's rows, adds no duplicate pair, and reports as applied
    - A failed row rolls the transaction back, leaves zero rows from the batch written and every pre-existing row unchanged, and reports that the assignment was not applied
    - _Requirements: 8.5, 8.6, 8.7_

  - [ ] 10.5 Write the property test for bulk assignment
    - **Property 8: Bulk assignment is idempotent and transactional**
    - **Validates: Requirements 8.5, 8.6, 8.7**

  - [ ]* 10.6 Write unit tests for the roster
    - Name validation boundaries at 0, 1, 64, and 65 characters, and case-insensitive duplicate rejection
    - Person deletion cascades only to associations
    - _Requirements: 8.1, 8.11, 8.12, 8.13_

- [ ] 11. People suggestions mined from titles
  - **Demo:** hundreds of back-catalogue clips get the right people attached in a few clicks, from titles written years ago.

  - [ ] 11.1 Implement the suggestion matcher
    - Report a roster name as matching a title only where the matched text equals the name case-insensitively and the characters immediately before and after are absent or non-alphanumeric, so `Ian` matches `Ian clutch` and `clutch (Ian)` but not `Brian clutch`
    - Present only matches that have no existing `clip_people` row for that clip-and-person pair
    - _Requirements: 8.8_

  - [ ] 11.2 Build the bulk confirm and reject review
    - A confirmation writes one `clip_people` row with `confirmed` true and creates no duplicate for that pair
    - A rejection is recorded, writes no row, and omits that clip-and-person pair from every later suggestion run
    - _Requirements: 8.9, 8.10_

  - [ ]* 11.3 Write unit tests for the suggester
    - The `Ian` versus `Brian` word-boundary cases and parenthesized matches
    - `+`-delimited name lists in titles parse into separate matches
    - A rejected pair never re-suggests on a later run
    - _Requirements: 8.8, 8.10_

- [ ] 12. Search, filtering, and smart collections
  - **Demo:** "every Valorant clip with Ian in it from last month over 30 seconds" in three clicks, saved as a named collection that reopens to the identical result.

  - [ ] 12.1 Build the filter-to-SQL compiler
    - Case-insensitive substring text search over title and filename, evaluated trimmed and truncated to the first 200 characters
    - Filter by game, tag, person, capture source, needs-review state, favorite state, minimum rating, and recorded-date range: every supplied dimension required, any one value within a multi-valued dimension sufficient, an omitted dimension unconstrained, minimum rating as rating at or above an integer 0 to 5, and the date range inclusive of both endpoints
    - Text search, filtering, sorting, and pagination all evaluated in SQL with keyset pagination ordered by the sort field with clip identifier as the final tiebreaker, at most 500 clips per page, and consecutive pages over an unchanged clip set neither duplicating nor omitting a clip
    - Every clip with `deleted_at` set omitted from search results, filter results, collection results, and facet counts
    - _Requirements: 9.1, 9.2, 9.4, 9.8_

  - [ ] 12.2 Implement facet counts
    - For every value of every facet dimension, the count of clips matching that value together with every applied dimension other than its own, including zero for a value that matches nothing
    - _Requirements: 9.3_

  - [ ] 12.3 Implement saved and system collections
    - Save the current filter under a trimmed 1-to-100-character name, serializing every applied dimension plus sort field and direction into `collections.filter_json` with `is_system` false
    - Reopen a collection into a filter whose every dimension, sort field, and direction equals the saved one, returning the same clips in the same order
    - Provide exactly two system collections, Favorites and Needs Review, with `is_system` true
    - Reject an empty, over-length, or case-insensitively duplicate name with an error, leaving every collection row unchanged; report a collection whose stored filter fails to deserialize or references a deleted game, tag, or person, return no clips for it, and retain its row
    - _Requirements: 9.5, 9.6, 9.7, 9.9, 9.10_

  - [ ]* 12.4 Write tests for query evaluation
    - Filter-to-SQL coverage per predicate and for representative combinations
    - Facet counts agree with the result sets they describe
    - Filter serialization round-trips through `filter_json`
    - Consecutive keyset pages over a fixed clip set neither duplicate nor omit a clip
    - _Requirements: 9.2, 9.3, 9.4, 9.6_

- [ ] 13. Favorites, ratings, and markers
  - **Demo:** mark the good part at 0:42, label it, jump straight back to it from the marker rail, and star the clip into Favorites.

  - [ ] 13.1 Implement ratings and favorites
    - Store an integer rating 0 to 5 from the grid or the player, where 0 records unrated, replacing the previous value; reject a non-integer or out-of-range submission with an error and retain the previous rating
    - Toggle favorite state to the inverse of the stored value from either surface
    - _Requirements: 10.1, 10.2, 10.8_

  - [ ] 13.2 Implement `Marker_Service`
    - Store one marker per add at the playhead rounded to the nearest whole millisecond, with the supplied kind and a label of up to 120 characters, storing an empty label when none is supplied
    - While duration is known, keep timestamps within 0 through duration and reject an out-of-range submission with an error and no row written; while duration is unknown, accept 0 or greater and store nothing below 0
    - _Requirements: 10.3, 10.5, 10.9, 10.10_

  - [ ] 13.3 Build the marker rail
    - Exactly one indicator per marker of the open clip, positioned on the scrubber at its timestamp, with the label displayed only when non-empty
    - Selecting a marker seeks to within 100 milliseconds of its timestamp
    - _Requirements: 10.4, 10.7_

  - [ ] 13.4 Preserve markers, ratings, and favorites across a scan
    - A scan retains every marker timestamp, label, and kind unchanged along with the clip's rating and favorite state
    - _Requirements: 10.6_

  - [ ] 13.5 Write the property test for marker bounds
    - **Property 11: Markers and export ranges stay in bounds** — marker half
    - **Validates: Requirements 10.5**

  - [ ]* 13.6 Write unit tests for markers
    - Marker create, read, update, and delete including the empty-label and unknown-duration cases
    - Marker, rating, and favorite retention through an incremental and a full rescan
    - _Requirements: 10.3, 10.6, 10.10_

- [ ] 14. Live folder watching
  - **Demo:** save a replay in OBS and watch it appear in the grid within seconds, correctly detected, with its `GAME` prefix flagged for naming.

  - [ ] 14.1 Implement the watcher
    - `chokidar` watching the root recursively with `awaitWriteFinish` configured at `WATCH_STABILITY_MS` stability and `WATCH_POLL_MS` polling, deferring ingest while the byte size differs across consecutive polls
    - Coalesce events arriving within `WATCH_DEBOUNCE_MS` into one ingest pass
    - Start watching only after the Scanner reports the startup reconciliation scan complete
    - Apply the Requirement 2 exclusion rules to every detected entry so no junk enters through the live path
    - _Requirements: 11.1, 11.2, 11.4, 11.6, 11.11_

  - [ ] 14.2 Implement the live ingest path
    - A size that holds steady across `WATCH_STABILITY_MS` creates exactly one clip row, one probe job, and one thumbnail job
    - An event for an already-ingested path whose content key is unchanged creates no row and enqueues no job
    - A failed probe re-enqueues within `PROBE_RETRY_BUDGET` retries with the delay doubling from 1000 ms; an exhausted budget retains the row, sets `needs_review` with a probe-failure reason, and enqueues nothing further
    - _Requirements: 11.3, 11.5, 11.9, 11.10_

  - [ ] 14.3 Handle the root becoming unreadable
    - Stop watching, present the affected clips as unavailable, retain every clip and metadata row, and set `deleted_at` on none
    - _Requirements: 11.7, 11.8_

  - [ ]* 14.4 Write tests for the watcher
    - A simulated progressive write ingests exactly once and only once complete
    - Rapid multi-file drops batch into one pass
    - Repeat events for an ingested path create nothing new
    - A missing root sets no `deleted_at`
    - _Requirements: 11.2, 11.3, 11.4, 11.8, 11.9_

- [ ] 15. Assisted organize with undo
  - **Demo:** take a `GAME 08-10-2025 16H-20-56S.mp4`, give it a title and a game, review the planned rename and move without anything being touched, apply it, then undo it and confirm the file is back at its exact original path. This replaces the manual step the whole product exists to automate.

  - [ ] 15.1 Implement preview-only planning
    - One plan row per selected clip carrying source path, proposed destination path, and every applicable conflict and path-length warning, with read-only filesystem access for the entire planning pass
    - Report a destination that case-insensitively matches an existing path or another step's destination as a collision on every affected row, and reject an apply of that plan with no filesystem write
    - Apply long-path prefixing where the platform supports it and report no warning; otherwise report a path-length error during preview and reject the apply with no filesystem write
    - Write every destination path in full, with no truncated or shortened component
    - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5_

  - [ ] 15.2 Implement apply
    - Recompute and compare the content key of every source against the recorded key, completing every comparison before the `file_operations` row and before the first filesystem write; on a mismatch abort the whole apply before the journal row and before any write, leave every source and stored path unchanged, and report which clip failed
    - Write and commit the `file_operations` row with complete `before_json` and `after_json` before the first filesystem write
    - Same-volume steps use a single rename; cross-volume steps copy, verify byte size and content key, then delete the source only after both match, and on a mismatch delete the copy, mark the operation failed, abort the remaining steps, and leave the source at its original path with its stored path unchanged
    - Release the player's file handle before a step that targets the open clip; on a release or write failure abort that step and the remaining steps, leave the journal row marked failed with `before_json` and `after_json` intact so completed steps stay undoable, and report the blocking clip
    - Update the affected clip's stored relative path after each completed write, before the next step
    - Perform no rename, move, overwrite, or delete of a media file anywhere in the application except as a step of an applied operation or its undo
    - _Requirements: 12.6, 12.7, 12.8, 12.9, 12.10, 12.11, 12.12, 12.13, 12.14, 12.17_

  - [ ] 15.3 Implement undo
    - Restore every affected file to the exact path recorded in `before_json`, restore every stored relative path, and set `undone_at` only after the last restore completes
    - On a failed restore step, abort the remaining steps, leave `undone_at` null, and report the blocking clip
    - _Requirements: 12.15, 12.16_

  - [ ] 15.4 Write the property test for organize and undo
    - **Property 6: Organize-then-undo is the identity**
    - **Validates: Requirements 12.1, 12.8, 12.15**
    - Generator produces conflict-free plans over a temporary root, never the real library

  - [ ]* 15.5 Write integration tests for organize
    - A dry run touches no byte on disk
    - A content-key mismatch aborts before the `file_operations` row exists
    - A cross-volume verification failure leaves the source intact and the copy removed
    - A file open in the player renames successfully on Windows after handle release
    - _Requirements: 12.1, 12.7, 12.11, 12.12_

  - [ ] 15.6 Checkpoint — destructive capability is journaled and reversible
    - Ensure all tests pass, ask the user if questions arise.

- [ ] 16. Duplicate review
  - **Demo:** see how much of the library is redundant, consolidate a group's metadata into one chosen survivor, and confirm every file is still on disk.

  - [ ] 16.1 Implement exact-duplicate grouping
    - Group every set of two or more live clips sharing a content key, excluding every clip with `deleted_at` set from every group
    - _Requirements: 13.1_

  - [ ] 16.2 Implement near-duplicate grouping
    - Group live clips not already in an exact group that each carry a resolved game and recorded date, share that game, and whose recorded dates lie within `DUP_TIME_WINDOW_S`, durations within `DUP_DURATION_TOLERANCE_S`, and byte sizes within `DUP_SIZE_TOLERANCE_PCT` of the group's largest
    - _Requirements: 13.2_

  - [ ] 16.3 Build the duplicate review view
    - Per clip in the group: relative path, recorded date with source, duration, byte size, container, title, resolved game, tags, people, rating, favorite state, and marker count, with no clip preselected as survivor
    - _Requirements: 13.3_

  - [ ] 16.4 Implement the metadata merge
    - Merge title, game, tags, people, markers, rating, and favorite into the chosen survivor in one transaction, taking the union for tags, people, and markers and keeping one marker where two share both timestamp and label
    - For a single-value field the survivor already holds, keep the survivor's value and discard the others; where the survivor holds none, copy the value from the clip with the earliest added date that holds one
    - Retain every file on disk at its existing path with unchanged bytes, and retain every clip row and content key; perform no media write and route every removal offered through a previewed, journaled organize plan
    - Roll the whole transaction back on any failed write, leaving every clip's metadata as it was, and report that the merge did not complete
    - _Requirements: 13.4, 13.5, 13.6, 13.7, 13.8, 13.9_

  - [ ]* 16.5 Write tests for duplicate review
    - Exact grouping is precise across a seeded set of shared and distinct content keys
    - The near-duplicate heuristic finds the known `Holy Classic Flick` trio spread across three folders
    - A merge preserves tags, people, markers, and ratings under the documented conflict rules
    - A failed merge rolls back fully
    - _Requirements: 13.1, 13.2, 13.4, 13.7, 13.8, 13.9_

- [ ] 17. Trim and export
  - **Demo:** trim a 75-second replay down to the eight seconds that matter, see the realized keyframe boundaries and total drift before starting, and export it in about a second.

  - [ ] 17.1 Implement in and out selection
    - Accept a range satisfying `0 <= inMs < outMs <= durationMs` while the probed duration is known
    - Reject a job with no probed duration or a range violating that constraint: no ffmpeg process, no `exports` row, and an error naming the rejected range
    - _Requirements: 14.1, 14.13_

  - [ ] 17.2 Implement keyframe probing and the fast-cut preview
    - Realized in point as the greatest keyframe at or before `inMs`, or 0 when none; realized out point as the least keyframe at or after `outMs`, or the duration when none
    - Display realized in, realized out, and total drift as `(inMs - realizedIn) + (realizedOut - outMs)` before the job starts, refreshed whenever the accepted range changes
    - _Requirements: 14.2, 14.3_

  - [ ] 17.3 Implement export job execution
    - Fast mode stream-copies, records the realized boundaries in the `exports` row, and produces a duration equal to realized out minus realized in within one source frame interval; precise mode re-encodes to the requested boundaries within one frame interval and records `inMs` and `outMs` unchanged
    - Audio map defaults to every source track in source order, allows any non-empty subset, includes exactly the mapped tracks in the mapped order, and rejects an empty map or an absent track index with no process, no row, and an error
    - Destination defaults to a local-machine folder rather than the library volume and is configurable to any writable folder; reject a non-existent or non-writable destination with no process, no row, and an error
    - Progress at least once per second as an integer 0 to 100 parsed from the ffmpeg output stream, cancellation stopping the process within 2 seconds, partial output deleted on failure or cancellation with the row set to `failed` or `cancelled` and the stderr tail surfaced, `done` with the output path recorded on success, and the source left unchanged in byte size and content key either way
    - Spawn ffmpeg and ffprobe with an argument array, never a shell command line
    - _Requirements: 14.4, 14.5, 14.6, 14.7, 14.8, 14.9, 14.10, 14.11, 14.12, 14.14, 14.15_

  - [ ] 17.4 Write the property test for the fast cut
    - **Property 12: Fast cut never loses requested footage**
    - **Validates: Requirements 14.2, 14.3**

  - [ ] 17.5 Write the property test for export range bounds
    - **Property 11: Markers and export ranges stay in bounds** — export half
    - **Validates: Requirements 14.1**

  - [ ]* 17.6 Write integration tests for export
    - Both modes land within their stated duration tolerance, verified by probing the output
    - The output carries exactly the requested audio tracks in order
    - Cancellation removes the partial file and sets a terminal status
    - A filename containing quotes, spaces, and shell metacharacters exports safely through the argument array
    - _Requirements: 14.4, 14.5, 14.7, 14.10, 14.12_

- [ ] 18. Statistics, packaging, CI release, and cross-machine verification
  - **Demo:** an installed application on the gaming PC and on the Mac, reading the same portable library off the same SSD, with every title, tag, person, marker, rating, and thumbnail intact after the drive is carried between them and nothing re-ingested as a duplicate.

  - [ ] 18.1 Implement the statistics aggregations
    - In SQL over every non-deleted clip: clip count and total duration per game summing only known durations, clip count per calendar month of resolved recorded date, clip count per person counting a clip once per person on it, storage per game, and clip count per capture tool
    - Assign every included clip to exactly one game bucket, one calendar-month bucket, and one capture-tool bucket, with a single unknown-game bucket and a single other-tools bucket, so each partition's bucket sum equals the total clip count the Query_Service reports for the same set
    - Cache each result under its filter signature and invalidate every cached result computed from a clip whose game, people, recorded date, duration, byte size, or deleted state changed, recomputing on the next request
    - _Requirements: 15.1, 15.3, 15.4, 15.5, 15.6_

  - [ ] 18.2 Build the statistics view and click-through
    - `recharts` panels for the five aggregations
    - Activating an element opens the library filtered to exactly the clips that element aggregated, with the library's reported count equal to the aggregated count
    - _Requirements: 15.2_

  - [ ] 18.3 Finish packaging of the bundled binaries
    - List ffmpeg and ffprobe in `asarUnpack` so each exists as a file outside the archive with execute permission in both the Windows and macOS packages
    - Spawn each binary once at startup to confirm it is executable before enqueuing any probe, thumbnail, or export job; on failure report which binary failed and the remediation step, disable thumbnails, probing, and export for the session, and keep an attached library browsable
    - _Requirements: 16.9, 16.10, 16.16_

  - [ ] 18.4 Add the release workflow
    - `release.yml` triggered by a `v<major>.<minor>.<patch>` tag, building the Windows installer on `windows-latest` and the macOS `.dmg` on `macos-latest` and publishing both as retrievable outputs of the run
    - _Requirements: 16.8_

  - [ ] 18.5 Implement restore and metadata export
    - Replace `library.db` with a selected backup on confirmation, then run a full reconciling scan and report the restore complete only when that scan finishes
    - Reject a backup that fails an integrity check, retain the existing `library.db` unchanged, and report it unusable
    - Write clips, titles, games, aliases, tags, people, markers, ratings, favorites, and collections to a single JSON file at a chosen destination and report the written path
    - _Requirements: 16.11, 16.12, 16.17_

  - [ ] 18.6 Build the first-run wizard
    - Present, in order, library-root selection, the folder-typing step assigning `game`, `mixed`, or `category` to every folder under the root, and the export-destination step, completing only once a root is selected
    - Start the initial full scan on completion with no further user action
    - _Requirements: 16.13, 16.14_

  - [ ] 18.7 Build the cross-machine verification harness
    - An automated check that attaches a seeded portable library under a changed root mount path and a changed path separator convention, then asserts that clips, titles, games, aliases, tags, people, markers, ratings, favorites, and collections read back exactly as written by the other platform, that the root re-resolves, and that no clip re-ingests as a new row or a duplicate
    - Script the Windows-to-macOS-to-Windows carry as a repeatable checklist the harness output can be read against
    - _Requirements: 1.4, 1.13, 1.15_

  - [ ]* 18.8 Write tests for statistics and packaging
    - Aggregations reconcile against a seeded dataset, with every partition's bucket sum equal to the reported total
    - A packaged-build smoke test on both platforms launches the app, attaches a fixture library, and confirms the bundled binaries spawn
    - Backup and restore round-trip a full library and reconcile against disk
    - _Requirements: 15.5, 16.9, 16.10, 16.12_

  - [ ] 18.9 Final checkpoint — shipped on both platforms
    - Ensure all tests pass, ask the user if questions arise.

## Notes

- Sub-tasks marked `*` are optional and can be skipped for a faster path to a working build. Property tests and the parser corpus suite are deliberately not optional: Requirement 16.3 makes the property suite a CI gate on both runners, and the design identifies the parsing layer as the project's main correctness risk.
- Every task ends wired into the running application and carries a **Demo** line a human can verify by hand. No task leaves orphaned code behind a flag.
- Each task is one branch, one pull request, and one green CI run on both runners, per the conventions at the top of this document.
- Properties 1 through 12 from the design are each covered by exactly one sub-task, except Property 11, whose marker half lands in task 13 and whose export half lands in task 17.
- The real library at `E:\OBS Recordings` is read for measurement only, in tasks 3, 5, 6, and 7. The first write to any media file anywhere in the plan happens in task 15, inside a previewed and journaled organize operation.
- Phase 2 items — visual detection, fully-managed library mode, audio-based people detection — are out of scope here; tasks 7 and 15 leave the `GameDetector` interface and the `file_operations` journal in place for them.

## Task Dependency Graph

```mermaid
graph TD
    T1["1. Scaffold + typed IPC"] --> T2["2. Portable SQLite"]
    T2 --> T3["3. Probing + job queue"]
    T3 --> T4["4. Scanner + ingest"]
    T4 --> T5["5. Filename parser"]
    T5 --> T6["6. Date resolution"]
    T6 --> T7["7. Folder typing + detection"]
    T7 --> T8["8. Thumbnails + grid"]
    T8 --> T9["9. Player + remux"]
    T9 --> T10["10. Tags, people, bulk edit"]
    T10 --> T11["11. People suggestions"]
    T11 --> T12["12. Search + collections"]
    T12 --> T13["13. Favorites, ratings, markers"]
    T13 --> T14["14. Live watching"]
    T14 --> T15["15. Organize + undo"]
    T15 --> T16["16. Duplicate review"]
    T16 --> T17["17. Trim + export"]
    T17 --> T18["18. Stats, packaging, release"]

    T3 -. "job queue reused" .-> T8
    T3 -. "job queue reused" .-> T9
    T3 -. "job queue reused" .-> T17
    T4 -. "content key identity" .-> T15
    T4 -. "content key identity" .-> T16
    T5 -. "parsed titles" .-> T11
    T12 -. "filter + counts" .-> T18
    T15 -. "journaled removals" .-> T16
```

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "1.4"] },
    { "id": 2, "tasks": ["1.3"] },
    { "id": 3, "tasks": ["1.5", "1.6"] },
    { "id": 4, "tasks": ["2.1"] },
    { "id": 5, "tasks": ["2.2", "2.3"] },
    { "id": 6, "tasks": ["2.4"] },
    { "id": 7, "tasks": ["2.5", "2.6"] },
    { "id": 8, "tasks": ["3.1"] },
    { "id": 9, "tasks": ["3.2", "3.3"] },
    { "id": 10, "tasks": ["3.4", "3.5"] },
    { "id": 11, "tasks": ["4.1", "4.2"] },
    { "id": 12, "tasks": ["4.3"] },
    { "id": 13, "tasks": ["4.4", "4.5", "4.6", "4.7"] },
    { "id": 14, "tasks": ["4.8", "4.9"] },
    { "id": 15, "tasks": ["5.1"] },
    { "id": 16, "tasks": ["5.2"] },
    { "id": 17, "tasks": ["5.3", "5.4"] },
    { "id": 18, "tasks": ["5.5"] },
    { "id": 19, "tasks": ["6.1"] },
    { "id": 20, "tasks": ["6.2"] },
    { "id": 21, "tasks": ["6.3", "6.5"] },
    { "id": 22, "tasks": ["6.4"] },
    { "id": 23, "tasks": ["7.1", "7.2"] },
    { "id": 24, "tasks": ["7.3"] },
    { "id": 25, "tasks": ["7.4"] },
    { "id": 26, "tasks": ["7.5", "7.6", "7.8"] },
    { "id": 27, "tasks": ["7.7"] },
    { "id": 28, "tasks": ["8.1", "8.2"] },
    { "id": 29, "tasks": ["8.3", "8.4"] },
    { "id": 30, "tasks": ["8.5"] },
    { "id": 31, "tasks": ["8.6"] },
    { "id": 32, "tasks": ["9.1"] },
    { "id": 33, "tasks": ["9.2", "9.3"] },
    { "id": 34, "tasks": ["9.4"] },
    { "id": 35, "tasks": ["10.1", "10.2"] },
    { "id": 36, "tasks": ["10.3", "10.4"] },
    { "id": 37, "tasks": ["10.5", "10.6"] },
    { "id": 38, "tasks": ["11.1"] },
    { "id": 39, "tasks": ["11.2"] },
    { "id": 40, "tasks": ["11.3"] },
    { "id": 41, "tasks": ["12.1"] },
    { "id": 42, "tasks": ["12.2", "12.3"] },
    { "id": 43, "tasks": ["12.4"] },
    { "id": 44, "tasks": ["13.1", "13.2"] },
    { "id": 45, "tasks": ["13.3", "13.4"] },
    { "id": 46, "tasks": ["13.5", "13.6"] },
    { "id": 47, "tasks": ["14.1"] },
    { "id": 48, "tasks": ["14.2", "14.3"] },
    { "id": 49, "tasks": ["14.4"] },
    { "id": 50, "tasks": ["15.1"] },
    { "id": 51, "tasks": ["15.2"] },
    { "id": 52, "tasks": ["15.3"] },
    { "id": 53, "tasks": ["15.4", "15.5"] },
    { "id": 54, "tasks": ["16.1", "16.2"] },
    { "id": 55, "tasks": ["16.3", "16.4"] },
    { "id": 56, "tasks": ["16.5"] },
    { "id": 57, "tasks": ["17.1", "17.2"] },
    { "id": 58, "tasks": ["17.3"] },
    { "id": 59, "tasks": ["17.4", "17.5", "17.6"] },
    { "id": 60, "tasks": ["18.1", "18.3"] },
    { "id": 61, "tasks": ["18.2", "18.4", "18.5"] },
    { "id": 62, "tasks": ["18.6"] },
    { "id": 63, "tasks": ["18.7", "18.8"] }
  ]
}
```
