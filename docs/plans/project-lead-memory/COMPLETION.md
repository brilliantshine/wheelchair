---
slug: project-lead-memory
date: 2026-12-13
implemented-by: "GPT workers T1–T5 and R1–R8, with GPT sub-lead integration"
verified-by:
  - round: 1
    lane: Gemini (gemini-4-neon)
    checks: GPT implementation and integration
  - round: 2
    lane: Gemini (gemini-4-neon)
    checks: GPT remediation and integration
  - round: 3
    lane: Gemini (gemini-4-neon)
    checks: GPT implementation and final guide audit
  - round: 4
    lane: Gemini (gemini-4-neon)
    checks: GPT Firefox fixture repairs
  - round: 5
    lane: Gemini (gemini-4-neon)
    checks: GPT final test fixture repair and integrated build
---

# Completion Report — Give the project lead a lasting memory

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| 1. Canonical project scope, generation, removal and reconnect, and preservation within a generation | this run | `viewer/app/project-lead.js:52`, `:119`, `:437`, `viewer/app/routes.js:353`, `:421`, `viewer/app/project-lead-fence.js:9` | Project lead, removal, and multi-repo Node suites. C4 and C5. |
| 1. Generation-bounded evidence, retired history, proven-unsent cancellation, unknown-delivery receipt reconciliation, and refusal of old mutations | this run | `viewer/app/project-lead-memory.js:41`, `viewer/app/routes.js:353`, `viewer/app/sessions.js:4620`, `:4700`, `viewer/pages/thread.js:1182`, `:2574`, `:2613` | Project lead and removal Node suites, message-start and Send now suites. C4 and C5. |
| 1. Fresh read-only copy, live copy admission, and current conversation queue | this run | `machine/service.js:461`, `:1997`, `viewer/app/project-lead.js:183`, `viewer/app/project-lead-memory.js:243`, `:255` | Machine project lead and message-start suites, viewer project lead and removal suites. |
| 1. Bounded entries, revisions, attribution, paging, search, and dedicated projections with private browser tool details | this run | `viewer/app/project-lead-memory.js:123`, `:144`, `:170`, `:232`, `:268`, `connectors/hub-common.js:165` | Memory, chat, assistant-render, and provider tests. C1, C2. |
| 2. Authenticated browser and live project-lead actions, shared mutations and stopped review | this run | `viewer/app/project-lead-actions.js`, `viewer/app/project-lead-memory.js:232`, `:255`, `:268` | Memory tests for stopped, superseded, disabled, other roles, agents, machines and projects. C2. |
| 2. Lookup in the same substantive turn, including both replacement paths and consultation, and role rules for learning and conflicts | this run | `protocol/app/project-lead.md:23`, `viewer/app/project-lead.js:279`, `:326`, `viewer/app/sessions.js:4464` | Protocol and isolated lifecycle fixtures. Separate live model evidence in C3. |
| 2. Bounded evidence, stable excerpts, and atomic, fingerprinted agent request replay and duplicate detection | this run | `viewer/app/project-lead-memory.js:57`, `:72`, `:106`, `:123`, `:170`, `:228` | Memory tests for source scope, hidden or absent evidence, path validation, retries, conflicts and duplicates. |
| 3. Revision-checked correction in browser and chat, trusted same-turn human proof, and preservation of original attribution | this run | `viewer/pages/project-lead-memory.js:59`, `viewer/app/project-lead-memory.js:170`, `:232`, `viewer/app/project-memory-proof.js:6`, `machine/service.js:7366` | Memory and proof suites, machine correction proof fixtures, and C2. |
| 4. Review and edit on the full project-lead thread, approved responsive states, keyboard and focus, refresh and error handling | this run | `viewer/pages/thread.js:1182`, `viewer/pages/project-lead-memory.js:14`, `:32`, `:59`, `:79`, `:90`, `:112`, `viewer/pages/project-lead-memory.css` | Project lead browser suite in Chromium and Firefox, approved mockup comparison, C2. |
| 4. Role and guide coverage for eligible learning, restart and checking or correcting memory | this run | `protocol/app/project-lead.md:23`, `docs/guide/assistant-and-project-lead.md:81`, `docs/guide/README.md` | Protocol and machine role tests, C3. |

## Deviations from plan

None.

## Routers

- `viewer/AGENTS.md` maps the memory store, project action fence, chat proof, and review panel to their owners.
- `protocol/app/AGENTS.md` describes the memory responsibilities of the project-lead role.
- `viewer/app/API.md` documents the browser and agent actions. Guide source references were updated where the modified source moved.

## Validation evidence

