---
slug: short-follow-up-cards
date: 2026-12-10
implemented-by: "Gemini / claude-sonnet-5-5 and GPT / gpt-6.1-terra, gpt-6.2-sol"
verified-by:
  - round: 1
    lane: GPT / gpt-6.2-sol
    checks: GPT and Gemini implementation
  - round: 1
    lane: Gemini / claude-opus-5-5
    checks: GPT and Gemini implementation
  - round: 2
    lane: GPT / gpt-6.2-sol
    checks: GPT and Gemini implementation with remediation 1
  - round: 2
    lane: Gemini / claude-opus-5-5
    checks: GPT and Gemini implementation with remediation 1
  - round: 3
    lane: GPT / gpt-6.2-sol
    checks: GPT and Gemini implementation with remediation 2
  - round: 3
    lane: Gemini / claude-opus-5-5
    checks: GPT and Gemini implementation with remediation 2
---

# Short follow-up cards completion report

The accepted tasks are T1–T6 in PLAN.md. The branch incorporates main at 7875a831261fefd03280ca3910ee531ab16d00a8. The two original saved worker branches still point to e50d57ed6 and 075471b1c. The resumed tasks reused their validated admission and rendering work and adapted it to current main.

## Spec coverage

| Spec item | Origin | Implemented at | Validated by |
|---|---|---|---|
| Phone split choice with the scope closed at 390 × 844 | This run | viewer/pages/thread.js:1822 | Approved closed preview and built capture |
| Phone split choice with the scope open at 390 × 844 | This run | viewer/pages/thread.js:1822 | Approved open preview and built capture |
| Answered desktop confirmation with the scope closed at 1024 × 768 | This run | viewer/pages/thread.js:1822 | Approved desktop preview and built capture |
| Short consequences and separate exact, wrapping scope | This run | viewer/pages/thread.js:1822, viewer/pages/assistant-popup.js:335 | Phone and desktop browser checks, T4 report |
| Both surfaces, native keyboard behavior, same-card redraw and page refresh, read-only scope, separate submit controls | This run | viewer/pages/thread.js:1822, viewer/pages/assistant-popup.js:335 | Both browser suites in Chromium and Firefox |
| Agent rules, user guide and page-facing API | This run | protocol/app/cards-lead.md:87, protocol/app/lead.md:70, docs/guide/stubs.md:11, viewer/app/API.md:127 | Protocol and machine gates |
| Browser validation and neighboring controls | This run | viewer/test/app-threads.spec.js:1753, viewer/test/app-assistant-popup.spec.js:177 | Browser validation below |
| Structured review accepts short copy and exact older inline copy | This run | viewer/app/card.js:350, viewer/app/follow-through-consent.js:187 | Scoped-offer and r21 tests |
| Ordinary follow-up uses fresh or same-thread referenced scope | This run | viewer/app/follow-through-consent.js:376, viewer/app/follow-through-consent.js:400 | Scoped-offer and repeat tests |
| New scope is server-bound to one affirmative option, with stored pre-upgrade decisions preserved | This run | viewer/app/card.js:377, viewer/app/follow-through-consent.js:454, viewer/app/follow-through-consent.js:477 | Scoped-offer, r19, r21, r25, and consent tests |
| Private exact typed context and matching receipt, with plan and fix classification preserved | This run | viewer/app/follow-through-consent.js:439, viewer/app/follow-through-consent.js:645, connectors/hub-common.js:33 | Scoped-offer checks 8–11 and compatibility gates |
| Confirmed usage interruption can transfer once independently of normal continuation budget | This run | viewer/app/follow-through.js:262, viewer/app/follow-through.js:283, viewer/app/follow-through-publication.js:182 | Check Once Built 7 and 8 |
| Exact addition target and saved text, eligible unopened thread only | This run | viewer/app/follow-through-consent.js:400, viewer/app/follow-through-consent.js:421, viewer/app/cards.js:652 | Scoped-offer and reservation tests |
| Frozen board group ID, rename, historical provenance and deleted-group behavior | This run | viewer/app/follow-through-consent.js:169, viewer/app/follow-up-children.js:18, viewer/app/boards.js:119 | r21, repeat and reservation tests |
| Exact five-field and current authority checks before a scoped child effect | This run | viewer/app/follow-through-consent.js:421, viewer/app/follow-through-consent.js:520 | Scoped-offer and repeat tests |
| Stable proposal and child IDs, serialized reservation and durable safe retry | This run | viewer/app/follow-up-children.js:18, viewer/app/follow-up-children.js:74 | Check Once Built 1 and 2 |
| Publication gates board, lists, peers, open and addition, and retires a deleted destination safely | This run | viewer/app/follow-up-children.js:31, viewer/app/follow-up-children.js:58, viewer/app/boards.js:119, viewer/app/routes.js:1035 | Check Once Built 4, 5 and 6 |
| Repeat message explains reuse, original placement stays readable, repeat completion links original card under current receipt | This run | viewer/pages/thread.js:1818, viewer/pages/assistant-popup.js:331, viewer/app/cards.js:724, viewer/app/follow-through-consent.js:586 | Check Once Built 1 and 3, browser cases, receipt rotation |
| Repeat admission proves a published or recoverable child and rechecks before applying | This run | viewer/app/follow-through-consent.js:324, viewer/app/follow-through-consent.js:376, viewer/app/cards.js:700 | Repeat evidence tests |
| Only scope display is public. Older options retain original prose unless their exact fields are structurally separate. | This run | viewer/app/follow-through-consent.js:232, viewer/app/follow-through-publication.js:182, viewer/app/chat.js:436 | Scoped-offer projection tests and the main-versus-candidate legacy probe |
| Targeted Node behavioral validation | This run | viewer/test/app-follow-up-scope.test.js:341, viewer/test/app-follow-up-repeat.test.js:76 | Named Spec commands and integrated Node run |
| Ordinary cards preserve existing button, typed, dismissal and withdrawal behavior and workflow routing | This run | viewer/pages/thread.js:1822, viewer/app/card.js:350, viewer/app/follow-through-consent.js:645 | Plain and scoped browser cases, named compatibility suites |
| Plain questions, plan/fix consent, mockup approval and package roadmap confirmation | This run | viewer/test/app-questions.test.js, viewer/test/app-follow-through-consent.test.js, viewer/test/app-gallery.test.js, viewer/test/app-packages.test.js | Named compatibility suites and browser validation |
| Changed role prompt and machine behavior | This run | protocol/app/lead.md:70, protocol/app/cards-lead.md:87 | Named four-file machine run |

