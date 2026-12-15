---
slug: project-lead-hand-thread
date: 2026-12-14
implemented-by: "standard / gemini-4-hydrogen (T1–T7 workers); sub-leads claude-opus-5-5 (integration fixes)"
verified-by: []
---

# Completion Report — Hand a thread to the project lead

Written for a hostile reviewer: every claim checkable, no claim without evidence.

```yaml
verified-by: []
```

## Spec coverage

All rows are `this run` (Prior Work was empty). Line numbers are at the Remediation 4 tip (`1535bda4b` for code). Test counts in this table are from attempt 1; the later counts are under Remediation 1 to 4.

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| §1.1 Delegation owner, data shape, defaults, custom label | this run | `viewer/app/project-delegation.js:251` (`delegate`), `:475` (`publicForTarget`), `:513` (`cacheKeyForTarget`) | `viewer/test/app-project-delegation.test.js` (31/31) |
| §1.1 Write/privacy protection (`_project_delegations`, `_project_lead_notices` in `PRIVATE_KEYS`/`protectDestinationState`) | this run | `viewer/app/project-follow.js:15`, `:231`; `viewer/app/follow-through-publication.js` `PRIVATE_KEYS` | delegation tests |
| §1.2 Target-finish satisfaction predicates | this run | `viewer/app/project-delegation.js:89` (`isFinishSatisfied`) | delegation tests (activation `already_satisfied`) |
| §1.3 Activation transaction under `withFollowAndSourceLock`, unopened-stub 409, baseline replay | this run | `viewer/app/project-follow.js:176`; `viewer/app/project-delegation.js:251-407` | delegation tests |
| §1.3 Stop (scope check inside dest lock, pending cleanup, atomic finish notice) | this run | `viewer/app/project-delegation.js:408` (`stop`) | delegation tests |
| §1.3 Coupled retirement from unfollow/reconcile | this run | `viewer/app/project-delegation.js:228` (`onFollowRetired`), `viewer/app/project-follow.js:1327` | delegation tests; `app-project-follow.test.js` (18/18) |
| §1.3 Crash/restart: persisted state; existing recovery unchanged (empty-queue mid-turn recovery split off per D13) | this run | `dest._project_delegations` on the thread record | `app-project-follow-recovery.test.js` (12/12) |
| §1.4 CLI `delegate` / `stop-delegation` / `delegations` | this run | `viewer/app/wc.js:157`, `:201-215`; `viewer/app/project-lead-actions.js:253` | delegation tests (`wc.js` parsing case) |
| §2.1 `delegation_only` facts: offer, broken check, private_secret (generic label), plan_approved | this run | `viewer/app/project-follow.js:405`, `:414`, `:423`, `:432` | delegation tests |
| §2.2.1 Protocol v2 negotiation and gates | this run | `machine/service.js:2271`, `:4126-4130`; `machine/lib/lead-input.js:798` | `machine/test/project-lead-delegation.test.js`; machine suite |
| §2.2.2 Receipt contract both submit paths; machine fence mode | this run | `viewer/app/sessions.js:1732`, `:1752`, `:1801`; `machine/lib/lead-input.js:177` | machine delegation tests; `app-project-follow-delivery.test.js` (18/18) |
| §2.2.2 Machine route handling (strip/stamp `follow_update_submit_id`, session start/stop block) | this run | `machine/service.js:7817`, `:7842`, `:7995`, `:8058` | machine delegation tests |
| §2.2.2 Hub `followTurnScope` | this run | `viewer/app/project-follow-delivery.js:257` | delegation tests (fence suite) |
| §2.2.3 Hub enforcement: read-only set, delegated target actions, consult-reply block, card metadata strip, memory read | this run | `viewer/app/project-lead-actions.js:185-194`, `:265`; `viewer/app/consultation.js:106`; `viewer/app/cards.js:313`; `viewer/app/project-lead-memory.js:274` | delegation tests; `project-lead-memory.test.js` (8/8) |
| §2.3 `PAIR_LIMIT` single latch, reset on reply / re-delegation | this run | `viewer/app/assistant-actions.js:145-170` | delegation tests; `assistant.test.js` (39/39) |
| §3 `press start-thread` / `stop-and-restart` for project lead | this run | `viewer/app/threads.js:1173`, `:1342` | `app-project-lead-parity.test.js` (12/12) |
| §3 `dismiss` (system needs only, attribution, no `user_at`) | this run | `viewer/app/threads.js:1415-1427`; `viewer/app/project-lead-actions.js:400` | parity tests |
| §3 `open-stub`, `edit-stub`, `verification`, `live-restart`, `retry-delivery` | this run | `viewer/app/project-lead-actions.js:406-474`; `viewer/app/threads.js` `setVerification` | parity tests |
| §3 `start` / `save-idea` `--verification`, `--group` | this run | `viewer/app/assistant-actions.js:115-123`; `viewer/app/wc.js` `assistantRequest` | parity tests |
| §3 Collin-only blocks (`sudo`, `command`, `private_secret`, `reach`, `permit`) | this run | `viewer/app/project-lead-actions.js:495` | parity tests |
| §4.1 Machine `/v1/agent/session` for project lead; helper limited to hooks | this run | `machine/service.js:7787`, `:8058` | machine delegation tests |
| §4.2 Hub `sessionRequest` project-lead branch (start/list/stop, researcher only, current lead, fence) | this run | `viewer/app/sessions.js:4098-4121` | `app-project-lead-helpers.test.js` (11/11); `project-lead.test.js` (108/108) |
| §4.3 Helper launch body, borrowed checkout, no project tools | this run | `viewer/app/sessions.js:854-884`; `machine/service.js:1448`, `:2011-2012`, `:2135`, `:2636` | helpers tests; machine delegation tests |
| §4.3 Enforced read-only per provider; kimi/agy refused | this run | `connectors/codex/machine.js:577`; `connectors/claude/machine.js:384`; `connectors/pi/machine.js:221`; `connectors/agy/machine.js:303`; `connectors/kimi/machine.js:544`; hub placement filter `viewer/app/sessions.js:743`, `:767-776` (manifest `readOnlyHelper`) | machine delegation tests; helpers tests |
| §4.4 Visible researcher reply in project chat; stop with lead | this run | `viewer/app/sessions.js:1308`; `viewer/app/follow-through.js:146`; `viewer/app/project-lead.js:437` | helpers tests; `app-follow-through-publication.test.js` (49/49) |
| §5 Follows `delegation` field; Stop route | this run | `viewer/app/routes.js:1566-1592`, `:1593-1634` | `app-project-delegation-ui.test.js` (4/4); `app-project-follow-recovery.test.js` |
| §5 `/chat` `project_lead_delegation`, notices, cache key | this run | `viewer/app/chat.js:396`, `:557`; `viewer/app/chat-cache.js:364`, `:294`, `:476` | `app-chat.test.js` (96/96); delegation-ui tests |
| §5 Followed-threads dropdown badge + Stop; target banner + `.delegation-lead` link + Stop (D7 mockups) | this run | `viewer/pages/thread.js:26`, `:1287-1292`, `:5724-5742`; `viewer/pages/assistant-popup.js:221` | `app-project-lead.spec.js` (60/60); `app-assistant-popup.spec.js` (94/94) |
| §6 Protocol, routers, API, guide | this run | `protocol/app/project-lead.md`; `viewer/AGENTS.md`; `viewer/app/API.md`; `docs/guide/assistant-and-project-lead.md`, `docs/guide/README.md` | `viewer/test/protocol-rules.test.js`; T7 scout review |
| §7 Tests | this run | `viewer/test/app-project-delegation.test.js`, `app-project-lead-parity.test.js`, `app-project-lead-helpers.test.js`, `app-project-delegation-ui.test.js`, `machine/test/project-lead-delegation.test.js`, browser specs | below |

