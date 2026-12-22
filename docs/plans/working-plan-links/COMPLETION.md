---
slug: working-plan-links
date: 2026-12-22
implemented-by: "Heavy GPT (gpt-6.2-sol)"
verified-by:
  - round: 3
    lane: "independent GPT (gpt-6.2-sol)"
    checks: "Heavy GPT (gpt-6.2-sol)"
---

# Completion Report — Open plan links from chat

## Spec coverage

| Spec item | Origin | Implemented at | Validated by |
|-----------|--------|----------------|--------------|
| Stable chat links and reader guidance | this run | `protocol/app/lead.md:38`, `protocol/app/assistant.md:24`, `protocol/app/project-lead.md:66`, `docs/guide/threads.md:200`, `docs/guide/README.md:29` | `viewer/test/protocol-rules.test.js:33` |
| Recognize legacy links in main chat and both popup conversations while preserving ordinary links | this run | `viewer/pages/md.js:31`, `viewer/pages/thread.js:3120`, `viewer/pages/assistant-popup.js:809` | `viewer/test/markdown.test.js`, `viewer/test/app-threads.spec.js:1903`, `viewer/test/app-assistant-popup.spec.js:45` |
| Bind only from authenticated conversation or trusted primary checkout identity, then use canonical document reads | this run | `viewer/app/documents.js:41`, `viewer/app/documents.js:50`, `viewer/app/routes.js:1458`, `viewer/app/routes.js:1490` | `viewer/test/app-documents.test.js:67`, `viewer/test/app-remote-plan.test.js:41` |
| Retry on the standalone document page with fresh discovery metadata | this run | `viewer/pages/doc.js:60`, `viewer/pages/doc.js:87`, `viewer/pages/doc.js:101`, `viewer/app/chat-cache.js:513` | `viewer/test/app-doc.spec.js:141`, `viewer/test/app-remote-plan.test.js:91`, `viewer/test/app-chat.test.js:2075` |

## Deviations from plan

The document-route integration cases use `test/app-documents.test.js`, which now owns the relevant fixtures from the split hub suite. Popup interactions use the existing `app-assistant-popup.spec.js`. Verification still includes the Spec's original commands.

## Routers

Ownership stays with the existing viewer and protocol modules.

## Validation evidence

The integrated implementation was tested at `fd3f6e60cb25b97305fd6ff2dca63b80eb29e653`. Later guide changes precede the independent verification pin. A line map from the T3 revision verified unchanged source text and updated 12 shifted viewer references in six guide pages. The five requested Threads guide references into `viewer/pages/thread.js` still identify the same code at 1127, 1774–1775, 2196, 2231–2242, and 2309. The guide now cites the implemented document page and explains Retry.

`npm --prefix viewer test -- test/markdown.test.js test/protocol-rules.test.js test/app-documents.test.js test/app-remote-plan.test.js test/app-hub.test.js test/app-chat.test.js test/app-hub-runtime.test.js`

```text
1..297
# tests 297
# pass 297
# fail 0
```

`npm --prefix viewer run test:browser -- app-doc.spec.js app-threads.spec.js app-assistant-popup.spec.js`

```text
Chromium: popup links keep their conversation IDs across the Assistant and Project lead switch (1.4s)
Chromium: standalone Retry opens the remote plan after discovery without reopening chat (546ms)
Chromium: chat opens the reported draft, relative, canonical, and Codex links (1.4s)
238 passed (2.9m)
```

### Check Once Built #1

PASS. The Chromium test `standalone Retry opens the remote plan after discovery without reopening chat` held the remote machine's discovery response with the slug still absent. A modifier click opened the repository-relative link in a new tab, which received `{pending:true}` and displayed Retry. The test closed the chat tab, released discovery, observed the saved slug and clicked Retry in the open document tab. The same owner and original href were sent to the resolver. It reached the canonical PLAN.md page and rendered “Remote draft from the machine” through the machine read for the intended thread and slug. A second tab opened from the canonical URL also displayed Retry and loaded the plan. No browser route intercepted these responses.

### Full run and later checks

The cache-enabled full run passed on the independently verified commit. Runner summary:

```text
commit 84f1f064eca9eb3670fe1db4f24d8e65e3818667
suite viewer-browser exit 0 seconds 3
suite viewer-node exit 0 seconds 12
suite machine exit 0 seconds 6
suite test-support exit 0 seconds 45
suite sensitivity exit 0 seconds 1
suite codex exit 0 seconds 0
suite install exit 0 seconds 0
suite sudo-helper exit 0 seconds 0
suite secret-helper exit 0 seconds 0
```

The first run on the same commit passed seven suites. A browser spec passed its assertions and then failed writing Playwright's shared `.last-run.json`. The machine suite reported one failed file, `machine/test/switch-http.test.js`. The retry kept the cache enabled and set `PLAYWRIGHT_LAST_RUN_OUTPUT_FILE` to a scratch log path. Both failed files were actually rerun and passed. The browser suite reused 80 other passing spec results, and the machine suite reused 133 other passing file results. No source changed between the runs. The cause of the first machine failure was unconfirmed.

Focused checks on later commits: none. The independent verifier and full suite tested the same candidate.

## Known gaps / residual risks

Absolute links can bind only when existing thread metadata records a verifiable primary checkout identity. An older move without that identity displays the unavailable state.

## Remediation rounds

### Attempt 1 — verifier setup

The first verifier returned no usable report. Wheelchair preserved the available evidence and confirmed its stop before a replacement took its slot. The replacement ran all 297 Node tests, but its isolated setup could access neither Playwright nor the comparison commit. A new independent verifier used the managed Codex checkout, which supports both requirements.

### Attempt 2 — resettable Node fixtures

Candidate `f3efb7f1de2fe017eefc6fe66136a8ea72b2e487`.

> GAP: repo law CONTRIBUTING.md:111 — The new document-link and remote-discovery integration tests each start and stop a fresh hub. The repo requires reuse of the resettable harness for these cases — `viewer/test/app-documents.test.js:68`, `viewer/test/app-remote-plan.test.js:9`, `viewer/test/app-remote-plan.test.js:43`, `viewer/test/app-remote-plan.test.js:92`, and `viewer/test/helpers/app.js:63`.

The verifier passed 297 Node tests and 238 browser tests including both Retry entry points, checked the guide remap, and ran the picker from `83b0aee826bc7c1d4bea2f7b8399d81e19cb4b14`. T5 will reuse one resettable hub per suitable fixture group and retain the real HTTP assertions. The verifier also observed six blank lines with trailing whitespace in the T1 report.

### Fixture correction

T5 commit `93d36b44cd4a9f243ae909c5539da08e6aabf66b` reuses a resettable hub in each suite. The archived Git-shim and lock-probe tests retain dedicated configurations. No application source changed. The six blank lines in the T1 report were cleaned up without changing its text.

`npm --prefix viewer test -- test/app-hub.test.js test/app-documents.test.js test/app-remote-plan.test.js`

```text
1..87
# tests 87
# pass 87
# fail 0
```

`git diff --check fd96b8c54...93d36b44` reported no issues.

### Attempt 3 — independent pass

The independent verifier reported `PASS` at `84f1f064eca9eb3670fe1db4f24d8e65e3818667`. All 297 distinct targeted Node tests and 238 browser tests passed. The verifier re-exercised Check Once Built #1 and canonical Retry through the real hub, confirmed the resettable fixture correction, and ran the picker from the previous candidate. The comparison origin was `83b0aee826bc7c1d4bea2f7b8399d81e19cb4b14`. The branch-wide whitespace check passed. No rare paths were accepted.
