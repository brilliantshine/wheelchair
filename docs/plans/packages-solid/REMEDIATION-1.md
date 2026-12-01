# Remediation 1 — packages-solid

Verification attempt 1 (verifier wc-0476fdfc71f5-verifier, gemini-4-neon) on fb580f6d: FAIL.

## Gaps (verbatim)

GAP: S2 (Item state in sidebar) — In the Threads sidebar, a package item whose member thread record is not on this hub (`!member`) and whose carried/polled state is `merged` or `archived` is displayed as "Not started" instead of "Merged" or "Archived", contradicting both `itemStates` and the package header's "X of Y done" count — `viewer/pages/threads.js:116-118` (`else` branch only checks `away`, `waiting`, `stopped` and falls through to `'Not started'`) vs `viewer/app/packages.js:27-31` and `viewer/pages/threads.js:111`

GAP: repo law CONTRIBUTING.md:43 — Edits in `5da8a1e0..fb580f6d` shifted line numbers in `viewer/app/handoff.js`, `viewer/app/threads.js`, `viewer/pages/thread.js`, `viewer/pages/agents.js`, and `protocol/app/lead.md`, making existing guide `Source:` references point at wrong lines without updating them — `docs/guide/handoffs.md:9,15,39`, `docs/guide/multi-repo.md:27`, `docs/guide/recipes.md:33`, `docs/guide/threads.md:31,53,59`, `docs/guide/agents-and-models.md:33`

Both judged normal use (realism.md); neither is a rare path.

## Tasks

### Task R1 (remediation 1) — sidebar label for merged/archived parts on another machine (plan `packages-solid`)

Verifier gap: "In the Threads sidebar, a package item whose member thread record is not on this hub (`!member`) and whose carried/polled state is `merged` or `archived` is displayed as 'Not started' instead of 'Merged' or 'Archived', contradicting both `itemStates` and the package header's 'X of Y done' count — `viewer/pages/threads.js:116-118`."

## Ownership boundary
`viewer/pages/threads.js` (the `else` branch at about line 118 only), `viewer/test/app-packages.spec.js`.

## Change
1. In `viewer/pages/threads.js`, the `else` branch (no member record here) builds its `.sub` text as `item.state === 'away' ? 'On another machine' : item.state === 'waiting' ? … : item.state === 'stopped' ? 'Stopped' : 'Not started'`. Insert `item.state === 'merged' ? 'Merged' : item.state === 'archived' ? 'Archived' :` right after the `'away'` case, matching the wording the `if (member)` branch on the line above already uses. Nothing else changes.
2. Test in `viewer/test/app-packages.spec.js`: extend the existing test `away packages and collapse survive reload` (or add a sibling test using the same fixture style) with a coordinator here whose items include one item whose member has no record on this hub and carries `merged_url`, and one that carries `archived: true`; assert their sidebar rows' `.sub` text reads "Merged" and "Archived", and the header count includes both. Confirm it fails with the old line, then restore.

## Validation
- `npm --prefix viewer run test:browser -- app-packages.spec.js app-threads.spec.js`


### Task R2 (remediation 1) — guide `Source:` line references (plan `packages-solid`)

Verifier gap: "repo law CONTRIBUTING.md:43 — Edits in `5da8a1e0..fb580f6d` shifted line numbers in `viewer/app/handoff.js`, `viewer/app/threads.js`, `viewer/pages/thread.js`, `viewer/pages/agents.js`, and `protocol/app/lead.md`, making existing guide `Source:` references point at wrong lines without updating them — `docs/guide/handoffs.md:9,15,39`, `docs/guide/multi-repo.md:27`, `docs/guide/recipes.md:33`, `docs/guide/threads.md:31,53,59`, `docs/guide/agents-and-models.md:33`."

CONTRIBUTING.md (Editing conventions): "If a change makes an answer's `Source:` references point at the wrong lines, update those references."

## Ownership boundary
`docs/guide/*.md` (the `Source:` lines only, plus the file-only citations named below). Nothing else.

## What to do
1. List every file changed by this branch: `git diff --name-only 5da8a1e047a2f2c12109e51ce1b116adeee7e3ce HEAD -- . ':(exclude)docs'`.
2. For every `Source:` line in every `docs/guide/*.md` (not only the ones the verifier named) that cites `<one of those files>:<line>`, open the cited line at `5da8a1e0` (`git show 5da8a1e0:<file> | sed -n '<line>p'`), find the same code in the current file, and rewrite the number so it points at the line that states the claim now. Where the answer is about package behaviour added in this branch, check the new line actually states the claim.
3. The guide answers added in this branch cite some code by file and function only (`docs/guide/handoffs.md` "What does “On another machine” mean in a package?", the import and export answers, `docs/guide/threads.md` collapse memory, `docs/guide/agents-and-models.md` Archived packages). Give each a `file:line` reference to the line that states the claim (for example `viewer/app/packages.js` `itemStates` away state, `viewer/app/threads.js` archive rule and away merge poll, `viewer/pages/threads.js` `wheelchair.collapsedPackages`, `viewer/pages/agents.js` Archived packages section, `viewer/app/handoff.js` `stageFor` `package`).
4. In your report, list every reference you changed as `guide file:line — old → new — the code line's text (first 60 chars)`.
5. Self-check: write and run a short throwaway script (outside the repo, not committed) that, for every `Source:` `path:N` reference in `docs/guide/*.md` pointing at a file changed on this branch, prints the reference and the cited line, and paste its output into your report.

## Validation
- The script output from step 5, with each cited line stating its answer's claim.
- `git diff --stat` shows only `docs/guide/*.md` changed.

