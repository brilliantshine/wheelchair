# Comparison groups remediation 3

Both independent verifiers failed `6da52d227ac30bf0c818637c3222f82d4a69833f`. Two distinct gaps require remediation. No rare paths were accepted. The prior exact pane/request and named guide reproduction cases passed. This pass found different source-reader classifications and additional specific citations.

## Verifier gaps

GAP: Exact Mockup retry — The authenticated route misclassifies temporary unreadability and confirmed deletion. In Chromium and Firefox, open a pinned Mockup, temporarily remove read permission from its source, and reload. The route returns terminal 404. Then publish the same source while unreadable so its saved state is retryable, delete the file, and click Retry. Chat and full-size both return 503 and keep offering Retry. The lower-level reader distinguishes confirmed absence, but the route converts it to 503 for a pending binding. `viewer/app/mockup-files.js:76–80,108`, `viewer/app/comparison-media.js:151–159`. [Reproduction script](/tmp/wc-1000/68bac3672184/wc-scratch-Dhn1F5/exact-browser.cjs) · [Exit 1 log](/tmp/wc-1000/68bac3672184/wc-scratch-Dhn1F5/exact-browser-assert.log)

GAP: repo law CONTRIBUTING.md:43 — The guide remap still points to unrelated code. Follow `docs/guide/asides-diagrams-mockups.md:35` to `viewer/pages/thread.js:4275–4277` and it opens Done-card actions. The mockup controls are at `viewer/pages/thread.js:4285–4296`. Follow `docs/guide/plan-modes.md:15` to `viewer/pages/thread.js:3878,3880` and it opens the end of the feature-offer handler. The Deferred labels and hint are at `viewer/pages/thread.js:3883–3888`.

### Additional anchors for the same guide finding

GAP: repo law CONTRIBUTING.md:43 — Four guide `Source:` citations into `protocol/app/sub-lead.md` still point 3 lines too early. This branch added lines to `sub-lead.md`, and the citations were never moved to match. This rule says a change that makes `Source:` references point at the wrong lines must update them. The Spec's Upkeep item also says to remap from the merge-base. The R2-5 remap fixed the `thread.js` citations but left these four. They were already wrong at `340304d00` and `7ea979d81`, and earlier rounds compared against `340304d00` rather than the merge-base, so they were missed. Evidence, mapping each merge-base citation to its current line:
- `docs/guide/threads.md:150` cites `sub-lead.md:304`. At the merge-base it was `:296`, the line "`` `implementing` -> `done` directly. ``", which is now `sub-lead.md:307`. Line 304 is "commit `COMPLETION.md`; leave PLAN.md at `status: implementing`…".
- `docs/guide/threads.md:150` cites `sub-lead.md:300-304`. At the merge-base it was `:292-296`, the "For `skip`, once tasks finish…" paragraph, which is now `:303-307`. Line 300 is the end of the Check Once Built paragraph ("required check through a task or follow the existing remediation…").
- `docs/guide/review-and-verification.md:35` cites `sub-lead.md:410-418`. At the merge-base it was `:386-394`, step "4a. In a lighter mode…", which now starts at `sub-lead.md:413`, so the range should be `413-421`.
- `docs/guide/review-and-verification.md:35` cites `sub-lead.md:437-452`. At the merge-base it was `:413-428`, step "5. **FAIL**…", which is now at `sub-lead.md:440`, so the range should be `440-455`. Line 437 is "A surviving gap takes precedence…".
- To reproduce: compare `git show be105cff3:protocol/app/sub-lead.md | sed -n '296p;386p;413p'` with `sed -n '304p;307p;410p;413p;437p;440p' protocol/app/sub-lead.md`. A difflib line map from the merge-base, run over every guide citation into a changed file, flagged only these four, plus deliberate re-anchors to new or changed code (gallery and `cards.js`).

## Remediation tasks

Use the original GPT implementation provider. Lead session `wc-d1ba1ff177aa-lead`. Include check output and one line per unbriefed choice. Stop and report after two failures of the same gate.

### R3-1 · Exact Mockup media classification

Preserve authenticated exact source identity. Treat temporary unreadability as retryable for both pending and pinned entries. Treat confirmed absence and unsafe paths as terminal in both states.

Ownership. Exact viewer Mockup reader, comparison media route helper and focused fixture.

Validation. `npm --prefix viewer test -- test/app-comparisons.test.js test/app-mockup-access.test.js test/app-comparison-publication-integration.test.js` and comparison browser coverage.

### R3-2 · Remaining guide source citations

Fix the specified six endpoints and check all guide source citations into changed files against their original merge-base anchors and their cited prose.

Ownership. Affected guide Source lines and remediation report.

Validation. `npm --prefix viewer test -- test/protocol-rules.test.js` and `git diff --check`.
