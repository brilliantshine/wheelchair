# Remediation 1 — Verification Attempt 1

Checked commit: `567b17287b00a31a46784ec642d834a31e5f8ee3`
Verifier: `wc-024ed60a6ff8-verifier` (`claude / claude-opus-5-5`)

## Gaps (verbatim)

- GAP: §5 `board-move` return shape — the project lead's `board-move` prints the move results nested one level too deep: `{ok:true, updated:{updated:[{thread_id,lane,group}]}}` instead of `{ok:true, updated:[...]}`. That doesn't match Spec §5 or what `protocol/app/project-lead.md:81-82` tells the lead it will see. No test checks the output, so it went unnoticed. This is minor: a careful reader can still find the results, but it is a real deviation from the Spec. — `viewer/app/project-lead-actions.js:91-92` stores the whole return of `boards.moveItems(...)` in `updated` and returns `{ ok: true, updated }`, while `viewer/app/boards.js:119` already returns `{ updated }`. Tests at `viewer/test/project-lead.test.js:622,624` never read the result.

## Remediation Tasks

### R1-1 — Fix `board-move` return shape & assert in `project-lead.test.js`

- **Ownership boundary:** `viewer/app/project-lead-actions.js`, `viewer/test/project-lead.test.js`, `docs/plans/project-board/reports/R1-1.md`
- **Lane:** `light` (`--provider gpt`)
- **Objective:**
  1. In `viewer/app/project-lead-actions.js:90-93`, destructure `{ updated }` (or spread `...result`) from `await boards.moveItems(...)` so `board-move` returns `{ ok: true, updated: [{ thread_id, lane, group }, ...] }` instead of `{ ok: true, updated: { updated: [...] } }`.
  2. In `viewer/test/project-lead.test.js:622-625`, capture and assert the return value of `board-move` (both single and batch moves) so `Array.isArray(res.updated)` and the exact `{ thread_id, lane, group }` entries are verified.
- **Validation:** `node --test viewer/test/project-lead.test.js viewer/test/project-board.test.js`
