# Requirements Document

## Introduction

Clip Manager is a local Electron + React + TypeScript desktop application that turns a folder of raw game-capture files into a browsable, searchable, taggable clip library. The library lives on a roaming exFAT external SSD (`E:\OBS Recordings` on Windows), so all portable metadata is stored next to the media in a `.clipmanager/` directory at the library root, and the application is designed around a drive that can be unplugged at any moment, carried to another machine, and plugged back in.

These requirements are derived from the approved design document in this same directory. They cover library attachment and portability, scanning and ingest, filename parsing, date resolution, rules-based game detection, grid browsing, playback with an ffmpeg remux fallback, tags and people, search and smart collections, favorites, ratings and markers, live folder watching, previewed and undoable assisted organize, duplicate review, trim-and-export, statistics, and the packaging and development workflow. Windows is the primary platform; macOS is supported.

The application is read-only with respect to the user's media by default. Filesystem writes to media files happen only inside an assisted organize operation that is previewed, journaled, and undoable.

### Out of Scope (Phase 2)

The following capabilities are deliberately excluded from this specification and are recorded here so that no requirement below is read as covering them:

- **Visual game detection** from sampled frames using a CLIP-style ONNX model. The `GameDetector` interface and the accumulated corrections in `game_aliases` enable this work later.
- **Fully-managed library mode**, in which the application owns file naming and placement for the whole library. The organize plan/apply/undo flow and the `file_operations` journal enable this work later.
- **Audio-track-based detection of which people appear** in a clip. The stored `audio_tracks` metadata enables this work later.

## Glossary

- **Clip_Manager**: The complete desktop application, used in requirements that describe application-level behavior rather than a single service.
- **Library_Service**: The main-process service that attaches, detaches, locks, and reports the status of a library root and owns the portable SQLite database.
- **Backup_Service**: The main-process component that maintains the rolling `library.db` backup in the application `userData` directory and performs database restore and JSON metadata export.
- **Scanner**: The main-process service that walks the library root, applies junk filtering, computes clip identity, and reconciles disk contents against the database.
- **Watcher**: The `chokidar`-based filesystem watcher that ingests new capture files while the application is running.
- **Filename_Parser**: The pure function `parseFilename` that evaluates the ordered filename grammar ladder and extracts title, game candidate, date parts, capture source, matched pattern index, and flags.
- **Name_Normalizer**: The pure function `normalizeGameName` that removes zero-width and trademark characters, maps `®_` to `:`, removes build-junk parentheticals, and collapses whitespace.
- **Date_Resolver**: The pure function `resolveRecordedAt` that selects a clip's recorded date and records the source of that date.
- **Folder_Type_Detector**: The detector that claims a game, a tag, or nothing based on the kind assigned to the containing folder.
- **Filename_Grammar_Detector**: The detector that emits game candidates produced by the Filename_Parser.
- **Container_Tag_Detector**: The detector that emits game candidates read from ffprobe container metadata tags.
- **Detection_Ladder**: The `reconcileDetections` component that ranks detector results, resolves the winner through the Alias_Resolver, and sets the `needs_review` flag.
- **Alias_Resolver**: The component that maps a normalized raw game string to a canonical `games` row, learns aliases from user corrections, and recognizes known non-game window titles.
- **Review_Queue**: The interface view that lists clips whose `needs_review` flag is set, together with the reason for review.
- **Library_Grid**: The virtualized thumbnail grid view, including clip cards, the filter and sort bar, and multi-select.
- **Clip_Detail_Panel**: The detail view for a single clip, covering inline rename, game correction, tags, people, date override, and technical metadata.
- **Player**: The built-in player view that hosts the `<video>` element, the marker rail, and the player controls.
- **Remux_Fallback**: The main-process component that stream-copies a clip to fragmented MP4 in the cache directory when native playback fails or stalls.
- **Metadata_Service**: The main-process service that reads and writes clip titles, games, tags, people, ratings, and favorite state, including transactional bulk assignment.
- **People_Roster**: The interface view that manages the set of recurring people.
- **People_Suggester**: The one-time analysis that mines existing clip titles for roster names and presents each match for confirmation.
- **Query_Service**: The main-process service that evaluates text search, faceted filters, sorting, pagination, saved collections, and statistics aggregations in SQL.
- **Marker_Service**: The main-process component that stores and retrieves timestamped markers for a clip.
- **Organize_Service**: The main-process service that plans, applies, and undoes assisted rename and move operations through the `file_operations` journal.
- **Duplicate_Reviewer**: The component that groups exact and near-duplicate clips and merges metadata into a user-chosen survivor.
- **Export_Service**: The main-process service that runs trim-and-export jobs through ffmpeg and records each job in the `exports` table.
- **Stats_View**: The statistics view and the click-through from a statistics element to a filtered library view.
- **Parser_Report**: The command-line task that runs the parsing and detection layer over the real library and emits a measurement report.
- **CI_Pipeline**: The `ci.yml` GitHub Actions workflow that runs typecheck, lint, and tests on every pull request and push to `main`.
- **Release_Pipeline**: The `release.yml` GitHub Actions workflow that builds platform installers from a version tag.
- **First_Run_Wizard**: The guided flow shown the first time the application starts with no library ever attached.
- **Development_Workflow**: The repository conventions governing branches, commits, and pull requests.
- **content key**: A SHA-256 digest computed over a file's byte size plus the first, middle, and last 1 MB of content, or over the byte size plus the whole file for a file smaller than 3 MB. The stable identity of a clip across renames and moves, stored in `clips.content_key`.
- **folder kind**: One of `game`, `mixed`, or `category`, assigned per folder and used to disambiguate filename patterns and to decide whether a folder may claim a game.
- **ladder**: The ten ordered filename patterns documented in the design, evaluated first-match-wins.
- **junk entry**: A filesystem entry excluded from the library by name (AppleDouble `._` stubs, operating-system metadata files, the `.clipmanager` directory) or by a non-allowlisted extension.
- **require-library mode**: The application state in which no library root is attached and only library attachment actions are available.
- **fast mode**: An export mode that stream-copies the source and therefore cuts at keyframe boundaries.
- **precise mode**: An export mode that re-encodes the source and therefore cuts at the requested millisecond boundaries.
- **fallback title**: A displayed name taken from the clip filename because no parsed title and no game name are available.

### Named constants

- **MTIME_TOLERANCE_MS**: 3,600,000 ms (one hour). The modification-time tolerance used by the rescan fast path, sized to absorb a daylight-saving shift on exFAT local-time stamps, which carry no timezone.
- **SCAN_BATCH_ROWS**: 200 clip rows. The maximum number of clip upserts committed in one scan transaction.
- **STALL_THRESHOLD_MS**: 3000 ms. The interval after a playback request within which the video element's `readyState` must advance before the remux fallback is triggered.
- **REMUX_CACHE_CAP_BYTES**: 5 GB by default. The total byte size cap on remux outputs held in `.clipmanager/cache`.
- **WATCH_STABILITY_MS**: 2000 ms. The `awaitWriteFinish` stability window over which a detected file's byte size must remain unchanged before ingest.
- **WATCH_POLL_MS**: 200 ms. The `awaitWriteFinish` poll interval at which a detected file's byte size is sampled.
- **WATCH_DEBOUNCE_MS**: 500 ms. The window within which multiple filesystem events for the library root are coalesced into one ingest pass.
- **PROBE_RETRY_BUDGET**: 3 retries. The maximum number of ffprobe retries for a newly detected file, with the delay doubling from an initial 1000 ms.
- **DUP_TIME_WINDOW_S**: 60 s. The maximum recorded-date separation between clips of one near-duplicate group.
- **DUP_DURATION_TOLERANCE_S**: 1.0 s. The maximum duration difference between clips of one near-duplicate group.
- **DUP_SIZE_TOLERANCE_PCT**: 25 percent. The maximum byte-size deviation from the largest byte size in a near-duplicate group.
- **DETECTION_CONFIDENCE_COMPARABILITY**: 0.10. The confidence difference at or below which two detector results that resolve to different games are treated as comparable and therefore conflicting.