## Deviations from plan

The approved disclosure state, ordering, scope text and answered choice are represented in all three comparison pairs. The built app uses its existing theme, navigation, composer and disabled-answer styling. Its desktop conversation column sits within the existing three-pane page. The phone open capture shows the keyboard focus ring. The test fixture shows a workspace-status error in its desktop sidebar. The card behavior under test passed.

## Routers

viewer/AGENTS.md now identifies the helper that owns durable reservation, placement and publication.

## Validation evidence

| Required check | Result on the integrated build |
|---|---|
| 1 | Pass. Interrupted the original after child persistence, restarted, retried and separately approved a repeat. The one original child and original stub card were reused. viewer/test/app-follow-up-repeat.test.js:104 |
| 2 | Pass. Restarted before group placement and recovered the same child in the exact approved group. viewer/test/app-follow-up-reservation.test.js:61 |
| 3 | Pass. Discarded the response after the durable link, restarted and replayed. The original card returned, and done required the receipt-bound link. viewer/test/app-follow-up-repeat.test.js:76 |
| 4 | Pass. Deletion before publication retired the unfinished child and its placement. New approval for another group produced one visible child. viewer/test/app-follow-up-reservation.test.js:80 |
| 5 | Pass. Paused the board read at its earlier placement snapshot and paused the creation after durable placement. The reserved child stayed hidden from board, list and peers and refused direct open or addition until publication. viewer/test/app-follow-up-reservation.test.js:104 |
| 6 | Pass. Exercised group deletion before and after publication. The deleted destination retired only the unpublished reservation. The published child stayed available for repeat reuse. viewer/test/app-follow-up-reservation.test.js:80, viewer/test/app-follow-up-repeat.test.js:76 |
| 7 | Pass. Replaced the lead after confirmed typed delivery. The successor got the exact answer and brief, the old receipt was refused, and the new receipt applied the exact scope to one child. viewer/test/app-follow-up-recovery.test.js:395 |
| 8 | Pass. Used the ordinary continuation, hit a verified usage hold, then launched the successor after expiry. A lost acknowledgment and restart preserved one recovery delivery, one public answer and one child. Queued stop and correction each beat the old approval. viewer/test/app-follow-up-recovery.test.js:498, viewer/test/app-follow-up-recovery.test.js:504, viewer/test/app-follow-up-recovery.test.js:552 |
| 9 | Pass. A brief quoting reserved markers was delivered exactly as private data. The receipt remained usable and public chat contained the ordinary answer only. viewer/test/app-follow-up-scope.test.js:341 |

The worker reports preserve per-task attempts and command evidence in reports/T1.md through reports/T6.md. The accepted worker gates were 409 Node checks for T1, 258 for T2, 252 for T3, 330 browser checks for T4, 78 protocol and 194 machine checks for T5, and 212 Node checks for T6. The merged viewer also passed 125 chat, storage and polling checks after the reservation merge.