The first implementation checkpoint was `4f0f750248b482217a943f1edd2adc419ffd0eb6`. The final tested commit is `ef539635b62c3a8765d0dd070194a150a08c9e3b`. The [task reports](reports/) retain focused worker commands, provenance and evidence. Integrated check logs and isolated probe scripts are under `/tmp/wc-e3ed47db7e64-memory` on hearth.

### Check Once Built

| Row | Integrated evidence |
|-----|---------------------|
| C1 | PASS. `node /tmp/wc-e3ed47db7e64-memory/memory-tool-browser.js` drove a real hub and Chromium using a synthetic read/save transcript. Output: “both memory tool details expanded without args, source or results; ordinary tool detail and normal reply remained visible.” The separate live Pi run also expanded the actual read/save details and retained the lead’s normal reply. |
| C2 | PASS. `node /tmp/wc-e3ed47db7e64-memory/memory-browser.js` used an isolated hub and Chromium with a machine double. After a competing correction, the repoll retained the draft and original base revision. The stale save was rejected, an explicit resave used the current revision, visible saved feedback survived a later repoll, and attribution and earlier evidence survived reload. Review while stopped did not wake a lead. Repeated after adopting the shared page poller. |
| C3 | PASS. The viewer and machine lifecycle tests exercise normal and silent replacement with doubles. Separately, `node /tmp/wc-e3ed47db7e64-memory/live-recall.js --tools` ran actual Pi/OpenRouter `deepseek/deepseek-v4.1-flash-1017` against an isolated hub, machine, repo, tmux, and account directory. After normal replacement, the first substantive question had a matching CLI/tool result and replied “Orchid Beacon.” After silent replacement, the same first substantive question had a matching CLI/tool result and replied “Juniper Lantern,” the newer correction. The question in both cases was “What is the internal codename of the weekly release rehearsal? Answer in one sentence.” The transcript placed the matching tool result before each reply in the same question turn. Both live paths were staged in isolation. Cleanup reported no leftover processes. |
| C4 | PASS. The browser regression in `test/app-project-lead.spec.js` and the isolated hub/browser probe below opened Project Lead from Threads first following re-addition, opened or created the current conversation, and kept the direct retired conversation link readable after a late stop update. |
| C5 | PASS. `node /tmp/wc-e3ed47db7e64-memory/retired-delivery-browser.js` held a legacy machine submission in flight over removal, then reconnected the folder. The retired conversation retained cancelled and unknown rows across reload. A late receipt settled the original delivery, the current conversation remained empty, and the machine received one submit in total. The deterministic project-lead lifecycle fixture covers receipt settlement after reconnect. |

C1, C3, C4 and C5 ran on `a2b3e6d259d7cd589774113a24ef0a28cad19e54`. The subsequent implementation commit changed only the Memory panel's poll scheduling. C2 was repeated on that commit, and the browser suite includes the current-conversation and retired-history paths.

### Focused suites

- Viewer Node suites on `a2b3e6d25` reported `tests 459 / pass 459 / fail 0`. The run included project lead, removal, multi-repo, assistant-render, app chat, protocol rules, message-start core, message start, idle backstop, durable delivery, project memory, chat proof and succession checks. Full output is in `landed-viewer-node.log`.
- Machine `node --test machine/test/project-lead.test.js machine/test/name-guard.test.js machine/test/message-start-core.test.js machine/test/message-start-evidence.test.js machine/test/message-start.test.js machine/test/connectors-contract.test.js` reported `tests 58 / pass 57 / fail 1`. The only failure, `tool names do not dispatch outside connectors`, flagged `viewer/pages/settings.js:2801` and `:2803`, each comparing to `'gemini'`. The exact test and output reproduced on comparison commit `16bca475165285b189c210b9c828c1637c15b5fe` (`T4-name-guard-baseline.log`).
- `npm --prefix viewer run test:browser -- test/app-project-lead.spec.js` on `4f0f75024` passed in Chromium and Firefox. See `poller-browser.log`.
- `npm --prefix viewer run test:browser -- test/app-message-start.spec.js test/app-send-now.spec.js` on `4f0f75024` passed all 13 tests on rerun (`queue-browser-retry.log`). An earlier concurrent run timed out in the regular composer poll fixture, followed by a socket hang up during teardown.

### Approved mockups

All five exact approval artifacts in PLAN.md were compared against implementation captures of the review and edit states at 1280 × 800 and 390 × 844, and the saved state at 390 × 844. The layouts, entry cards, source boxes, and save feedback follow the agreed states. Captures use the application's existing shared navigation. The T3 worker report records the original capture paths. The browser suite can regenerate each capture inside its running worktree with `WHEELCHAIR_PROJECT_MEMORY_CAPTURES`.

### Full run and later checks

Independent verification of `cb7718cf4de9a111a1ab8f93cc0258fa14d682d1` returned PASS. It independently checked all five approved captures, re-ran C1–C5, and repeated the isolated Pi/OpenRouter live test. Both first substantive answers followed actual lookup results for the saved correction. All five comparison images published.