### Field bounds

- **clip title**: 1 to 200 characters after leading and trailing whitespace is trimmed.
- **tag name**: 1 to 64 characters after trimming.
- **person name**: 1 to 64 characters after trimming.
- **marker label**: up to 120 characters; an empty label is stored where no label is supplied.
- **collection name**: 1 to 100 characters after trimming.
- **page size**: up to 500 clips per page.
- **grid overscan**: a whole number of card rows from 0 to 5 inclusive, defaulting to 2.

## Requirements

### Requirement 1: Library Attachment and Portability

**User Story:** As the owner of a roaming clip drive, I want to attach and detach a library root whose metadata lives on the drive itself, so that my library and all of my edits travel with the drive between machines.

#### Acceptance Criteria

1. WHEN the user selects a folder as the library root, THE Library_Service SHALL create or open `<library root>/.clipmanager/library.db`, apply in ascending version order every schema migration whose version exceeds the version recorded in that database, and report the library as attached together with the root identifier and the number of clips recorded in the database.
2. THE Library_Service SHALL store every clip path in the portable database as a `(root_id, rel_path)` pair in which `rel_path` is relative to the library root, uses the forward slash as its only separator, and contains no drive letter, no volume name, and no leading separator.
3. THE Library_Service SHALL treat two stored relative paths that differ only in the case of alphabetic characters as the same path.
4. THE Library_Service SHALL produce, for a given clip location under the library root, a normalized relative path that is character-for-character identical on Windows and on macOS.
5. THE Library_Service SHALL store the current mount path, the window and interface preferences, the export destination, and the rolling `library.db` backup in the application `userData` directory, and SHALL store none of these four items in the portable database.
6. WHILE no library root is attached, THE Clip_Manager SHALL display the connect-your-library screen and SHALL offer no action other than selecting a library root to attach.
7. WHEN a library root is attached, THE Library_Service SHALL write a lock file in `.clipmanager/` recording the name of the current machine and the process identifier of the running application.
8. IF the lock file present at attach time records a machine name other than the current machine, or records a process identifier that belongs to a running process on the current machine, THEN THE Library_Service SHALL open `library.db` read-only, report that another machine holds the library, and perform no write to the portable database.
9. WHERE the lock file present at attach time records the current machine and a process identifier that belongs to no running process, THE Library_Service SHALL report the lock file as stale and SHALL overwrite it with a lock file for the current machine and process only on explicit user request.
10. WHEN the attached library root becomes unreadable, THE Library_Service SHALL, within 5 seconds, run a write-ahead-log checkpoint, close the database, cancel in-flight ffmpeg jobs, and switch the interface to require-library mode.
11. WHEN a library is opened or is closed cleanly, THE Backup_Service SHALL refresh the `library.db` backup in `userData`, keeping the previous backup readable until the new copy has been written completely.
12. IF `library.db` fails to open, fails an integrity check, or fails a schema migration, THEN THE Library_Service SHALL report the failure, offer restoration from the `userData` backup, and leave the existing database file on disk unmodified rather than replacing it with a new empty database.
13. WHEN a library root is attached on a machine other than the machine that last wrote the portable database, THE Library_Service SHALL present the clips, titles, games, aliases, tags, people, markers, ratings, favorites, and collections exactly as recorded by that other machine, with no value re-entered by the user.
14. WHEN the user detaches the library, THE Library_Service SHALL run a write-ahead-log checkpoint, close the database, refresh the backup in `userData`, delete the lock file from `.clipmanager/`, and report the library as detached.
15. WHEN the library root recorded in `userData` becomes readable again after the volume was unavailable, THE Library_Service SHALL verify the lock file, reopen the database, refresh the backup in `userData`, and start an incremental scan.

### Requirement 2: Scanning and Ingest

**User Story:** As a user with roughly a thousand capture files, I want a rescan that reconciles the database against the drive without losing my edits, so that I can plug the drive in, scan, and trust the result.

#### Acceptance Criteria

1. WHEN a scan starts, THE Scanner SHALL walk every directory under the library root recursively and SHALL NOT descend into any excluded directory.
2. THE Scanner SHALL exclude every entry whose name begins with `._` and every entry whose name, compared case-insensitively, equals `.DS_Store`, `.Spotlight-V100`, `.fseventsd`, `.Trashes`, `$RECYCLE.BIN`, `System Volume Information`, `desktop.ini`, or `.clipmanager`.
3. THE Scanner SHALL admit only files whose final filename extension, compared case-insensitively, appears in the video extension allowlist, which contains `.mkv` and `.mp4` and does not contain `.png` or `.jxr`, and SHALL exclude every other file with the exclusion reason `extension`.
4. WHEN the Scanner excludes an entry, THE Scanner SHALL record exactly one `ignored_files` row per `(root_id, rel_path)` pair carrying an exclusion reason that distinguishes a name-based exclusion from an extension-based exclusion, and SHALL leave the file on disk unmodified.
5. WHEN a scan completes, THE Scanner SHALL report the count of entries excluded during that scan run, and THE Library_Grid SHALL display that count as an ignored-file summary.
6. THE Scanner SHALL identify each clip whose byte size is 3 MB or greater by a content key computed as a SHA-256 digest over the file byte size plus the first 1 MB, the middle 1 MB, and the last 1 MB of file content, and SHALL produce the identical content key for identical file content at every relative path and on every machine.
7. WHERE an incremental scan is requested, WHEN a live clip row matches a disk entry on relative path and byte size with an absolute modification-time difference no greater than MTIME_TOLERANCE_MS, THE Scanner SHALL reuse the stored content key and read no file content for that entry.
8. IF the fast-path match fails for a disk entry, THEN THE Scanner SHALL compute the content key from file content.
9. WHEN a scan runs a second time and no entry under the library root was added, removed, or renamed and no admitted file changed in byte size or modification time between the two runs, THE Scanner SHALL report zero added clips, zero updated clips, and zero removed clips, and SHALL leave every existing clip row unchanged.
10. WHEN a file whose content key matches an existing clip row appears at a different relative path or filename, THE Scanner SHALL retain the existing clip identifier and every associated metadata row, and SHALL update the stored relative path, filename, byte size, and modification time.
11. WHEN a scan completes without cancellation, THE Scanner SHALL set `deleted_at` on every live clip row whose content key was not observed during that scan and SHALL retain every associated metadata row.
12. WHILE re-parsing an existing clip during a scan, THE Scanner SHALL retain every field whose source is `manual`, including `title_source` and `recorded_at_source`, together with the user-assigned game, tags, people, markers, rating, and favorite state.
13. THE Scanner SHALL commit clip upserts in transactions of at most SCAN_BATCH_ROWS clip rows each, so that a cancelled run or an interrupted run leaves every committed clip row complete and leaves no partially written clip row.
14. WHEN the user cancels a running scan, THE Scanner SHALL stop the walk within 1000 milliseconds of the cancellation request, finish the in-flight transaction batch, and set `deleted_at` on no clip row for that run.
15. WHEN a scan finishes, THE Scanner SHALL record the run in `scan_runs` with its start time, its finish time, and the counts of added, updated, removed, and ignored entries.
16. WHEN the Scanner inserts a new clip row, THE Scanner SHALL enqueue an ffprobe job and a thumbnail job for that clip.
17. WHILE a scan is running, THE Scanner SHALL emit progress events carrying the running added, updated, removed, and ignored counts at intervals no longer than 1000 milliseconds.
18. IF an admitted file is smaller than 3 MB, THEN THE Scanner SHALL compute its content key as a SHA-256 digest over the file byte size plus the entire file content.
19. WHERE a full scan is requested, THE Scanner SHALL compute the content key from file content for every admitted entry and SHALL reuse no stored content key.
20. IF reading the content or the file statistics of an admitted entry fails, THEN THE Scanner SHALL leave any existing clip row for that entry unchanged, SHALL set `deleted_at` on no clip row for that entry, SHALL continue the walk over the remaining entries, and SHALL report that entry as failed in the scan result.

