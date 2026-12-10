# Comparison groups remediation 1

Verified commit `36e5c14e725b882a49330bbcadf76c8fb850c69a`. Both independent verifiers returned FAIL. Seven distinct gaps require remediation. No rare paths were accepted.

## Verifier gaps

GAP: Report bylines — Publish a worker report and a planned-verifier report. The hub stores `Worker · T1` and `Verifier · build check`. The approved labels use `Build · T1` and include the verifier’s attempt and slot so separate reports can be distinguished. [Publication code](viewer/app/comparison-publication.js:72) · [Reproduction log](/tmp/wc-1000/529a27d5d9cd/wc-scratch-0MLQK8/trace-publication.log)

GAP: Mockup retry — Open a published pair whose Mockup was available at publication, then have its media route return 503. The iframe stays mounted with no availability message or Retry control. Built and the screen list remain usable. [Renderer](viewer/pages/thread.js:3436) · [Reproduction log](/tmp/wc-1000/529a27d5d9cd/wc-scratch-0MLQK8/recheck-renderer.log)

GAP: Exact mockup references — Submit `{"artifact":"artifacts/mockup-compare-phone-v3.html","width":390,"height":844}` in a report. The machine silently drops the pairing. The documented `artifact:"header.html"` form also fails because the hub appends another `.html`. A malformed traversal reference is silently dropped as well, so the entry never gets the required pair refusal. [Machine parser](machine/lib/comparison-report.js:15) · [Hub resolver](viewer/app/comparison-media.js:21) · [Card contract](protocol/app/cards.md:227) · [Reproduction log](/tmp/wc-1000/529a27d5d9cd/wc-scratch-0MLQK8/pair-parser.log)

GAP: Valid screenshot delivery — Checkpoint a report with two valid captures and a 201-character screen name on one entry. Intake accepts the name and both captures finalize. The hub then returns `400 invalid comparison payload` for the entire report, dropping the short-named entry too. The machine accepts up to 256 characters and the hub accepts 200. [Intake](machine/lib/comparison-report.js:38) · [Relay validation](viewer/app/comparison-delivery.js:30) · [Reproduction log](/tmp/wc-1000/529a27d5d9cd/wc-scratch-0MLQK8/label-envelope.log)

GAP: Desktop v3 mockup — At 1440 × 900, select Thread in the three-screen comparison. The built group is about 762 px wide versus 812 px in the reference, leaving each preview pane about 26 px narrower. Both panes still appear above the screen list. [Built desktop](/tmp/wc-1000/529a27d5d9cd/wc-scratch-0MLQK8/comparison-1440.png) · [Approved desktop v3](/tmp/wc-1000/529a27d5d9cd/wc-scratch-0MLQK8/reference-1440.png) · [Comparison CSS](viewer/pages/thread.css:1143)

GAP: repo law CONTRIBUTING.md:43 — The guide’s remapped citations for writing `COMPLETION.md`, entering `verifying`, and recording remediation point at unrelated lines. Compare the citations in the guide with the canonical instructions at lines 326, 332, and 450. [Guide citations](docs/guide/threads.md:150) · [Canonical instructions](protocol/app/sub-lead.md:326)

