---
slug: native-by-default
status: planning
created: 2026-12-25
---

# Agents without terminals, everywhere

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here.

## Open Questions

### Q1: What may agents run in a project nobody marked as trusted?
- **Context:** The coordinator shell (`machine/lib/native/shell.js`) is a hand-made
  per-project grant with the local user's full access. Without it a native lead or build
  coordinator may be unable to run tests, Git or `gh`. Waiting on MAP.md items A and B,
  including how the grant compares with what terminal agents can do today.
- **Options:** to be written once the map answers what breaks without the grant.
- **Recommendation:** none yet.

### Q2: What happens to agents already running in terminals?
- **Context:** Once a project is required native, children of a live terminal lead can be
  refused with 409. Waiting on MAP.md item F.
- **Options:** let each thread finish in terminals; move a thread when its lead next
  restarts; offer a move for each thread.
- **Recommendation:** none yet.

### Q3: What happens where terminal-free agents cannot run?
- **Context:** Some provider and role combinations need the Linux sandbox, which Macs do
  not have. Waiting on MAP.md item A.
- **Options:** to be written once the matrix exists.
- **Recommendation:** none yet.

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
| W4 | The shell grant is not the only way to run a command. A native lead or sub-lead without it still has `wheelchair_screen run`, which on Linux starts any command as the local user in the thread worktree and is wrapped only for a sandboxed Codex session (`machine/lib/screen.js:236-253`, `machine/lib/screen.js:3`, `connectors/codex/machine.js:455`); checked in source by the lead | Q1 must state the real boundary. Decide whether screens follow the same grant, and say so to Collin when Q1 is asked | no | |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Plan depth is thorough | A mistake could stop agents starting on every install | user |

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