### Requirement 3: Filename Parsing and Title Extraction

**User Story:** As a user whose decade of clips was named by five different capture tools, I want the human-written description pulled out of each filename, so that my clips have real titles instead of raw filenames.

#### Acceptance Criteria

1. THE Filename_Parser SHALL evaluate the ten ladder patterns in the documented order, stop at the first pattern that matches, evaluate no later pattern, and record that pattern's index in `matchedPattern` as a value from 1 through 10.
2. WHEN the Filename_Parser receives a basename that includes its file extension together with a containing folder whose kind is `game`, `mixed`, or `category`, THE Filename_Parser SHALL prepare the text for pattern matching by removing, in this order, the file extension, the uppercase folder prefix derived from the containing folder, a Windows copy suffix ` (1)`, ` (2)`, or ` (3)`, and a Game Bar split suffix ` 01` or ` 02`, and by then applying the Name_Normalizer to the result.
3. WHERE a matched pattern's leading text is a window title, WHILE the containing folder kind is `mixed`, THE Filename_Parser SHALL record the leading text with its build-junk parentheticals removed as the game candidate and record a null title.
4. WHERE a matched pattern's leading text is a description, WHILE the containing folder kind is `game`, THE Filename_Parser SHALL record the leading text as the title and record a null game candidate.
5. WHEN a matched pattern carries a trailing game segment or a parenthetical game segment, THE Filename_Parser SHALL record that segment without its delimiter as the game candidate and record the leading text that precedes the delimiter as the title.
6. IF no ladder pattern matches the prepared text, THEN THE Filename_Parser SHALL record `matchedPattern` as 0, record the capture source as `other`, and record the prepared text as the title.
7. WHEN a matched pattern supplies a two-digit year, THE Filename_Parser SHALL record the year as 2000 plus that two-digit value, yielding a year in the range 2000 through 2099.
8. THE Filename_Parser SHALL record date parts only when the month is 1 through 12, the day is valid for that month and that year, and every extracted hour, minute, and second falls in the range 0 through 23, 0 through 59, and 0 through 59 respectively.
9. THE Filename_Parser SHALL record exactly one capture source for a matched pattern, drawn from `obs`, `shadowplay`, `gamebar`, `medal`, and `other`.
10. WHEN the description slot of a matched pattern holds the literal token `GAME` and no other character, THE Filename_Parser SHALL record a null title and add the `literal-game` flag, and THE Filename_Parser SHALL add that flag in no other case.
11. THE Filename_Parser SHALL record a title that contains no date, no time, no copy suffix, no split suffix, no file extension, no zero-width character, no leading or trailing whitespace, and no internal run of two or more spaces.
12. THE Filename_Parser SHALL return the same `ParsedName` for the same filename, the same containing folder path, and the same folder kind on every invocation, and SHALL perform no filesystem access.
13. WHEN a filename generated from the ladder grammar is parsed, re-rendered from the extracted title, date, and folder prefix, and parsed again, THE Filename_Parser SHALL produce a `ParsedName` identical to the `ParsedName` produced by the first parse.
14. THE Name_Normalizer SHALL remove the zero-width characters U+200B, U+200C, U+200D, and U+FEFF from the input.
15. THE Name_Normalizer SHALL remove the `™`, `®`, and `©` characters from the input.
16. THE Name_Normalizer SHALL replace every occurrence of the sequence `®_` with `:` before removing the `®` character.
17. THE Name_Normalizer SHALL remove from the game candidate every parenthetical group whose content consists only of comma-separated build-descriptor tokens, such as `(64-bit, DX11, Cooked)`, and SHALL retain every other parenthetical group.
18. THE Name_Normalizer SHALL remove leading and trailing whitespace and collapse every internal run of two or more spaces into one space.
19. THE Name_Normalizer SHALL preserve the display casing of every retained character and fold case only within the comparison key.
20. THE Name_Normalizer SHALL return a result that is unchanged by a second normalization pass over that result.
21. WHEN the Parser_Report task runs over the real library, THE Parser_Report SHALL emit the match count for each of the ten ladder patterns and for `matchedPattern` 0, the list of unmatched filenames, the extracted title per filename, the resolved date with the date source per filename, and the detected game with confidence per filename.
22. WHILE the Parser_Report task runs, THE Parser_Report SHALL read the library and write no row to the portable database.
23. WHERE a matched pattern's leading text is a window title, WHILE the containing folder kind is `game` or `category`, THE Filename_Parser SHALL record the leading text as the title and record a null game candidate.
24. IF the date parts extracted by a matched pattern do not denote a calendar-valid date and a valid time, THEN THE Filename_Parser SHALL record null date parts and retain the recorded `matchedPattern`, title, game candidate, and capture source.
25. IF the text that would become the title contains no character after normalization, THEN THE Filename_Parser SHALL record a null title.

### Requirement 4: Date Resolution

**User Story:** As a user sorting a decade of clips chronologically, I want each clip's capture date taken from the most trustworthy available source and labeled with that source, so that I can tell a real capture date from a guess.

#### Acceptance Criteria

1. THE Date_Resolver SHALL select the recorded date from the highest-priority available source in the strict order manual, filename, container `creation_time`, filesystem modification time, where the manual source is available when a non-null manual value is supplied, the filename source is available when the parse result carries date parts that denote a calendar-valid date, the container source is available when the probe result carries a `creation_time` that denotes a calendar-valid date, and the filesystem modification time is available when the file statistics carry a finite positive modification time.
2. WHEN the selected source is the filesystem modification time, THE Date_Resolver SHALL set `lowConfidence` to true.
3. WHEN the selected source is manual, filename, or container `creation_time`, THE Date_Resolver SHALL set `lowConfidence` to false.
4. THE Date_Resolver SHALL return the recorded date as an ISO-8601 combined date-and-time string that parses to a calendar-valid date and time, and SHALL record the selected source in `recorded_at_source` as exactly one of `manual`, `filename`, `container`, or `mtime`.
5. WHEN a source of higher priority than the previously selected source becomes available for a clip, THE Date_Resolver SHALL select that higher-priority source and record it in `recorded_at_source`.
6. THE Date_Resolver SHALL return the same recorded date, the same `recorded_at_source`, and the same `lowConfidence` for the same parse result, probe result, file statistics, and manual value on every invocation, and SHALL perform no filesystem access.
7. WHEN the user commits a date override for a clip, THE Clip_Detail_Panel SHALL store the supplied value unchanged as the clip's recorded date with `recorded_at_source` set to `manual`.
8. WHILE a clip row carries `recorded_at_source` of `manual`, THE Scanner SHALL retain that recorded date and that `recorded_at_source` unchanged through every subsequent scan, including a full rescan.
9. WHEN a clip card is rendered, THE Library_Grid SHALL display the clip's recorded date on that card and SHALL render no low-confidence marker for a clip whose `lowConfidence` is false.
10. THE Clip_Detail_Panel SHALL display the recorded date together with the source label that corresponds to the clip's `recorded_at_source` value of `manual`, `filename`, `container`, or `mtime`.
11. WHEN the Parser_Report task runs over the real library, THE Parser_Report SHALL report the count of scanned files that carry a container `creation_time`, the total count of scanned files, and that count as a percentage of the total.
12. IF a candidate date source holds no value or holds a value that does not denote a calendar-valid date, THEN THE Date_Resolver SHALL treat that source as unavailable and evaluate the next source in the priority order.
13. WHERE a clip carries `recorded_at_source` of `mtime`, WHEN a clip card is rendered, THE Library_Grid SHALL render a low-confidence marker on that card.
14. IF the supplied date override value does not denote a calendar-valid date and time at or before the current date, THEN THE Clip_Detail_Panel SHALL reject the override, display an error indicating that the supplied date is not valid, and retain the clip's existing recorded date and `recorded_at_source`.

