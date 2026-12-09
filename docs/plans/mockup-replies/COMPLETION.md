---
slug: mockup-replies
date: 2026-12-09
implemented-by: standard workers, claude-sonnet-5-5
verified-by:
  - round: 1
    lane: gpt / gpt-6.2-sol
    checks: claude / claude-sonnet-5-5
  - round: 2
    lane: gpt / gpt-6.2-sol
    checks: claude / claude-sonnet-5-5
  - round: 3
    lane: gpt / gpt-6.2-sol
    checks: claude / claude-sonnet-5-5
  - round: 4
    lane: gpt / gpt-6.2-sol
    checks: claude / claude-sonnet-5-5
  - round: 5
    lane: gpt / gpt-6.2-sol
    checks: claude / claude-sonnet-5-5
  - round: 6
    lane: gpt / gpt-6.2-sol
    checks: claude / claude-sonnet-5-5
---

# Completion Report — Mockup replies and approval groups

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| Explicit designer publication, canonical feedback link, caption and per-screen notes | this run | viewer/app/gallery.js:67, viewer/app/gallery.js:148, viewer/app/chat-mockups.js:47 | T1 and T2 receipts, changed previews and repeated-text identity fixtures |
| Ordered changed previews, removal/reorder, unchanged and restored members | this run | viewer/app/gallery.js:67, viewer/app/chat-mockups.js:47 | Gallery acceptance/delta/replay and projected member tests |
| Current set, source labels, history and modal return | this run | viewer/app/gallery.js:8, viewer/pages/thread.js:3421, viewer/pages/thread.js:3461 | Mockups browser fixtures and Check Once Built row 1 |
| Frozen planning proposal, round-trip exact receipts and stale press behavior | this run | viewer/app/gallery-approval.js:30, viewer/app/card.js:518, viewer/app/chat.js:445 | Mixed-version, lost receipt/restart, old question and exact CLI receipt fixtures |
| Agreement, Swap, explicit chat acceptance, legacy recovery and reopen | this run | viewer/app/gallery-approval.js:73, viewer/app/gallery.js:148, protocol/app/lead.md:1518 | Approval evidence/reopened baseline fixtures and canonical protocol review |
| Named selection and preview geometry, accessibility, focus and spot drafts | this run | viewer/pages/thread.js:3188, viewer/pages/thread.js:3395 | Eight visual states, keyboard, repeated selection and scaled point/rectangle tests |
| Stable original IDs, merged row targeting, pagination/backfill, standalone comparison links and fallback | this run | viewer/app/compact.js:109, viewer/app/chat-mockups.js:32, viewer/pages/thread.js:225 | Mixed paged fixtures, revision/stale-response cases and standalone Built and Mockup link checks |
| v5 transport, legacy recovery, exact history targets, allowlist, collisions and read-only history | this run | viewer/app/handoff.js:13, viewer/app/handoff.js:110, viewer/app/handoff-groups.js:101, viewer/app/handoff-groups.js:134, viewer/app/handoff-groups.js:177, viewer/app/handoff-ops.js:203 | Handoff/Create/Advance/Undo/re-export, bounds, collision and private-proof cases |
| Protocol, machine and hub API, routers and guide | this run | viewer/app/card.js:518, viewer/AGENTS.md:56, docs/guide/asides-diagrams-mockups.md:43 | Focused protocol and machine fixtures, guide link/source audit and test picker |

Each of the eight parent mockups has a browser capture in the thread. The image cards pair the captured reply, current overlay, approval and twelve-screen list at 390 × 844 and 1440 × 900 with their approved HTML. The existing standalone Built and Mockup card is covered by the mixed timeline and full-size link checks. Decision 19 assigns grouped build and verification comparisons to the dependent feature.

## Deviations from plan

The app keeps its existing header, side panels and question composer around the groups. Phone previews retain spot commenting and Files access from the Spec. The long list uses 44 px touch rows and preserves the approved internal scroll and selection layout. The fixture captures carry fixture mockup content, with production controls and spacing. See the browser report for the visual comparison against each approved view.

## Routers

The viewer router documents gallery publication and approval state, page and timeline projection, and versioned handoff ownership.

## Validation evidence

