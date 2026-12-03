---
slug: project-lead-server-stalls
date: 2026-12-03
implemented-by: standard / gpt-6.1-terra (T1, T2), light / gpt-6-luna (T3)
verified-by:
  - round: 1
    lane: claude / claude-opus-5-5
    checks: gpt / gpt-6.1-terra, gpt-6-luna
    verdict: PASS
---

# Completion Report — Stop Project Leads from Stalling the Server

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|---|---|---|---|
| 1. Pre-built cross-project redaction matcher & cooperative-yield async `clean` (`viewer/app/project-lead-actions.js`) | this run | `viewer/app/project-lead-actions.js:9-19` (`containsTrimmedUrl`), `viewer/app/project-lead-actions.js:46-52` (`forbiddenList`, `outsideUrlList`, `containsOutside`), `viewer/app/project-lead-actions.js:53-77` (shared `sliceStart`, async `clean` with 10ms `setImmediate` yields), `viewer/app/project-lead-actions.js:94-105` (async `cleanGroups`, `cleanItems`) | `node --test viewer/test/project-lead.test.js` (194/194 across targeted suite) |
| 2. Lock-safe snapshot reads, non-blocking refresh persistence, and lock-free `routes.listThreads` (`viewer/app/hub.js`, `viewer/app/views.js`, `viewer/app/routes.js`) | this run | `viewer/app/hub.js:51`, `viewer/app/hub.js:178-183` (`isThreadLocked`, `scheduleBackground`), `viewer/app/hub.js:199-206` (`withTranscriptRead`), `viewer/app/hub.js:223-232` (`readSnapshot(id, { locked = true })`), `viewer/app/hub.js:424-447` (`Hub.chat` wrapper with `runningHandoffOps` serialization, post-read recheck, single `handoffStatusAt` update); `viewer/app/views.js:64-82` (`recordSlug` worktree check & deferred persistence, exported at `:230`), `viewer/app/views.js:151-168` (`readStatusLocked` `!record.slug` guard), `viewer/app/views.js:170-180` (`currentStatus` deferred persistence); `viewer/app/routes.js:875-917` (lock-free `listThreads` with `{ include }` and package member refresh) | `node --test viewer/test/app-snapshot.test.js viewer/test/app-handoff.test.js viewer/test/app-thread-list.test.js viewer/test/project-lead.test.js` |
| 3. Scoped, cached, minimal-field, cooperative-yield reads (`viewer/app/assistant-actions.js`, `viewer/app/packages.js`) | this run | `viewer/app/packages.js:79` (`ownedHere(t)` in package coordinator `include`); `viewer/app/assistant-actions.js:47-93` (`readSnap` fallback, `cleanVal`, scoped `routes.listThreads(..., { include })`, post-snapshot `policy.include` recheck, open-card cleaning, held-lock slug status target, `last_status` redaction, lead-only queue key/name redaction, post-chat `policy.include` recheck, reverse tail loop for 30 surviving `human`/`assistant`/`context` items) | `node --test viewer/test/project-lead.test.js viewer/test/assistant.test.js viewer/test/app-packages.test.js` |
| 4. Lock-free `chat()` reads, parallel transcript reads, and ended-session TTL revalidation (`viewer/app/chat.js`) | this run | `viewer/app/chat.js:45-75` (`endedCheckedAt` `WeakMap`, `ENDED_REVALIDATE_MS = 30_000`, `ended = session.live === false && Boolean(session.ended_at)`), `viewer/app/chat.js:136-168` (`chat`, `chatWithSnapshot`, `Promise.all` lead transcript reads, `readSnapshot(..., { locked: false })`, `views.recordSlug`, `views.currentStatus`) | `node --test viewer/test/app-chat.test.js viewer/test/app-handoff.test.js` |
| 5. User-guide `Source:` citation maintenance (`docs/guide/threads.md`, `docs/guide/sudo.md`, `docs/guide/projects-and-tools.md`, `docs/guide/pull-requests.md`) | this run | `docs/guide/threads.md:45` (`viewer/app/routes.js:894` -> `921`), `docs/guide/sudo.md:23` (`viewer/app/chat.js:150` -> `159`), `docs/guide/projects-and-tools.md:31` (`viewer/app/assistant-actions.js:70` -> `96`), `docs/guide/pull-requests.md:43` (`viewer/app/hub.js:101` -> `102`) | Script-driven difflib remap & line-text verification against merge-base `36d36010fa707ba6c8a6d412af6474cf1663c595` (`docs/plans/project-lead-server-stalls/reports/T3.md`) |

## Deviations from plan

None.

## Routers

None — this change moved no ownership and no router named a file whose role changed.

## Validation evidence

Targeted validation command run after T2 (covering all 8 suites from `PLAN.md` Validation):

```text
$ node --test viewer/test/project-lead.test.js viewer/test/assistant.test.js viewer/test/app-chat.test.js viewer/test/app-thread-list.test.js viewer/test/app-snapshot.test.js viewer/test/app-handoff.test.js viewer/test/app-packages.test.js machine/test/name-guard.test.js
...
# Subtest: HTTP list poll can finish while a large project read is scanning
ok 194 - HTTP list poll can finish while a large project read is scanning
  ---
  duration_ms: 17552.481954
  type: 'test'
  ...
1..194
# tests 194
# suites 0
# pass 194
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 34377.21578
```

Guide citation verification run in T3 (`docs/plans/project-lead-server-stalls/reports/T3.md`):