## Deviations from plan

- §4.3 / hub provider gating: the hub filters helper placement by a new connector manifest field `readOnlyHelper` (true for Codex, Claude, Pi; false for Antigravity, Kimi) rather than a provider list in `viewer/app/sessions.js`, because `machine/test/name-guard.test.js` forbids tool names outside `connectors/`. Behaviour matches the Spec.
- §4.2: `list` answers before the current-lead check; project-lead `stop` returns before the ordinary-thread gate checks (T6 choice, logged).
- §5: the app around the dropdown and banner keeps its existing layout and font where the mockups drew it differently: thread-list grouping, search and sort, the pop-up header, the thread header menu, the **Pinned** header and progress card, the documents panel and message bubbles. This branch changes none of them (`REMEDIATION-2.md`, gaps 6–9).
- §5: at 390px the phone banner title fits on one line in the app's font; the mockup's fallback font wraps it to two (`REMEDIATION-3.md`, gap 4).
- §1.1 / §2.3: the save hook clears a saved `limit_paused_at` inside `protectDestinationState`, after the saved state is restored and without the caller's `ALLOW_FOLLOW_WRITE` (`REMEDIATION-3.md`, gap 1).
- §5: the pop-up keeps its existing tab order (project lead, then Assistant) and header, which differ from the phone mockup; both are unchanged from the merge-base and outside §5 (`REMEDIATION-1.md`, gap 13).

