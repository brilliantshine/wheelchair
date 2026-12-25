# Remediation 3 (verification attempt 3)

Verifier `wc-11075c7c41de-verifier-3` (gpt) checked `25e203a75d253ae3b35c59e431bfa1fd36d669c9`: FAIL.

## Gaps, verbatim

1. GAP: Check once built #1 — A cold overview can miss the ten-second transport deadline while waiting for the calling project lead's chat lock. An isolated probe received neither the waiting card ID nor the history marker after 10.1 seconds. Both returned immediately after the lock was released. Admission waits for that lock before either overview budget starts. (viewer/app/project-lead-actions.js:131)
2. GAP: Busy thread detail reads — The overview can report `history.status: "complete"` after a live transcript has advanced. In an isolated probe, a cached page contained `first message`. After the fake machine appended `second message` without a hub page poll, a fresh overview still returned only `first message` and marked the history complete. The next ordinary page read found both messages. The overview's proof checks whether the previously parsed object is still in hub memory, which does not establish whether the live transcript has advanced. (viewer/app/project-lead-overview.js:100, viewer/app/chat-cache.js:326)

## Triage

- Gap 1 is a **rare path** (realism.md): it needs the caller's own thread lock held for over ten seconds by another operation while that lead is mid tool call. The verifier produced it by holding the lock by hand. The plain `thread` read had the same admission wait before this change (inside the action fence as well). Recorded in PLAN.md Accepted Risks #1, round `verification-3`. No remediation.
- Gap 2 is normal use: a project lead asking about a busy thread nobody is viewing gets old messages labelled complete. The Spec requires freshness to be established before history is presented. It goes to remediation. This is the first fix attempt for this gap.

## R3a decisions

The live transcript cannot be checked without a machine transcript request. The machine's `known=` check rereads the whole file whenever the transcript changed (`machine/service.js:6216-6226`: a changed file gets a new `gen`, so the read starts at 0). That is the cold read the Spec forbids. So the overview does not probe the machine. Instead it reports exactly what it can prove:

- **Ended or no live lead.** When the proven cache entry's thread has no live lead session (the transcripts cannot advance), cached history keeps `status: 'complete'` (or `partial` when truncated, as today).
- **Live lead.** When it has at least one live lead session, cached history is `status: 'partial'` with `reason: 'as-of'`, and `as_of` is the ISO time the hub last read those transcripts. That is the oldest `lastRead` among the live lead sessions' entries in `hub.transcripts` (key `${thread.machine}/${session.name}`, see `viewer/app/chat.js:198-230`). `as_of` is left out when any of those entries is missing or has no numeric `lastRead`. The items are still returned, and `source` is kept.
- The byte-guard `partial` marking keeps `reason` and `as_of` when it applies on top.
- The `unavailable` paths are unchanged. No machine call, transcript read or new cache is added.
- Docs: the native-tool sentence in `protocol/app/project-lead.md` (the paragraph ending "or link the thread's `url`") says that recent messages from a thread with a live lead are marked partial with the time the hub last read them, and may be behind. `docs/guide/assistant-and-project-lead.md:77` says the same in plain words, and the overview `Source:` range on :79 is updated.