The first repository full run required remediation. Its unedited summary and failure disposition are in [REMEDIATION-1.md](REMEDIATION-1.md).

Third repository full run. The viewer Node suite passed 3,091 tests. Browser tests reported 3,417 passed, 57 skipped, and one matching baseline failure. The machine suite reported 1,713 passed and one matching baseline failure. The runner summary is reproduced below.

```text
commit ef539635b62c3a8765d0dd070194a150a08c9e3b
suite viewer-browser exit 1 seconds 1990
suite viewer-node exit 0 seconds 685
suite machine exit 1 seconds 1043
suite test-support exit 0 seconds 119
suite sensitivity exit 0 seconds 5
suite codex exit 0 seconds 25
suite install exit 0 seconds 92
suite sudo-helper exit 0 seconds 10
suite secret-helper exit 0 seconds 33
```

Both failing cases reproduced at comparison commit `16bca475165285b189c210b9c828c1637c15b5fe`.

- Firefox, `viewer/test/app-mockups.spec.js:1276`, “the stored reply renders and, from an older row, Mockups, history and new messages keep the row and focus.” Both runs failed the same scroll-offset assertion with `40.4000244140625` px against a 1 px maximum. The exact test failed with that offset in the repeated comparison run. Its log is `baseline-mockup-anchor-final.log`.
- `machine/test/name-guard.test.js`, “tool names do not dispatch outside connectors.” Both runs raised `AssertionError` for the `'gemini'` comparisons at `viewer/pages/settings.js:2801` and `:2803`. The comparison log is `comparison-name-guard.log`.

The full run has coverage under the same-test, same-error baseline rule. The exact failure comparisons are in `full-run-ef53963/baseline.txt`.

#### Focused checks after the full run

None.

## Known gaps / residual risks

Both requested live replacement paths ran on the isolated Pi/OpenRouter lane. Deterministic transcript tests covered browser privacy across the other provider connectors. The full run recorded two matching baseline failures.

## Remediation rounds

Round 1 addressed existing CLI output order, project-lead fixture admission, legacy Threads summary selection, and ordinary split dispatch. The gallery fixture now checks the exact direct picture URL at navigation commit. See [REMEDIATION-1.md](REMEDIATION-1.md) and reports R1 through R5 for the original failures and focused repair checks.

The integrated repairs at `45965d9dbb6530c5ad839d6111d4737d12212a08` passed each C1–C5 probe again. This includes actual Pi memory lookups before replying with Orchid Beacon after normal replacement and Juniper Lantern after silent replacement. Both live paths used the same ordinary first question. The isolated run removed its private tmux server and state and reported no leftover processes. The repaired API, lifecycle, removal, memory, correction-proof, known-paths and CLI Node tests reported 153 passed. The legacy and cached Threads selections and C4 passed in Chromium and Firefox.

Round 2 passed independently on `a6d8e53a27db39e6eb8b351c77b8cc499be44042`. The retry browser files reported 390 passed and 30 skipped. The retry Node files passed. Actual Pi runs confirmed C1 and both C3 paths. All five comparison pairs published. A final source audit then corrected 14 guide references shifted by R3 and R4.

Round 3 passed independently on `e350e3ac2d2ed5b3c78ee32d9a1d285957c3052a`. The full run then passed all 3,091 viewer Node tests and raised two Firefox fixture failures alongside the confirmed main baseline issues. The full summary and baseline reruns are recorded in [REMEDIATION-3.md](REMEDIATION-3.md). The Archive fixture now consumes full thread data while keeping compact pagination, and the Agents fixture holds polling while measuring static geometry. Integrated Chromium and Firefox reruns passed all 12 selected Archive cases and both Agents geometry checks. The focused log files are `R6-integrated.log` and `R7-integrated.log`.

Round 4 on `d7cfd17aea92464bf314e172f6aa0d5a4df52ecd` passed C1–C5 and the archive retry. The broader Firefox retry found an Agents fixture startup deadlock when navigation and the page both requested agent data. The repaired geometry test now measures all nine boxes in one browser evaluation with regular polling. The patch passed eight repetitions across Chromium and Firefox. See [REMEDIATION-4.md](REMEDIATION-4.md).

Round 5 independently passed on `ef539635b62c3a8765d0dd070194a150a08c9e3b`, including the full Firefox retry (83 passed, 15 skipped), the approved Spec commands, C1–C5, and all five approved visual comparisons. The last application-code change preceded the repeated isolated Pi/OpenRouter runs. The final verifier checked that same-code live evidence for normal and silent replacement. The subsequent repository full run passed both earlier Firefox fixture regressions.