| Accepted work | Commit | Observed evidence |
|---|---|---|
| T1 publication and approval | `dae62c947167da5cfc43b05c2011cab3a141b880` | Exact gallery, recovery, mockup cards/access and protocol command exited 0 with 155 tests passed. The preceding receipt implementation ran the five machine fixtures, exit 0 with 200 tests passed. |
| T4 handoff | `b3a3e9ac25a449bd52c061f419925972733845a6` | Six handoff, access and legacy recovery fixtures exited 0 with 168 tests passed. |
| T1 and T4 integration | `61a23c89b` | Seven gallery, card, access, handoff and protocol fixtures exited 0 with 238 tests passed. |
| T2 timeline projection | `1b7b0ad36f1598bceb203a3d2d85b02a8ccfa82d` | Six chat, gallery, card, history and handoff fixtures exited 0 with 228 tests passed. |
| T3 interface with T1, T2 and T4 | `04285168cb655cb4e6d0ae62c95f4d9a16c6c01a` | `npm --prefix viewer run test:browser -- test/app-mockups.spec.js test/app-chat-stability.spec.js test/app-spot-comment.spec.js` exited 0 with 251 passed and 1 skipped. The skip is the existing Firefox inline phone touch case. |
| T5 guide and routers | `8f965195455d41dc55e8caa1acc70a0596a5fb0d` and guide copy edit `1e00ab63e` | Diff check and picker exited 0. Of the changed guide files, 1,119 Source references resolved to valid lines and the new guide index target matched its heading. |

### Check Once Built

| Row | Owner | Result |
|---|---|---|
| 1 | T3, repeated at acceptance | PASS in Chromium and Firefox, each at 390 × 844 and 1440 × 900. Starting at an older row in a long thread, opening Mockups and choosing history held the reading position while a new assistant message arrived. After closing, the original row's top was within 1 CSS pixel of its starting position and the header opener had keyboard focus. |

Browser acceptance evidence at `04285168cb655cb4e6d0ae62c95f4d9a16c6c01a`:

```text
✓ Chromium | Check once built on the real chat, phone
✓ Chromium | Check once built on the real chat, desktop
✓ Firefox | Check once built on the real chat, phone
✓ Firefox | Check once built on the real chat, desktop
✓ Chromium and Firefox | standalone Built and Mockup card in a mixed paged timeline keeps its own target and both full-size links
✓ Chromium and Firefox | a legacy card reused by a later reply keeps its legacy home
✓ Chromium and Firefox | a reply to a carried historical message links to its history row

1 skipped
251 passed (3.6m)
exit 0
```

Prior browser rerun `b57b88e64` printed 247 passed and one skip before its supervisor returned 143. The later exact-revision rerun above completed with exit 0.

### Full run and later checks

Independent verification and all nine Full suites passed on `25b49bda8d6123fcd5c9e567c289f9256a8ed7e2`. See Attempt 6 and the two exact-commit Full summaries below.

## Known gaps / residual risks

No rare paths were accepted. The existing desktop chrome means the twelve-screen reply needs a short chat scroll to bring its actions above the composer when the earlier feedback is also in view. The verifier checked the complete stage, all 12 names and both actions together after scrolling. The fallback that opens a saved historical version when a legacy row is unavailable was reviewed in source. The browser regressions exercise the legacy home and the carried historical message route.

## Remediation rounds


### Attempt 1

Independent verifier at `31a374b02abb49490bd214e9a00dd4475fd5cbf4` reported FAIL. The nine implementation and browser areas were reviewed. Four handoff defects and four approved visual differences are recorded verbatim in REMEDIATION-1.md. The exact Spec commands ran on the checked commit with viewer Node exit 0 (325 passed), machine exit 0 (200 passed), and Playwright exit 0 (251 passed, one existing Firefox touch skip). Check Once Built row 1 passed on all four combinations after two real chat messages and five rows arrived while history was open:

| Browser | Size | Row top before and after | Opener focus |
|---------|------|--------------------------|--------------|
| Chromium | 390 × 844 | 390.09 CSS px | restored |
| Chromium | 1440 × 900 | 392.58 CSS px | restored |
| Firefox | 390 × 844 | 390.30 CSS px | restored |
| Firefox | 1440 × 900 | 391.80 CSS px | restored |

The mixed paged standalone comparison card resolved its own row, decoded the Built image and opened the original Mockup HTML in all four cases. The eight comparison captures and anchor screenshots were posted in the thread. The picker selected whole suites for the pre-push Full run, which will run after an independent PASS.

### Remediation 1

