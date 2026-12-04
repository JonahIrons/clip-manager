# Contributing

These conventions are part of the specification (Requirement 16), not preference. CI and branch
protection enforce most of them.

## Branches

`main` is protected. Direct pushes to `main` are rejected; every change reaches `main` through a
pull request.

Cut every branch from the current `main` head:

```sh
git checkout main
git pull
git checkout -b feat/project-scaffold
```

A branch name is a prefix, a slash, and a slug:

| Prefix   | Use for                                                        |
| -------- | -------------------------------------------------------------- |
| `feat/`  | new behavior                                                   |
| `fix/`   | correcting broken behavior                                     |
| `chore/` | tooling, dependencies, CI, docs, and other non-behavioral work |

The slug is 1 to 50 characters drawn only from lowercase letters (`a`–`z`), digits (`0`–`9`), and
hyphens (`-`). No uppercase, no spaces, no underscores, no slashes.

```
feat/filename-grammar-parser     valid
fix/scan-cancel-leaves-deletes   valid
chore/pin-electron-45            valid

feature/parser                   invalid prefix
feat/Filename_Parser             invalid slug: uppercase and underscore
feat/                            invalid slug: empty
```

Delete the branch when its pull request merges. One branch per task.

## Commits

Every commit subject follows [Conventional Commits](https://www.conventionalcommits.org):

```
<type>[(optional scope)]: <description>
```

- **type** is exactly one of `feat`, `fix`, `chore`, `refactor`, `test`, or `docs`.
- **scope** is optional. When present it is wrapped in parentheses and names the area touched, for
  example `(parser)`, `(scanner)`, `(ipc)`.
- A colon and a single space follow the type and optional scope.
- **description** is non-empty, written in the imperative mood, and not capitalized sentence-style.

```
feat(parser): add the ten-rung filename grammar ladder     valid
fix: leave deleted_at unset when a scan is cancelled       valid
chore(deps): pin electron to 45.6.1                        valid
docs: document the branch and commit conventions           valid

Add parser                                                 invalid: no type
feat(parser)                                                invalid: no colon or description
feat:                                                       invalid: empty description
update stuff                                                invalid: no type
```

Body and footer are free-form. Explain _why_ in the body when the reason is not obvious from the
diff.

## Pull requests

One pull request per task from the implementation plan.

Use the repository pull request template and fill all three of its required sections:

1. **Summary** — what changed and why.
2. **How to demo** — the exact steps a reviewer follows to see the change working. This reproduces
   the task's **Demo** line from the implementation plan.
3. **Test checklist** — which checks were run and what they cover.

A pull request merges only when every CI job passes on both `windows-latest` and `macos-latest`:
typecheck, lint, unit tests, and property tests.

Before pushing, run the same checks locally:

```sh
npm run typecheck
npm run lint
npm run format:check
npm test
```

## Code conventions

- TypeScript in strict mode for both processes. No `any` where a real type is available, and no
  `@ts-expect-error` without a comment explaining it.
- The renderer has no filesystem and no Node access. Everything privileged crosses the typed IPC
  surface in `src/preload/`.
- Prettier owns formatting; do not hand-format against it. ESLint owns correctness rules.
- Write unit tests for specific behavior and edge cases, and property tests (`*.prop.test.ts`) for
  invariants that must hold across all inputs. Property tests are a CI gate, not optional.
- Do not mock to make a test pass. A test that does not exercise real behavior is worse than no
  test.

## The real library is read-only

The developer's capture library (for example `E:\OBS Recordings`) is read-only to this project. No
test and no automated step may write to it, rename within it, or delete from it. A test that needs
a writable tree creates a temporary root.
