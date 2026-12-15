---
slug: project-lead-attachments
date: 2026-12-14
implemented-by: Standard GPT gpt-6.1-terra and Standard Gemini gemini-4-hydrogen workers
verified-by:
  - round: 1
    lane: GPT gpt-6.2-sol
    checks: Standard GPT and Gemini implementation
  - round: 1
    lane: Gemini gemini-4-neon
    checks: Standard GPT and Gemini implementation
  - round: 2
    lane: GPT gpt-6.2-sol
    checks: Standard GPT and Gemini implementation with GPT T12–T15 remediation
  - round: 2
    lane: Gemini gemini-4-neon
    checks: Standard GPT and Gemini implementation with GPT T12–T15 remediation
  - round: 3
    lane: GPT gpt-6.2-sol
    checks: Standard GPT and Gemini implementation with GPT T16 remediation
  - round: 3
    lane: Gemini gemini-4-neon
    checks: Standard GPT and Gemini implementation with GPT T16 remediation
  - round: 4
    lane: GPT gpt-6.2-sol
    checks: Standard GPT and Gemini implementation with GPT T17 remediation
  - round: 4
    lane: Gemini gemini-4-neon
    checks: Standard GPT and Gemini implementation with GPT T17 remediation
  - round: 5
    lane: GPT gpt-6.2-sol
    checks: Standard GPT and Gemini implementation with GPT T18 remediation
  - round: 5
    lane: Gemini gemini-4-neon
    checks: Standard GPT and Gemini implementation with GPT T18 remediation
  - round: 6
    lane: GPT gpt-6.2-sol
    checks: Standard GPT and Gemini implementation with GPT T19 and T20 remediation
  - round: 6
    lane: Gemini gemini-4-neon
    checks: Standard GPT and Gemini implementation with GPT T19 and T20 remediation
  - round: 7
    lane: GPT gpt-6.2-sol
    checks: Standard GPT and Gemini implementation with GPT T21 remediation
  - round: 7
    lane: Gemini gemini-4-neon
    checks: Standard GPT and Gemini implementation with GPT T21 remediation
  - round: 8
    lane: GPT gpt-6.2-sol
    checks: Standard GPT and Gemini implementation with T22 and T23 GPT remediation
  - round: 8
    lane: Gemini gemini-4-neon
    checks: Standard GPT and Gemini implementation with T22 and T23 GPT remediation
  - round: 9
    lane: GPT gpt-6.2-sol
    checks: Standard GPT and Gemini implementation with T24 Heavy GPT work
  - round: 9
    lane: Gemini gemini-4-neon
    checks: Standard GPT and Gemini implementation with T24 Heavy GPT work
---

