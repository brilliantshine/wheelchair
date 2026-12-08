---
slug: long-thread-chat
date: 2026-12-07
implemented-by: GPT workers (gpt-6.1-terra Standard and Standard/high) and GPT sub-lead (gpt-6.2-sol)
verified-by: [gpt-6.2-sol]
---

# Completion Report — Speed up long threads

## Spec coverage

| Spec item | Origin | Implemented at | Validated by |
|---|---|---|---|
| Preserve the parameter-free chat API and keep the opt-in on the main thread page | this run | `viewer/app/routes.js:1169`, `viewer/app/chat-cache.js:433` | Legacy API, aside API and wire fixture |
| Page 50 visible entries in existing interleave order after reconciliation, peer folding and import filtering | this run | `viewer/app/compact.js:80`, `viewer/app/chat.js:350` | Projection, boundary, lookup and browser interval tests |
| Share one card body and retain active, pinned, file, completion, aside and live session state | this run | `viewer/app/compact.js:120`, `viewer/app/chat.js:381`, `viewer/pages/thread.js:85` | Projection and browser decision, pin, aside, command and credential tests |
| Discover assistant notices independently and deliver revisions, backdated additions and removals | this run | `viewer/app/chat-notices.js:8`, `viewer/app/chat-notices.js:26`, `viewer/pages/thread.js:3771` | API discovery and warm append, browser unseen discovery and removal |
| Negotiate gzip, preserve per-representation validators and bound cached variants | this run | `viewer/app/routes.js:50`, `viewer/app/chat-cache.js:372`, `viewer/app/chat-encoding.js:25` | Actual identity and gzip HTTP responses, 304s, and cache invalidation tests |
| Bound serialized history and reuse durable sent inputs and receipt indexes | this run | `viewer/app/compact.js:114`, `viewer/app/chat-sent.js:12`, `viewer/app/chat-sent.js:125` | Warm append compared to the legacy reconciliation reference |
| Load older messages by keyboard and preserve a contiguous interval and scroll anchor | this run | `viewer/pages/thread.html:59`, `viewer/pages/thread.js:165`, `viewer/pages/thread.js:4077` | Bounded DOM, keyboard load, disjoint append and jump tests |
| Present unanswered cards independently and refresh edited, answered, withdrawn and replaced history | this run | `viewer/pages/thread.js:243`, `viewer/pages/thread.js:3939`, `viewer/pages/thread.js:4253` | Historical seam, two-tab answer, withdrawn history link and existing pin/selection tests |
| Open loaded or unloaded card and aside targets and retain Find on loaded entries | this run | `viewer/pages/thread.js:198`, `viewer/pages/aside.js:31`, `docs/guide/threads.md:12` | Card/aside browser tests and browser Find before and after an older load |
| Preserve pending reconciliation, queue actions, import resets and credential replacement association | this run | `viewer/pages/thread.js:1694`, `viewer/app/compact.js:87`, `viewer/pages/thread.js:165` | Delayed import response, same-text legacy send-now, take-back and private entry cases |
| Read a kept transcript range using a generation and complete-record splice proof | this run | `machine/service.js:3267`, `machine/service.js:3307` | Instrumented kept-file reads, legacy read, unchanged state, bogus boundary, recreation, restart and truncation/regrowth |
| Cache provider state and preserve parser output, absolute receipts, and fallback during overlapping reads | this run | `viewer/app/chat.js:80`, `connectors/hub-common.js:34`, `connectors/hub-common.js:162` | All five adapters, synthetic scale, fresh parse parity, multi-lead and repeated text regressions, competing generations |
| Update guide and source references, contracts and area routers | this run | `docs/guide/README.md:8`, `docs/guide/threads.md:12`, `viewer/app/API.md:19`, `machine/API.md:36` | Guide source comparison and `git diff --check` |

The caller audit covered the assistant and project-lead pop-up, plan documents, thread list and picture metadata reads, assistant action history, and aside validation. These still use parameter-free chat or the existing full-history assembly. The CLI has no chat route call.

## Deviations from plan

None. The implementation uses process-local machine generations and remembers a bounded set of issued record ends. This can trade a range read for a full read after restart or proof eviction. History revisions stay stable for a pure append. On historical mutation the browser rebuilds the displayed interval from surviving keys and cursors.

## Routers

The machine router describes the kept range proof. The viewer router identifies the projection, sent index, notice modes and encoding helpers. The connector contract and guide describe the optional incremental parser pair.

## Validation evidence