The integrated build at `3a7dda983eab8c18178b0946926af27fab5af42c` passed these gates.

- Combined viewer Node checks covered all four new follow-up test files, the named r19, r21, r25 and protocol suites, lead succession and recovery, ordinary questions, consent, gallery, packages, board and polling. TAP summary: 702 tests, 702 passed, 0 failed, 0 skipped. The plan path included a decision-linked mode question. The fix path included scoped-card fix consent. The gallery path promoted and replayed the exact approved mockup snapshot. The package path allowed only the current roadmap confirmation and honored stopping.
- `npm --prefix viewer run test:browser -- app-threads.spec.js app-assistant-popup.spec.js --workers=4` ran all 330 tests in both configured browsers. Output: `330 passed (3.8m)`. The default-concurrency merged run stopped with signal 15 after 323 passing cases. The four-worker retry exercised the identical spec files and cases. The browser cases include an ordinary option press, own-words answer, and withdrawal.
- `bash machine/test/run.sh machine/test/service.test.js machine/test/package.test.js machine/test/assistant.test.js machine/test/name-guard.test.js` passed 194 tests with 0 failures.

`git diff --check` passed for the comparison with main.

### Full run and later checks

The required full run completed at `6fe4fe64206b8d98355d81185c724c74f1a01363`. All nine suites exited 0. Viewer Node passed 2,784 tests. Viewer browser passed 3,162 and skipped 57 across Chromium and Firefox. Machine passed 1,502 and skipped two. The retry ran with `TZ=UTC` so provider refill fixtures stayed within the same calendar day. The first run's midnight assertions reproduced on pinned main and passed in the retry. The framed-document case and the four feature-list cases also passed in the retry.

Raw logs are in `/tmp/wc-short-r3.ilAL3Q/full-9`. The full-run summary records the tested commit.

```text
commit 6fe4fe64206b8d98355d81185c724c74f1a01363
suite viewer-browser exit 0 seconds 1239
suite viewer-node exit 0 seconds 419
suite machine exit 0 seconds 720
suite test-support exit 0 seconds 78
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 18
suite install exit 0 seconds 85
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 34
```

## Known gaps / residual risks

The approved behavior refuses to reconstruct an incomplete historical result without verifiable original evidence. No gap was deferred at build acceptance.


## Remediation rounds


### Remediation 1

The first verifier round independently passed the named suites and all nine Check Once Built cases. The GPT verifier found a legacy choice that hid a timing condition and measured extra padding inside the expanded disclosure. The Gemini verifier passed the same revision. Both report and capture sets were checkpointed against the approved previews.

- Added regressions for “Only after the migration has been approved” and “subject to approval”. Before the fix, the focused legacy test failed because the public projection shortened the option with the only-after condition. After the fix, the scoped-offer and repeat suites passed 19 tests with zero failures.
- Removed the 8 px top padding inside the open disclosure on both surfaces. All 14 selected browser checks passed in Chromium and Firefox. The existing page theme, desktop pane layout and disabled empty-answer control retain their behavior.
- The same comparison worker launch returned hub unavailable twice and created no session. The sub-lead performed the in-scope remediation in the feature worktree using the existing Git service. Independent verification was restarted on the revised tip.


### Remediation 2

Both independent checks reproduced a case where the legacy projection hid timing or approval wording inside a sentence. The GPT check also reproduced an interrupted structured split that an independently approved repeat could not recover. Both verifier reports and preview sets were checkpointed.

- The focused regression run failed for the hidden “Migration approval is required before the follow-up can start” text and the interrupted structured review. The legacy guard now leaves the full choice visible when it contains an approval requirement or timing language anywhere in the concealed portion. Safe prose still gets the short choice and disclosure.
- Recovery can verify the saved structured review question and its accepted button press or typed classification, as well as an ordinary consent record. Both approval forms recovered the original child and stub card, completed placement by frozen group ID and let the separate repeat settle. The negative fixtures reject inconsistent original approval evidence. The verified readable group name survives a repeat of a structured offer originally submitted with the group ID.
- The scoped, repeat, reservation, r21 and consent suites passed all 78 tests on the remediation code. The two tasks were performed locally by the sub-lead in the same verifying phase where the comparison worker launch previously returned hub unavailable.


### Verification 3

Both verifiers checked 2349e3ead9d02ed9cf74d35530d0db8e428ddbd9 against main at 7875a831261fefd03280ca3910ee531ab16d00a8. Both passed the nine Check Once Built rows and named compatibility suites, including 33 scoped follow-up scenario tests and 330 browser tests across Chromium and Firefox. They confirmed that both forms of interrupted structured-split approval now recover the same child and that the previous reported legacy phrases remain visible. Both fresh approved-preview comparison sets were checkpointed.