- Handoff fixes at `74891ecfdcdc1f58999621157cf33a8767b94024` passed 307 tests across the nine gallery, chat and handoff fixtures. Replaying the independent audit now yields reply sequence values 1, 2, 3 and 4 and allows re-export. A pending imported question refreshes to answered and settled version B. The validator refuses a reordered agreement set. A changed caption still returns HTTP 409 after Advance and an exact replay succeeds. Chronological version merge preserves the original introducing version when a later local version reuses a card.
- Visual fixes at `62ccedd0dcdf136356709b9686d3d19c32b42fad` passed the three Playwright specs, exit 0, 251 passed and one existing Firefox touch skip. The phone reply stage measured 198 CSS px against 199 in the reference. The desktop stage measured 298 CSS px. The overlay used the approved 112 CSS px phone inset, stage heights 248 and 398 CSS px, and a return hint beside the list and actions. Approval stage heights 129 and 229 CSS px kept both actions above the composer at the measured reading position. The twelve-screen reply places Changed in the selected row. The phone stage measured 120 CSS px with the selected row visible under the reply heading. Native thread chrome and composer spacing vary from the static references.
- Check Once Built row 1 passed with a real newly polled assistant transcript message on Chromium and Firefox at 390 × 844 and 1440 × 900. The console reports all four real-chat cases passing. The standalone comparison link fixture passed in both projects.
- Remapped 56 shifted guide citations and verified two revised citations against the changed rendering and handoff code. `git diff --check` passed.

### Attempt 2

Independent verification at `5efa7e7dc3c05ca032ffea8de46eee744ccf2902` reported FAIL. Viewer Node exited 0 with 330 passed. Machine exited 0 with 200 passed. Playwright exited 0 with 251 passed and one existing Firefox touch skip. The picker-selected machine name guard passed two tests. Check Once Built row 1 again passed after two transcript messages and five new rows arrived while the overlay showed Version 1. Measured row positions were unchanged across all four Chromium and Firefox viewport cases. The standalone Built and Mockup links passed.

All four first-attempt handoff failures passed the independent reproduction. REMEDIATION-2.md records the remaining proposal/restore/receipt workflow and visual findings. The eight second-attempt comparisons and four anchor captures were posted in the thread. Full-run coverage is still pending an independent PASS.

### Remediation 2

- Approval workflow at `a929487c741d437962a4868ffa8acebf3c756b62`, with frozen-file replay preserved in `cef2ad120`: integrated viewer Node passed 334 tests. The machine relay fixture gate passed 200 tests on the unchanged relay revision. The original protocol audit now returns HTTP 409 for the superseded pressed question and leaves the newer proposal pending. Ordered file details are available before recording the Decision and agree also returns the list. Version-based restore after v5 handoff uses a recorded agreement and exact validated membership, keeping every imported question action read-only. The new revision uses the restored agreement as its stored preceding baseline.
- Browser work at `3b4ce02d7` passed the three Playwright specs, exit 0, 251 passed and one existing Firefox touch skip. The phone sheet starts at y=112, its stage starts at y=219 and its footer groups Open full size with Version history. Desktop shows Screens. The phone long-list guide is visible with the selected Changed badge. The desktop twelve-screen preview is 402 CSS px wide and 334 high, with both actions ending at y=729 above the actual composer at y=745. At 1440 × 900 the reply and approval stages are 732 and 360 CSS px wide in the actual 762 px chat column, compared with 782 and 388 in the approved captures. The app retains its existing desktop Files panes and composer. The eight revised captures show those dimensions. Check Once Built row 1 and standalone card links passed on phone and desktop in Chromium and Firefox.
- Remapped 84 displaced guide citations and checked two edited ones against the current approval and visual code. `git diff --check` passed.

### Attempt 3

Independent verification at `8c0232e049a8da0c5fdde680583aafaa3cbfc5ce` reported FAIL on the two new gaps in REMEDIATION-3.md. All Spec commands exited 0. Viewer Node passed 334, machine passed 200, and Playwright passed 251 with one existing Firefox touch skip. Check Once Built row 1 and the original comparison card target and full-size links passed at both device sizes in both Chromium and Firefox. The exact receipt, supersession fence, version-based restore after v5 handoff and four original handoff reproductions passed independently. The eight browser comparisons and four anchor captures were posted in the thread. The full-run gate remains pending an independent PASS.

### Remediation 3

- `71c7b6022b7b4d1aeee83a5acda5c68221ff192b` passed the three focused Playwright specs with exit 0, 259 passes and one existing Firefox touch skip. The original four same-card reproductions now show Version 1 in history, carry version v1 in the visible full-size link, and return to Version 1 at both sizes in Chromium and Firefox without remounting the preview.
- The original eight-screen measurement detects complete aspect-fitted frames. The desktop reply iframe now ends at y=628 at the inner stage limit instead of y=764. The phone approval fits at y=399 instead of extending to y=490. Full screen bottom navigation is visible. The phone overlay still starts its stage at y=219 and the previously accepted desktop action positions were preserved.
- Integrated cleanup at `b3d177fb9` removed superseded crop settings and discarded link references. A targeted rerun passed 12 cases in both configured browsers and the independent return script passed all four combinations. Check Once Built row 1 passed in each combination. Posted eight updated matches and remapped 56 shifted guide citations.

