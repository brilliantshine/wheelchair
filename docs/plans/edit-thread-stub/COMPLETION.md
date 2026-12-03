---
slug: edit-thread-stub
date: 2026-12-02
implemented-by: standard / gpt-6.1-terra (T1, T2, T3)
verified-by:
  - round: 1
    lane: claude / claude-opus-5-5
    checks: standard / gpt-6.1-terra (T1, T2, T3)
---

# Completion Report — Edit a thread stub

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| §1.1 Initialize `stub_attachments: []` on stub creation in `createThread` and `createStub` | this run | `viewer/app/threads.js:93`, `viewer/app/threads.js:129` | `viewer/test/app-edit-stub.test.js` (tests 1, 2, 7) |
| §1.1 Track uploaded paths in `POST /threads/:id/stub-attachments` with legacy seeding | this run | `viewer/app/routes.js:1098-1113` | `viewer/test/app-edit-stub.test.js` (tests 8, 9, 10) |
| §1.2 Server-side `stubParts(thread)` and `joinStubContext(text, attachments)` helpers | this run | `viewer/app/threads.js:157-193` | `viewer/test/app-edit-stub.test.js` (tests 6, 8, 9, 11, helper test) |
| §1.3 Expose computed `stub_text` and `stub_attachments` on `GET /threads/:id/chat` | this run | `viewer/app/routes.js:1030-1036` | `viewer/test/app-edit-stub.test.js` (tests 1, 7, 8, 18) |
| §2.1 `updateStub(hub, id, input)` validation, eligibility guards, optimistic concurrency (`expected_title`/`expected_text`), title normalization/80-char cap, attachment preservation, persistence; `hub.updateStub` lock | this run | `viewer/app/threads.js:195-225`, `viewer/app/hub.js:314` | `viewer/test/app-edit-stub.test.js` (tests 1–16) |
| §2.2 `PUT /threads/:id/stub` route in `handleThreads` | this run | `viewer/app/routes.js:1115-1119` | `viewer/test/app-edit-stub.test.js` (tests 1–16) |
| §2.3 API contract in `viewer/app/API.md` | this run | `viewer/app/API.md:18`, `viewer/app/API.md:31` | Diff inspection (T1 scout) |
| §2.4 Downstream consistency (`GET /threads`, `GET /threads?view=list`, `GET /boards`, `peers.js`, `openStub()`, historical parent `stub` card untouched) | this run | `viewer/app/threads.js:249` (existing `openStub` consumes updated `thread.context`), `viewer/app/threads.js:195-225` | `viewer/test/app-edit-stub.test.js` (tests 2, 11, 17, 18) |
| §3.1 Sidebar refresh hook (`wc-threads-refresh`) in `viewer/pages/threads.js` | this run | `viewer/pages/threads.js:444` | `viewer/test/app-edit-stub.spec.js` (test 1) |
| §3.2 Editable check (`canEditStub`) and local edit/conflict/recovery/gen state | this run | `viewer/pages/thread.js:61-62`, `viewer/pages/thread.js:939` | `viewer/test/app-edit-stub.spec.js` (tests 1, 3, 5, 6, 7) |
| §3.3 View mode with muted `.stub-attach-list` and `Edit` button beside `Open and start` | this run | `viewer/pages/thread.js:1011-1062` | `viewer/test/app-edit-stub.spec.js` (tests 1, 7) |
| §3.4 Inline edit form (`novalidate`), custom validation, `PUT` save, `409` conflict notice (`addedByPeer`, `Save and overwrite`), `Cancel`, `stubEditGen` race guard | this run | `viewer/pages/thread.js:949-1009` | `viewer/test/app-edit-stub.spec.js` (tests 1–5) |
| §3.5 Read-only draft recovery inside `#stub-open` with `Dismiss` (no `thread.html` changes) | this run | `viewer/pages/thread.js:949-971`, `viewer/pages/thread.js:1014-1018` | `viewer/test/app-edit-stub.spec.js` (test 6) |
| §3.6 Polling stability and mid-edit transition to recovery in `render()` | this run | `viewer/pages/thread.js:2322-2335` | `viewer/test/app-edit-stub.spec.js` (tests 3, 6) |
| §3.7 Styling in `viewer/pages/thread.css` matching desktop and phone mockups | this run | `viewer/pages/thread.css:646-666` | `viewer/test/app-edit-stub.spec.js` (tests 1, 2) + Built vs Mockup screenshots |
| §4 User guide (`docs/guide/stubs.md`, `docs/guide/README.md`) and shifted `Source:` citations across `docs/guide/` | this run | `docs/guide/stubs.md:23-31`, `docs/guide/README.md:85`, plus remapped `Source:` citations across 10 files in `docs/guide/` | Difflib remap & verification script (T3 report) |

## Deviations from plan

None.

## Routers

None — this change moved no ownership and no router named a file it touched.

## Validation evidence

### Node API & integration suite (re-run by sub-lead)