### Requirement 5: Game Detection

**User Story:** As a user with 25 folders of mixed captures, I want the application to work out which game each clip belongs to from folder and filename evidence and to learn permanently from my corrections, so that I stop renaming clips by hand.

#### Acceptance Criteria

1. WHEN a library root is attached for the first time, THE First_Run_Wizard SHALL present the folder typing screen listing every directory under the root that is not a junk entry, with exactly one kind of `game`, `mixed`, or `category` selectable per listed folder.
2. WHEN the user assigns the kind `game` to a folder, THE Library_Service SHALL store as that folder's `game_id` the identifier of the canonical game to which the Alias_Resolver resolves the normalized folder name, and SHALL store a null `tag_id` for that folder.
3. WHEN the user assigns the kind `category` to a folder, THE Library_Service SHALL store the folder's `tag_id` and store a null `game_id` for that folder.
4. WHEN the user assigns the kind `mixed` to a folder, THE Library_Service SHALL store a null `game_id` and a null `tag_id` for that folder.
5. WHERE the containing folder kind is `game`, THE Folder_Type_Detector SHALL emit exactly one detection result whose raw name is the folder's stored game.
6. WHERE the containing folder kind is `mixed`, THE Folder_Type_Detector SHALL emit zero detection results and leave the game to the Filename_Grammar_Detector.
7. WHERE the containing folder kind is `category`, THE Folder_Type_Detector SHALL emit the folder's tag reference as a tag assignment and SHALL emit zero game detection results.
8. THE Filename_Grammar_Detector SHALL emit one detection result carrying the game candidate, the confidence, and the capture source produced by the Filename_Parser, and SHALL emit zero detection results when the Filename_Parser records a null game candidate.
9. THE Container_Tag_Detector SHALL emit one detection result per game-bearing tag read from the ffprobe container metadata of the clip, and SHALL emit zero detection results when the clip has no ffprobe metadata or no game-bearing tag.
10. WHEN detector results are reconciled, THE Detection_Ladder SHALL select, from the detector results whose confidence lies in the range 0 through 1 inclusive and that the Alias_Resolver resolves to a canonical game, the result with the highest confidence, and SHALL record that result's confidence as the clip's `detection_confidence`.
11. IF no detector result resolves to a canonical game, THEN THE Detection_Ladder SHALL return a null `game_id`, return a confidence of 0, and set `needs_review` to true.
12. IF two detector results resolve to different canonical games and the absolute difference between their confidence values is no greater than DETECTION_CONFIDENCE_COMPARABILITY, THEN THE Detection_Ladder SHALL set `needs_review` to true and SHALL return the `game_id` of the higher-confidence result, taking the result of the detector earliest in the order Folder_Type_Detector, Filename_Grammar_Detector, Container_Tag_Detector when the two confidence values are equal.
13. IF the Alias_Resolver recognizes the normalized and case-folded raw name of the selected result as a known non-game window title such as `New Tab - Google Chrome`, `Media Player`, or `MathQuiz - Replit - Google Chrome`, THEN THE Detection_Ladder SHALL return a null `game_id` and set `needs_review` to true.
14. IF the parse result carries the `literal-game` flag, THEN THE Detection_Ladder SHALL set `needs_review` to true and SHALL return the `game_id` of the selected detector result unchanged.
15. THE Detection_Ladder SHALL pair every non-null `game_id` carrying `needs_review` of false with a detector result that the Alias_Resolver resolved to that canonical game.
16. WHILE reconciling detector results, THE Detection_Ladder SHALL read alias rows and write no alias rows.
17. WHEN the user assigns or corrects a clip's game, THE Alias_Resolver SHALL store the observed raw name in normalized and case-folded form as an alias of the chosen canonical game with `created_by_user` set to true, replacing any existing alias row for that raw name.
18. WHEN a stored alias exists for the normalized and case-folded form of an observed raw name, THE Alias_Resolver SHALL resolve that raw name to the aliased canonical game for every later clip, in every later scan, and after an application restart, without further user action.
19. THE Alias_Resolver SHALL resolve the normalized variants of one game name, including case variants, leading-whitespace and trailing-whitespace variants, internal double-space variants, variants containing the zero-width characters U+200B, U+200C, U+200D, or U+FEFF, trademark-symbol variants, and parenthetical-suffix variants such as `VALORANT (OLD)`, to a single canonical game identifier.
20. THE Alias_Resolver SHALL store `game_aliases.raw_name` in normalized and case-folded form.
21. WHILE a clip row carries `needs_review` of true, THE Review_Queue SHALL list that clip together with one of the reasons unresolved game, conflicting detector results, non-game window title, or literal `GAME` description.
22. WHEN the user assigns a game from the Review_Queue, THE Metadata_Service SHALL store the chosen game as that clip's `game_id` and set `needs_review` to false for that clip.
23. WHERE the containing folder has no stored kind, THE Folder_Type_Detector SHALL emit zero detection results and leave the game to the Filename_Grammar_Detector and the Container_Tag_Detector.
24. THE Detection_Ladder SHALL pair every null `game_id` it returns with `needs_review` of true.
25. IF a detector returns an error instead of detection results, THEN THE Detection_Ladder SHALL treat that detector as having produced zero detection results and SHALL reconcile the results of the remaining detectors.

### Requirement 6: Library Browsing and Display

**User Story:** As a user scrolling a library of thousands of clips, I want a fast thumbnail grid whose names read like titles, so that I can find a clip by sight.

#### Acceptance Criteria

