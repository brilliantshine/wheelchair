# Remediation 2 — graphs-to-artifacts

Verification Attempt 2 (`c396cf0b74d27154198327686f13b03820fa061e`):
- `wc-a581ac34788a-verifier-3` (`claude / claude-opus-5-5`): **PASS**
- `wc-a581ac34788a-verifier-4` (`gpt / gpt-6.2-sol`): **FAIL**

All 3 Remediation 1 gaps were verified fixed by both verifiers. Attempt 2 surfaced 3 new gaps:

## Verbatim GAP list from Attempt 2

- `GAP: Spec §5.2, legacy flow revision — The lead instructions say to update a pre-upgrade flow in graphs/ and still call for posting an artifact card. The existing diagram card still resolves, but the prescribed new card looks only in artifacts/ and fails before posting — protocol/app/lead.md:1074, viewer/app/card.js:324, and the isolated probe.` -> **Remediate (R2-1)**
- `GAP: Spec §2 and §5.2, legacy mockup comparisons — The sub-lead must pair screenshots with the mockup named in the report, but the card instructions document only mockup.artifact. For a mockup stored in graphs/, the hub returns HTTP 422 with that field and accepts mockup.graph — protocol/app/sub-lead.md:186, protocol/app/cards.md:121, viewer/app/cards.js:164, and the isolated probe.` -> **Remediate (R2-2)**
- `GAP: Spec §4, Firefox browser validation — The new cleanup hook intermittently fails with NS_BINDING_ABORTED after the aside picture test. The case passed on isolated retry and at the comparison commit — viewer/test/app-pictures.spec.js:12 and the browser failure log.` -> **Remediate (R2-3)**

## Remediation Tasks

### R2-1 (GAP 1 — `protocol/app/lead.md`, provider: `gpt`, tier: `light`)
- **Ownership boundary:** `protocol/app/lead.md`, `docs/plans/graphs-to-artifacts/reports/R2-1.md`
- **Objective:** Update `protocol/app/lead.md:1078` so it clarifies that when updating a pre-upgrade flow in `graphs/` in place, keep its existing `diagram` card (or post a legacy `diagram` card if needed) rather than posting an `artifact` card (which looks only in `artifacts/`).
- **Validation:** `node --test viewer/test/protocol-rules.test.js`

### R2-2 (GAP 2 — `protocol/app/cards.md`, provider: `gpt`, tier: `light`)
- **Ownership boundary:** `protocol/app/cards.md`, `docs/plans/graphs-to-artifacts/reports/R2-2.md`
- **Objective:** Add a one-line compatibility note under `### image` in `protocol/app/cards.md` (around line 121-125) stating that for a pre-upgrade mockup stored under `graphs/`, use `{graph, width, height}`.
- **Validation:** `node --test viewer/test/protocol-rules.test.js`

### R2-3 (GAP 3 — `viewer/test/app-pictures.spec.js`, provider: `claude`, tier: `light`)
- **Ownership boundary:** `viewer/test/app-pictures.spec.js`, `docs/plans/graphs-to-artifacts/reports/R2-3.md`
- **Objective:** Update `viewer/test/app-pictures.spec.js:12` to swallow teardown route-abort errors (`test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {}); });`), matching `viewer/test/theme-rendering.spec.js:26`.
- **Validation:** `npm --prefix viewer run test:browser -- app-pictures.spec.js`
