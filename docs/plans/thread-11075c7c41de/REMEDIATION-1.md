# Remediation 1 — verification attempt 1 (FAIL)

Verifier: wc-11075c7c41de-verifier (gpt-6.2-sol), round dee98517-acb6-4294-8f53-8dc2d21e93d4, commit e9cc90055f798e7425af9cb29b3ed387d07a899c. No gap judged a rare path.

## Gap list (verbatim)

GAP: Check once built #1 — A cold overview can miss the ten-second deadline before its history timeout even starts. An isolated probe stalled the list status lookup and received neither the waiting card ID nor the missing-history marker by 10 seconds. Both appeared after the lookup was released. `listThreads` awaits its own status lookup before the overview’s separate two-second status budget. Hub admission also queues behind earlier project actions. [Overview] viewer/app/project-lead-overview.js:139 · [List status lookup] viewer/app/routes.js:1197 · [Project action fence] viewer/app/project-lead-fence.js:17

GAP: Busy thread detail reads — Validating a cached page can start a cold transcript or sent-spill read and fan out across every lead session. An isolated probe warmed the real compact page cache, evicted the parsed transcript cache, and observed the overview issue an unconditional `/transcript?tail=1` request before reporting history unavailable. The three-second race limits how long the caller waits. The validation work continues. viewer/app/project-lead-overview.js:93 · viewer/app/chat-cache.js:404 · viewer/app/chat-sent.js:26

GAP: Escalation in project chat — A real unconfirmed close can surface as the generic `Wheelchair tool unavailable` error. When the synchronous resolve relay returns 503, native dispatch throws before the close response shaper runs. The fixture covers an unconfirmed 200 and a spooled 202, while production resolve uses the synchronous path. machine/service.js:8652 · machine/lib/native/tools.js:638 · machine/test/project-lead-delegation.test.js:801

GAP: Busy thread detail documentation — The guide says the thread page “has the rest,” although the page can omit eligible pre-import rows. The overview payload itself correctly describes the page as showing the history available there. docs/guide/assistant-and-project-lead.md:77 · viewer/app/project-lead-overview.js:175

GAP: Existing project actions recovery handoff — The runbook places the authorization condition on the explicit machine restart after the install step. On systemd, `./install.sh` already restarts both the viewer and machine services. Authorization needs to precede that step. docs/plans/thread-11075c7c41de/COMPLETION.md:97 · install.sh:477

GAP: repo law CONTRIBUTING.md:43 — The change updates the project-lead guide entries and leaves the required guide index unchanged. Evidence: the pinned diff changes `docs/guide/assistant-and-project-lead.md` and `docs/guide/projects-and-tools.md`, with no change to `docs/guide/README.md`.

GAP: repo law CONTRIBUTING.md:112 — The default tests run an ungated multi-megabyte Unicode stress fixture and wait out the real three-second history timeout despite having an injectable budget. viewer/test/app-project-lead-parity.test.js:1221 · viewer/test/app-project-lead-parity.test.js:1301

## Tasks

| Task | Gaps | Owner | Boundary |
|------|------|-------|----------|
| R1a | 1, 2, 7 | worker (claude) | `viewer/app/project-lead-overview.js`, `viewer/app/project-lead-actions.js`, `viewer/app/routes.js` (`listThreads` option only), `viewer/test/app-project-lead-parity.test.js` |
| R1b | 3 | worker (claude) | `machine/lib/native/tools.js`, `machine/test/project-lead-delegation.test.js` |
| R1c | 4, 6 | worker (claude) | `docs/guide/assistant-and-project-lead.md`, `docs/guide/README.md` |
| — | 5 | sub-lead | `docs/plans/thread-11075c7c41de/COMPLETION.md` (plan document) |

### R1a decisions
- The overview stops waiting on `listThreads`' plan-status lookup. `listThreads(hub, lean, options)` gains `options.currentStatus(thread)` (default unchanged), and the overview passes a status lookup raced against its existing status budget, falling back to the record's last known status.
- `thread-overview` skips `project-lead-fence.withActionFence` (read-only, like memory actions), but still runs `memory.admittedAgent` under `hub.withThread(source.id)` and the same `runAction` checks.
- Cache validation uses only in-memory proofs: the entry is not expired, the current unlocked snapshot is the same frozen object as `entry.deps.threadRef`, and the existing `isDynamicProofCurrent` (`viewer/app/chat-cache.js:315`, exported) passes. It never calls `validateCachedEntry`, `sessionChatItemsWithProof`, `sentInputs` or `hub.call`. A failed proof is `stale`.
- Test hygiene: the Unicode stress fixture is scaled to just over the 450 KiB guard (well under 1 MB of input); the real default-budget wait is removed, and the defaults are asserted as constants instead.

### R1b decisions
- For the project-lead card shape only: a non-refusal HTTP failure (5xx, or any non-ok status not in the refusal list), a fetch timeout/abort, or an unparsable body returns `{ ok:false, status:'unconfirmed', card:<target or null>, delivery_id }` instead of throwing. Refusals keep their shape.