## Routers

- `viewer/AGENTS.md`: added `app/project-delegation.js` (delegation state and lifecycle) to the file table.
- `connectors/README.md`: documents the new manifest field `readOnlyHelper`.
- No ownership moved between directories.

## Validation evidence

Run by the sub-lead on the integrated branch. Node and browser counts are `# pass`/`# fail` lines from each run.

At `714cd36d7` (T1–T6 merged), then `df489332f` and `07fb6bf82` for the files those commits touched:

```text
npm --prefix viewer test -- test/app-project-delegation.test.js          exit 0  # pass 31 # fail 0
npm --prefix viewer test -- test/app-project-follow.test.js              exit 0  # pass 18 # fail 0
npm --prefix viewer test -- test/app-project-follow-delivery.test.js     exit 0  # pass 18 # fail 0
npm --prefix viewer test -- test/app-project-follow-recovery.test.js     exit 1  # pass 11 # fail 1  (follows rows now carry delegation:null)
  -> after df489332f                                                     exit 0  # pass 12 # fail 0
npm --prefix viewer test -- test/assistant.test.js                       exit 0  # pass 39 # fail 0
npm --prefix viewer test -- test/project-lead.test.js                    exit 0  # pass 108 # fail 0   (at 9c10fecc1)
npm --prefix viewer test -- test/app-project-lead-parity.test.js         exit 0  # pass 12 # fail 0
npm --prefix viewer test -- test/app-project-lead-helpers.test.js        exit 0  # pass 11 # fail 0   (re-run after 07fb6bf82: 11/11)
npm --prefix viewer test -- test/app-project-delegation-ui.test.js       exit 0  # pass 4 # fail 0
npm --prefix viewer test -- test/app-chat.test.js                        exit 0  # pass 96 # fail 0
npm --prefix viewer test -- test/app-follow-through-publication.test.js  exit 0  # pass 49 # fail 0
npm --prefix viewer test -- test/project-lead-memory.test.js             exit 0  # pass 8 # fail 0
npm --prefix viewer test -- test/minimal-manifest.test.js                exit 0  # pass 2 # fail 0   (after 07fb6bf82)
bash machine/test/run.sh                                                 exit 1  # tests 1766 # pass 1763 # fail 1 # skipped 2
  not ok 730 - tool names do not dispatch outside connectors
    viewer/app/sessions.js:739 (HELPER_ELIGIBLE_PROVIDERS, this build) x3
    viewer/pages/settings.js:2801, :2803 (identical at merge-base 2265e1195)
  -> after 07fb6bf82: node --test machine/test/name-guard.test.js machine/test/connectors-contract.test.js
     # pass 11 # fail 1 ; remaining hits only viewer/pages/settings.js:2801, :2803 (pre-existing)
node connectors/export.js --check                                        exit 0
npm --prefix viewer run test:browser -- test/app-project-lead.spec.js    exit 0  60 passed (1.3m)
npm --prefix viewer run test:browser -- test/app-assistant-popup.spec.js exit 0  94 passed (3.1m)
```

