# Remediation 3

## Verification Round 3 Gaps

- GAP: repo law CONTRIBUTING.md:52 — Remediation 2 added a line to `mergedPr` in `viewer/app/threads.js`, which pushed everything below it down one line. The guide's `Source:` references below that point were not updated. `docs/guide/handoffs.md:27` cites `viewer/app/threads.js:748` and `:756`. Those lines were the `gh pr list --state merged` call and `currentItem.merged_url = url` when the guide was remapped at `93360a7cf`. At HEAD those two lines are at 749 and 757. Line 748 is now a bare `try {`, and line 756 is the guard line — `viewer/app/threads.js:688-691` (added line), `viewer/app/threads.js:748-749,756-757` vs `git show 93360a7cf:viewer/app/threads.js` lines 746-756. The fix is to change those two citations to 749 and 757. No other guide references cite `threads.js` past line 688, and the `remote-plan.js` edit didn't move any lines.

## Tasks

### R3-1 — Remap shifted `threads.js` Source citations in `docs/guide/handoffs.md`

- **Objective:** Update the two shifted `viewer/app/threads.js` line citations in `docs/guide/handoffs.md:27` from `viewer/app/threads.js:748`, `viewer/app/threads.js:756` to `viewer/app/threads.js:749`, `viewer/app/threads.js:757` so they point to the `gh pr list --state merged` call and `currentItem.merged_url = url` per `CONTRIBUTING.md:52`.
- **Files to read:** `docs/guide/handoffs.md` (lines 20-35), `viewer/app/threads.js` (lines 745-765).
- **Files to edit:** `docs/guide/handoffs.md` only.
- **Validation:**
  - Confirm `viewer/app/threads.js:749` is the `gh pr list ... --state merged` line and `viewer/app/threads.js:757` is `currentItem.merged_url = url;`.
  - Confirm `grep -n 'viewer/app/threads.js:' docs/guide/*.md` shows no other `threads.js` citations past line 688.
  - Check `git status --short` is clean after committing.
