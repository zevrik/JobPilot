# GIT_POLICY.md - Agents never commit

## Absolute rule
The human owner makes **every** change to git history and to the remote. You write and verify
files on disk. You do not stage, commit, push, or open PRs - ever, even if a tool offers a
one-click button, even if the human seems to imply it indirectly ("finish this up"). Only an
explicit message "you may run <exact git command>" in the current conversation lifts the
rule for that one command, once.

## Forbidden
`git add`, `commit`, `push`, `pull`, `fetch`, `merge`, `rebase`, `reset`, `restore`, `clean`,
`checkout`, `switch`, `branch -d/-m`, `stash`, `tag`, `cherry-pick`, `revert`, `submodule`,
`config`, `remote add/set-url`, `gh pr/issue/release/repo/secret ...`, hooks installation,
`--no-verify`, any edit inside `.git/`, and auto-commit features of your IDE/agent harness
(disable them if you control them).

## Allowed (read-only)
`git status`, `git diff` (with `--stat`), `git log --oneline -n 20`, `git show`, `git blame`,
`git ls-files`, `git check-ignore -v <path>`, `git remote -v`, `git branch --list`.

## What you do instead: COMMIT READY handoff
At the end of every phase (and when the human asks), print exactly this block:

```
=== COMMIT READY ===
Suggested branch : phase-<N>-<kebab-name>
Files changed    : (paste `git status --short`)
Secrets check    : confirmed no secrets in diff (state how you checked)
Suggested commits (Conventional Commits, small and logical, in order):
  1. <type>(<scope>): <summary>
  2. ...
PR title         : <type>(phase-N): <summary>
PR body          : what changed / how it was verified (commands + results) / risks
Human steps      : git switch -c ... ; git add -p ; git commit -m "..." ; git push -u origin ...
====================
```

Rules for the suggested messages: imperative mood, <= 72 chars subject, types
`feat|fix|chore|docs|test|ci|refactor|build|perf`, scope = `web|pipeline|db|ci|docs|repo`.
Split work so each commit builds and passes tests on its own where possible.

## Branch + PR flow (the human follows this)
`main` is protected (PR-only, required status checks, no force-push).
1. `git switch -c phase-N-name` -> 2. review `git diff` -> 3. commit in small pieces ->
4. `git push -u origin phase-N-name` -> 5. open PR -> 6. wait for green CI -> 7. squash-merge ->
8. `git switch main && git pull`. Tell the agent `PHASE N APPROVED` to begin the next phase.
