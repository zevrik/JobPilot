<#
.SYNOPSIS
Human-run helper (PowerShell): links this folder to https://github.com/zevrik/JobPilot (safe to re-run).
#>
$ErrorActionPreference = "Stop"
$RemoteUrl = "https://github.com/zevrik/JobPilot.git"

if (-not (Test-Path ".git")) {
    git init -b main
}

git branch -M main

$existingRemote = git remote get-url origin 2>$null
if ($LASTEXITCODE -eq 0 -and $existingRemote) {
    git remote set-url origin $RemoteUrl
} else {
    git remote add origin $RemoteUrl
}

$userName = git config user.name 2>$null
if (-not $userName) {
    Write-Host "NOTE: run: git config user.name `"Your Name`"" -ForegroundColor Yellow
}

$userEmail = git config user.email 2>$null
if (-not $userEmail) {
    Write-Host "NOTE: run: git config user.email `"you@example.com`"" -ForegroundColor Yellow
}

Write-Host "Fetching remote..."
git fetch origin
if ($LASTEXITCODE -ne 0) {
    Write-Host "Fetch failed: check GitHub login (gh auth login)." -ForegroundColor Red
    exit 1
}

$hasRemoteMain = git rev-parse --verify origin/main 2>$null
if ($LASTEXITCODE -eq 0 -and $hasRemoteMain) {
    Write-Host "Remote has history -> mixed reset (keeps your local files)."
    git reset origin/main
    git branch --set-upstream-to=origin/main main
} else {
    Write-Host "Remote is empty -> nothing to reset."
}

Write-Host ""
git remote -v
Write-Host ""
git status --short
Write-Host ""
Write-Host "Next: review 'git status', then commit + push per SETUP_GIT.md step 4." -ForegroundColor Green
