---
slug: thread-6797facb6cb2
date: 2026-12-22
implemented-by: gpt-6.2-sol
verified-by:
  - round: 2
    lane: claude-opus-5-5
    checks: gpt-6.2-sol on d4904a3a6d8784a34cb84286730ab5c0132f6657
  - round: 3
    lane: claude-opus-5-5
    checks: gpt-6.2-sol on 61cde4e65dc65e33c9c7e7c517050706ba7a3255
---

# Completion Report — Recover messages when a helper stops

Approval `e44f0388-20da-5e91-c1e8-5510cb2a5d51`, bound plan revision `6a34f54aa5fd11fb7b794968e07fcf6ebf1ea735`. Coverage follows active S4, Validation and Check Once Built 4.

## Spec coverage

| Spec item | Origin | Implemented at | Validated by |
|---|---|---|---|
| Resolve same-thread destination, refuse post-exit sends, preserve admitted replay, require exact stop evidence and resume the still-running launch | this run | `viewer/app/cards.js:551`, `viewer/app/sessions.js:4740`, `viewer/app/sessions.js:5020`, `machine/service.js:3246`, `machine/service.js:5678` | `viewer/test/app-hub-delivery.test.js:1666`, `viewer/test/app-queue-watchdog.test.js:313`, `machine/test/service.test.js:1068` |
| Capture queued and late internal entries in order, with distinct legacy identity, delivery evidence and proven card links | this run | `viewer/app/helper-recovery.js:65`, `viewer/app/cards.js:837`, `viewer/app/sessions.js:1560` | `viewer/test/app-hub-delivery.test.js:1666`, `viewer/test/app-queue-watchdog.test.js:375` |
| Reconcile private ownership and notices, authenticate settlement and link decisions or handoffs with an exact receipt | this run | `viewer/app/helper-recovery.js:50`, `viewer/app/helper-recovery.js:184`, `viewer/app/helper-recovery.js:219`, `viewer/app/helper-recovery.js:289`, `viewer/app/hub.js:425`, `protocol/app/cards.md:349` | `viewer/test/app-hub-delivery.test.js:1726`, `viewer/test/app-queue-watchdog.test.js:375`, `viewer/test/app-queue-watchdog.test.js:446`, `viewer/test/app-queue-watchdog.test.js:512`, `machine/test/native-runner.test.js:655` |
| Show recovery in agent details and use private delivery for helper queue and exit notices | this run | `viewer/app/sessions.js:4796`, `viewer/app/agents.js:193`, `viewer/pages/agents.js:756` | `viewer/test/app-agents-decks.spec.js:21`, `viewer/test/app-queue-watchdog.test.js:446`, the planning and spontaneous-exit fixtures recorded in `reports/T5.md` |
| Update the thread guide and index | this run | `docs/guide/threads.md:108`, `docs/guide/README.md:18` | Script-driven source audit and index link check |
| Extend existing delivery and watchdog fixtures for the approved scenarios | this run | `viewer/test/app-hub-delivery.test.js:1666`, `viewer/test/app-hub-delivery.test.js:1726`, `viewer/test/app-queue-watchdog.test.js:313`, `viewer/test/app-queue-watchdog.test.js:375`, `viewer/test/app-queue-watchdog.test.js:446`, `viewer/test/app-queue-watchdog.test.js:512` | Approved viewer command and adjacent lifecycle checks |

## Deviations from plan

No scope deviation. Native agents without a shell use authenticated equivalents of the CLI recovery commands. Confirmed planning retirement and unexpected exits with no recovery items continue to send their established private starter notices.

## Routers

`viewer/AGENTS.md` lists the module that owns stopped-helper detection, private custody and settlement. Existing directory ownership stays in place.

## Validation evidence

On `0f6e2dff4e0f0007487b2d4be033ce90b42a9517`, I reran the approved viewer gate and native runner suite:

```text
npm --prefix viewer test -- test/app-queue-watchdog.test.js test/app-hub-delivery.test.js test/app-quiet.test.js test/app-archive-confirmed.test.js test/protocol-rules.test.js
# tests 238
# pass 238
# fail 0

node --test machine/test/native-runner.test.js
# tests 87
# pass 87
# fail 0
```