### Attempt 4

Independent verification at `15a68887d894612049182d48fd496f29ae16c13d` reported PASS. All three required commands ran as written. Viewer Node exited 0 with 334 passed. Machine exited 0 with 200 passed. Playwright exited 0 with 259 passed and one existing Firefox inline phone-touch skip. The picker-selected machine name guard exited 0 with two passed. The comparison commit was `4e7226ebdd2578e1fb5812706a81974d953319db` and the picker base was `8c0232e049a8da0c5fdde680583aafaa3cbfc5ce`.

The same-card historical return passed in Chromium and Firefox at phone and desktop sizes. Selecting Version 1 retained the iframe and refreshed the visible link. Back to thread reopened Version 1 with the same selected member. The complete, aspect-fitted preview and its bottom navigation were visible in all eight approved states. The visual comparison accounted for the existing desktop panes and composer. The accepted reply and approval stages are 732 and 360 CSS px wide in the actual desktop chat column, and the twelve-screen preview is 402 × 334 CSS px with both actions visible.

Check Once Built row 1 independently passed again on the integrated commit:

| Browser | Viewport | Original row top before and after | Opener focus |
|---------|----------|------------------------------------|--------------|
| Chromium | 390 × 844 | 390.09 CSS px | restored |
| Chromium | 1440 × 900 | 392.58 CSS px | restored |
| Firefox | 390 × 844 | 390.30 CSS px | restored |
| Firefox | 1440 × 900 | 391.80 CSS px | restored |

The verifier waited for two transcript messages and five rows while history was open. The standalone Built and Mockup card focused its own row in the mixed paged timeline and both full-size links opened in all four cases. The protocol walkthrough matched the frozen question, recorded Decision and Spec. Exact, idempotent agreement and reopening survived restart and handoff. The verified image comparisons and anchor captures were posted in the thread.

The Full run at this commit was interrupted with exit 143 before writing its suite summary. Viewer Node, machine, test-support and sensitivity had recorded exit 0. The browser log contained two legacy handoff failures. Isolated reruns reproduced both errors and the same cases passed at the comparison commit. REMEDIATION-4.md records the compatibility fix and required rechecks.

### Remediation 4

The shared public chat projection at `c6493693f322a6b98862e0f63aa54cbd22ca3a1f` restores the ordered nested version identities for older readers. Both full and compact use the same allowlist at viewer/app/chat-mockups.js:83. The nested list carries only each version's ID, label, creation time and ordered member IDs. The current public overlay uses the existing display metadata.

The acceptance run returned exit 0 and 238 passed across five viewer Node fixtures. The full handoff browser spec returned exit 0 and 25 passed, including the previously failing unchanged and new agreement scenarios. The exact public response fixture fails with the projection fix removed. Check Once Built row 1 passed again on the integrated merge `2a052fe1d` in Chromium and Firefox at the phone and desktop sizes. Both mixed standalone comparison cases passed in the same six-test browser run. No rare path was accepted.

### Attempt 5

Independent verification at `3f1bf7d16a38b652a316457d8b26ff7da47f94a7` confirmed the legacy handoff fix in both browser cases and the full and compact HTTP projections. All six commands exited 0: viewer Node 335, machine 200, Playwright 259 with one existing Firefox inline phone-touch skip, handoff Playwright 25, picker app-chat 88 and picker machine name guard 2. Check Once Built row 1 preserved each older row's exact measured position and restored opener focus after two transcript messages and five additional rows at both sizes in both browsers. The original standalone Built and Mockup links and shared-member historical return also passed in all four cases. The verifier reported four remaining gaps in the twelve-screen layouts and canonical protocol, recorded in REMEDIATION-5.md.

### Remediation 5

