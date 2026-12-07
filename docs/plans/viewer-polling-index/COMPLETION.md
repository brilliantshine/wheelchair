---
slug: viewer-polling-index
date: 2026-12-07
implemented-by: "standard (gpt-6.1-terra), integration (gpt-6.2-sol)"
verified-by:
  - round: 1
    lane: "gpt / gpt-6.2-sol"
    checks: "standard gpt-6.1-terra and integration gpt-6.2-sol"
  - round: 2
    lane: "gpt / gpt-6.2-sol"
    checks: "standard gpt-6.1-terra and integration gpt-6.2-sol"
  - round: 3
    lane: "gpt / gpt-6.2-sol"
    checks: "standard gpt-6.1-terra and integration gpt-6.2-sol"
  - round: 4
    lane: "gpt / gpt-6.2-sol"
    checks: "standard gpt-6.1-terra and integration gpt-6.2-sol"
---

# Completion Report — Fix viewer polling disk thrash

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| 1. Compact, read-only projection in existing order | this run | `viewer/app/polling.js:6`, `viewer/app/hub.js:287`, `viewer/app/state.js:777` | Scale and legacy-payload dispatches; nine-route baseline comparison |
| 1. Startup seed and durable-write, delete, and invalidation boundaries | this run | `viewer/app/state.js:392`, `viewer/app/state.js:537`, `viewer/app/state.js:567` | Snapshot suite, including one seed read and concurrent save/delete; seeded at-scale fixture |
| 1. Closed-admission reconciliation and per-file identity | this run | `viewer/app/state.js:248`, `viewer/app/state.js:734` | Snapshot batch tests and Check Once Built 1 in both State and HTTP dispatch |
| 1. Missing or malformed input, failed enumeration and stale work | this run | `viewer/app/state.js:279`, `viewer/app/state.js:292`, `viewer/app/state.js:745` | Snapshot absence and failure drain tests; dispatch change matrix |
| 2. Threads, Agents, Features, Boards and ancillary polling | this run | `viewer/app/routes.js:432`, `viewer/app/routes.js:957`, `viewer/app/agents.js:176`, `viewer/app/views.js:40`, `viewer/app/boards.js:55`, `viewer/app/views.js:213`, `viewer/app/assistant.js:28`, `viewer/app/project-lead.js:136` | All eight dispatches in one scale fixture; route suites |
| 2. Status, progress, Agents, session fallback and joins | this run | `viewer/app/status.js:91`, `viewer/app/agents.js:77`, `viewer/app/views.js:238`, `viewer/app/routes.js:993` | Agents, Features, Board and captured response checks; scale package, Needs, public steps and hidden-session assertions |
| 2. Lean legacy fields, public history, provider, slug and status persistence | this run | `viewer/app/routes.js:972`, `viewer/app/routes.js:1019`, `viewer/app/hub.js:290`, `viewer/app/views.js:64`, `viewer/app/views.js:192` | Snapshots, imported history, legacy public field and lock-held route cases |
| 2. Remote reply validation and publication under the thread lock | this run | `viewer/app/remote-plan.js:41` | Six replies through Threads dispatch across the throttle; stale guarded reply discarded |
| 2. Full-list payload and scoped authoritative reloads | this run | `viewer/app/routes.js:957`, `viewer/app/routes.js:972`, `viewer/app/routes.js:1011` | Full scale dispatch, all three external overlap cases, and captured-list save |
| 3. Coalesced ordered full snapshots and bounded pending work | this run | `viewer/app/state.js:248`, `viewer/app/state.js:710` | Two enumerations for overlapping requests and intervening writes, plus failure drain |
| 3. Eight actual body reads across scans and persistence | this run | `viewer/app/state.js:206`, `viewer/app/state.js:478`, `viewer/app/state.js:509`, `viewer/app/state.js:652` | Cross-path admission and injected body-read failure/recovery |
| 3. Four authoritative list updates and lock ordering | this run | `viewer/app/state.js:211`, `viewer/app/hub.js:296`, `viewer/app/views.js:78`, `viewer/app/views.js:181`, `viewer/app/remote-plan.js:45` | Settings lock with 12 requests, and a fifth thread persisting while four others are locked |
| 3. Full-cache byte and entry bounds and hot entry reuse | this run | `viewer/app/state.js:172`, `viewer/app/state.js:381`, `viewer/app/state.js:668` | Snapshot suite and scale fixture cache limits; direct hot entry remains a hit after both passes |
| 4. Instrumented startup and representative polling payloads | this run | `viewer/test/app-polling-index.test.js:28`, `viewer/test/app-polling-index.test.js:320` | 160 files, 35,930,705 bytes; steady dispatch and deferred reply counters below |
| 4. External freshness, malformed recovery and overlap | this run | `viewer/test/app-polling-index.test.js:166`, `viewer/test/app-polling-index.test.js:211`, `viewer/test/app-polling-index.test.js:272`, `viewer/test/app-snapshot.test.js:1514` | External add/edit/delete full cases, compact edit overlap and same-size/mtime body changes |
| 4. Full scale work, failures and contention | this run | `viewer/test/app-polling-index.test.js:113`, `viewer/test/app-polling-index.test.js:387`, `viewer/test/app-polling-admission.test.js:45` | 255 full body reads across two passes, causal cross-path admission, retained update bounds |
| 4. Targeted checks and ownership documentation | this run | `viewer/AGENTS.md:19`, `viewer/AGENTS.md:24` | Viewer suite, picker-selected machine files and guide source-reference remap |

## Deviations from plan

None. The scale test runs the actual session-brief startup sweep with its thread-work
and notice seed callbacks. Its isolated fixture skips unrelated startup chores and timers.