At `0c2005f0b` (T7 merged plus doc fixes):

```text
node --test viewer/test/protocol-rules.test.js                           # pass 79 # fail 0
```

Check Once Built: the table is empty; no task-owned or sub-lead-owned rows.

### Full run and later checks

Pending: runs after independent verification passes.

## Known gaps / residual risks

- Mid-turn empty-queue crash recovery for delegated turns is split to its own thread (D13, stub `0513716d-04bd-4df1-a89e-8eadcb855d8f`).
- `machine/test/name-guard.test.js` "tool names do not dispatch outside connectors" still fails on two `viewer/pages/settings.js` lines (2801, 2803) that are identical at the merge-base `2265e1195`; not touched by this build.
- Hub helper-provider 400 is detected by matching balancer wait-reason text; an unexpected wait reason yields a wait instead of the 400 (the machine still refuses non-read-only providers).

## Remediation rounds

### Remediation 1

Attempt 1 on `46156cc78` failed (two verifiers). Gap list and triage: `REMEDIATION-1.md`. Gaps 1–12 are fixed; gap 13 is not a gap of this build (existing pop-up layout). Workers: `worker-11` (R1), `worker-12` (R2), `worker-13` (R3), all standard / gemini-4-hydrogen; the sub-lead fixed gap 8, two holes left in R2 (`d78106e51`) and the "Following" list line.

| Gap | Implemented at | Covered by |
|-----|----------------|------------|
| 1 credential projection | `viewer/app/project-lead-actions.js:148`, `viewer/app/project-lead-actions.js:157` | parity 13 |
| 2 duplicate facts | `viewer/app/project-delegation.js:337`, `viewer/app/project-follow.js:1602` | delegation 12, 13; project-follow R1-2 |
| 3 obsolete Check facts | `viewer/app/project-follow.js:194` | project-follow R1-4 |
| 4 `already_satisfied` | `viewer/app/project-delegation.js:334` | delegation 14 |
| 5 `upgrade_required` | `viewer/app/project-follow-delivery.js:324`, `viewer/app/project-follow-delivery.js:334` | follow-delivery R1-6, R1-7 |
| 6 Stop vs retry-delivery | `viewer/app/retry-delivery.js:63` | parity 14, 16 |
| 7 message-limit status | `viewer/app/project-delegation.js:134` | delegation 15 |
| 8 `verification: "default"` | `viewer/app/routes.js:1248` | parity 12 |
| 9 recovery press attribution | `viewer/app/succession.js:1067`, `viewer/app/threads.js:1174` | parity 15 |
| 10 Stop refresh | `viewer/pages/thread.js:1141`, `viewer/pages/assistant-popup.js:189` | project-lead and assistant-popup browser specs |
| 11 phone banner | `viewer/pages/thread.js:5730` | project-lead browser spec |
| 12 thread-list lines | `viewer/app/polling.js:41`, `viewer/app/routes.js:1199`, `viewer/pages/threads.js:138` | delegation-ui 5; project-lead browser spec |

Run by the sub-lead on the merged branch with R1–R3:

```text
app-project-delegation-ui.test.js      exit 0  # pass 5   # fail 0
app-thread-list.test.js                exit 0  # pass 8   # fail 0
app-polling-index.test.js              exit 0  # pass 26  # fail 0
app-polling-admission.test.js          exit 0  # pass 3   # fail 0
assistant.test.js                      exit 0  # pass 39  # fail 0
project-lead.test.js                   exit 0  # pass 108 # fail 0
app-project-delegation.test.js         exit 0  # pass 35  # fail 0
app-project-follow.test.js             exit 0  # pass 20  # fail 0
app-project-follow-delivery.test.js    exit 0  # pass 20  # fail 0
app-project-follow-recovery, -lead-parity, -lead-helpers, routes, app-snapshot   exit 0  # pass 95 # fail 0
protocol-rules.test.js                 # pass 79 # fail 0
test/app-project-lead.spec.js          exit 0  66 passed
test/app-threads.spec.js               exit 0  262 passed
```

