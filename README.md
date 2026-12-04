# Clip Manager

A local desktop application that turns a folder of raw game-capture files into a browsable,
searchable, taggable clip library. It indexes a library root, detects which game each clip belongs
to, parses the hand-written description in each filename into a real title, resolves a trustworthy
capture date, and presents everything in a virtualized thumbnail grid with a built-in player.

The library is designed to live on a roaming external drive: all portable metadata is written to a
`.clipmanager/` directory at the library root, so the library travels with the media. The app is
read-only with respect to your media by default — it never renames, moves, or deletes a clip unless
you ask for an assisted organize operation, which is previewed, journaled, and undoable.

Built with Electron, React, TypeScript, Vite, and Electron Forge. Windows and macOS.

Full requirements, design, and implementation plan live in `.kiro/specs/clip-manager/`.

## Requirements

| Tool    | Version                                              |
| ------- | ---------------------------------------------------- |
| Node.js | 22.13.0 or newer (the pinned version is in `.nvmrc`) |
| npm     | 10 or newer (ships with Node 22)                     |
| Git     | any recent version                                   |

With [nvm](https://github.com/nvm-sh/nvm) or [nvm-windows](https://github.com/coreybutler/nvm-windows)
installed, use the pinned version:

```sh
nvm install
nvm use
```

Electron is pinned to an exact version rather than a range, because native modules are rebuilt
against it and those rebuilds must be reproducible.

## Setup

```sh
git clone https://github.com/JonahIrons/clip-manager.git
cd clip-manager
npm install
```

## Running the app

```sh
npm start
```

This starts the Vite dev server for the renderer, builds the main and preload bundles, and launches
Electron with hot module replacement in the renderer. DevTools open automatically in development.

## Checks

Every one of these must pass before a pull request can merge, on both Windows and macOS.

```sh
npm run typecheck     # tsc --noEmit, strict mode
npm run lint          # ESLint
npm run format:check  # Prettier, check only
npm test              # Vitest: unit and property tests
```

Other useful commands:

```sh
npm run lint:fix        # ESLint with autofix
npm run format          # Prettier, rewrite files
npm run test:watch      # Vitest in watch mode
npm run test:unit       # unit tests only
npm run test:property   # property tests only
```

Tests are written with [Vitest](https://vitest.dev). Property-based tests use
[fast-check](https://fast-check.dev) and are named `*.prop.test.ts`; every property runs at least
100 generated iterations, configured globally in `vitest.setup.ts`. Set `PROPERTY_RUNS` to a higher
number for a deeper local run:

```sh
# PowerShell
$env:PROPERTY_RUNS=10000; npm run test:property

# bash / zsh
PROPERTY_RUNS=10000 npm run test:property
```

## Packaging

```sh
npm run package   # unpackaged app directory, for inspection
npm run make      # distributable installer for the current platform
```

Output lands in `out/`, which is not tracked.

## Project layout

```
src/
  main/        Main process: filesystem, SQLite, ffmpeg. Owns all privileged work.
  preload/     The single namespaced contextBridge surface exposed to the renderer.
  renderer/    React application. No Node access, no filesystem access.
tests/         Tests that cover the repository itself rather than a source module.
.kiro/specs/   Requirements, design, and the implementation plan.
```

Build output (`.vite/`, `out/`) and local library artifacts (`.clipmanager/`, `*.db`) are ignored.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for the branch, commit, and pull request conventions. They
are enforced, not advisory: `main` is protected and every pull request must be green on both
runners before it can merge.