```text
$ node --test viewer/test/app-edit-stub.test.js viewer/test/app-new-stub.test.js
✔ 1, 3, 6–8: saved stub edits, title validation, text and uploads (162.412357ms)
✔ 2, 4, 7: parent stub retains card, long title and literal attachment (297.42806ms)
✔ 5, 9, 10, 12–16: legacy, validation, guards and conflicts (235.301295ms)
✔ 11, 16–18: addition, opening and downstream views (476.469461ms)
✔ attachment splitting removes only recorded occurrences and local blank lines (0.545485ms)
✔ saved idea creation validates message and file count (139.78461ms)
✔ saving an idea persists its fields without starting a machine session (117.351775ms)
✔ files-only saved idea uses its file name as title (102.172738ms)
✔ unopened saved ideas accept uploads; archived ones refuse them (116.442565ms)
✔ an opened saved idea with a dead lead refuses uploads (368.998824ms)
✔ stub attachments append to text and only done clears saving_files (109.552855ms)
✔ stub attachments append to empty context and after an addition (278.794774ms)
✔ stub attachments reject invalid bodies and threads that are not unopened stubs (378.129516ms)
✔ opening a saved idea sends its exact context and clears saving_files (331.709671ms)
✔ restart context preserves a saved idea summary (395.568032ms)
✔ session leads offers a saved idea for additions (272.075213ms)
ℹ tests 16
ℹ suites 0
ℹ pass 16
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 2713.855394
```

### Browser E2E suite (re-run by sub-lead)

```text
$ npm --prefix viewer run test:browser -- app-edit-stub.spec.js

> agent-graph-viewer@1.0.0 test:browser
> playwright test --reporter=list app-edit-stub.spec.js

Running 7 tests using 1 worker

  ✓  1 [chromium] › test/app-edit-stub.spec.js:19:1 › 1 desktop view and save (706ms)
  ✓  2 [chromium] › test/app-edit-stub.spec.js:30:1 › 2 phone layout and save (486ms)
  ✓  3 [chromium] › test/app-edit-stub.spec.js:38:1 › 3 polling preserves draft and focus; cancel discards (2.9s)
  ✓  4 [chromium] › test/app-edit-stub.spec.js:41:1 › 4 custom validation (560ms)
  ✓  5 [chromium] › test/app-edit-stub.spec.js:47:1 › 5 concurrent addition supports cancel and overwrite (683ms)
  ✓  6 [chromium] › test/app-edit-stub.spec.js:54:1 › 6 archived draft recovery (2.7s)
  ✓  7 [chromium] › test/app-edit-stub.spec.js:58:1 › 7 package and opened stubs cannot be edited (4.6s)
  7 passed (13.5s)
```

### User guide citation check (T3)

- `CHECKED 119 existing citations; 0 unremapped shifted citations` across `docs/guide/*.md` relative to merge-base `3f02540e9a95cda39f3850cc8237e780f60aca5f`.

### Pre-push full run (`bash test-support/full-run.sh`)

```text
commit 0dae0f721749d4e9c820b2dffbfd200c36d9bfd6
suite viewer-browser exit 1 seconds 779
suite viewer-node exit 0 seconds 173
suite machine exit 0 seconds 198
suite test-support exit 0 seconds 39
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 19
suite install exit 0 seconds 49
suite sudo-helper exit 0 seconds 9
```

All 7 suites other than `viewer-browser` exited 0. In `viewer-browser` (2387 passed, 46 skipped, 7 failed), every one of the 7 failures was reproduced with the exact same error at the comparison commit on `origin/main` (`3f02540e9a95cda39f3850cc8237e780f60aca5f`):

1. `[chromium] › test/app-asides.spec.js:51:1 › archiving makes all aside controls read-only and hides creation controls` — 30000ms timeout (`page.unrouteAll: Target page, context or browser has been closed`)
2. `[chromium] › test/app-hidden-tabs.spec.js:79:1 › an aside poll pauses while hidden, and a closed aside is not polled on show` — 30000ms timeout clicking `Aside 1 ·` (intercepted by `<nav class="col-list">`)
3. `[chromium] › test/app-threads.spec.js:959:5 › phone › S4: a double tap sends one press, and a card answered elsewhere shows answered with no error` — `Expected pattern: /You picked Not quite/, Received string: " Answered"`
4. `[chromium] › test/background-rendering.spec.js:285:3 › Features groups Needs you and the stages into two panels at 1280px` — `locator('.v-group') Expected: 8, Received: 9`
5. `[chromium] › test/background-rendering.spec.js:285:3 › Features groups Needs you and the stages into two panels at 390px` — `locator('.v-group') Expected: 8, Received: 9`
6. `[firefox] › test/background-rendering.spec.js:285:3 › Features groups Needs you and the stages into two panels at 1280px` — `locator('.v-group') Expected: 8, Received: 9`
7. `[firefox] › test/background-rendering.spec.js:285:3 › Features groups Needs you and the stages into two panels at 390px` — `locator('.v-group') Expected: 8, Received: 9`

## Known gaps / residual risks

- **Accepted risk (Round 3)**: If a stub has a real uploaded file and a literal `[attached: <exact-uploaded-path>]` line also appears *after* an `Added from` / `Also came up in` attribution paragraph, `stubParts` scanning from the end removes the later duplicate line rather than the earlier upload line.

## Remediation rounds