# Completion Report — Attach files in project-lead chat

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|---|---|---|---|
| Both composers stage and send ordered files, with picker, paste/drop, previews and retries | this run | `viewer/pages/thread.js:6383`, `viewer/pages/assistant-popup.js:484` | T6 and T7 browser runs |
| Early upload is project-scoped and uses the existing safe names, credentials and file limit | this run | `viewer/app/routes.js:283`, `machine/service.js:885` | Early upload and machine HTTP fixtures |
| Source association, raw body and queue receipt are saved before delivery, including startup failure | this run | `viewer/app/project-lead-attachments.js:24`, `viewer/app/project-lead-attachments.js:35`, `viewer/app/project-lead.js:170` | T2 staging, startup and association tests |
| Safe queued and sent browser rows preserve literal text and match ledger and transcript identifiers | this run | `viewer/app/chat-sent.js:107`, `viewer/app/sessions.js:303`, `viewer/app/compact.js:38` | T5 durable input and compact/public projections, T11 |
| Take-back atomically records ordered recovery and loses no response across hub restart | this run | `viewer/app/sessions.js:2783`, `viewer/app/sessions.js:2849` | T2 real HTTP restart, repeated ACK and delivery-race fixtures |
| Both views share one durable draft with exact-ID take-back and acknowledge after restore | this run | `viewer/pages/project-lead-draft.js:65`, `viewer/pages/project-lead-draft.js:237`, `viewer/pages/thread.js:781`, `viewer/pages/assistant-popup.js:331` | T7 lost-reply/reload and same-document retry, focused store tests |
| Legacy pause and safe edits migrate once, ambiguity blocks Send, stale payload requires a new press | this run | `viewer/pages/project-lead-draft.js:50`, `viewer/pages/project-lead-draft.js:166` | C1, full-first migration and cross-view conflict checks |
| Accepted send preserves later text, file edits and recovery state | this run | `viewer/pages/project-lead-draft.js:185`, `viewer/pages/project-lead-draft.js:219` | T6/T7 in-flight concurrent send and storage fixtures |
| Trusted ordered paths reach initial and replacement lead, while startup omits file bytes | this run | `viewer/app/project-lead-attachments.js:80`, `viewer/app/sessions.js:1650`, `viewer/app/sessions.js:2391` | T5 startup and replacement delivery, T1 real Codex sandbox fixture |
| Scoped attachment lookup includes accepted live head, exact original text and durable spill | this run | `viewer/app/project-lead-attachment-history.js:86`, `viewer/app/project-lead-attachment-history.js:185` | T9 history, spill, accepted receipt and missing-file fixtures |
| Explicit permission, trusted references, source/target scope and text-only compatibility | this run | `protocol/app/project-lead.md:47`, `viewer/app/project-lead-actions.js:49`, `viewer/app/project-lead-attachment-history.js:412` | T4/T8/T9/T11 scope, CLI and compatibility |
| Machine copies a bounded complete ordered selection under both archive fences with durable replay | this run | `machine/service.js:953`, `machine/service.js:922` | T1 all-or-nothing, interruption, archive and custody fixtures |
| Stable handoff key, paired rate limit and atomic target queue/receipt survive uncertain writes and replacement | this run | `viewer/app/project-lead-handoffs.js:207`, `viewer/app/project-lead-handoffs.js:299`, `viewer/app/project-lead-handoffs.js:513` | T4 reservation, archive/reopen, source-save loss and exact replay fixtures |
| Handoff history reports pending work, immutable payload and accepted receipts | this run | `viewer/app/project-lead-handoffs.js:99`, `viewer/app/wc.js:156` | T4 replacement and history, T8 CLI |
| Receiving thread renders attributed text and independently readable links from its own files | this run | `viewer/app/project-lead-handoffs.js:497`, `viewer/app/chat-sent.js:122`, `viewer/pages/thread.js:2925` | T11 HTTP/browser and T1 custody after source loss |
| Pi rows match the verified direct Send or handoff after Pi's editor changes whitespace | this run | `connectors/pi/hub.js:11`, `connectors/pi/hub.js:113`, `viewer/app/chat.js:150`, `viewer/app/chat-sent.js:218` | T24 installed-editor route and unit tests |
| Role reference, guide, index and ownership routing are synchronized | this run | `protocol/app/project-lead.md:87`, `docs/guide/assistant-and-project-lead.md:81`, `docs/guide/README.md:89` | T8/T10 guide and protocol checks |

## Deviations from plan

None identified. The plan reused ordinary attachment controls and the accepted full-chat and popup captures have no mockup pairing.

## Routers

- `machine/AGENTS.md` identifies the upload resolution and handoff custody owner. `machine/API.md` documents both authenticated machine routes.
- `viewer/AGENTS.md` identifies the shared browser draft, hub attachment staging and projections, handoff transaction, source attachment lookup, and their focused fixtures. `viewer/app/API.md` records the browser and agent contracts.

## Validation evidence

The following are the independent acceptance reruns on the worker revisions merged into `3f2b3441891e4fc389e98aeaadba9c3fe48ee13c`, or combined runs on its unchanged relevant code. The per-task reports include detailed fixtures and choices. C1 was repeated on that exact integrated commit.

