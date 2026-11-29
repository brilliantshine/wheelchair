# Remediation 1 — graphs-to-artifacts

Verification Attempt 1 (`405a3970fd6793307909563d95c7d5ebc02eec4e`):
- `wc-a581ac34788a-verifier` (`claude / claude-opus-5-5`): **PASS**
- `wc-a581ac34788a-verifier-2` (`gpt / gpt-6.2-sol`): **FAIL**

## Verbatim GAP list from Attempt 1

- `GAP: Legacy compatibility, Spec §5.2 — Moving a pre-upgrade flow as the lead instructions allow breaks its saved card — protocol/app/lead.md:1078 allows the move, while viewer/pages/diagram.js:15–29 still points the card to graphs/. An isolated saved graph returned HTTP 200 before the move and HTTP 404 both live and after archive.` -> **Remediate (R1-1)**
- `GAP: Spec §1.3 archived directory selection — Rare path: an explicit invalid dir silently opens the legacy graph — viewer/index.html:307 turns dir=typo into dir=graphs. The standalone viewer fetched the graph with HTTP 200, while the API returned HTTP 404 for the same invalid value.` -> **Rare path** (recorded in `PLAN.md` Accepted Risks, round `verification-1`)
- `GAP: Spec §5.6 rolling-upgrade coverage — The checked-in tests omit the path from legacy mockup payload through hub conversion to live URL, spot comment, and archived render — viewer/test/app-mockup-cards.test.js:122–124 checks the converted fields, while viewer/test/app-spot-comment.spec.js:450–482 starts with canonical payloads. Both legacy payloads passed that full path in a scratch browser probe.` -> **Remediate (R1-2)**
- `GAP: repo law CONTRIBUTING.md:93 — The new artifact drawing tests run only in Chromium — viewer/test/app-pictures.spec.js:126 and :172 assert rendered graph nodes, and viewer/test/firefox-specs.js:3–27 omits the file.` -> **Remediate (R1-3)**
- `GAP: Spec §4 browser validation — The Firefox phone card test timed out waiting for the idea-removal POST — viewer/test/app-threads.spec.js:570. It passed on an isolated retry and at the comparison commit.` -> **Environmental parallel-load flake** (passed on Claude verifier's 384/384 run, sub-lead's 384/384 run, `full-run-1`, and GPT's isolated retry; re-checked in Attempt 2)
- `GAP: Spec §4 browser validation — The Firefox legacy-verdict test hit ECONNREFUSED during an intercepted graph fetch — viewer/test/browser.spec.js:2447. It passed on an isolated retry and at the comparison commit.` -> **Environmental parallel-load flake** (passed on Claude verifier's 384/384 run, sub-lead's 384/384 run, `full-run-1`, and GPT's isolated retry; re-checked in Attempt 2)

## Remediation Tasks

### R1-1 (GAP 1 — `protocol/app/lead.md`, provider: `gpt`, tier: `light`)
- **Ownership boundary:** `protocol/app/lead.md`, `docs/plans/graphs-to-artifacts/reports/R1-1.md`
- **Objective:** Update `protocol/app/lead.md:1078` so it instructs the lead to update a pre-upgrade flow in `graphs/` in place (so existing saved `diagram` cards keep loading) rather than moving it to `artifacts/` or leaving a stale duplicate.
- **Validation:** `node --test viewer/test/protocol-rules.test.js`

### R1-2 (GAP 3 — `viewer/test/app-spot-comment.spec.js`, provider: `claude`, tier: `standard`)
- **Ownership boundary:** `viewer/test/app-spot-comment.spec.js`, `docs/plans/graphs-to-artifacts/reports/R1-2.md`
- **Objective:** Add an end-to-end Playwright test in `viewer/test/app-spot-comment.spec.js` covering the rolling-upgrade hub canonicalization path for BOTH legacy `kind: 'diagram'` (`format: 'mockup'`, `graph: 'mockup-...'`) and legacy `kind: 'image'` (`mockup: { graph: 'mockup-...', width, height }`) when the mockup file exists only under `docs/plans/<slug>/artifacts/`: verify that after hub acceptance, the live iframe URL, the spot-comment message path, and the archived view (`&dir=artifacts`) all use `artifacts/`. Use `makeTemp` from `../../test-support/run-dir` if creating any temp git repo (never `os.tmpdir()`).
- **Validation:** `npm --prefix viewer run test:browser -- app-spot-comment.spec.js`

### R1-3 (GAP 4 — `viewer/test/firefox-specs.js`, provider: `claude`, tier: `light`)
- **Ownership boundary:** `viewer/test/firefox-specs.js`, `docs/plans/graphs-to-artifacts/reports/R1-3.md`
- **Objective:** Add `'app-pictures.spec.js', // Artifact graph drawing.` to `viewer/test/firefox-specs.js` so `app-pictures.spec.js` runs in both Chromium and Firefox per `CONTRIBUTING.md:93`.
- **Validation:** `node --test viewer/test/playwright-projects.test.js` and `npm --prefix viewer run test:browser -- app-pictures.spec.js`