1. THE Library_Grid SHALL render clip cards with virtualization, mounting only the cards intersecting the scroll viewport plus the configured overscan, where the overscan is a whole number of card rows from 0 to 5 inclusive with a default of 2, so that the number of mounted cards depends only on viewport size and overscan and never on the total number of clips in the library.
2. THE Library_Grid SHALL derive the displayed name of a clip from the first available value in the order title, game name, filename, where a value counts as available only if it is present and contains at least one non-whitespace character after trimming, and where the filename is the name recorded for the clip.
3. THE Library_Grid SHALL present the game as a game chip and the recorded date as a date chip, each rendered as an interface element separate from the displayed name, with neither the game name nor the recorded date concatenated into the displayed name text.
4. WHERE a clip's displayed name came from the filename fallback, meaning the clip has neither an available title nor an available game name, THE Library_Grid SHALL render a fallback-title marker on the clip card and offer inline rename on that card.
5. WHEN the user commits an inline rename whose text is 1 to 200 characters long after leading and trailing whitespace is trimmed, THE Metadata_Service SHALL store the trimmed text as the clip title with `title_source` set to `manual`.
6. THE Library_Grid SHALL render on each clip card the thumbnail, the displayed name, the game chip for a clip with a known game, the date chip, the rating as an integer 0 to 5 where 0 is shown as unrated, the favorite state, and the needs-review badge for a clip flagged as needing review.
7. WHEN the user selects a sort field among recorded date, added date, rating, duration, size, and title together with an ascending or descending direction, THE Query_Service SHALL return clips ordered by the selected field in the selected direction, comparing titles case-insensitively, placing clips with no value for the selected field after all clips with a value in both directions, and breaking ties by clip id so that repeating the same query returns the same order.
8. THE Clip_Detail_Panel SHALL display the clip title, game, tags, people, recorded date with its source among filename, container, mtime, and manual, and the technical metadata of duration, container, resolution, frame rate, video codec, audio codec, audio track count, and byte size, rendering an explicit unknown indicator for each field whose value has not yet been determined rather than a blank or zero value.
9. THE Clip_Manager SHALL generate each thumbnail at most once per content key, key the thumbnail by content key, cache the thumbnail under `.clipmanager/thumbs`, serve an already cached thumbnail without regenerating it, and generate pending thumbnails for cards in the visible window before any card outside the visible window.
10. IF the user commits an inline rename whose text is empty or whitespace-only after trimming, or longer than 200 characters after trimming, THEN THE Metadata_Service SHALL reject the rename and leave the stored clip title and `title_source` unchanged.
11. IF an inline rename is rejected, THEN THE Library_Grid SHALL keep the inline rename editor open with the text the user entered and render an error indication stating that a title must be 1 to 200 characters.
12. IF a clip's thumbnail is not available because generation is pending or has failed, THEN THE Library_Grid SHALL render a placeholder in the card's thumbnail area and render the remaining card elements unchanged.

### Requirement 7: Playback

**User Story:** As a user reviewing clips, I want every clip to play inside the application regardless of container, so that I never have to open an external player.

#### Acceptance Criteria

1. WHEN the user opens a clip, THE Player SHALL resolve a playback URL for the clip, load that URL into the built-in player's `<video>` element, and start playback inside the built-in player chrome without launching an external application.
2. WHEN the user opens a clip that holds more than one audio track, THE Player SHALL play audio track 1 and leave every other audio track of that clip silent.
3. THE Player SHALL provide keyboard shortcuts that toggle play and pause, seek backward and forward by 5 seconds per press, step one frame backward and forward per press while playback is paused, and raise and lower volume in 5 percent increments bounded by 0 percent and 100 percent.
4. IF the video element reports a media error for the resolved playback URL, THEN THE Remux_Fallback SHALL stream-copy the clip to a fragmented MP4 in `.clipmanager/cache`.
5. WHEN a remux output keyed by the clip's content key already exists in `.clipmanager/cache` and is a completed output of a prior successful remux, THE Remux_Fallback SHALL return that cached file for playback and SHALL start no further ffmpeg process for that clip.
6. WHILE the total byte size of the remux outputs in `.clipmanager/cache` exceeds REMUX_CACHE_CAP_BYTES, THE Remux_Fallback SHALL delete cached remux outputs in least-recently-used order until the total byte size is at or below REMUX_CACHE_CAP_BYTES.
7. IF a remux attempt for a clip exits with a failure status or produces no output that the video element can play, THEN THE Player SHALL mark the clip unplayable in the interface, present an error indication that playback of the clip failed, make the stored ffprobe output for that clip available for inspection, retain the clip's row and metadata unchanged, and start no further automatic remux attempt for that clip for the remainder of the application session.
8. WHILE playback of a clip is active, THE Clip_Manager SHALL schedule the playback-initiated probe and remux jobs for that clip ahead of every queued thumbnail job.
9. IF playback has been requested and the video element's `readyState` fails to advance within STALL_THRESHOLD_MS, THEN THE Remux_Fallback SHALL stream-copy the clip to a fragmented MP4 in `.clipmanager/cache`.
10. WHEN a remux output becomes available for playback, THE Player SHALL resume playback from the last playback position recorded before the fallback started, within a tolerance of 1 second.

### Requirement 8: Tags, People, and Bulk Editing

**User Story:** As a user who plays with the same six friends, I want to tag clips and record who appears in each one, including across many clips at once, so that I can find every clip with a given person.

#### Acceptance Criteria

1. THE People_Roster SHALL support creating, renaming, recoloring, and deleting people records whose names are trimmed of leading and trailing whitespace, are 1 to 64 characters long, and are unique under case-insensitive comparison.
2. WHEN the user has typed at least one character in the tag input, THE Metadata_Service SHALL offer as autocomplete suggestions every existing tag name that contains the typed characters under case-insensitive comparison.
3. WHEN the user commits a tag name whose trimmed text is 1 to 64 characters long and matches no existing tag name under case-insensitive comparison, THE Metadata_Service SHALL create one tag record holding the trimmed name and assign that new tag to the clip.
4. WHEN the user selects two or more clips in the grid, THE Library_Grid SHALL maintain the selection set across scrolling and card recycling for selections of up to the full count of clips in the current filtered result, and present bulk tag assignment and bulk people assignment actions for that selection set.
5. WHEN a bulk assignment is applied, THE Metadata_Service SHALL write the resulting clip-tag and clip-person rows for every clip in the selection set inside a single database transaction that commits only after every row is written.
6. WHEN the same bulk assignment is applied a second time to the same clip set, THE Metadata_Service SHALL leave exactly the rows produced by the first application, add no duplicate clip-tag or clip-person row for any pair, and report the assignment as applied.
7. IF any row of a bulk assignment fails to write, THEN THE Metadata_Service SHALL roll back the transaction, leave zero rows from that batch written, leave every row that existed before the batch unchanged, and report an error indicating that the assignment was not applied.
8. WHEN the user runs the people suggestion review, THE People_Suggester SHALL report a roster name as matching a clip title only where the matched text equals the roster name under case-insensitive comparison and the character immediately preceding and the character immediately following the matched text is either absent or a non-alphanumeric character, so that the roster name `Ian` matches the titles `Ian clutch` and `clutch (Ian)` and does not match the title `Brian clutch`, and SHALL present each such match that has no existing clip-person row for that clip-and-person pair for confirmation.
9. WHEN the user confirms a suggested match, THE Metadata_Service SHALL write one clip-person row for that clip-and-person pair with `confirmed` set to true and create no duplicate row for that pair.
10. WHEN the user rejects a suggested match, THE People_Suggester SHALL record the rejection for that clip-and-person pair, write no clip-person row for that pair, and omit that clip-and-person pair from every later suggestion run.
11. IF the user submits a person name that is empty after trimming, that exceeds 64 characters, or that duplicates an existing person name under case-insensitive comparison, THEN THE People_Roster SHALL reject the submission, present an error indicating which of those conditions applies, and leave every existing person record unchanged.
12. WHEN the user deletes a person from the roster, THE Metadata_Service SHALL delete the person record and every clip-person row referencing that person inside a single database transaction.
13. WHEN the user deletes a person from the roster, THE Metadata_Service SHALL leave the titles, tags, and remaining people assignments of the affected clips unchanged.

### Requirement 9: Search, Filtering, and Smart Collections