```text
docs/guide/threads.md: `viewer/app/routes.js:921` (prior cited line 894)
  OLD 36d36010fa707ba6c8a6d412af6474cf1663c595 viewer/app/routes.js:894:
  NEW HEAD viewer/app/routes.js:921:     const threads = await listThreads(hub, url.searchParams.get('view') === 'list');
docs/guide/sudo.md: `viewer/app/chat.js:159` (prior cited line 150)
  OLD 36d36010fa707ba6c8a6d412af6474cf1663c595 viewer/app/chat.js:150:     !card.replaced && card.kind === 'command' && card.state === 'starting' ? { ...card, starting_fresh: typeof card.starting_at === 'number' && (hub.now ? hub.now() : Date.now()) - card.starting_at < 10_000 } :
  NEW HEAD viewer/app/chat.js:159:     !card.replaced && card.kind === 'command' && card.state === 'starting' ? { ...card, starting_fresh: typeof card.starting_at === 'number' && (hub.now ? hub.now() : Date.now()) - card.starting_at < 10_000 } :
docs/guide/projects-and-tools.md: `viewer/app/assistant-actions.js:96` (prior cited line 70)
  OLD 36d36010fa707ba6c8a6d412af6474cf1663c595 viewer/app/assistant-actions.js:70:       const thread = await hub.createThread({ project: input.project, machine: input.machine, message: `[wc:assistant] ${input.message}`, _assistant_title: input.title ?? input.message, _initial_lane: 'up_next' });
  NEW HEAD viewer/app/assistant-actions.js:96:       const thread = await hub.createThread({ project: input.project, machine: input.machine, message: `[wc:assistant] ${input.message}`, _assistant_title: input.title ?? input.message, _initial_lane: 'up_next' });
docs/guide/pull-requests.md: `viewer/app/hub.js:102` (prior cited line 101)
  OLD 36d36010fa707ba6c8a6d412af6474cf1663c595 viewer/app/hub.js:101:     await require('./auto-merge.js').reconcile(this);
  NEW HEAD viewer/app/hub.js:102:     await require('./auto-merge.js').reconcile(this);
```

## Known gaps / residual risks

All residual risks are recorded in `PLAN.md` Accepted Risks (6 rare-path entries from review rounds 3–9).

## Verification and full run

### Cross-family verification (round 1)

- Verifier: `wc-2c7fde8ed5bd-verifier` (`claude / claude-opus-5-5`, `--not-provider gpt`), checking commit `b24e001efbd114399afd9256135b4d01abfbf1e9` against comparison/picker base `36d36010fa707ba6c8a6d412af6474cf1663c595`.
- Verdict: `VERDICT: PASS` (0 gaps, 0 rare paths added during verification).
- Verifier checks: Spec validation command (`194/194` pass), picker `viewer/test` 58-file command (`1009/1009` pass), picker `machine/test/name-guard.test.js` (`2/2` pass).

### Pre-push full run (`test-support/full-run.sh`)

Run on verified commit `b24e001efbd114399afd9256135b4d01abfbf1e9` with `TMPDIR=/var/tmp WHEELCHAIR_NODE_CONCURRENCY=3` (`/tmp` tmpfs was at 100% capacity from unrelated sessions):

```text
commit b24e001efbd114399afd9256135b4d01abfbf1e9
suite viewer-browser exit 1 seconds 1515
suite viewer-node exit 0 seconds 356
suite machine exit 0 seconds 302
suite test-support exit 0 seconds 39
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 17
suite install exit 0 seconds 40
suite sudo-helper exit 0 seconds 10
```

All 7 non-browser suites exited 0 (`2436` passed, `47` skipped, `7` failed in `viewer-browser`). Every one of the 7 `viewer-browser` failures was confirmed already on main at comparison commit `36d36010fa707ba6c8a6d412af6474cf1663c595` in a clean detached clone with the exact same test name and error:

1. `[chromium] › test/app-asides.spec.js:51:1 › archiving makes all aside controls read-only and hides creation controls` — `Test timeout of 30000ms exceeded.` / `Error: page.unrouteAll: Target page, context or browser has been closed` (`app-asides.spec.js:87:15`).
2. `[chromium] › test/app-hidden-tabs.spec.js:79:1 › an aside poll pauses while hidden, and a closed aside is not polled on show` — `Test timeout of 30000ms exceeded.` / `<button type="button" class="group-toggle" aria-expanded="true">…</button> from <nav class="col-list" aria-label="Threads">…</nav> subtree intercepts pointer events` (`app-hidden-tabs.spec.js:94:57`).
3. `[chromium] › test/app-threads.spec.js:959:5 › phone › S4: a double tap sends one press, and a card answered elsewhere shows answered with no error` — `Expected pattern: /You picked Not quite/`, `Received string: " Answered"` (`app-threads.spec.js:968:51`).
4. `[chromium] › test/background-rendering.spec.js:285:3 › Features groups Needs you and the stages into two panels at 1280px` — `Locator: locator('.v-group')`, `Expected: 8`, `Received: 9` (`background-rendering.spec.js:291:142`).
5. `[chromium] › test/background-rendering.spec.js:285:3 › Features groups Needs you and the stages into two panels at 390px` — `Locator: locator('.v-group')`, `Expected: 8`, `Received: 9` (`background-rendering.spec.js:291:142`).
6. `[firefox] › test/background-rendering.spec.js:285:3 › Features groups Needs you and the stages into two panels at 1280px` — `Locator: locator('.v-group')`, `Expected: 8`, `Received: 9` (`background-rendering.spec.js:291:142`).
7. `[firefox] › test/background-rendering.spec.js:285:3 › Features groups Needs you and the stages into two panels at 390px` — `Locator: locator('.v-group')`, `Expected: 8`, `Received: 9` (`background-rendering.spec.js:291:142`).

## Remediation rounds

None.
