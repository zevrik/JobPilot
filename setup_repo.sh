#!/usr/bin/env bash
# Human-run helper: links this folder to https://github.com/zevrik/JobPilot (safe to re-run).
set -euo pipefail
REMOTE="https://github.com/zevrik/JobPilot.git"

[ -d .git ] || git init -b main
git branch -M main

if git remote get-url origin >/dev/null 2>&1; then
  git remote set-url origin "$REMOTE"
else
  git remote add origin "$REMOTE"
fi

git config user.name  >/dev/null || echo "NOTE: run: git config user.name  \"Your Name\""
git config user.email >/dev/null || echo "NOTE: run: git config user.email \"you@example.com\""

echo "Fetching remote..."
git fetch origin || { echo "Fetch failed: check GitHub login (gh auth login)."; exit 1; }

if git rev-parse --verify origin/main >/dev/null 2>&1; then
  echo "Remote has history -> mixed reset (keeps your local files)."
  git reset origin/main
  git branch --set-upstream-to=origin/main main
else
  echo "Remote is empty -> nothing to reset."
fi

echo; git remote -v; echo; git status --short | head -30
echo; echo "Next: review 'git status', then commit + push per SETUP_GIT.md step 4."
