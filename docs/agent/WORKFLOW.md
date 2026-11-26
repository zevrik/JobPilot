# WORKFLOW.md - How to work: write, run, verify, fix, repeat

## Per-phase procedure
1. **Orient**: read the phase in `docs/PHASES.md`, `docs/agent/PHASE_TRACKER.md`, and the
   code that already exists. Never assume a file or API shape - open it.
2. **Plan** (<= 10 lines): files to touch, order, and the exact commands that will prove it works.
3. **Gate check**: does this phase need a key or a human-only action? If yes, emit the block
   from `docs/agent/SECURITY.md` and STOP until the human confirms.
4. **Implement a thin vertical slice first** (end-to-end, ugly is fine), then widen.
5. **Run it for real** (see `docs/agent/VERIFICATION.md`). Read the actual output. Compare to the phase's
   expected results.
6. **Diagnose -> fix -> re-run.** Loop until it works. Details below.
7. **Full gate** (lint + typecheck + tests + build + behavior checks). All green.
8. **Update tracker**, then output **PHASE REPORT** and **COMMIT READY**. Stop.

## The retry loop (this is how "keep going until it is good" works)
- On any failure, write down: symptom -> hypothesis -> change -> result. Keep the notes short.
- Find the **root cause** before editing (read the stack trace, inspect real data, add a
  temporary log, reproduce with the smallest case). Remove temporary logs afterward.
- Never repeat an identical fix. Each new attempt must differ in approach or hypothesis.
- After a fix, re-run the failing check AND the full suite (avoid regressions).
- Continue until the behavior is correct and robust - not merely "no errors".
- Escalate only when: 5 genuinely different approaches failed, or a human-only blocker
  exists (key, console toggle, account action). Escalation = honest report, not a hack.

## Forbidden shortcuts (each one is a failure of the task)
- Deleting/skipping/`xfail`-ing tests, loosening assertions, lowering coverage thresholds.
- `// @ts-ignore`, `any`, `# type: ignore`, `# noqa`, `eslint-disable` to hide real problems.
- Hard-coding expected outputs, mocking the thing under test, or faking API responses
  outside designated test fixtures.
- Catching and swallowing errors to make a run look green.
- Claiming "should work" / "looks good" without a command run in this session.
- Inventing numbers for the README/resume.

## PHASE REPORT format
```
=== PHASE REPORT: Phase N - <title> ===
Status        : DONE | BLOCKED (reason)
Built         : bullet list of what exists now (paths)
Verified      : each Definition-of-Done item -> command run -> key lines of real output
Attempts      : notable failures and how they were fixed (1-3 lines each)
Not verified  : anything you could not run, and why
Deviations    : anything that differs from the plan and why
New deps      : name + one-line justification
Human actions : what the human must do next (keys, console, merge)
Suggestions   : optional ideas (not implemented)
=====================================
```
