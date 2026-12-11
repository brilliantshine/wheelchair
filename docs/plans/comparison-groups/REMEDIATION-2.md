# Comparison groups remediation 2

Both independent verifiers failed `7ea979d810dcf4dbe17c19243eaabe8fa16552cf`. Five distinct findings require remediation. No rare paths were accepted.

## Verifier gaps

GAP: Preserve mounted media through polling — Open an off-page comparison with a retryable Mockup, restore the source, click Retry, then let the next report revision arrive. Chromium and Firefox replace the recovered iframe even though the selected entry and exact file are unchanged. Retry mounts the iframe without updating its stored signature, so the next projection remounts it. `viewer/pages/thread.js:3448`, `viewer/pages/thread.js:3519`, `viewer/test/app-chat-stability.spec.js:1276`

GAP: Retryable Mockup failure in chat — Return HTTP 200 to the availability probe and HTTP 503 to the iframe’s subsequent request for the same Mockup. The failed iframe remains mounted and chat offers no Retry. The probe and the iframe load issue separate requests, and only the probe’s status is checked. `viewer/pages/thread.js:3467`, `viewer/pages/thread.js:3496`

GAP: Full-size Mockup retry — Open an exact picture link while its saved Mockup state is retryable. Once the source is readable, click Retry. The page refreshes chat metadata and makes zero requests for the Mockup. An authenticated GET to the exact media route returned 200, after which reloading displayed the Mockup. An HTTP 503 on a previously available full-size Mockup also showed no Retry. `viewer/pages/picture.js:135`, `viewer/pages/picture.js:154`, `viewer/app/comparison-media.js:151`

GAP: Valid screenshot delivery — Checkpoint a report with two valid captures and `summary: "Built the overview. "`. The machine acknowledges the checkpoint and finalizes both captures. The hub rejects the sealed report with `400 invalid comparison payload`. Trimming the trailing space in the fixture admits both captures. The machine preserves the whitespace and treats the hub’s 400 as permanent. `machine/lib/comparison-custody.js:183`, `machine/lib/comparison-custody.js:450`, `viewer/app/comparison-delivery.js:15`, `viewer/app/comparison-delivery.js:27`, `machine/lib/comparison-runtime.js:66`

GAP: repo law CONTRIBUTING.md:43 — Displaced guide anchors remain after the remediation. The three repaired citations in `docs/guide/threads.md:150` reach the current instructions. The sidebar resize citation at `docs/guide/threads.md:134` points into decision-jump code at `viewer/pages/thread.js:5287`; resizing starts at `viewer/pages/thread.js:5299`. The full-size picture citation at `docs/guide/asides-diagrams-mockups.md:29` points into Done-card logic at `viewer/pages/thread.js:4261`; the link is at `viewer/pages/thread.js:4277`.

### Corroborating findings

GAP: Upkeep and focused validation item 5 (Browser) / Comparison in chat, "Preserve … unchanged mounted media … through polling, paging, media loads and retry" — The remediation renderer remounts a Mockup iframe on the next poll after a successful Mockup retry. This breaks the approved browser command. — `npm --prefix viewer run test:browser -- test/app-mockups.spec.js test/app-screenshot-view.spec.js test/app-chat-stability.spec.js test/app-spot-comment.spec.js` → `exit 1`, `2 failed … 1 skipped … 303 passed (4.7m)`. The failing test is `[chromium]` and `[firefox] test/app-chat-stability.spec.js:1206 › an off-page comparison keeps its selected media and focus across a report revision`, at `app-chat-stability.spec.js:1276` (`iframe === initialFrame`: expected true, received false). Running it alone with `--repeat-each 3` failed 6/6. Comparison: the test does not exist at `be105cff3`, so it counts as this branch's failure. At the pre-remediation commit `36e5c14e7` the same test passes in both browsers (scratch clone, `2 passed`). Cause: the new Mockup retry path, `viewer/pages/thread.js:3447`, calls `showMedia()` directly. It no longer resets `mounted[side].sig` and calls `mount()`, which the old code did and the Built path still does (`thread.js:3449-3451`). The mounted Mockup therefore keeps its unavailable-form signature. When the next poll projects `availability: 'available'`, the signature built at `thread.js:3520-3524` differs, so `mount()` replaces the pane and its iframe. To reproduce: run the spec above, or open a retryable Mockup, press Retry until it loads, then let any poll that reports the Mockup as available arrive. COMPLETION.md says the integrated browser rerun is still "pending".