- `npm --prefix viewer test -- test/app-chat.test.js test/app-asides.test.js` exited 0 with 86 passing tests.
- Including the durable sent, wire helper and provider tail suites yielded 99 passing tests.
- `bash machine/test/run.sh machine/test/service.test.js machine/test/name-guard.test.js` exited 0 with 178 passing tests.
- `npm --prefix viewer run test:browser -- test/app-chat-stability.spec.js test/app-asides.spec.js test/app-assistant.spec.js` exited 0 with 81 passing tests. Stability and assistant cases include Firefox. The strengthened seam and withdrawal-link assertions also passed a six-test Chromium and Firefox rerun.
- A focused Chromium and Firefox run of the import race, seam, older active decision, notice discovery, unloaded aside, Send now and stale command state passed 13 tests.
- Compatibility rerun of the 16 browser specs with adjusted chat fixtures exited 0 with 754 passes and five skips.

### Actual HTTP body bytes

The final independent rerun used 15,233,584 bytes of synthetic kept transcripts across two leads, 197 session records, 642 cards and 345 sent records. Node HTTP counted the body bytes before decoding. The gzip body decompressed to the same compact identity bytes. Separate validators produced matching empty 304s and rejected cross-encoding and legacy-to-compact validators.

| Representation | Body bytes |
|---|---:|
| Legacy identity | 3,102,954 |
| Compact identity | 13,512 |
| Compact gzip on wire | 3,792 |

### Warm work

| Synthetic case | Cold transferred and parsed | Warm transferred and parsed |
|---|---:|---:|
| Claude | 17,197,226 bytes each | 300 bytes each |
| Codex | 20,488,500 bytes each | 380 bytes each |

The machine instrumented actual kept-file handle reads and observed zero bytes for unchanged, exactly the appended UTF-8 record for a proven warm read, and the full new prefix for a reset. With 701 original rows and 503 durable sends, the warm sent test recorded 300 receipt candidate checks and 2,394 placement steps. The spill was read once across cold and warm and left unread on the warm append. Both outputs matched the legacy reference. All fixtures were synthetic.

### Check Once Built

| # | Integrated result |
|---|---|
| 1 | Chromium and Firefox passed. The older response was held before import, and a new user submission established pending state under the new cutoff. After release, the post-import card and pending message remained and the pre-import page stayed out of the DOM. |
| 2 | Chromium and Firefox passed. A row was inserted between the prior page boundaries. All 100 previously loaded rows plus the insertion appeared once in order, and the reference row stayed within the three-pixel anchor tolerance. |

## Known gaps / residual risks

Window assembly still walks row identities to preserve order and detect historical changes. Provider state and rendered snapshots let a warm append avoid rereading, hashing and parsing the old transcript bytes. Measurements apply to the synthetic fixture.

## Remediation rounds

### Attempt 1

The independent GPT verifier reproduced three normal-use gaps. The hub could not place the requested different-provider lane. Retest evidence is recorded in `REMEDIATION-1.md`.

| Gap | Fix | Integrated evidence |
|---|---|---|
| Files sidebar picked an older duplicate artifact | Compact card positions retain the authoritative order across current metadata and loaded rows. See `viewer/app/compact.js:126` and `viewer/pages/thread.js:85`. | The real-hub browser test chose the newer card with the older copy outside the latest page. |
| Historical Done lost merged badges | Compact chat includes a summary of PR URLs from merge notices. See `viewer/app/compact.js:127` and `viewer/pages/thread.js:2773`. | Both badges showed Merged while the receipt row was absent from the loaded DOM. |
| Card lookup raced a historical edit | Explicit navigation retains its request across a latest refresh and retries a changed revision. Import reset and later navigation cancel it. See `viewer/pages/thread.js:198`. | The first lookup was held until a historical insertion changed its revision. A retried lookup focused the target. |

The specified browser suites passed 87 tests after remediation. The focused run passed all 10 Chromium and Firefox cases, covering the three regressions and both Check Once Built rows. The specified Node suites passed 86 tests. In that run, the raw HTTP fixture measured 3,102,954 bytes legacy identity, 13,512 bytes compact identity, and 3,788 bytes compact gzip.

### Attempt 2

The independent recheck cleared all three first-attempt gaps and reproduced two further cases. No cases were accepted as rare paths.