### Browser and handoff integration

`npm --prefix viewer run test:browser -- test/app-project-lead.spec.js test/app-diagrams-uploads.spec.js test/app-take-back.spec.js`

```text
exit 0
  ✓  47 [chromium] › test/app-project-lead.spec.js:1073:1 › popup project-lead sends file-only and text+files on not-started and live leads, with ordering, removal, retry, and transcript reload (1.6s)
  ✓  48 [chromium] › test/app-project-lead.spec.js:1187:1 › popup file-only take-back recovers lost response without duplicates, resends without re-upload, and triggers stale conflict in full chat (1.4s)
  ✓  49 [chromium] › test/app-project-lead.spec.js:1300:1 › popup concurrent send preserves newer draft and stale Send after removal elsewhere requires a new press (706ms)
  ✓  50 [chromium] › test/app-project-lead.spec.js:1369:1 › personal assistant popup keeps distinct permissive flow without attachment controls (611ms)
  ✓  51 [chromium] › test/app-project-lead.spec.js:1384:1 › C1: legacy paused draft opened in popup first retains safe live edit and disabled Send in full chat until resolved (1.2s)
  ✓  52 [chromium] › test/app-project-lead.spec.js:1448:1 › full project-lead chat recovers lost take-back on same document without reload after empty initialization (2.8s)
  ✓  53 [chromium] › test/app-project-lead.spec.js:1517:1 › popup recovers lost take-back and another view un-ACKed restore on reopen without reload (3.1s)
  ✓  54 [chromium] › test/app-project-lead.spec.js:1615:1 › failed take-back ACK (409 fence and missing acknowledged:true) retries until acknowledged:true settles (4.8s)
  ✓  55 [chromium] › test/app-project-lead.spec.js:1748:1 › bfcache pagehide and pageshow reopens draft controller cleanly in full chat and popup (667ms)
  ✓  56 [chromium] › test/app-project-lead.spec.js:1804:1 › receiving thread renders T5 structured handoff queued/sent attribution with exact literal body and URLs, and own project-lead literal [attached:] stays literal (1.1s)

  56 passed (57.1s)
```

### Hub and real HTTP handoff

`npm --prefix viewer test -- test/project-lead.test.js test/project-lead-known-paths.test.js test/app-uploads-archive.test.js test/protocol-rules.test.js`

```text
exit 0
1..197
# tests 197
# suites 0
# pass 197
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 72132.987145
```

### Machine file custody and sandbox read

`bash machine/test/run.sh machine/test/upload-source-integration.test.js machine/test/upload-source.test.js machine/test/project-lead.test.js`

```text
exit 0
1..30
# tests 30
# suites 0
# pass 30
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 4202.85258
```

### Combined handoff, lookup, and CLI

`npm --prefix viewer test -- test/project-lead.test.js test/project-lead-known-paths.test.js test/app-uploads-archive.test.js test/protocol-rules.test.js test/project-lead-handoffs.test.js test/project-lead-attachment-history.test.js test/project-lead-cli-attachments.test.js`

```text
exit 0
1..218
# tests 218
# suites 0
# pass 218
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 68715.462309
```

### Shared browser draft store

`npm --prefix viewer run test:browser -- test/project-lead-draft.spec.js`

```text
exit 0
  ✓  5 [chromium] › test/project-lead-draft.spec.js:114:1 › finishSend checks textVersion across round-trip edits and allows metadata-only sends (64ms)
  ✓  6 [chromium] › test/project-lead-draft.spec.js:136:1 › stale credential edit preserves latest safe text and scrubbed pause without raw secret (62ms)
  ✓  7 [chromium] › test/project-lead-draft.spec.js:153:1 › replaceUploaded updates in-flight capture when entry removed or updated elsewhere while preserving newer persisted version (64ms)

  7 passed (1.5s)
```

### Guide protocol checks

`npm --prefix viewer test -- test/protocol-rules.test.js`