- The canonical card rules describe designer replies, the current set and history overlay, retained older links and exact frozen paths for artifacts and legacy graphs. The scout matched the wording to current UI and the legacy agreement receipt. The protocol fixture exited 0 with 77 passed.
- The twelve-screen desktop stage is 402 × 398 CSS px. All 12 named rows fit beside it, including the selected screen 11 and its Changed badge. Both actions fit above the composer when the reply is in view. At the capture position they end at y=698 and the composer begins at y=745. When earlier feedback is also at the top of the reading area, a short scroll is needed to bring the actions into view because of the existing panes and composer. The preview preserves its aspect ratio and includes all screen content.
- The phone list keeps the preview above it and updates the number of names above its scroll position, from seven with the captured selection to zero when scrolled to the start. The phone's original touch target size is retained.
- The worker's three-browser-spec run exited 0 with 261 passed and the existing Firefox inline phone-touch skip. The sub-lead's acceptance subset exited 0 with 12 passed in Chromium and Firefox. It covered the twelve-screen phone and desktop lists, Check Once Built row 1 against the real chat, and the mixed standalone comparison links. An earlier sub-lead rerun of the whole three-spec command was interrupted with exit 143 and supplied no suite result. The matching screenshots were posted in the thread.

### Attempt 6

Independent verification passed on `25b49bda8d6123fcd5c9e567c289f9256a8ed7e2`. The comparison commit was `4e7226ebdd2578e1fb5812706a81974d953319db` and the picker base was `3f1bf7d16a38b652a316457d8b26ff7da47f94a7`. The picker selected only whole suites. The worktree was clean.

| Focused command | Exit | Result |
|-----------------|------|--------|
| Spec viewer Node, eight files | 0 | 335 passed |
| Spec machine, five files | 0 | 200 passed |
| Spec Playwright, three specs | 0 | 261 passed, one existing Firefox inline phone-touch skip |
| Playwright handoff, one additional spec | 0 | 25 passed, including both former Full-only failures |

All four attempt 5 findings passed. The verifier compared all eight approved states at their reference sizes. The desktop twelve-screen stage measured 402 × 398 CSS px with all 12 rows simultaneously visible at list scroll position zero. Its actions became visible above the composer after scrolling the live chat 95 CSS px from the equivalent earlier-feedback position. The phone retained its 120 CSS px stage above the separate 200 CSS px list, and wheel scrolling changed the count from seven to five, zero, two and seven without moving the preview or page. Both phone actions remained visible at the reply reading position. Full previews showed the bottom navigation, with the live panes, composer and required controls in place.

For Check Once Built row 1 the verifier waited for two transcript messages and five additional rows while Version 1 was open, then measured the same older chat row and checked the Mockups opener's DOM focus.

| Browser | Viewport | Original row top before and after | Opener focus |
|---------|----------|------------------------------------|--------------|
| Chromium | 390 × 844 | 390.09 CSS px | restored |
| Chromium | 1440 × 900 | 392.58 CSS px | restored |
| Firefox | 390 × 844 | 390.30 CSS px | restored |
| Firefox | 1440 × 900 | 391.80 CSS px | restored |

The original standalone comparison row and both of its full-size links passed in all four cases. The historical preview kept the shared member mounted and returned from the picture page to the exact viewed version and member. The canonical instructions matched the lead/designer walkthrough and returned the exact legacy `graphs/` path in both frozen receipts. Verified handoff cases included pre-claim membership checks, idempotent apply and Undo, public settlement refresh, read-only approvals and durable publication replay. The eight visual comparisons and four row-anchor captures were posted in the thread.

### Full run on the verified commit

The first complete Full run on the verified commit returned exit 1. Viewer browser passed 3,097 tests with 57 skips and viewer Node passed 2,499. The machine suite had 1,429 passes, two skips and one failure. The process-cancellation test at machine/test/commands.test.js:301 read a child process state that was neither absent nor zombie at its final assertion. The same test passed in isolation on the exact verified commit. It also passed isolated and parallel-fixture checks on the comparison commit, so the failure was not established as a comparison-baseline failure. Both handoff cases that failed on the earlier revision passed in the full browser run.

```text
commit 25b49bda8d6123fcd5c9e567c289f9256a8ed7e2
suite viewer-browser exit 0 seconds 1199
suite viewer-node exit 0 seconds 320
suite machine exit 1 seconds 694
suite test-support exit 0 seconds 78
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 14
suite install exit 0 seconds 34
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 34
```

The complete retry ran `bash test-support/full-run.sh <log-dir>` on the same clean commit and returned exit 0. Its machine suite passed the cancellation test, with 1,430 passed, two skipped and zero failures. Viewer Node passed 2,499 and Playwright passed 3,097 with 57 skips. Test support passed 115. The runner's complete passing summary follows.

```text
commit 25b49bda8d6123fcd5c9e567c289f9256a8ed7e2
suite viewer-browser exit 0 seconds 1218
suite viewer-node exit 0 seconds 330
suite machine exit 0 seconds 685
suite test-support exit 0 seconds 79
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 14
suite install exit 0 seconds 35
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 34
```
