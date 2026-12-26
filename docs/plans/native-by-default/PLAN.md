---
slug: native-by-default
status: planning
created: 2026-12-25
---

# Agents without terminals, everywhere

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here.

## Open Questions

### Q1: What access do agents get when a project goes terminal-free?
- **Context:** Terminal agents already run as the local user with no permission prompts by
  default (`machine/service.js:480`, `connectors/claude/machine.js:386`,
  `connectors/codex/machine.js:579`). The native shell grant gives the same reach, so
  granting it everywhere matches today and does not widen it, except where someone chose a
  narrower mode. Without the grant, Claude, Antigravity, Kimi and Pi leads have no general
  way to edit code or run tests; Codex leads still do. IDEA.md's Not doing was written
  before this was known.
- **Options:** keep today's access everywhere; keep it with an off switch per project; ask
  once per project.
- **Recommendation:** keep today's access. An off switch must also cover screens (W4) and
  unrestricted Codex, or it only looks like a boundary.

### Q2: What happens to agents already running in terminals?
- **Context:** Running agents keep their terminals, but a terminal lead's new children are
  refused with 409 once its project is required native, so its thread cannot start helpers.
  A stopped single-repo lead can restart native on its own checkout.
- **Options:** let each thread finish in terminals; move a thread when its lead next
  restarts; offer a move for each thread.
- **Recommendation:** none yet.

### Q3: What happens where a role cannot run without a terminal yet?
- **Context:** Under required native these are refused: comparison-build workers and
  verifiers on Claude, Antigravity, Kimi or Pi without the Linux sandbox (every Mac, some
  Linux and WSL); all guarded workers and verifiers of standalone builds; ordinary workers
  in multi-repo groups. Codex covers the first case on every platform (MAP.md, Admission
  matrix).
- **Options:** to be written after Q1.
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
| W5 | Native agents cannot switch accounts in place (`machine/service.js:2755`) | What a usage limit does to a native agent, now that every project depends on it | no | |
| W6 | A native message that never starts stays pending with no alert or lead notice (`machine/lib/native/lead.js:113`) | The stuck-message rule must cover native delivery, not only terminals | no | |
| W7 | The enrollment list is read once at startup, and older unbound sessions use it as identity (`machine/lib/native/selection.js:25`) | How "every project" replaces the list without breaking those sessions | no | |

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