```text
exit 0
1..78
# tests 78
# suites 0
# pass 78
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 135.99241
```

### C1 · Check Once Built

Passed on `3f2b3441891e4fc389e98aeaadba9c3fe48ee13c`. The test seeds a valid pre-upgrade paused draft with a scrubbed base and safe live edit, opens the popup first, then opens full chat in the same browser storage. Full chat displays the saved edit and pause warning. Send is disabled and Enter or submit makes no message request. The normal **Request private entry** action resolves the pause, and Send submits the exact expected safe text. The test is in `viewer/test/app-project-lead.spec.js:1384`.

`npm --prefix viewer run test:browser -- test/app-project-lead.spec.js --grep 'C1: legacy paused draft'`

```text
exit 0
  ✓  1 [chromium] › test/app-project-lead.spec.js:1384:1 › C1: legacy paused draft opened in popup first retains safe live edit and disabled Send in full chat until resolved (1.0s)

  1 passed (2.0s)
```

### Full run and later checks

The passing full run tested `40e258a10a0e651117554df443b2ec6e56b72572`. See [Full run after attempt 9](#full-run-after-attempt-9). The comparison commit is `16bca475165285b189c210b9c828c1637c15b5fe`.

## Known gaps / residual risks

The real HTTP handoff fixture uses the production Hub and MachineService, real file custody, and browser authentication. It seeds accepted source and target sent rows because the tmux and provider shims do not run actual agent turns. Delivery and receipt writers have separate focused regression coverage. The machine test read a real uploaded fixture with the installed Codex workspace-write sandbox.

The machine name guard reported two existing `viewer/pages/settings.js` lines in worker validation. I reproduced the same test and assertions in an isolated archive of the comparison commit. Full-run evidence will record this if the machine suite reports it.

## Remediation rounds

### Attempt 1 · Four gaps closed

Independent verification on `4c89fd893630efce952f3b1b60194d2b245a895a` found four gaps. Both verifiers passed C1. [Remediation briefs and verdicts](REMEDIATION-1.md) preserve their reports.

| Task | What changed | Focused verification |
|---|---|---|
| [T12](reports/T12.md) | Confirmed target Archive retains queued and delivered handoff metadata, attribution, and target-owned bytes. | 199 targeted Node tests and the archive browser regression passed independently. |
| [T13](reports/T13.md) | Both composers preserve the pending take-back ID through temporary access refusal. The hub supplies a definitive disposition for settled delivery, recent ACK, or missing recovery. | 199 targeted Node tests and 60 browser tests passed independently, including disconnect and settled-delivery cases on both surfaces. |
| [T14](reports/T14.md) | Conflict and credential actions compare their displayed snapshot within the shared draft transaction. Stale choices preserve newer recovered text, files and markers. Metadata-only updates allow the current choice. | The combined required browser and dedicated draft-store run passed all 68 tests independently. |
| [T15](reports/T15.md) | Prep for attachment selection uses the enabled Attach button and actual chooser. | All 56 browser tests at that revision and five repeats of the original failing case passed independently. |

Collin approved the Standard-tier GPT exception for remediation T12–T15 on card `3512327c-e3bb-4ce0-b4e8-c11cec1ef13d`. The exception applies to these builder launches.

C1 and the archive browser regression passed again on integrated commit `ea4f140ba6649b08914e98c8f60306218e790275`. C1 verifies the safe live edit, disabled Send and exact submitted text after the user resolves the pause.

```text
  ✓  1 [chromium] › test/app-project-lead.spec.js:1408:1 › C1: legacy paused draft opened in popup first retains safe live edit and disabled Send in full chat until resolved (1.1s)
  1 passed (2.3s)
  ✓  1 [chromium] › test/app-archive-handoff.spec.js:6:1 › archived structured handoff displays its literal body and target link (2.3s)
  1 passed (3.1s)
```

### Attempt 2 · Machine state directory alias

Both independent verifiers checked `32037e74f5c5a2ef7cdba6886249c633b73e9a8a`. The Spec suites passed with 30 machine, 199 viewer Node and 60 browser tests. Each verifier also passed the dedicated C1 check, nine draft and archive browser tests and 22 handoff, lookup and CLI tests. The picker-selected machine command found only the existing name-guard failure. Both reproduced the same test and the same two settings source lines at comparison commit `16bca475165285b189c210b9c828c1637c15b5fe`.

Both verifiers closed the first round’s four gaps. The GPT verifier found that a symlinked machine state directory makes Send and handoff reject valid files because the machine returns conflicting path representations. A direct-path control passed. [Remediation 2](REMEDIATION-2.md) records the reproduced gap and the T16 brief.

[T16](reports/T16.md) makes machine upload resolution return the same configured stored path that upload and handoff already record, following the existing opened-source safety checks. The independent machine run passed 31 tests, including direct and symlinked state paths, restart replay, and actual uploaded-file reads in the installed Codex workspace-write sandbox. The 200 hub tests passed. Both real HTTP custody variants passed, with accepted Send and handoff, persisted paths, exact target bytes after source removal and idempotent replay.

C1 passed on the integrated revision `442b964fb4941a8d6284ebb2df16d87384fd43e1` with the same dedicated command.

```text
  ✓  1 [chromium] › test/app-project-lead.spec.js:1408:1 › C1: legacy paused draft opened in popup first retains safe live edit and disabled Send in full chat until resolved (1.1s)

  1 passed (1.9s)
```

### Attempt 3 · Literal text in a queued file message

Both independent verifiers checked `973b8103612da9fd9fa96365b767fac3e22b2d2d`. C1, both T16 custody cases, the three Spec commands and the dedicated checks passed. The picker viewer suite passed 256 tests. Its selected machine files passed 1,213 tests, skipped one and reported the same baseline name-guard failure at the same two source lines. Both verifiers reproduced that comparison failure.

The GPT verifier identified a must-fix gap in ordinary project-lead use. A user-authored file message with the literal `[wc:project-lead]` prefix can be misattributed while queued and rejected by Take back. [Remediation 3](REMEDIATION-3.md) records the exact reproduction and T17 brief.

[T17](reports/T17.md) preserves exact literal user text and ordered files in both queued views and durable Take back. Genuine attributed handoffs and legacy card rows retain their attribution and queue restrictions. Both required gates were rerun on the follow-up revision `26f2d49ddaa9b6900fcc9bac7f506cc44335d8ba`. All 200 hub and 61 browser tests passed, including hub restart recovery, both disconnect cases, and the added legacy card regression. The browser fixtures seed the queued payload while the hub integration uses the actual upload and send routes. Collin authorized Standard GPT for this task after the Gemini quota recheck on card `15624c3a-aab6-4d34-b5db-5c025a3935fe`.

C1 passed on integrated revision `ef09659faca28fb38852bd2b17ff473e4551723c`.

```text
  ✓  1 [chromium] › test/app-project-lead.spec.js:1408:1 › C1: legacy paused draft opened in popup first retains safe live edit and disabled Send in full chat until resolved (1.1s)

  1 passed (2.2s)
```

### Attempt 4 · Exact delivered text in the popup

Both independent verifiers checked `8cc2c31e788835a5dc6f7321c43a05517b495d31`. The required browser, hub and machine gates passed with 61, 200 and 31 tests respectively. Both passed C1 and the T17 rechecks. The 60 picker-selected machine tests passed except for the same comparison-confirmed name-guard failure.

The GPT verifier found that delivered project-lead file messages preserve the exact body in full chat while the popup trims spaces and the final newline. Both views retain the attachment link. [Remediation 4](REMEDIATION-4.md) records the exact reproduction and the T18 brief.

[T18](reports/T18.md) preserves the exact delivered body in the popup, using the existing whitespace-preserving style and separate file link. The durable sent-row fixture failed on the popup’s exact-text comparison before the fix and passed afterward. The complete browser gate passed 62 tests independently. Collin’s card `d23dfe9d-f623-4866-82b1-519a38712914` authorized same-tier GPT when the selected provider quota pool blocks a remediation launch in this thread. The T18 log identifies the selected Antigravity third-party pool.

C1 and the exact delivered body regression passed on integrated revision `8f783e7b6610f84cc40b672eef5b058d498cfee9`.

```text
  ✓  1 [chromium] › test/app-project-lead.spec.js:1408:1 › C1: legacy paused draft opened in popup first retains safe live edit and disabled Send in full chat until resolved (1.4s)
  ✓  2 [chromium] › test/app-project-lead.spec.js:1828:1 › popup exact delivered text survives reload in both views (1.1s)

  2 passed (4.1s)
```

### Attempt 5 · Full-run browser remediation

Both verifiers passed C1 and the Spec commands on `288b4e858912ba86fd3a00949447e098195921f0` with 62 browser, 200 hub and 31 machine tests. Their focused rechecks passed, including exact sent text in the popup. The subsequent full run failed on popup focus and disconnect recovery assertions. [Remediation 5](REMEDIATION-5.md) records the exact nine-suite summary, comparison failure evidence and both briefs.

[T19](reports/T19.md) applies the original opener’s focus request when its project-lead draft becomes ready, with cancellation on later focus, switching or closure. The delayed-read regression reproduced the failure in Chromium and Firefox before the fix. All 86 tests in the assistant popup spec and all 62 Spec browser tests passed independently after it. [T20](reports/T20.md) keeps the simulated disconnect active until the test observes the refusal and reads the pending ID. The 62-test Spec browser gate and ten repeated checks passed independently.

C1 and both focused disconnect cases passed again on the integrated revision `70a0af6351d118a4eacb2476fdc5840a359f74a5`.

```text
  ✓  1 [chromium] › test/app-project-lead.spec.js:1408:1 › C1: legacy paused draft opened in popup first retains safe live edit and disabled Send in full chat until resolved (1.1s)
  ✓  2 [chromium] › test/app-project-lead.spec.js:1966:3 › full retains a committed take-back through project disconnect (985ms)
  ✓  3 [chromium] › test/app-project-lead.spec.js:1966:3 › popup retains a committed take-back through project disconnect (791ms)

  3 passed (4.0s)
```

### Attempt 6 · Structured user text at transcript parsing

Both independent verifiers checked `f449304cab17d71e35fb77cbc04418da2f591075`. C1, the three Spec commands, both previous full-run browser failure files, and the focused remediation checks passed. The single picker name-guard failure matched the comparison commit.

The GPT verifier identified a distinct transcript issue on both chat routes. A user file message starting with a literal role or context prefix could suppress a real reply or synthesize a false restart notice. [Remediation 6](REMEDIATION-6.md) records the exact report and T21 task. The failing files from the previous full run remain in the next verification brief.

[T21](reports/T21.md) matches eligible structured receipts to the transcript turn before interpreting control-like text. It preserves the exact body and attachment association, actual replies, authenticated visibility and ordinary context notices. Receipt identity and the display body participate in cache validity. The regression covers both HTTP chat routes after a warm read and checks private and replies-only publication, UUID-only matching, stale-cache changes and unchanged unstructured snapshot read counts. An independent rerun on `c04a1a546665b36dca1a3262e511356c14648718` passed 201 Spec hub tests and 224 connector, chat, transcript-tail, delivery and attachment history tests.

C1 passed after integration on `41084c1a5c079c23c3de4531bbdd437a89698357`. The next independent round retains both prior full-run retry files.

### Attempt 7 · Pi and Codex delivered transcript paths

Both verifiers checked `73406a9baa719b503436fca85fbb27efef948134` and passed C1 and both prior full-run browser files. The GPT verifier reproduced two provider-specific boundaries of the delivered transcript issue. Pi has no legacy send coordinate to use when reconciling its transcript, and Codex can drop a literal wrapper-shaped input before the shared renderer sees it. [Remediation 7](REMEDIATION-7.md) records the exact two reports, production paths and separate repair briefs. These form the second remediation of the delivered transcript gap.

[T23](reports/T23.md) retains a Codex wrapper-shaped turn only after a trusted structured send receipt matches. The neighboring genuine context stays private and delayed provider events can establish the user offset. All 202 Spec hub tests and 109 focused parser and cache tests passed independently on `dab240f65d3ea6943021723c24cf23c0d1fd5f95`.

[T22](reports/T22.md) reserves a private reference and exact payload for verified Pi file Sends and attributed handoffs before dispatch. A matching native row keeps the original body, files, and real reply while preserving genuine publication rules. An ambiguous historical native row and an independent durable receipt retain their separate identity. Cold/warm full and compact Hub integration exercises actual route admission, ordered downloads, retry, repeated sends, a verified handoff, literal text and duplicate records. Its Pi machine double writes the Hub’s emitted input to native JSONL. The independent rerun on `edc9261a3abbe801c743b774043e633857293a03` passed 202 Spec hub, 486 focused viewer, and 102 targeted machine tests. C1 passed again on integrated revision `a8f5bd3d8464552856eb18052ed2e110ddf33541`.

The comparison authority refused the T22 capture checkpoint on two identical calls. Its worker cohort has three bound report revisions, while the comparison authority expects one report for that attempt. The original capture remains ready and the stopped source worktree is retained. This is a comparison publication issue; the exact code revision and independent test evidence above remain identifiable.

### Attempt 8 · Pi editor transformation remains unresolved

The two independent verifiers checked `71d43b9424e0531c18ab21245a4669521693dec0`. C1, all three Spec commands, the earlier full-run browser failures and the checked-in provider tests passed. The GPT verifier additionally exercised actual Hub routes with the installed Pi editor between paste and native JSONL. When Pi trims leading whitespace or expands tabs, the exact matching guard rejects the transformed native row. The raw row can duplicate human text, expose the machine-local path or treat a literal prefix as a transcript control. An independent rerun on the feature branch reproduced both direct Send and ordinary-target handoff failures on full and compact reads.

The second remediation did not close the delivered transcript gap. [Remediation 8](REMEDIATION-8.md) records the evidence and the required lead decision. The first full run remains the failed run recorded in Remediation 5, and the next full run is pending.

### Revised plan · Pi editor delivery (T24)

Collin chose **Revise the plan** on card `8bc7e234-285e-4f48-8470-a6f2f36b3bef`. The Spec now has a Pi attachment delivery section (decision D7), and [T24](reports/T24.md) implements it. This closes the gap that attempt 8 left open.

The hub still saves the exact text it sends. Chat now normalizes that text and Pi's native row the way tmux and Pi's editor do, and binds them only when the row also carries that delivery's own private reference and the existing thread, machine, session and instance checks pass. Duplicate rows get no identity. Publication uses the saved payload's trailer hash, and known references are redacted from the whole public chat response. Old receipts stay readable without an identity.

`viewer/test/helpers/pi-editor.js` runs the editor from the installed Pi (1.5.2 here) and fails as blocked if Pi is missing or unsupported. The machine double writes what that editor submits, in both the direct Send and handoff route tests. The six direct Send and handoff cases run before the fix all failed, with exposed paths, lost replies and a false restart notice. The worker also ran the real Pi in a private tmux server against a local stub, and its native row equalled the helper's output.

The first attempt, `f2849d398`, was sent back because it added Pi name checks to shared chat code. `d00fe0e29` moves them behind the connector contract.

I ran these on the integrated commit `58f7b2e936766240e2d195574eab2af7a147ffc6` (code identical to the merge `0bfb75a2c`), except where the worker branch `d00fe0e29` is named. The code is the same in both.

| Check | Result |
|---|---|
| `npm --prefix viewer run test:browser -- test/app-project-lead.spec.js test/app-diagrams-uploads.spec.js test/app-take-back.spec.js` | 62 passed, including C1, exact popup text and both disconnect cases from Remediation 5 |
| `npm --prefix viewer run test:browser -- test/app-assistant-popup.spec.js` | 86 passed in Chromium and Firefox, including the popup focus case from Remediation 5 |
| C1 alone, `--grep 'C1: legacy paused draft'` | 1 passed |
| Spec machine command | 31 passed |
| `npm --prefix viewer test -- test/pi-project-lead-delivery.test.js test/pi-chat-coordinates.test.js` | 18 passed |
| Spec hub command, on `d00fe0e29` | 202 passed |
| Pi, connector, chat, tail, sent and publication tests, on `d00fe0e29` | 187 passed |
| Machine Pi and connector tests, on `d00fe0e29` | 73 passed |
| `bash machine/test/run.sh machine/test/name-guard.test.js`, on `d00fe0e29` | Reports only `viewer/pages/settings.js:2801` and `:2803`, as on the comparison commit |

The T22 comparison checkpoint is still held and its source worktree is kept. The full run was still pending at that point.

Residual risk: Pi reads a message that starts with `/` or `!` as a command, with or without attachments. That is Pi's own behavior and predates this change.

### Attempt 9 · Passed after two findings were settled

Both verifiers checked `a42bdc735a63f1f37b2ca3743a4092c10e7d0a91`. Each passed C1, the Spec commands (62 browser, 202 hub, 31 machine), the 86 assistant popup tests and the 18 installed Pi editor tests. Gemini returned PASS. GPT returned FAIL with two findings, kept verbatim in [Verification 9](VERIFICATION-9.md).

- The file path shown in the expanded details of Pi's own Read call is existing shared tool-step behavior, unchanged from the comparison commit. The lead confirmed that the Pi rule covers the delivery projection, and the Spec now says so.
- The hidden file message text in the full response's sent list needs a saved state the app never writes for attached files. It is in Accepted Risks. The recorded publication rules are unchanged.

### Full run after attempt 9

`bash test-support/full-run.sh <log-dir>` on `40e258a10a0e651117554df443b2ec6e56b72572`, which differs from the verified `a42bdc735` only in this plan's records:

```text
commit 40e258a10a0e651117554df443b2ec6e56b72572
suite viewer-browser exit 1 seconds 1864
suite viewer-node exit 1 seconds 579
suite machine exit 1 seconds 967
suite test-support exit 0 seconds 96
suite sensitivity exit 0 seconds 21
suite codex exit 0 seconds 65
suite install exit 0 seconds 361
suite sudo-helper exit 0 seconds 10
suite secret-helper exit 0 seconds 46
```

Four tests failed. Each also fails on the comparison commit `16bca475165285b189c210b9c828c1637c15b5fe` with the same error, in a separate clone, so the run passes. None of these test files changed on this branch.

| Failed test | Error in both | On the comparison commit |
|---|---|---|
| `viewer/test/background-network.spec.js:219`, failed late save cannot affect a new section visit (Chromium) | Line 233, expected `true`, received `false` | 6 of 60 repeats. The branch failed 5 of 60 |
| `viewer/test/app-follow-through-r19-check.test.js`, multi-repo member change refuses Check before offer | Line 175, `202 !== 422` | 9 of 76 runs under parallel load |
| `viewer/test/app-private-secret-card.test.js`, §3.7 Round 14 + HTTP handoff | Line 727, `500 !== 200` | Reproduced under parallel load, at least twice in 76 runs |
| `machine/test/name-guard.test.js`, tool names do not dispatch outside connectors | Only `viewer/pages/settings.js:2801` and `:2803` | Fails every time |

The two Node files passed three times in a row on the branch when run without parallel copies. Both Remediation 5 browser failures, C1 and the installed Pi editor tests passed in this full run.