The lead's ordinary card send to a busy sub-lead was admitted. After the exact stop, replay returned the existing receipt. A fresh send received HTTP 409 naming the helper, without a queue entry or a dismiss-only warning. The busy-queue fixtures verified private read and settlement after owner replacement, a late saved result, distinct equal-text entries, and one durable handoff across retry.

On the integrated revision `cd41e47cb59e08c9d8f67408b65d49b7d90399fa`, I ran:

```text
node --test machine/test/service.test.js
ok 81 - failed and unknown legacy helper stops preserve the original message-start chain
# tests 165
# pass 165
# fail 0

npm --prefix viewer test -- test/app-agents.test.js test/app-internal-agents.test.js
# tests 32
# pass 32
# fail 0

npm --prefix viewer run test:browser -- --project=chromium test/app-agents-decks.spec.js --grep 'shows private recovery only'
1 passed
```

**Check Once Built 4 passed.** The authenticated machine Stop handler returned pending for a failed kill and an unavailable roster, carrying the original launch coordinates. The original session remained ready with its active chain, pending submit and tool operation. An exact `running:true` observation matched the original launch. The original attempt accepted the transcript for `original-turn` after one Enter, with no stopped verdict or stopped timestamp from either failed Stop. The subsequent confirmed Stop still cleared the original submit and tool state.

The guide audit checked 1,357 source references, restored 63 moved references, checked 41 explicit source anchors and resolved the index link. I repeated the audit against the final hub source and adjusted the citations for the two guide answers affected by the private exit-notice fix.

### Adjacent lifecycle checks

On an isolated copy of `cd41e47cb59e08c9d8f67408b65d49b7d90399fa` with the exact T5 fixture diff through `3f7cc74557661736bece0f312691ba603691e5fe`, I ran:

```text
npm --prefix viewer test -- test/app-comparison-fallback.test.js test/app-hub-planning-typing.test.js test/app-hub.test.js test/app-project-lead-helpers.test.js test/app-session-meta.test.js
# tests 154
# pass 154
# fail 0
```

Confirmed planning retirement and spontaneous sub-lead exit delivered the private starter notices and kept their text out of chat. Existing verifier omission, builder retry and replacement, researcher stop, and reviewer lifecycle assertions passed.

### Full run and later checks

Independent verification pass 2 reported PASS on `d4904a3a6d8784a34cb84286730ab5c0132f6657`. Both Spec commands passed independently (165 machine and 238 viewer checks). The adjacent and agent detail Node checks passed (186). The picker found only whole suites. The sandbox could not nest two native-runner checks, and the host ran all 87 on the pin successfully. The comparison commit contains both older round-named fixture files noted by the verifier. No new test file was added.


Independent verification pass 3 reported **PASS** on `61cde4e65dc65e33c9c7e7c517050706ba7a3255`. Claude Opus 5.5 ran both Spec commands (165 machine and 238 viewer checks), the six repaired viewer lifecycle files (80 checks), and the five repaired machine files (267 passes and one existing Openbox skip). The verifier also passed the four targeted remote stream launches and the three native recovery/profile checks it could run in the isolated copy.

On that same pin the starter ran the picker and the retry set on the host. The viewer selection passed 1,802 checks across 75 files. The machine selection passed 470 checks across 17 files, with one existing Openbox skip. Chromium and Firefox passed 206 checks across the five browser files, including the prior chat-stability timeout. The host selection also covered the full native-runner and remote planning files that exceeded the isolated verifier's command limit.

Passing full run on the verified pin, using the repository's content-addressed cache and four Node and browser workers:

```text
commit 61cde4e65dc65e33c9c7e7c517050706ba7a3255
suite viewer-browser exit 0 seconds 0
suite viewer-node exit 0 seconds 34
suite machine exit 0 seconds 0
suite test-support exit 0 seconds 46
suite sensitivity exit 0 seconds 0
suite codex exit 0 seconds 0
suite install exit 0 seconds 0
suite sudo-helper exit 0 seconds 1
suite secret-helper exit 0 seconds 0
```

Later focused checks: none. The exact verified commit above is the revision reported in the build result. The later documentation commit records this evidence.

## Known gaps / residual risks

The carried check used the real authenticated stop handler with fake tmux and Claude transcript evidence. The suite did not kill a live provider session.

## Remediation rounds

### Round 2 — Full run follow-up

The first verifier hit a namespace limit in an extra command. The second verifier passed on the same pin. The first host full run then failed:

```text
commit d4904a3a6d8784a34cb84286730ab5c0132f6657
suite viewer-browser exit 1 seconds 707
suite viewer-node exit 1 seconds 290
suite machine exit 1 seconds 197
suite test-support exit 0 seconds 77
suite sensitivity exit 0 seconds 0
suite codex exit 0 seconds 0
suite install exit 0 seconds 1
suite sudo-helper exit 0 seconds 0
suite secret-helper exit 0 seconds 0
```

Failed commit and next picker base: `d4904a3a6d8784a34cb84286730ab5c0132f6657`. Independent comparison commit: `83b0aee826bc7c1d4bea2f7b8399d81e19cb4b14`.

- T6 owns the confirmed-stop lifecycle differences in `viewer/test/app-kimi-hub.test.js`, `app-ended.test.js`, `app-hub-runtime.test.js`, `app-post-verify.test.js`, `app-message-start.test.js`, and `app-restart-routing.test.js`. Those six existing files produced 11 failures on the pin and passed on the comparison commit. Preserve unexpected exit semantics and the existing cancellation, reply, and restart entry points. Correct test doubles that make an exact stop unobservable or expect a superseded public helper warning.
- T7 owns the fixture failures in `machine/test/service.test.js`, `screen.test.js`, `win-service.test.js`, `kimi-turns.test.js`, and `session-compaction.test.js`. The pin reproduced eight failures during an isolated rerun and the comparison commit passed all equivalent fixtures. The new service check passed in isolation. Give its paste observation enough deterministic time while preserving all Check 4 assertions.
- T8 owns four mapper and designer start failures in `viewer/test/app-planning-remote-single.test.js`. The pin reproduced HTTP 503 where the comparison commit passed. The stream role tool list is constrained by the production role profile and launch fixture.
- The host full run recorded a Chromium-only visibility timeout for `#card-history-239` in `viewer/test/app-chat-stability.spec.js`, “an anchored reader can jump to latest after a multi-page append.” The named case passed on the pin and comparison commit when rerun with Chromium alone. Include the browser file in the new verification and require the next full run.

Retry commands for the next verification:

```bash
npm --prefix viewer test -- test/app-kimi-hub.test.js test/app-ended.test.js test/app-hub-runtime.test.js test/app-post-verify.test.js test/app-message-start.test.js test/app-restart-routing.test.js test/app-planning-remote-single.test.js
node --test machine/test/service.test.js machine/test/screen.test.js machine/test/win-service.test.js machine/test/kimi-turns.test.js machine/test/session-compaction.test.js
npm --prefix viewer run test:browser -- test/app-chat-stability.spec.js
```

Accepted remediation revisions:

| Task | Revision | Independently repeated checks |
|---|---|---|
| T6 | `182289d06d8667b97e1b0f81aeac77dcd7cae883` | 80 lifecycle checks and 238 approved viewer checks passed. Exact unexpected exit preserves the ended status. Explicit Stop retains the stopped status. |
| T7 | `fb7a1add671105a8190fe98983b23c00109f2836` | 267 machine checks passed with one existing Openbox skip. Check 4 passed with the actual authenticated Stop and an adequately budgeted fake pane observation. |
| T8 | `cd97a479f3cb8b93f3e643842a5915656753fc80` | 87 native-runner checks and 22 remote planning checks passed. Exact existing mapper and designer tool profiles were restored. |

The complete 45-case chat stability browser file passed on both the original pin and the comparison revision when run separately. The original failed run remains recorded above. The final full run covers the repaired candidate.

### Round 3 — Isolated timeout retry

The first full run on the repaired pin completed with one viewer Node failure. `app-native-pilot.test.js`, “scratch thread creates a native lead with native children,” timed out at its 90-second test limit. Both isolated runs of the entire file then passed all three checks, on the pin and comparison commit. A second full run on the unchanged pin reran the file in 33 seconds and passed all nine suites. No source or fixture changed between those full runs.

```text
commit 61cde4e65dc65e33c9c7e7c517050706ba7a3255
suite viewer-browser exit 0 seconds 301
suite viewer-node exit 1 seconds 167
suite machine exit 0 seconds 61
suite test-support exit 0 seconds 47
suite sensitivity exit 0 seconds 0
suite codex exit 0 seconds 0
suite install exit 0 seconds 0
suite sudo-helper exit 0 seconds 0
suite secret-helper exit 0 seconds 1
```
