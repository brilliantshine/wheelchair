# Remediation 4 — pre-push full run after verification attempt 4

Verification attempt 4 (`wc-790005cdb228-verifier-5`, claude-opus-5-5) passed at `74ebf5e59`. The full run (`bash test-support/full-run.sh`) then ran on `a494f159a`, which differs from `74ebf5e59` only by a PLAN.md log line; the picker selects nothing between them. viewer-node failed: 2239 tests, 2 failed. Every other suite exited 0.

## Failures (full-run commit `a494f159aafa04afd9d22991df768a200f7b4a8c`)

- `viewer/test/app-restart-routing.test.js` — "same-thread result from retained designer routes to live lead, preserves started_by and queue": the expected notice text lacks the new `[result-card <id>]` tag.
- `viewer/test/app-project-tools-card.test.js` — "a handoff import creates a thread with the default project_tools, even when the lead cannot start": `connect ECONNREFUSED 127.0.0.1:7374`, because the fixture does not stub the new plan read.

Both pass at the comparison commit `27128858798a` (checked in a scratch copy: project-tools 20/20), so they are not baseline failures. Both are must-fix.

Retry commands: `npm --prefix viewer test -- test/app-restart-routing.test.js test/app-project-tools-card.test.js`

## Tasks

### Task R4-1 — update two existing tests for the gallery's intended behaviour

Plan `mockup-gallery`, remediation task `R4-1` (see `docs/plans/mockup-gallery/REMEDIATION-4.md`). The thread lead is `wc-790005cdb228-lead`; send questions this brief does not settle to it with a `message` card (`asks: true`).

The pre-push full run at `a494f159a` failed two tests in `viewer-node`. Both come from intended behaviour of this build, which these older tests predate. Change the tests only; change no product code.

## 1. `viewer/test/app-restart-routing.test.js` — "same-thread result from retained designer routes to live lead, preserves started_by and queue" (line 63)

Failure (line 95):
```
+ '[wc:from designer-1] result [result-card 568e9cf6-…]: updated mockup v2'
- '[wc:from designer-1] result: updated mockup v2'
```
The Spec requires a designer `mockups` result's id in the lead's live notice. `viewer/app/cards.js:698` adds `[result-card <id>]`. Change the assertion to expect `` `[wc:from designer-1] result [result-card ${<the result card's id>}]: updated mockup v2` ``, using the id of the result card the test posts. Read the id from the stored card in the test; do not hard-code a uuid.

## 2. `viewer/test/app-project-tools-card.test.js` — "a handoff import creates a thread with the default project_tools, even when the lead cannot start" (line 208)

Failure: `connect ECONNREFUSED 127.0.0.1:7374`, thrown from `runLocked`. The import's file has `slug: 'plan'`, so legacy mockup recovery (`recoverLegacy` in `viewer/app/handoff-ops.js:77`) now reads `PLAN.md` from the machine. The test stubs `hub.client.handoff` but not `hub.client.call`, so the read goes to the real port. Add a stub next to the existing `hub.client.handoff` line:
```js
hub.client.call = async () => { const error = new Error('not found'); error.status = 404; throw error; };
```
A 404 means no plan at the commit, so recovery does nothing. This is the same stub pattern `viewer/test/app-gallery-recovery.test.js` uses. Keep every existing assertion.

## Ownership boundary

`viewer/test/app-restart-routing.test.js` and `viewer/test/app-project-tools-card.test.js` only.

## Validation

```
npm --prefix viewer test -- test/app-restart-routing.test.js test/app-project-tools-card.test.js
```
Paste the output, which must show 0 failures.

If the same gate fails twice, stop and report rather than iterating.