**User Story:** As a user looking for one specific moment, I want text search and stacked filters that I can save under a name, so that the views I use often are one click away.

#### Acceptance Criteria

1. WHEN the user enters search text, THE Query_Service SHALL return the clips whose title or whose filename contains that text as a case-insensitive substring, evaluating the supplied text with leading and trailing whitespace removed and with at most its first 200 characters.
2. THE Query_Service SHALL filter clips by game, tag, person, capture source, needs-review state, favorite state, minimum rating, and recorded-date range, requiring a clip to satisfy every supplied dimension, treating a dimension that supplies more than one value as satisfied by any one of those values, treating an omitted dimension as no constraint, treating minimum rating as a clip rating greater than or equal to the supplied integer in the range 0 through 5, and treating the recorded-date range as inclusive of both supplied endpoints.
3. WHEN the filter bar is displayed, THE Query_Service SHALL supply, for every value of every facet dimension, the count of clips that match that facet value together with every applied filter dimension other than the dimension that facet value belongs to, including a count of zero for a facet value that matches no clip.
4. THE Query_Service SHALL evaluate text search, filtering, sorting, and pagination in SQL using keyset pagination ordered by the selected sort field with the clip identifier as the final tiebreaker, SHALL return at most the requested page size of up to 500 clips per page, and over an unchanged clip set SHALL return consecutive pages that duplicate no clip and omit no matching clip.
5. WHEN the user saves the current filter under a name of 1 to 100 characters after leading and trailing whitespace removal, THE Query_Service SHALL store in `collections.filter_json` the serialized filter object carrying every applied filter dimension together with the selected sort field and sort direction, under the supplied name and with `is_system` set to false.
6. WHEN the user opens a saved collection, THE Query_Service SHALL rebuild from the stored filter object a filter whose every dimension, sort field, and sort direction equals those of the filter that was saved, and SHALL return the same clips in the same order as that filter evaluated directly over an unchanged clip set.
7. THE Query_Service SHALL provide exactly two system collections, Favorites and Needs Review, each stored with `is_system` set to true, where Favorites selects the clips whose favorite state is true and Needs Review selects the clips whose needs-review state is true.
8. THE Query_Service SHALL omit every clip whose `deleted_at` is set from search results, filter results, saved collection results, and facet counts.
9. IF the name supplied when saving a filter is empty after whitespace removal, exceeds 100 characters, or equals the name of an existing collection compared case-insensitively, THEN THE Query_Service SHALL reject the save, report an error indicating that the name is invalid or already in use, and leave every existing collection row unchanged.
10. IF a stored filter object fails to deserialize or references a game, tag, or person that no longer exists, THEN THE Query_Service SHALL report an error identifying the affected collection, return no clips for that collection, and retain the stored collection row.

### Requirement 10: Favorites, Ratings, and Markers

**User Story:** As a user who wants to find the good parts again, I want to favorite and rate clips and drop timestamped markers while watching, so that highlights are easy to return to and to export.

#### Acceptance Criteria

1. WHEN the user sets a rating from the Library_Grid or from the Player, THE Metadata_Service SHALL store the supplied integer rating in the range 0 through 5 inclusive, where 0 records an unrated clip, replacing the rating previously stored for that clip.
2. WHEN the user toggles the favorite state from the Library_Grid or from the Player, THE Metadata_Service SHALL store as that clip's favorite state the inverse of the favorite state currently stored for that clip.
3. WHEN the user adds a marker in the Player, THE Marker_Service SHALL store one marker row for the open clip at the current playhead position rounded to the nearest whole millisecond, carrying the supplied kind and the supplied label of up to 120 characters, and SHALL store an empty label where no label is supplied.
4. THE Player SHALL render exactly one marker indicator per marker of the open clip, positioned on the scrubber at that marker's timestamp, and SHALL display the marker label only where that label is non-empty.
5. WHILE the duration of a clip is known, THE Marker_Service SHALL store marker timestamps within the range 0 through the clip duration in milliseconds.
6. WHEN a scan processes a clip that carries markers, a rating, or a favorite state, THE Scanner SHALL retain every marker row's timestamp, label, and kind unchanged, together with the rating and the favorite state of that clip.
7. WHEN the user selects a marker in the Player, THE Player SHALL seek so that the resulting playback position lies within 100 milliseconds of that marker's timestamp.
8. IF a submitted rating is not an integer or falls outside the range 0 through 5, THEN THE Metadata_Service SHALL reject the submission, retain the previously stored rating for that clip, and present an error indication.
9. IF a submitted marker timestamp falls outside the range 0 through the known clip duration in milliseconds, THEN THE Marker_Service SHALL reject the submission, store no marker row, and present an error indication.
10. WHILE the duration of a clip is not yet known, THE Marker_Service SHALL accept a marker timestamp of 0 milliseconds or greater and SHALL store no marker whose timestamp is below 0 milliseconds.

### Requirement 11: Live Folder Watching

**User Story:** As a user who records with the OBS replay buffer, I want new clips to appear in the library on their own and only once they are fully written, so that I never see a truncated entry.

#### Acceptance Criteria

1. WHEN watching starts for an attached root, THE Watcher SHALL monitor the library root recursively with `awaitWriteFinish` configured with a stability window of WATCH_STABILITY_MS and a poll interval of WATCH_POLL_MS.
2. WHILE the byte size of a detected capture file differs across consecutive polls WATCH_POLL_MS apart, THE Watcher SHALL defer ingest of that file.
3. WHEN the byte size of a progressively written recording remains unchanged across consecutive polls spanning WATCH_STABILITY_MS, THE Watcher SHALL create exactly one clip row for that file together with exactly one ffprobe job and exactly one thumbnail job.
4. WHEN more than one filesystem event for the library root arrives within WATCH_DEBOUNCE_MS, THE Watcher SHALL coalesce those events into a single ingest pass.
5. IF ffprobe fails for a newly detected file, THEN THE Watcher SHALL re-enqueue the probe for that file, bounded by PROBE_RETRY_BUDGET retries with the delay doubling from an initial 1000 milliseconds.
6. WHEN the application starts with a library attached, THE Watcher SHALL start watching the library root only after the Scanner reports the reconciliation scan as complete.
7. IF the library root path becomes unreadable, THEN THE Watcher SHALL stop watching the library root.
8. IF the library root path becomes unreadable, THEN THE Library_Service SHALL present the affected clips as unavailable, retain every clip row and metadata row, and set `deleted_at` on no clip row, consistent with Requirement 2 criterion 11.
9. WHEN a filesystem event arrives for a path already ingested whose content key is unchanged, THE Watcher SHALL create no additional clip row and enqueue no additional ffprobe or thumbnail job for that path.
10. IF the PROBE_RETRY_BUDGET for a newly detected file is exhausted, THEN THE Watcher SHALL retain that clip row, set `needs_review` with a probe-failure reason, and enqueue no further probe for that file.
11. THE Watcher SHALL apply the exclusion rules of Requirement 2 criteria 2 through 4 to every detected entry, so that no junk entry enters the library through live ingest.

### Requirement 12: Assisted Organize with Undo

**User Story:** As a user who has been renaming and foldering clips by hand, I want the application to propose the rename and move, show me exactly what it will do, and let me undo it, so that I can automate the chore without risking my only copy of the footage.

#### Acceptance Criteria

