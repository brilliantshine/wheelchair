---
slug: native-by-default
status: planning
created: 2026-12-25
---

# Agents without terminals, everywhere

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here.

## Open Questions

### Q4: Who hears about a stuck message first?
- **Context:** Today the alert goes to the user and a notice goes to the message's sender,
  which is told to leave it alone. The lead hears nothing, nothing escalates, and a native
  message that never starts raises no alert at all (W2, W6).
- **Options:** lead first, user only if the lead cannot clear it; both at once; user only
  with a later nudge to the lead.
- **Recommendation:** lead first. If the stuck agent is the lead itself, the user is told
  at once.

### Overlap with 2d9edbe33ea9 (Choose the starting branch): both change how agents are admitted
- **Context:** That thread is in verification and edits `machine/lib/native/selection.js`,
  `documents.js`, `edit.js` and `special.js`, mainly how multi-repo groups are compared.
  This plan changes enrollment in the same files.
- **From that lead (branch at edf42ba4b, not merged, no date; one fix waits on Collin):**
  `enrolled()` and how a project gets listed are unchanged there. Member records now carry
  base branches that can change while a lead is live, so groups must be compared with its
  `sameRepositories` (alias, path, order, group id, primary), never as whole objects or in a
  digest. Covered by `machine/test/native-providers.test.js`, `native-runner.test.js`,
  `base-switch.test.js` and `viewer/test/app-round-start.test.js`.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | Two native mappers were told to run `wc.js` commands their session has no token for; one stopped its work over it | Whether role instructions must match native tools before native becomes the default | no | |
| W2 | The missed-message notice goes to the user and the message's sender, not the lead, and the queue watchdog stays quiet while that alert is open | Who acts, and after how long | no | |
| W3 | Multi-repo groups need one exact member list per machine | How every group can be covered without a config edit | no | |
| W4 | The shell grant is not the only way to run a command. A native lead or sub-lead without it still has `wheelchair_screen run`, which on Linux starts any command as the local user in the thread worktree and is wrapped only for a sandboxed Codex session (`machine/lib/screen.js:236-253`, `machine/lib/screen.js:3`, `connectors/codex/machine.js:455`); checked in source by the lead | Q1 must state the real boundary. Decide whether screens follow the same grant, and say so to Collin when Q1 is asked | yes | Settled by D2 and D3 |
| W5 | Native agents cannot switch accounts in place (`machine/service.js:2755`) | What a usage limit does to a native agent, now that every project depends on it | no | |
| W6 | A native message that never starts stays pending with no alert or lead notice (`machine/lib/native/lead.js:113`) | The stuck-message rule must cover native delivery, not only terminals | no | |
| W7 | The enrollment list is read once at startup, and older unbound sessions use it as identity (`machine/lib/native/selection.js:25`) | How "every project" replaces the list without breaking those sessions | no | |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Plan depth is thorough | A mistake could stop agents starting on every install | user |
| D2 | Terminal-free agents keep the access terminal agents have today, in every project, with no per-project approval and no new off switch | Terminal agents already run as the local user without prompts by default, so this adds nothing new; asking per project would stall work in existing projects. Replaces the IDEA.md non-goal that wrongly treated this access as extra. A session set to a narrower mode keeps that mode | idea-change |
| D3 | Screens need no separate rule (closes W4) | With D2 a lead that can run a screen command already has the same access through its shell | defaulted |
| D4 | A thread already in terminals keeps them, helpers included, until its lead restarts; any lead restart moves it to terminal-free. New threads are terminal-free at once | Nothing running is interrupted, and Restart lead moves a thread sooner. Requires admitting terminal children of a live terminal lead, which required native refuses today | user |
| D5 | Every role runs terminal-free on every platform and provider, in single and multi-repo work and in both build modes. Workers and verifiers get the same command access in their own checkout that terminal ones have, so none depends on the Linux sandbox | Follows from D2 and IDEA.md's "every agent"; the refusals in MAP.md's matrix are missing grants, not provider limits | defaulted |
| D6 | When a terminal-free agent still cannot start (for example an outdated agent program), Wheelchair says what is wrong and how to fix it and does not fall back to a terminal | IDEA.md, What good looks like; a silent fallback is the problem being fixed | defaulted |

## Spec

Not written yet.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

None yet.

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log
