---
slug: native-by-default
status: planning
created: 2026-12-25
---

# Stuck agents get going again without Collin

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here.

## Open Questions

None open. The recovery design is being drafted.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | Two native mappers were told to run `wc.js` commands their session has no token for; one stopped its work over it | Whether role instructions must match native tools before native becomes the default | no | Out of this plan (D14) |
| W2 | The missed-message notice goes to the user and the message's sender, not the lead, and the queue watchdog stays quiet while that alert is open | Who acts, and after how long | no | To settle in the recovery Spec |
| W3 | Multi-repo groups need one exact member list per machine | How every group can be covered without a config edit | no | Out of this plan (D14) |
| W4 | The shell grant is not the only way to run a command. A native lead or sub-lead without it still has `wheelchair_screen run`, which on Linux starts any command as the local user in the thread worktree and is wrapped only for a sandboxed Codex session (`machine/lib/screen.js:236-253`, `machine/lib/screen.js:3`, `connectors/codex/machine.js:455`); checked in source by the lead | Q1 must state the real boundary. Decide whether screens follow the same grant, and say so to Collin when Q1 is asked | yes | Settled by D2 and D3 |
| W5 | Native agents cannot switch accounts in place (`machine/service.js:2755`) | What a usage limit does to a native agent, now that every project depends on it | no | To settle in the recovery Spec |
| W6 | A native message that never starts stays pending with no alert or lead notice (`machine/lib/native/lead.js:113`) | The stuck-message rule must cover native delivery, not only terminals | no | To settle in the recovery Spec |
| W7 | The enrollment list is read once at startup, and older unbound sessions use it as identity (`machine/lib/native/selection.js:25`) | How "every project" replaces the list without breaking those sessions | no | Out of this plan (D14) |
| W8 | Terminal-free Codex needs 0.178.0 (`connectors/codex/native.js:9`); the install in the problem report runs 0.171.0, so its GPT agents would stop starting after the switch | The switch must update agent programs first or say what to update before it takes effect | no | Out of this plan (D14) |
| W9 | In the incident screenshot the held message sits in the Codex input box, typed but not sent, although Wheelchair retries Enter by itself | Why the Enter retry gave up; fix that cause as well as the recovery | yes | To settle in the recovery Spec |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Plan depth is thorough | A mistake could stop agents starting on every install | user |
| D2 | Terminal-free agents keep the access terminal agents have today, in every project, with no per-project approval and no new off switch | Terminal agents already run as the local user without prompts by default, so this adds nothing new; asking per project would stall work in existing projects. Replaces the IDEA.md non-goal that wrongly treated this access as extra. A session set to a narrower mode keeps that mode | idea-change |
| D3 | Screens need no separate rule (closes W4) | With D2 a lead that can run a screen command already has the same access through its shell | defaulted |
| D4 | A thread already in terminals keeps them, helpers included, until its lead restarts; any lead restart moves it to terminal-free. New threads are terminal-free at once | Nothing running is interrupted, and Restart lead moves a thread sooner. Requires admitting terminal children of a live terminal lead, which required native refuses today | user |
| D5 | Every role runs terminal-free on every platform and provider, in single and multi-repo work and in both build modes. Workers and verifiers get the same command access in their own checkout that terminal ones have, so none depends on the Linux sandbox | Follows from D2 and IDEA.md's "every agent"; the refusals in MAP.md's matrix are missing grants, not provider limits | defaulted |
| D6 | When a terminal-free agent still cannot start (for example an outdated agent program), Wheelchair says what is wrong and how to fix it and does not fall back to a terminal | IDEA.md, What good looks like; a silent fallback is the problem being fixed | defaulted |
| D7 | When an agent does not start on a message, its lead is told at once. The user gets a card only if it is still stuck a few minutes later, or at once if the stuck agent is the lead | The lead can check or replace the agent without the user, which is what ended the reported stall. Applies to terminal and native delivery (W2, W6) | user |
| D8 | Overlap with 2d9edbe33ea9: keep the plan as it is. That thread is changing how multi-repo groups are compared in `machine/lib/native/selection.js`, `documents.js`, `edit.js` and `special.js`; this plan builds on it, bringing it in once merged, and compares groups only by its `sameRepositories` rule (alias, path, order, group id, primary), never whole member objects or in a digest. Its lead named `machine/test/native-providers.test.js`, `native-runner.test.js`, `base-switch.test.js` and `viewer/test/app-round-start.test.js` as the coverage. (overlap card 718eaae3-951b-2804-4e4a-dad41a9eae94) | Its change is nearly final and compatible | user |
| D9 | The default is a built-in policy in `machine/lib/native/selection.js`, not a list from the hub or the installer. A child takes its parent's transport; everything else is native. Groups are authorized by the launch and bound to the session. `viewer/app/message-start.js` alone owns "message did not start" for both kinds of delivery | One owner per rule, no list to go stale, and new projects are covered at once. The rejected alternatives are in the Spec beside each rule | defaulted |
| D10 | Assistants and project leads keep today's scoped native tools with no shell | Their job is done through Wheelchair commands and they already run this way here | defaulted |
| D11 | A project's own `.mcp.json` tools also work for terminal-free agents | Terminal agents have them, so D2 requires it | defaulted |
| D12 | The user's card about a stuck message comes 5 minutes after the lead is told | Long enough for a lead to finish a short turn and act | defaulted |
| D13 | The goal is now that a stuck agent never leaves Collin with a card he can do nothing about. How it is done is left to the lead | Collin, on card b5fa6e90: "I don't care how we do it"; "We never need to drop terminals"; he does not want to see a missed-message card and find a stagnant agent he can do nothing about | idea-change |
| D14 | This plan builds recovery only, for agents with and without terminals. Terminal-free by default is dropped from this plan; its design stays at commit 7e37c6802 (this file's Spec) with MAP.md. Supersedes D2, D3, D4, D5, D6, D9, D10 and D11 for this plan | Recovery helps every install at once and is one pull request; the switch is large and does not by itself stop stalls | defaulted |
| D15 | D7 and D12 stand, extended: before or beside telling the lead, Wheelchair does any recovery that is safe without judgement, and every stuck-agent card carries an action that works | D13 | defaulted |
| D16 | D8 stays as the record of the overlap answer. This plan no longer changes the group comparison code it was about | D14 | defaulted |
| D17 | Collin is never told that an agent is stuck, stopped or has unsent messages. The only card he may get is Restart lead, when the lead is stuck and automatic recovery of it failed. Supersedes the user-card parts of D7, D12 and D15; the lead is still told | Collin: "the only thing I would ever do in a last resort is restart the lead. Nothing else matters. Otherwise I do not want to hear that agents are stuck, messages are unsent, and whatnot" | idea-change |

## Spec

Not written yet for the current goal. The earlier terminal-free design is at commit
7e37c6802 in this file; its sections 6 (usage limits) and 7 (stuck messages) are inputs.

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
