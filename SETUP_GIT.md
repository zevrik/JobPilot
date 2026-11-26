# SETUP_GIT.md - Connect your local folder to github.com/zevrik/JobPilot (human, one time)

Do this BEFORE starting any AI agent. Requires Git (and optionally GitHub CLI `gh`).
On Windows use Git Bash or WSL.

## 1. Put the kit in your project folder
Unzip `JobPilot_Kit.zip` so that `AGENTS.md`, `docs/`, `scripts/`, `.github/` sit at the
root of your local JobPilot folder (the folder that will become the repo root).

## 2. Authenticate with GitHub (pick one)
- `gh auth login` (recommended: GitHub.com -> HTTPS -> login with browser), or
- create a fine-grained Personal Access Token (Contents: read/write on the JobPilot repo) and let
  Git Credential Manager store it. Never paste the token into an AI chat.

## 3. Link the folder (script or manual)
Script:
- PowerShell (Windows): `.\setup_repo.ps1`
- Bash (Git Bash / macOS / Linux): `bash setup_repo.sh`
(both are safe to re-run).

Manual equivalent:
```bash
cd /path/to/JobPilot
git init -b main                                   # skip if .git already exists
git config user.name  "Nisarg Vekariya"
git config user.email "<your GitHub noreply or primary email>"
git remote add origin https://github.com/zevrik/JobPilot.git   # or: git remote set-url origin ...
git fetch origin
git reset origin/main      # ONLY if the remote already has commits (README/LICENSE).
                           # Mixed reset keeps all your local files; remote history becomes yours.
git branch --set-upstream-to=origin/main main
git status
```
If the remote repo is empty, `git fetch` prints nothing and you skip the `reset` line.
If `git status` shows your README differs from the remote one, open it and keep what you want.

## 4. First commit straight to main (only this once, before protection exists)
```bash
git add .
git status                  # confirm no .env files appear
git commit -m "chore(repo): add project scaffold and agent policies"
git push -u origin main
```

## 5. Protect main (GitHub -> Settings)
- Branches -> Add rule for `main`: Require a pull request before merging (approvals: 0 for solo
  work), Require status checks (add `ci` checks after Phase 0 CI first runs), Block force pushes,
  Require linear history (optional).
- Code security: enable Dependabot alerts, secret scanning, push protection.
- General: enable "Automatically delete head branches", allow squash merging only.

## 6. Daily flow with the AI agent
1. `git switch -c phase-N-name`
2. Tell the agent: "Start Phase N. Follow AGENTS.md." (It will never commit.)
3. When it prints COMMIT READY: review `git diff`, commit in small pieces with its suggested
   messages, push, open a PR, wait for green CI, squash-merge.
4. `git switch main && git pull`, then tell the agent `PHASE N APPROVED`.

## 7. Safety net for secrets
Before every commit run `git status` and make sure no `.env*` (except `.env.example`) is listed.
`.gitignore` blocks them; push protection is your second line of defense.
