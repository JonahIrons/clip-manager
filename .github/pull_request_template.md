<!--
All three sections below are required (Requirement 16.7). Fill every one; do not delete a
heading. A pull request with an empty required section is not ready for review.
-->

## Summary

<!-- What changed and why. Name the task from the implementation plan, e.g. "Task 1.4". -->

## How to demo

<!--
The exact steps a reviewer follows to see this change working. For a task from the
implementation plan, reproduce that task's **Demo** line and expand it into steps.

1. `npm ci`
2. `npm start`
3. ...

Expected result:
-->

## Test checklist

<!-- Check what you actually ran. Explain anything left unchecked. -->

- [ ] `npm run typecheck`
- [ ] `npm run lint`
- [ ] `npm run format:check`
- [ ] `npm run test:unit`
- [ ] `npm run test:property`
- [ ] New behavior is covered by unit tests, and its invariants by property tests
- [ ] CI is green on both `windows-latest` and `macos-latest`

What the new or changed tests cover:

<!-- One or two lines. If this pull request adds no tests, say why. -->

---

- [ ] Branch is named `feat/<slug>`, `fix/<slug>`, or `chore/<slug>` and was cut from the current
      `main` head (Requirement 16.5)
- [ ] Every commit subject follows Conventional Commits (Requirement 16.6)