## Routers

`viewer/AGENTS.md` documents the State polling interface, the update bound and the
projector. Shifted source references in the guide now point to their current lines.

## Validation evidence

The integrated viewer command included the seven named viewer files plus
`test/app-polling-index.test.js` and `test/app-polling-admission.test.js`.

```text
# peak=8; saturated at update=1 poll=1 full=6; full admitted after poll release=7; legacy actual reads=2; full requested=8; active after drain=0
# eligible updates=12; authoritative threads loaded while settings held=4; persisted=12; recovery=success
# locked=4; fifth persisted before release=1; deferred persisted after release=4
# fixture bytes=35930705; unchanged body reads=0; directory reads=2; stat calls=321; cache entries=1; cache bytes=224803
# full passes=2; cold bodies first=159 pending=96; measured body reads=255
# reply rounds=2; replies=6; background directory reads=0; background body reads=0; guard write body reads=2
# tests 111
# pass 111
# fail 0
# cancelled 0
# skipped 0
```

The named machine guard passed on its own. The picker added
`machine/test/switch-http.test.js`. The supervised run of both files reported:

```text
1..17
# tests 17
# suites 0
# pass 17
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 7233.873433
```

The picker also selected the viewer Node and browser suites through its fallback.
The pre-push full run covers both after independent verification. An isolated
before/after dispatch comparison matched all eight polling payloads and unqualified
Threads, including a legacy saved field named `_polling`.

**Check Once Built 1 — passed.** The test pauses an active reconciliation after
the affected file has been checked, completes an external edit, and starts another
request before releasing the first. The first response contains the old title, and
the later response contains the edited title. Both the direct State test
(`viewer/test/app-snapshot.test.js:1456`) and the HTTP test
(`viewer/test/app-polling-index.test.js:211`) passed.

## Known gaps / residual risks

None identified in the approved scope. Measurements are from isolated fixtures.

## Remediation rounds

### Remediation 1

The first verifier checked `e13fbc2dacc58f38ea57443b3adeb10d9ee370de`.
The targeted commands passed. An independent comparison against main found that
the lean Threads response dropped an explicit `asides: null`. The projector
now preserves a saved null and distinguishes it from an absent property. Public
aside arrays still omit seed context (`viewer/app/polling.js:13`,
`viewer/test/app-polling-index.test.js:248`).

The freshness fixture now proves equal device, inode, size and nanosecond mtime
before checking the edited response. A scratch negative control that removed
ctime comparison returned the old title (`viewer/test/app-polling-index.test.js:272`).
A separate scratch control raising body admission to 16 failed the shared
admission test.

The integrated command
`npm --prefix viewer test -- test/app-polling-index.test.js test/app-polling-admission.test.js`
reported:

```text
# tests 12
# pass 12
# fail 0
# cancelled 0
# skipped 0
```

### Remediation 2

The second verifier passed on `698d5476f710ee927620d00a98b8e71a16ccb659`.
Before the queued full run acquired its lock, the starter reproduced two
outdated test doubles in the Agents question and Features slug fixtures. Both
failures were absent on the main comparison commit. The fixtures now send
actual compact projections (`viewer/test/app-questions.test.js:69`,
`viewer/test/app-slug.test.js:137`). The queued run was cancelled before any
suite started.

`npm --prefix viewer test -- test/app-questions.test.js test/app-slug.test.js`:

```text
# tests 16
# pass 16
# fail 0
# cancelled 0
# skipped 0
```

### Remediation 3

Verification on `ade043a9141331e58ceb2943fdec5160ddf33428` ran 1,474
implementation-selected viewer Node tests. The package detail fixture was the
only failure. It synthesized an export on a second snapshot read that the
compact list eliminated. An independent probe confirmed a real handoff still
returns 404 at the remaining authoritative snapshot.

The existing fixture now commits the handoff immediately before that snapshot.
It also retains its independent late-chat rejection and sibling package state
checks (`viewer/test/project-lead.test.js:1107`). The starter re-ran
`npm --prefix viewer test -- test/project-lead.test.js`:

```text
# tests 101
# pass 101
# fail 0
# cancelled 0
# skipped 0
```

## Final verification and full run

The fourth verifier passed on `bd94911bc8ac691e7342b48e996443faf7f506a8`.
The package handoff probe observed the committed marker and returned 404 before
chat. The verifier also passed Check Once Built 1 with both a direct external
edit and a direct deletion. The implementation picker passed 1,474 viewer Node
cases and 17 machine cases. The selected browser file passed all 122 tests
when rerun in isolation at its default timeout.

The starter's pre-push full run recorded:

```text
commit bd94911bc8ac691e7342b48e996443faf7f506a8
suite viewer-browser exit 1 seconds 1016
suite viewer-node exit 0 seconds 263
suite machine exit 0 seconds 681
suite test-support exit 0 seconds 78
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 14
suite install exit 0 seconds 36
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 34
```

The single nonzero suite reported 2,777 browser passes and one Chromium
failure. In `viewer/test/browser.spec.js:2158`, “no drawn arrow's line passes
through either box it connects, over every committed graph” exceeded its
30-second test timeout. The verifier reproduced that same Chromium test
failure with `Test timeout of 30000ms exceeded.` at comparison commit
`b5a18f17a1ffee19c474666bf0eb84d30bd7b5a2`. Its isolated rerun of the picked
browser file passed on the verified commit. The full run meets the repository's
baseline-failure rule. The full viewer Node suite passed 1,868 tests, and the
full machine suite passed 1,322 tests. No rare paths were accepted.