GAP: Upkeep and focused validation, item 1 (Custody Spec command) — `bash machine/test/run.sh machine/test/service.test.js machine/test/multi-repo-workspace.test.js machine/test/plan-files.test.js machine/test/hook-timing-lookup.test.js machine/test/package.test.js machine/test/assistant.test.js` fails on this branch whenever `CODEX_HOME` is unset in the shell that runs it. `COMPLETION.md` reports 218/218, which held only because the builder's shell had `CODEX_HOME` set. — Evidence:
  - **Result here:** `exit 1`, `# pass 216`, `# fail 2`. The failures are `not ok 140 - image cards are validated and copied before spooling, including archive ordering` (`machine/test/service.test.js:1549`, `422 !== 202`) and `not ok 141 - file cards validate before copying and forward sanitized names and sizes` (`machine/test/service.test.js:1590`, `422 !== 202`).
  - **Cause:** a test that predates this branch restores the variable with `process.env.CODEX_HOME = prior` (`machine/test/service.test.js:346`). When `prior` was undefined, Node stores the literal string `"undefined"`. The branch's new guard adds that variable to its credential roots (`machine/lib/upload-source.js:38`). It then rejects any root that is not an absolute path, which refuses every image and file copy with `source refused` (`machine/lib/upload-source.js:42`). Instrumenting the guard showed the root list contained `"undefined"`.
  - **Reproduce:** with `CODEX_HOME` unset, run `bash machine/test/run.sh machine/test/service.test.js`. It fails the same 2 tests (187 tests: 185 pass, 2 fail). The same command with `CODEX_HOME=/nonexistent-codex-home` exits 0, 187/187.
  - **On main:** at comparison commit `be105cff311f4e3129934264e79c6c69a27b378f` (scratch clone), `service.test.js` exits 0 with 187/187, and both tests print `ok`. The failure therefore comes from this branch.
  - **Suggested fix:** either restore the variable with `delete` when `prior` is undefined, or have the guard skip non-absolute environment values instead of refusing everything. A real `CODEX_HOME` or `CLAUDE_CONFIG_DIR` set to a relative path would also block every upload, but that is a rare case. The required check failing is the gap.

## Remediation tasks

Each task runs on the same provider as the original implementation. Lead session `wc-d1ba1ff177aa-lead`. Each worker supplies check output and one line per unresolved brief decision, or “none”. For a repeated gate failure, stop after the second failure and report it.

### R1-1 · Report bylines

Derive Build task and Verifier attempt/slot labels from the authenticated, saved identities.

Ownership. Publication and related focused fixtures.

Validation. `npm --prefix viewer test -- test/app-comparison-results.test.js test/app-comparison-publication-integration.test.js`

### R1-2 · Mockup retry

Treat a real 503 on an initially available Mockup as retryable, keep Built mounted and retry the exact half.

Ownership. Thread renderer and comparison browser fixture.

Validation. `npm --prefix viewer run test:browser -- test/app-mockups.spec.js test/app-screenshot-view.spec.js test/app-chat-stability.spec.js test/app-spot-comment.spec.js`

### R1-3 · Exact mockup references

Honor the bare and explicit exact inputs, preserve rejected halves with a safe refusal, and retain Built for each valid capture.

Ownership. Machine report, custody, hub media binding and comparison fixtures.

Validation. `node --test machine/test/comparison-custody.test.js machine/test/comparison-worker-results.test.js; npm --prefix viewer test -- test/app-comparisons.test.js test/app-comparison-publication-integration.test.js`

### R1-4 · Valid screenshot delivery

Align the label boundary so the long valid label and the sibling screenshot are delivered.

Ownership. Machine intake and hub delivery validation fixtures.

Validation. `node --test machine/test/comparison-custody.test.js; npm --prefix viewer test -- test/app-comparison-delivery.test.js`

### R1-5 · Desktop v3 size

Match the approved 812 px group width at 1440 × 900 and preserve the approved 390 × 844 arrangement and narrower stack.

Ownership. Comparison-only Thread styles and the visual fixture.

Validation. `npm --prefix viewer run test:browser -- test/app-mockups.spec.js test/app-screenshot-view.spec.js test/app-chat-stability.spec.js test/app-spot-comment.spec.js`

### R1-6 · Guide citations

Fix the three displaced guide references and check adjacent source anchors against the canonical file.

Ownership. docs/guide/threads.md only.

Validation. `npm --prefix viewer test -- test/protocol-rules.test.js; git diff --check`

### R1-7 · Unset provider configuration custody check

Restore the fixture variable exactly when the incoming environment has no CODEX_HOME and keep the production source guard intact.

Ownership. machine/test/service.test.js and custody check report.

Validation. `env -u CODEX_HOME -u CLAUDE_CONFIG_DIR -u KIMI_CODE_HOME -u PI_CODING_AGENT_DIR bash machine/test/run.sh machine/test/service.test.js machine/test/multi-repo-workspace.test.js machine/test/plan-files.test.js machine/test/hook-timing-lookup.test.js machine/test/package.test.js machine/test/assistant.test.js`