1. WHEN the user requests an organize plan for a clip selection and a name template, THE Organize_Service SHALL return exactly one plan row per clip in the selection, each row carrying the source path, the proposed destination path, and every conflict and path-length warning that applies to that clip, and SHALL use read-only filesystem access for the whole planning pass.
2. IF a proposed destination path matches, compared case-insensitively, a path that already exists on disk or the destination path of another step in the same plan, THEN THE Organize_Service SHALL report the collision as a plan conflict on every affected plan row and SHALL reject a request to apply that plan without performing any filesystem write.
3. WHERE the platform supports long-path prefixing, IF a proposed destination path exceeds the Windows 260-character limit, THEN THE Organize_Service SHALL apply long-path prefixing to that destination path and SHALL report no path-length warning for that clip.
4. WHERE the platform does not support long-path prefixing, IF a proposed destination path exceeds the Windows 260-character limit, THEN THE Organize_Service SHALL report a path-length error on that clip's plan row during preview and SHALL reject a request to apply that plan without performing any filesystem write.
5. THE Organize_Service SHALL write every destination path in full, with no truncated and no shortened path component.
6. WHEN a plan is applied, THE Organize_Service SHALL recompute the content key of every source file in the plan and compare it against the content key recorded for that clip, completing every comparison before writing the `file_operations` row and before the first filesystem write.
7. IF a recomputed source content key differs from the content key recorded for that clip, THEN THE Organize_Service SHALL abort the whole apply before writing the `file_operations` row and before any filesystem write, SHALL leave every source file and every stored relative path unchanged, and SHALL report which clip failed the comparison.
8. WHEN a plan is applied, THE Organize_Service SHALL write and commit a `file_operations` row whose `before_json` holds the source path of every step and whose `after_json` holds the destination path of every step, before the first filesystem write of the operation.
9. WHEN the source and the destination of a step reside on the same volume, THE Organize_Service SHALL rename the file in place in a single rename from the source path to the destination path.
10. WHEN the source and the destination of a step reside on different volumes, THE Organize_Service SHALL copy the source file to the destination path, then compare the byte size and the content key of the copy against the byte size of the source and the content key recorded for that clip, and then delete the source file only after both comparisons match.
11. IF the byte size or the content key of a cross-volume copy does not match, THEN THE Organize_Service SHALL delete the copy at the destination path, mark the operation failed in `file_operations`, abort every remaining step, and leave the source file at its original path with its stored relative path unchanged.
12. WHEN a step targets a clip that is open in the Player, THE Organize_Service SHALL release the Player's file handle on that clip before the filesystem write for that step.
13. IF the release of the Player's file handle for a step fails or a filesystem write for a step fails, THEN THE Organize_Service SHALL abort that step and every remaining step, leave the `file_operations` row recording the operation as failed with its `before_json` and `after_json` unchanged so that every step already completed remains undoable, and report which clip blocked the operation.
14. WHEN the filesystem write for a step completes, THE Organize_Service SHALL update the stored relative path of the affected clip to the destination path of that step before starting the next step.
15. WHEN the user undoes an applied operation whose `undone_at` is null, THE Organize_Service SHALL restore every affected file to the exact path recorded in `before_json`, restore every affected stored relative path, and set `undone_at` only after the last restore has completed.
16. IF a restore step of an undo fails, THEN THE Organize_Service SHALL abort every remaining restore step, leave `undone_at` null, and report which clip blocked the undo.
17. THE Clip_Manager SHALL perform no rename, move, overwrite, or delete of a media file except as a step of an applied organize operation or of an undo of an applied organize operation.

### Requirement 13: Duplicate Review

**User Story:** As a user whose library accumulated re-encodes and re-copies over a decade, I want duplicates surfaced and their metadata merged into one clip, so that my library has one good entry per moment without losing footage.

#### Acceptance Criteria

1. THE Duplicate_Reviewer SHALL group as one exact-duplicate group every set of two or more live clip rows that share a content key, and SHALL exclude every clip row whose `deleted_at` is set from every duplicate group.
2. THE Duplicate_Reviewer SHALL group as one near-duplicate group every set of two or more live clip rows that are not already members of an exact-duplicate group, that each carry a resolved game and a recorded date, that share the same resolved game, whose recorded dates lie within DUP_TIME_WINDOW_S of each other, whose durations lie within DUP_DURATION_TOLERANCE_S of each other, and whose byte sizes lie within DUP_SIZE_TOLERANCE_PCT of the largest byte size in the set.
3. WHEN a duplicate group is presented, THE Duplicate_Reviewer SHALL display for every clip in the group the relative path, the recorded date with its source, the duration, the byte size, the container, the title, the resolved game, the tags, the people, the rating, the favorite state, and the marker count, with no clip preselected as the survivor.
4. WHEN the user selects a survivor clip for a duplicate group and confirms the merge, THE Duplicate_Reviewer SHALL merge the title, game, tags, people, markers, rating, and favorite state of every clip in the group into the survivor clip inside a single transaction, taking the union across the group for tags, people, and markers and keeping one marker where two merged markers share the same timestamp and the same label.
5. WHEN a merge completes, THE Duplicate_Reviewer SHALL retain every file of the group on disk at its existing relative path with its byte content unchanged, and SHALL retain the clip row and the content key of every clip in the group.
6. THE Duplicate_Reviewer SHALL perform no filesystem write to a media file, and SHALL route every file removal it offers through an Organize_Service plan that is previewed before application and journaled as described in Requirement 12.
7. WHEN a merge writes a single-value field among title, game, rating, and favorite state for which the survivor clip already holds a non-empty value, THE Duplicate_Reviewer SHALL retain the survivor clip's value for that field and discard the value held by every other clip in the group for that field.
8. WHEN a merge writes a single-value field among title, game, rating, and favorite state for which the survivor clip holds no value, THE Duplicate_Reviewer SHALL copy into the survivor clip the value held by the clip with the earliest added date among the clips of the group that hold a non-empty value for that field.
9. IF any write inside a merge transaction fails, THEN THE Duplicate_Reviewer SHALL roll back the whole transaction, leave the title, game, tags, people, markers, rating, and favorite state of every clip in the group as they were before the merge, and report an error indicating that the merge did not complete.

### Requirement 14: Trim and Export

**User Story:** As a user who wants to share a highlight, I want to pick an in and out point and export a cut with the audio tracks I choose, so that I can post a clip without an external editor.

#### Acceptance Criteria