- A reader at the bottom now gets the new latest page when a historical edit and a disjoint append arrive together. Overlapping refreshed history merges by row key. Both browsers reached the end after the fixture edited an old card and appended 110 rows. The omitted rows remained reachable with the older cursor. See `viewer/pages/thread.js:127` and `viewer/pages/thread.js:4077`.
- Seen status controls automatic reveal. Previously revealed source records and links remain available in the loaded date range after reload. The older control also adds seen notice-only pages in bounded batches. Chromium and Firefox reopened a previously read notice through older history and verified the source link. A separate test opened 55 seen notices, began with 50, and loaded the five earlier ones. Both passed the backdated addition and notice removal assertions. See `viewer/pages/thread.js:85`, `viewer/pages/thread.js:165` and `viewer/pages/thread.js:3771`.

The specified browser command exited 0 with 91 passes. Both mandatory scenarios passed again, along with the first three remediation cases.

### Attempt 3

The independent recheck passed the previous five regressions and both mandatory scenarios. A 503 on an explicitly requested notice-only page now leaves a visible Retry loading older messages button with the failure detail. The retry test recovers the missing source link in Chromium and Firefox. The cold viewer read now opts into the same complete-record contract as its warm read. The API regression checks a valid final JSON object without a newline and confirms the initial and unchanged reads both omit it.

The prescribed Node commands passed 87 API tests and 100 tests with the supplemental transcript, sent and wire suites. The prescribed browser command passed 93 tests. The same synthetic HTTP fixture measured 3,102,953 bytes legacy identity, 13,511 bytes compact identity and 3,788 bytes compact gzip in the expanded Node run. The earlier warm-work measurements were unchanged.

### Attempt 4

The independent recheck passed both Check Once Built rows and the previous fixes. It reproduced a rare issue on older machine services when a kept file was rewritten without changing its length or ended with valid JSON and no newline. The current machine proof invalidated the rewrite and excluded the torn record. The comparison commit reproduced the legacy behavior. The accepted-risk table in PLAN.md records that limitation.

The full run at `5519bef74c1d39226b45ba8e8534f351757ff67a` passed every non-browser suite. The browser suite exposed a popup test that populated only the bare chat response and a package test that counted legitimate sidebar refreshes as package requests. The popup fixture now seeds a real synthetic source link and notice, and reveals it through older history in the compact thread page. The package fixture attributes list requests to the thread page. Their full isolated specs passed 70 and 13 tests respectively. The integrated focused retry passed all three cases that failed the full run. See `REMEDIATION-4.md` for the failure record and exact retry commands.

The independent wire recheck on the same synthetic fixture measured 3,102,954 bytes legacy identity, 13,512 bytes compact identity and 3,795 bytes compact gzip. The compressed response decoded byte-for-byte to the compact identity response, and each representation returned its own matching 304. Warm Claude transferred and parsed 300 suffix bytes after a 17,197,226-byte cold load. Warm Codex used 380 suffix bytes after a 20,488,500-byte cold load. The spill was read once across cold and warm loads, with zero warm rereads. The 503-send, 701-row check used 300 candidate checks and 2,394 placement steps. All transcripts used for this work were synthetic.

### Attempt 5

Independent GPT verification at `9084c5fb6c36b6d5d402bb53f27351dcf49336e4` passed. The different-provider lane was unavailable, so the hub placed the verifier on GPT. The 83-test popup and package rerun passed. The verifier separately confirmed that the full-page notice appeared once and its link opened the source, and that the package request counter detected traffic on a coordinator page while remaining at zero through two ordinary thread polls. The prescribed browser, API and machine commands passed 93, 87 and 178 tests, respectively. The supplemental Node run passed 13 tests and the independent browser probes passed eight.

The delayed response contained 50 pre-import rows before release. Chromium and Firefox kept the new row and pending message and excluded the released pre-import rows. In both browsers, the inserted row appeared exactly once between the two former page boundaries. All 100 original loaded rows remained in order and the scroll anchor stayed within 3 pixels.

The independent HTTP rerun produced the body sizes shown above on the same synthetic fixture, verified decoded equality and matching empty 304s, and reproduced the warm Claude and Codex byte counts. The 503-send fixture recorded zero warm spill rereads, 300 receipt candidate checks and 2,394 placement steps.

## Full repository run

Every suite passed on hearth. The browser suite finished with 2,824 passes and 47 skips, the viewer Node suite with 1,955 passes, and the machine suite with 1,395 passes and two skips.

```text
commit 9084c5fb6c36b6d5d402bb53f27351dcf49336e4
suite viewer-browser exit 0 seconds 1206
suite viewer-node exit 0 seconds 388
suite machine exit 0 seconds 720
suite test-support exit 0 seconds 78
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 14
suite install exit 0 seconds 36
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 34
```
