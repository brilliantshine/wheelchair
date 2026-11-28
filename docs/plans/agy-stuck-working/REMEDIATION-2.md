# Remediation 2 — agy-stuck-working

Verification attempt 2 (`wc-4d34a3580cd0-verifier-2`, `claude / claude-opus-5-5`) on commit `6cd9d857f483e325dc4a06ff321262ffefc98239` returned `VERDICT: PASS`, but the full run (`bash test-support/full-run.sh`) failed in the `machine` suite (`exit 1`) with 9 tests throwing `TypeError` because existing machine unit tests construct `Object.create(MachineService.prototype)` stubs without running the constructor.

## Gap list (verbatim)

- GAP: `bash test-support/full-run.sh` failed in `machine` (`exit 1`): 9 existing unit tests (`machine/test/kimi-turns.test.js` tests 241, 242, 243, 250, 253, 255; `machine/test/pi-turns.test.js` test 324; `machine/test/steps-turn-end.test.js` test 748; `machine/test/switch.test.js` test 761) construct `Object.create(MachineService.prototype)` without running the constructor, so accessing `this.readyChecks`, `this.turnEndSeq`, `this.idleSince`, `this.pendingPastes`, `this.submitQueues`, `this.submitting`, or `this.acceptedSubmits` without guarding/lazy-initializing throws `TypeError: Cannot read properties of undefined`.

## Tasks

### R2-1 — Guard/lazy-initialize `MachineService` runtime submit maps for prototype-stub tests

- **Plan slug:** `agy-stuck-working`
- **Task id:** `R2-1`
- **Lead session:** `wc-4d34a3580cd0-lead`
- **Lane:** `light` (`--provider gpt`)
- **Objective:** In `machine/service.js`, ensure `clearSubmitState`, `checkReady`, `pollReadiness`, `submit`, `runSubmit`, `raw`, and `hook` safely handle `Object.create(MachineService.prototype)` instances where the constructor did not run (e.g., `state?.delete(name)` in `clearSubmitState`, `this.readyChecks ||= new Set()`, `this.pendingPastes?.get(...)`, `this.turnEndSeq ||= new Map()`, `this.idleSince?.delete(...)`, `this.submitQueues ||= new Map()`, `this.submitting ||= new Set()`, `this.acceptedSubmits ||= new Map()`, and `??` defaults for timing fields if unset), matching the existing `this.toolRuns?.get(name)` pattern at `machine/service.js:1191`.
- **Ownership boundary:**
  - `machine/service.js`
  - `docs/plans/agy-stuck-working/reports/R2-1.md`
- **Validation commands:**
  - `node --test machine/test/kimi-turns.test.js`
  - `node --test machine/test/steps-turn-end.test.js`
  - `node --test machine/test/switch.test.js`
  - `node --test machine/test/agy-submit-recovery.test.js`
  - `node --test machine/test/name-guard.test.js`
  - `bash machine/test/run.sh`
- **Guardrail:** If the same gate fails twice, stop and report rather than iterating.
- **Closing request:** List each decision you made that this brief did not settle, one line each, naming the file or piece of the design it affected. Write 'none' if there were none.