1. WHILE the probed duration of the clip is known, WHEN the user sets an in point and an out point that satisfy 0 <= `inMs` < `outMs` <= clip duration in milliseconds, THE Export_Service SHALL accept that range as the export range for the job.
2. WHERE fast mode is selected, WHEN the user sets a range, THE Export_Service SHALL set the realized in point to the greatest source keyframe timestamp at or before `inMs`, or to 0 when no keyframe falls at or before `inMs`, and SHALL set the realized out point to the least source keyframe timestamp at or after `outMs`, or to the clip duration in milliseconds when no keyframe falls at or after `outMs`, so that the realized in point is at or before `inMs` and the realized out point is at or after `outMs` for every accepted range.
3. WHERE fast mode is selected, WHEN the accepted range changes, THE Export_Service SHALL display the realized in point and the realized out point in milliseconds together with the total drift computed as (`inMs` minus realized in point) plus (realized out point minus `outMs`), before the export job starts.
4. WHERE fast mode is selected, THE Export_Service SHALL stream-copy the source rather than re-encode it, record the realized in point and the realized out point in the `exports` row, and produce an output whose duration equals the realized out point minus the realized in point within one frame interval of the source video frame rate.
5. WHERE precise mode is selected, THE Export_Service SHALL re-encode the output so that the output duration equals `outMs` minus `inMs` within one frame interval of the source video frame rate, and record the requested `inMs` and `outMs` unchanged in the `exports` row.
6. THE Export_Service SHALL default the job audio map to every audio track present in the source in source track order, and allow the user to select any non-empty subset of those tracks.
7. THE Export_Service SHALL include every audio track listed in the job audio map in the output file in the listed order, and SHALL include no audio track absent from that map.
8. THE Export_Service SHALL default the export destination to a folder on the local machine rather than the library volume, and allow the user to configure the destination to any writable folder.
9. WHILE an export job runs, THE Export_Service SHALL emit a progress update at least once per second carrying the completed share of the export range as an integer percentage from 0 to 100 parsed from the ffmpeg output stream, and SHALL accept a cancellation request for that job and stop the ffmpeg process for that job within 2 seconds of the request.
10. IF an export job fails or is cancelled, THEN THE Export_Service SHALL delete the partial file written at that job's output path so that no file remains at that path, set the `exports` row for that job to a terminal status of `failed` or `cancelled`, present an error indication carrying the captured ffmpeg stderr tail, and leave the source clip file unchanged in byte size and content key.
11. WHEN an export job completes, THE Export_Service SHALL set the `exports` row status to `done`, record the output path in that row, and leave the source clip file unchanged in byte size and content key.
12. THE Export_Service SHALL spawn ffmpeg and ffprobe with an argument array rather than through a shell command line.
13. IF the user starts an export job whose clip has no probed duration, or whose range violates 0 <= `inMs` < `outMs` <= clip duration in milliseconds, THEN THE Export_Service SHALL reject the job, start no ffmpeg process, write no `exports` row, and present an error indicating the rejected range.
14. IF the user starts an export job whose job audio map is empty or names a track index absent from the source, THEN THE Export_Service SHALL reject the job, start no ffmpeg process, write no `exports` row, and present an error indicating the invalid audio track selection.
15. IF the configured export destination does not exist or is not writable when the user starts an export job, THEN THE Export_Service SHALL reject the job, start no ffmpeg process, write no `exports` row, and present an error indicating that the destination is not writable.

### Requirement 15: Statistics

**User Story:** As a user curious about a decade of play, I want a statistics view that summarizes my library and lets me jump straight to the clips behind any number, so that browsing by the numbers is also a way to navigate.

#### Acceptance Criteria

1. WHEN the user opens the statistics view, THE Stats_View SHALL present, computed over every clip of the attached library that is not marked deleted, clip count and total duration per game where the duration total sums only the clips whose duration is known, clip count per calendar month of resolved recorded date, clip count per person counting each clip once for every person recorded on that clip, storage consumed per game as the sum of the byte sizes of the clips in that game, and clip count per capture tool.
2. WHEN the user activates a statistics element, THE Stats_View SHALL open the library view filtered to exactly the clips that the activated element aggregated, such that the number of clips the library view reports equals the number of clips the activated element aggregated.
3. THE Query_Service SHALL compute statistics aggregations in SQL and cache each result under the signature of the filter that produced that result.
4. THE Stats_View SHALL assign every clip included in a statistics aggregation to exactly one game bucket, one calendar-month bucket, and one capture-tool bucket, counting a clip with no resolved game in a single unknown-game bucket and a clip with no recognized capture tool in a single other-tools bucket.
5. THE Stats_View SHALL present per-game, per-calendar-month, and per-capture-tool clip counts whose bucket sums each equal the total clip count that the Query_Service reports for the same clip set.
6. WHEN a committed change modifies the game, people, recorded date, duration, byte size, or deleted state of a clip, THE Query_Service SHALL invalidate every cached statistics result computed from that clip and recompute that result on the next statistics request.

### Requirement 16: Packaging, Continuous Integration, and Development Workflow

**User Story:** As the developer of this application, I want a protected trunk, a cross-platform test matrix, packaged releases, and a first-run experience, so that the project ships like a real product on both platforms.

#### Acceptance Criteria

1. WHEN a pull request targeting `main` is opened, updated with a new commit, or reopened, THE CI_Pipeline SHALL run a typecheck job, a lint job, a unit test job, and a property test job on `windows-latest` and on `macos-latest`.
2. WHEN a commit is pushed to `main`, THE CI_Pipeline SHALL run a typecheck job, a lint job, a unit test job, and a property test job on `windows-latest` and on `macos-latest`.
3. THE CI_Pipeline SHALL run each property test for at least 100 generated iterations in every run.
4. THE Development_Workflow SHALL configure `main` so that every direct push to `main` is rejected and so that a merge into `main` is blocked until every CI_Pipeline job on `windows-latest` and on `macos-latest` reports success.
5. THE Development_Workflow SHALL require every change to reach `main` through a branch created from the current `main` head, named `feat/<slug>`, `fix/<slug>`, or `chore/<slug>` where `<slug>` is 1 to 50 characters drawn from lowercase letters, digits, and hyphens, and deleted when its pull request merges.
6. THE Development_Workflow SHALL require every commit message subject to begin with `feat`, `fix`, `chore`, `refactor`, `test`, or `docs`, followed by an optional parenthesized scope, a colon, a space, and a non-empty description.
7. THE Development_Workflow SHALL require one pull request per task that uses the repository pull request template and fills each of its three required sections: a summary, how-to-demo steps, and a test checklist.
8. WHEN a tag of the form `v<major>.<minor>.<patch>` is pushed, THE Release_Pipeline SHALL build a Windows installer on `windows-latest` and a macOS `.dmg` on `macos-latest`, and SHALL publish both artifacts as retrievable outputs of that run.
9. THE Release_Pipeline SHALL list the bundled ffmpeg and ffprobe binaries in the `asarUnpack` configuration so that, in both the Windows package and the macOS package, each binary exists as a file outside the application archive and carries execute permission.
10. IF the packaged application cannot spawn the bundled ffmpeg binary or the bundled ffprobe binary, THEN THE Clip_Manager SHALL report at startup an error identifying which binary failed to spawn and the remediation step, SHALL disable thumbnail generation, probing, and export for the remainder of the session, and SHALL keep an attached library browsable.
11. WHEN the user requests a metadata export and selects a destination, THE Backup_Service SHALL write the clips, titles, games, aliases, tags, people, markers, ratings, favorites, and collections held in the portable database to a single JSON file at that destination and SHALL report the written destination path on completion.
12. WHEN the user confirms a database restore, THE Backup_Service SHALL replace `library.db` with the selected backup, SHALL start a full scan that reconciles the restored database against the disk contents, and SHALL report the restore as complete only after that scan finishes.
13. WHEN the application starts with no library root ever attached, THE First_Run_Wizard SHALL present, in order, a library-root selection step, a folder-typing step that assigns a kind of `game`, `mixed`, or `category` to every folder under the selected root, and an export-destination step, and SHALL not complete until a library root has been selected.
14. WHEN the First_Run_Wizard completes, THE Scanner SHALL start the initial full scan of the selected library root without further user action.
15. IF a typecheck, lint, unit test, or property test job fails on either runner, THEN THE CI_Pipeline SHALL report a failing conclusion for the run and SHALL identify the failing job, the runner it ran on, and the failing case.
16. WHEN the Clip_Manager starts, THE Clip_Manager SHALL spawn the bundled ffmpeg binary and the bundled ffprobe binary once each to confirm both are executable before it enqueues any probing, thumbnail, or export job.
17. IF the backup selected for a database restore fails an integrity check, THEN THE Backup_Service SHALL reject the restore, SHALL retain the existing `library.db` unchanged, and SHALL report an error indicating that the selected backup is unusable.
