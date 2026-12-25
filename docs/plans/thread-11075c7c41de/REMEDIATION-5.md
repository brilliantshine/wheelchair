# Remediation 5 (verification attempt 5)

Verifier `wc-11075c7c41de-verifier-5` (gpt) checked `4ea8b81e6c2631dae3bfa75706d1ae1d22cd6a58`: FAIL. Remediation 1, 2 and 4 confirmed closed; Check Once Built #1 passed.

## Gaps, verbatim

1. GAP: Busy thread detail reads, Remediation 3 — A failed transcript refresh advances `history.as_of` even though the cached messages are unchanged. An isolated probe advanced the clock by five seconds, made the machine transcript read fail, and got the same single message with an `as_of` five seconds newer. The failed-read fallback updates `lastRead`, which the overview uses as the timestamp of the last successful read. (viewer/app/chat.js:363, viewer/app/project-lead-overview.js:162)
2. GAP: Busy thread detail reads — The history budget covers the cache proof but leaves decompression and JSON parsing outside the timer. The cache limits compressed bytes and the overview synchronously decodes the full entry before selecting recent messages. An isolated probe populated the cache through the normal compact chat route. The overview inflated a 130,611-byte entry to 42,647,999 bytes and returned 30 messages despite an injected 5 ms history budget. The call took 141 ms. (viewer/app/chat-cache.js:233, viewer/app/project-lead-overview.js:87, :109)

## Triage

- Gap 1: normal use, since a machine transcript read can fail on an ordinary network drop. It is a defect in the R3a fix for REMEDIATION-3 gap 2, so **this is the second fix attempt for that gap**. If it survives, it goes to the lead (rule: two fix attempts).
- Gap 2: **rare path**, recorded in PLAN.md Accepted Risks #3. Reaching the ten-second deadline would need a compact page of real chat that inflates to gigabytes. The crafted 42.6 MB body took 141 ms.

## R5a decisions

- `lastRead` stays as it is: it drives eviction (`viewer/app/hub.js:321`) and is touched by fallbacks.
- Add `provedAt` to transcript store entries in `viewer/app/chat.js` `sessionChatItemsWithProof`. It is set to `now()` exactly where the function returns `proved: true` after a machine response confirmed the entry. That covers the unchanged reply, an older-end reply, a tail append and a full parse, including entries newly stored with `provedAt` on the stored object. Fallbacks and other `proved: false` returns never set or advance it. The ended-session shortcut (`:221-230`) returns `proved: true` without a machine call, so it does not advance `provedAt` either; it only applies to ended sessions, which `as_of` ignores.
- In the overview, `as_of` is the oldest `provedAt` among the live lead sessions' store entries. It is left out when any of them lacks a finite `provedAt`. Status and `reason` are unchanged.