On the R3 branch: `test/app-assistant-popup.spec.js` exit 0, 96 passed. After R2 merged: `app-lead-succession-init.test.js` 26/26.

`docs/guide/*` `Source:` references were remapped by script from `46156cc78`, and the handoff entry now describes the thread-list lines.

One rare path is recorded in PLAN.md Accepted Risks (verification-1).

### Remediation 2

Attempt 2 on `817b538f2` failed (one verifier). Gap list and triage: `REMEDIATION-2.md`. Gaps 1–5 are fixed by `worker-15` (R4, standard / gemini-4-hydrogen); gaps 6–9 are not gaps of this build. After the merge the sub-lead kept the "·" separator with its boundary note (`fb0c59f5a`).

| Gap | Implemented at | Covered by |
|-----|----------------|------------|
| 1 plan ready stops at approval | `viewer/app/project-follow-delivery.js:167`, `viewer/app/project-lead-actions.js:481`, `protocol/app/project-lead.md:201` | follow-delivery `formatUpdateText includes…`; delegation R4-2, and the enrolled-submit assertion |
| 2 saved limit marker | `viewer/app/project-delegation.js:142`, `viewer/app/project-follow.js:243` | delegation R4-3, R4-4 |
| 3 stale chat after Stop | `viewer/pages/thread.js:5700`, `viewer/pages/thread.js:6093` | project-lead browser spec |
| 4 long banner text | `viewer/pages/thread.css:43` | project-lead browser spec |
| 5 one cache-key rule | `viewer/app/project-delegation.js:508`, `viewer/app/chat-cache.js:364`, `viewer/app/chat-cache.js:476` | delegation-ui 4; delegation 20 |

Run by the sub-lead on the merged branch:

```text
app-project-delegation, -follow, -follow-delivery, -follow-recovery                 exit 0  # pass 91  # fail 0
app-project-delegation-ui, app-chat, -lead-parity, -lead-helpers                    exit 0  # pass 128 # fail 0
project-lead, assistant, protocol-rules                                             exit 0  # pass 226 # fail 0
test/app-project-lead.spec.js                                                       exit 0  70 passed
```

`docs/guide/*` `Source:` references were remapped by script from `817b538f2`.

### Remediation 3

Attempt 3 on `2ee6e821c` failed (one verifier). Gap list and triage: `REMEDIATION-3.md`. Gaps 2, 3, 5 and 6 are fixed by `worker-16` (R5, standard / gemini-4-hydrogen); gaps 1 and 4 are not gaps.

| Gap | Implemented at | Covered by |
|-----|----------------|------------|
| 2 long finish text in the lists | `viewer/pages/assistant-popup.css:93`, `viewer/pages/thread.css:499` | assistant-popup and project-lead browser specs |
| 3 phone dropdown header | `viewer/pages/assistant-popup.css:129` | assistant-popup browser spec |
| 5 one broken-Check rule | `viewer/app/follow-through-consent.js:123`, `viewer/app/project-follow.js:197`, `viewer/app/threads.js:1276`, `viewer/app/chat.js:476` | app-check-card 5 |
| 6 one Start-building rule | `viewer/app/project-follow.js:190`, `viewer/app/project-delegation.js:97` | delegation 8, 11 |

Run by the sub-lead, Node on the merged branch and browser on the worker branch (`0db13575b`, whose code is identical to the merge):

```text
app-project-delegation, -follow, -follow-delivery, -follow-recovery                              exit 0  # pass 91  # fail 0
app-chat, app-project-delegation-ui, -lead-parity, app-follow-through-publication                exit 0  # pass 166 # fail 0
app-check-card, app-follow-through-r19-check, project-lead, assistant, protocol-rules            exit 0  # pass 246 # fail 0
test/app-assistant-popup.spec.js test/app-project-lead.spec.js                                   exit 0  172 passed
```

`docs/guide/*` `Source:` references were remapped by script from `2ee6e821c`.

### Remediation 4

Attempt 4 on `3c12ac0bd` failed (one verifier). Gap list and triage: `REMEDIATION-4.md`. Its four gaps, and a fifth found by the sub-lead's sweep, are fixed by `worker-17` (R6, standard / gemini-4-hydrogen). After the merge the sub-lead tightened two tests and left-aligned the finish summary in the pop-up (`1535bda4b`).

