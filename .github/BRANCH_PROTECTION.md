# Protected `main` configuration

**Status: not yet applied.** Branch protection is server-side GitHub state; it cannot be committed
into a repository. This file is the intended configuration, written to be applied verbatim by a
maintainer or by a later automated step. Apply it once, then leave this file as the record of what
`main` is supposed to enforce.

Satisfies Requirement 16.4 (direct pushes to `main` rejected, merge blocked until every CI job on
both runners succeeds), Requirement 16.7 (one pull request per task, using the template), and the
branch-deletion half of Requirement 16.5.

## Required status checks

These are the eight check names that [`ci.yml`](workflows/ci.yml) reports. Each must be listed as
required, exactly as written — a typo silently produces a check that is required but never reports,
which blocks every merge:

```
typecheck (windows-latest)
typecheck (macos-latest)
lint (windows-latest)
lint (macos-latest)
unit-tests (windows-latest)
unit-tests (macos-latest)
property-tests (windows-latest)
property-tests (macos-latest)
```

A check name is the workflow job's `name`, which embeds `matrix.os`. Renaming a job in `ci.yml`, or
adding a runner to the matrix, changes this list; update both together.

## Apply with the GitHub CLI

Run from an authenticated shell with admin rights on the repository. Requires network access to
`api.github.com`.

```sh
REPO=JonahIrons/clip-manager

# 1. Protect main.
gh api --method PUT "repos/$REPO/branches/main/protection" \
  --input .github/branch-protection.json

# 2. Delete the head branch automatically when a pull request merges (Requirement 16.5).
gh api --method PATCH "repos/$REPO" -F delete_branch_on_merge=true
```

The payload for step 1 is [`branch-protection.json`](branch-protection.json) in this directory.

Verify afterwards:

```sh
gh api "repos/$REPO/branches/main/protection" \
  --jq '{checks: .required_status_checks.contexts, strict: .required_status_checks.strict,
         admins: .enforce_admins.enabled, pr_required: (.required_pull_request_reviews != null),
         force_push: .allow_force_pushes.enabled, deletions: .allow_deletions.enabled}'
```

## Apply through the web UI

_Settings → Branches → Add branch protection rule_, branch name pattern `main`:

| Setting                                                 | Value                         |
| ------------------------------------------------------- | ----------------------------- |
| Require a pull request before merging                   | on                            |
| └ Required approvals                                    | 0 (see the note below)        |
| └ Dismiss stale pull request approvals when new commits | on                            |
| Require status checks to pass before merging            | on                            |
| └ Require branches to be up to date before merging      | on                            |
| └ Status checks that are required                       | the eight names listed above  |
| Require conversation resolution before merging          | on                            |
| Require linear history                                  | on                            |
| Do not allow bypassing the above settings               | on (this is `enforce_admins`) |
| Allow force pushes                                      | off                           |
| Allow deletions                                         | off                           |

Then _Settings → General → Pull Requests → Automatically delete head branches_: on.

### Why zero required approvals

This is a single-maintainer repository, and GitHub does not let an author approve their own pull
request. Requiring one approval would make every merge impossible, not safer. Requirements 16.4 and
16.7 require that a change arrive through a pull request with CI green, not that a second person
approve it. "Require a pull request before merging" with zero approvals delivers exactly that.
Raise the count to 1 the moment a second maintainer exists.

### Why direct pushes to `main` are rejected

Two settings do this together: _require a pull request before merging_ means a push to `main` has
no pull request to merge, and _do not allow bypassing the above settings_ means the repository
owner is not exempt. Without the second setting, the rule is advisory for admins.