GAP: repo law CONTRIBUTING.md:43 — The change makes guide `Source:` references point at the wrong lines without updating them. Remediation commits `fad573b3a` and `a7f5d5ada` added 16 lines to `viewer/pages/thread.js` around line 3442. Every guide citation into thread.js below that point was mapped at `340304d00` and now lands 16 lines off: 84 citation endpoints across 10 guide files. — For example:
- `docs/guide/agents-and-models.md:65` cites `viewer/pages/thread.js:4102` for "Open terminal", which is now at `thread.js:4118`. Line 4102 is `const body = el('div', 'md');`.
- `docs/guide/sudo.md:9` cites `thread.js:4377` for `sudo-command`, which is now at 4393.
- `docs/guide/asides-diagrams-mockups.md:55` cites `thread.js:3489` for `function mount()`, which is now at 3505.
- `docs/guide/cards.md:21` cites `thread.js:5264` for `syncJump`.
- `docs/guide/threads.md:32,70,134,198` are also affected.

To reproduce: for each `docs/guide/*.md` `Source:` citation into a file changed since `340304d00`, compare `git show 340304d00:<file>` line N with HEAD line N. Only the thread.js citations differ; the R1-6 lines `sub-lead.md:326/332/450` are correct.

## Remediation tasks

Use the provider that built the original area. Lead session `wc-d1ba1ff177aa-lead`. Include test output and each unbriefed choice. Stop and report after two failures of the same gate.

### R2-1 · Preserve exact mounted media after Retry

Use the available media fingerprint for the recovered mounted half, keeping the original iframe on the next matching report projection.

Ownership. Thread renderer and existing off-page browser fixture.

Validation. `npm --prefix viewer run test:browser -- test/app-chat-stability.spec.js --grep comparison`

### R2-2 · Retry the exact chat Mockup read

The response checked for success must be the content mounted in the sandbox. Preserve exact route authorization and avoid the second navigation request.

Ownership. Comparison renderer, shared mockup helper, scoped media representation and browser fixtures.

Validation. `npm --prefix viewer run test:browser -- test/app-mockups.spec.js --grep comparison`

### R2-3 · Recover the exact full-size Mockup

A retryable saved state still permits the exact authorized recovery read on Retry. Handle the actual response status and retain original links, downloads and spot comments.

Ownership. Picture renderer and exact comparison browser fixtures.

Validation. `npm --prefix viewer run test:browser -- test/app-screenshot-view.spec.js test/app-spot-comment.spec.js --grep comparison`

### R2-4 · Deliver padded public text with both screenshots

Canonicalize optional summary and note text before sealing. Preserve the original checkpoint identity, credential guard, and exact replay.

Ownership. Machine custody and focused authenticated publication fixtures.

Validation. `node --test machine/test/comparison-custody.test.js machine/test/comparison-worker-results.test.js; npm --prefix viewer test -- test/app-comparison-publication-integration.test.js test/app-comparison-delivery.test.js`

### R2-5 · Refresh displaced guide citations

Map citations to the merged renderer, manually inspect ambiguous anchors and keep the repaired canonical sub-lead references. This runs after renderer integration.

Ownership. Affected guide Source lines and the guide remediation report.

Validation. `npm --prefix viewer test -- test/protocol-rules.test.js; git diff --check`