| Gap | Implemented at | Covered by |
|-----|----------------|------------|
| 1 finish summary on the full page | `viewer/app/compact.js:45`, `viewer/app/compact.js:74` | delegation-ui 6; project-lead browser spec (real finish) |
| 2 notice labels | `viewer/pages/nav.js:19`, `viewer/pages/nav.js:20`, `viewer/pages/thread.js:2745`, `viewer/pages/assistant-popup.js:507` | assistant-popup and project-lead browser specs |
| 3 driven rows first | `viewer/app/routes.js:1590` | delegation-ui 7 |
| 4 one active-delegation rule | `viewer/app/project-delegation.js:130`, `viewer/app/project-delegation.js:181` | delegation 11, 15, 19, 20; follow-delivery R1-6, R1-7; delegation-ui 5 |
| 5 protocol recorded at start | `viewer/app/sessions.js:700` | project-lead `protocol negotiation…` |

Run by the sub-lead on the merged branch:

```text
app-project-delegation, -follow, -follow-delivery, -follow-recovery                                            exit 0  # pass 91  # fail 0
app-project-delegation-ui, -lead-parity, -lead-helpers, project-lead, assistant                                exit 0  # pass 182 # fail 0
app-chat, chat-search, app-handoff-ops, app-polling-index, -admission, app-thread-list, protocol-rules         exit 0  # pass 282 # fail 0
app-assistant-popup.spec, app-project-lead.spec (Chromium, Firefox)                                            exit 0  178 passed
```

An earlier run of the two browser specs had 12 failures, all 30-second Firefox timeouts, while another thread's load test was running (load average about 100 on 16 cores). The re-run above was on a quiet machine with the same code.

`docs/guide/*` `Source:` references were remapped by script from `3c12ac0bd`.

### Verification 5 and the full run

Attempt 5 checked `52253b29c`. Its report listed five gaps; none is left after triage, so the attempt passed:

- The stale `304` is a rare path: Stop has to save between a poll's last check and its reply, and the next poll returns the right state. It is in PLAN.md Accepted Risks (round verification-5).
- The four mockup differences are not gaps of this build, for the reasons in `REMEDIATION-2.md` and `REMEDIATION-3.md`: the dropdown, badges, banner and Stop controls match, and what differs is the app around them. Two details were new. The banner fills its column as in the mockup; the column is narrower because the app's own sidebar and documents panel are wider. The pop-up dropdown starts 16 px lower because the existing header has a two-line subtitle.

`bash test-support/full-run.sh` ran on `52253b29c`:

```text
commit 52253b29cd0775379bb9681427ee30fc641b8243
suite viewer-browser exit 1 seconds 1442
suite viewer-node exit 1 seconds 494
suite machine exit 1 seconds 822
suite test-support exit 0 seconds 81
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 19
suite install exit 0 seconds 91
suite sudo-helper exit 0 seconds 10
suite secret-helper exit 0 seconds 35
```

Three tests failed, one in each failing suite. All three were confirmed on the comparison commit with the same test and error, so the run passes:

```text
Full run on 52253b29cd0775379bb9681427ee30fc641b8243. Comparison commit 2265e1195339e4e425c2e4cf3ce7f60cf8015b8a.
Each failure was reproduced at the comparison commit, same test and same error:
1. machine: "tool names do not dispatch outside connectors" (viewer/pages/settings.js:2801, :2803). Fails every time.
2. viewer-node: "an initialized lead recovers dropped ready and its first completion from the offline bridge spool",
   "Timed out waiting for the first queued user input to settle". Load-dependent. 36 copies at once, 5 rounds each:
   comparison commit 8 of 180, this branch 8 of 180. Passes alone.
3. viewer-browser: app-mockups.spec.js:2537 (chromium), "page.waitForURL: Test timeout of 30000ms exceeded".
   Load-dependent. 24 workers, 240 repeats: comparison commit 31 timeouts. Passes 80 of 80 at normal load on each commit.
```