Both verdicts were FAIL on the same remaining legacy prose condition defect. The GPT verifier found “The follow-up is on hold pending migration approval” hidden in both card states. Its isolated browser check exited 1 on the checked revision and 0 on main. The Gemini verifier independently found equivalent ordinary phrasings hidden on pending and answered cards. This is one surviving gap after two remediation attempts. The sub-lead referred it to the lead for a decision. PLAN.md remains verifying and the repository full run has not started.


### Remediation 3

Collin selected **Keep old wording visible** on decision card `78685515-6c95-4f18-a911-f4f70a7d564a`. The hub now derives a legacy disclosure only from a separately identifiable trailing canonical five-field block. An ordinary paragraph break leaves the full saved option visible in either card state. New structured scope still collapses, and legacy visibility creates no approval authority.

The isolated Chromium probe showed the same original approval condition visible on both main and the remediation candidate, and hidden on the prior candidate. The combined viewer validation passed 301 tests. The probe, results and coverage are recorded in REMEDIATION-3.md.


### Verification 4 and remediation

The independent report at `453a62d4f5be54c73a8301c7113d99848990a5ed` confirmed the legacy wording fix, both card states, separated exact fields, structured cards, all nine Check Once Built rows and all named compatibility tests. The browser retry passed all 330 tests with exit 0. All three approved preview comparisons were checkpointed. The requested second verifier was routed to the first verifier’s provider. The duplicate was stopped and its slot omitted.

The report found one stale user-guide source citation. The affected guide now points at the typed-answer context and the adjacent references to scope freezing and repeat evidence were refreshed. Preview differences in page chrome, empty-answer behavior and desktop pane styling follow the earlier triage. See REMEDIATION-4.md.


### Verification 5 and remediation

The independent verifier confirmed the three refreshed guide references and all behavioral checks, including the main-versus-candidate legacy probe and 330 browser cases. The mockup pairs were checkpointed. The verifier found that a one-line reduction in the API documentation had moved its Agents API entry off the line cited by the Agents guide. The API contract now explicitly records both affected card states and its original line count after the edited section. The guide citation again points to the Agents API entry. See REMEDIATION-5.md.


### Verification 6 and 7

The sixth-round report found a shortened review-cap citation. REMEDIATION-6.md records its correction and the reference audit. Both seventh-round verifiers passed at `a95e1f003feae4fd4a4a21c008519660a5f38557`. Their three approved visual comparisons were checkpointed together. They confirmed the main-versus-candidate browser probe, 330 browser tests each, all nine Check Once Built rows and the named compatibility suites.

The full run then identified a feature-list regression for ordinary threads without a reservation witness. R7-1 reads the publication snapshot only when a listed thread has that witness and still filters unpublished children. The isolated fix passed 16 checks. The full retry passed after fresh independent verification.


### Verification 8 and 9

Both eighth-round reports confirmed the feature-list correction. One identified a guide reference pointing at row construction instead of the archived-thread filter. REMEDIATION-8.md records the citation correction. Both ninth-round verifiers independently passed at `6fe4fe64206b8d98355d81185c724c74f1a01363`. Each confirmed the main-versus-candidate legacy probe, all nine Check Once Built rows, applicable compatibility, the 330-case Chromium and Firefox feature gate and the full-run retry commands.

The approved phone closed, phone open and desktop answered comparisons were checkpointed together in cohort `dc65addf-21d1-4963-b38c-5b46b7ccd807`. The reports are `afc5ed76-26d4-4ee6-b1de-d352b65ce66d` and `0ad5813c-aec6-44e6-af64-2184f03ad1a0`. No rare paths were accepted. The two saved worker branches remain at their original commits.

### Publication check after the message delivery merge

Independent verification passed at `f50c61b9e5d961119736784f2fa5458b14b0bdd3` against main `9b23fcf70bb016b0705cba95164135b37b3fdf99`. The 330 focused browser cases, scoped follow-up checks, and combined delivery checks passed. The full run covered the same commit.

One machine test failed on both revisions. `machine/test/name-guard.test.js` reported the same provider-name literals at `viewer/pages/settings.js:2801` and `:2803`. The branch does not edit that code. The other eight suites passed. The full browser suite passed 3,162 cases and skipped 57. Viewer Node passed 2,803.

Raw logs and `baseline.txt` are in `/tmp/wc-follow-up-publish-full.g9az22Wf`.

```text
commit f50c61b9e5d961119736784f2fa5458b14b0bdd3
suite viewer-browser exit 0 seconds 1248
suite viewer-node exit 0 seconds 406
suite machine exit 1 seconds 710
suite test-support exit 0 seconds 78
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 18
suite install exit 0 seconds 34
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 34
```
