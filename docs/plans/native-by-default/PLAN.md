---
slug: native-by-default
status: planning
created: 2026-12-25
---

# Agents without terminals, everywhere

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here.

## Open Questions

### Q5: One thread or three?
- **Context:** The design is too large to review or back out as one pull request. It cuts
  into stuck messages (A), covering every role while still opt-in (B), and the switch
  itself (C). A stands alone; C needs B.
- **Options:** a package of three threads, or one thread with one large pull request.
- **Recommendation:** a package.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | Two native mappers were told to run `wc.js` commands their session has no token for; one stopped its work over it | Whether role instructions must match native tools before native becomes the default | no | Spec 3, Tokens and commands |
| W2 | The missed-message notice goes to the user and the message's sender, not the lead, and the queue watchdog stays quiet while that alert is open | Who acts, and after how long | no | D7, Spec 7 |
| W3 | Multi-repo groups need one exact member list per machine | How every group can be covered without a config edit | no | Spec 2 |
| W4 | The shell grant is not the only way to run a command. A native lead or sub-lead without it still has `wheelchair_screen run`, which on Linux starts any command as the local user in the thread worktree and is wrapped only for a sandboxed Codex session (`machine/lib/screen.js:236-253`, `machine/lib/screen.js:3`, `connectors/codex/machine.js:455`); checked in source by the lead | Q1 must state the real boundary. Decide whether screens follow the same grant, and say so to Collin when Q1 is asked | yes | Settled by D2 and D3 |
| W5 | Native agents cannot switch accounts in place (`machine/service.js:2755`) | What a usage limit does to a native agent, now that every project depends on it | no | Spec 6 |
| W6 | A native message that never starts stays pending with no alert or lead notice (`machine/lib/native/lead.js:113`) | The stuck-message rule must cover native delivery, not only terminals | no | Spec 7 |
| W7 | The enrollment list is read once at startup, and older unbound sessions use it as identity (`machine/lib/native/selection.js:25`) | How "every project" replaces the list without breaking those sessions | no | Spec 1 |
| W8 | Terminal-free Codex needs 0.178.0 (`connectors/codex/native.js:9`); the install in the problem report runs 0.171.0, so its GPT agents would stop starting after the switch | The switch must update agent programs first or say what to update before it takes effect | no | |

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

## Spec

Working draft, adopted from the planning result at `ebc75cde6` and not yet reviewed. The
"Unchecked" list at its end must be settled before review. PR A, B and C are the proposed
cut lines.

### 1. Every project

**Rule.** With no `native*` startup option, `configured()` (`machine/lib/native/selection.js:302`) returns a built-in policy: all projects, every native-capable connector, children, planning, `@thread` documents, special roles, builds, worker writes, merges, and required. "All projects" is the explicit value `nativePilotProject: true`.

- `enrolled()` (`selection.js:11`) returns true for any non-empty absolute path under `true`. The hub's authenticated launch supplies `project_dir`, which the machine already trusts to create worktrees (`machine/service.js:1751`, MAP). `documents.js`, `edit.js:38`, `shell.js` and `integration.js` keep calling `enrolled()`.
- **Projects added while the service runs** are covered at once.
- **Existing `native_runtime` object:** accepted, but its project, member, provider, shell, sandbox and capability keys no longer narrow or grant anything. Log one line naming the ignored keys. Never throw on them: an invalid key throws during `init()` today (`service.js:1186`), which would stop the machine service. Leave the object in `machine.json` so an older version can be reinstalled.
- **Older unbound sessions (W7):** `sessionProject()` (`selection.js:25`) falls back to the option only when it is a single string. If the old object lists exactly one project, keep it as `nativeLegacyProject`, used only there. With several listed the result stays null, as today.
- **Bare `--native*` flags** keep their meaning and replace the built-in policy entirely. They remain narrow test profiles.
- **Inventory:** `enrolled: !!nativePilotProject` (`machine/native-inventory.js:270`, MAP) stays correct.
- The policy is a typed constant and does not pass through `startup()`, which accepts only strings and lists.

| Option | For | Against |
|---|---|---|
| **A. Built-in policy (recommended)** | No config or sync, covers new projects, one owner | Turning it off needs an older version |
| B. Hub sends a project list | Hub already holds a catalog | Stale lists, mixed versions, a second authority, failed starts before first sync |
| C. Installer writes the list | Little code | Later projects need file edits |

### 2. Multi-repo groups

**Rule.** The hub's authenticated start body authorizes the group. The machine binds it to the lead's session at launch (`multi_repo`, `repos`, `primary_worktree`). Every child must match its live parent's group.

- Compare with `sameRepositories(a, b)` from thread 2d9edbe33ea9: alias, path, order, group id, primary. Do not write a second comparison.
- Remove `nativePilotMembers` from `canCheck`, `select`, `documents.js` `workspace()`, `edit.js` and `startup()`.
- `documents.js` `binding()`/`checkout()` and `build.js` `binding()` digest the whole `multi_repo` object. Replace that input with group id, primary, ordered alias and path, worktrees and branch identity. `workspace()` in `selection.js` already has this shape.
- **Edge case:** a session running through the update holds a binding made by the old digest. Version new bindings. For an unversioned one, recompute the old digest from the group saved on that session. If that fails, say "restart the lead".
- Keep the check that each member's worktree is `<workspace>/<alias>`.
- Admit ordinary workers and verifiers in groups. Replace the `multi_repo` exclusion in `stoppedLeadRestart` with the saved `restartWorkspace` identity.
- The assistant and project leads have no group and stay refused with one.

Alternative: a list of groups in `machine.json`. Rejected: it needs edits, and groups can share a primary. **Dependency:** start after 2d9edbe33ea9 merges.

### 3. Command access (D2, D5)

Every terminal role starts in bypass with the session token in its environment (`prepareLaunch` in `service.js`). Limits on most roles are instructions, not technical barriers.

| Role | By instruction today | Native after this change |
|---|---|---|
| Lead, build sub-lead | Full commands | `wheelchair_shell` in the thread checkout |
| Worker | Full commands, own checkout | `wheelchair_shell` in its checkout |
| Verifier | Runs tests, edits nothing | `wheelchair_shell` in its checkout |
| Planning sub-lead | Disposable copy, no git writes | Snapshot tools plus read tools |
| Reviewer, researcher | Read only | Snapshot tools plus read tools; no shell |
| Mapper, designer | Write plan documents only | Document tools, read tools, a fetch; no shell |
| Assistant, project lead | Act through Wheelchair commands | Scoped tools as now; no shell (D10) |
| Project-lead helper | Technically limited to read and web tools | Unchanged |

**Rule.** `shell.eligible()` (`machine/lib/native/shell.js:10`) alone decides who gets a shell: lead, build sub-lead, worker and verifier, when the session is in bypass and, for sandbox-capable providers, unrestricted. It no longer reads `nativeShellProjects`, build mode, provider, platform or `multi_repo`.

- `authorize()` (`:28`) still runs before each command: live owner, exact instance, exact checkout and branch. In a group the working directory is the workspace root, as in terminals, and each member checkout is verified.
- `tools.js` `available()` adds shell tools for worker and verifier modes and stops excluding `repos`. It also removes `wheelchair_round` for shell profiles; do not extend that effect.
- Output cap, job limits and cancel at turn end stay.
- **Narrower sessions** (`permission_mode: auto`, Codex `sandboxed`) get no shell and keep today's tools and approvals.
- **macOS and WSL** need nothing extra: the shell is plain `/bin/bash`.

**Bubblewrap.** Bypass workers and verifiers no longer use `wheelchair_check` or `wheelchair_edit`, so nothing depends on Linux namespaces. `edit.js` commits one whole file at a time from a clean checkout, a poor substitute for terminal access. Stop selecting that path in installed use, but leave `check.js` and `edit.js` working under bare flags until a later cleanup. Alternative: delete both now, which is cleaner but widens a risky change.

Alternatives for the shell: each provider's own (Claude runs with `--tools ''`, and cancelling, output and token handling differ), or bubblewrap everywhere (Linux only, no network, so it fails D5).

#### Tokens and `wc.js` / `card.js` (W1)
- The CLI process never receives the token. `runner.js` strips it for several profiles; make that unconditional for native sessions.
- `wheelchair_shell` children do receive it, with output redacted. Leads and sub-leads have this today, and terminal workers and verifiers hold the same token in their shells, so nobody gains access. A native Codex agent's built-in shell has no token, so `wc.js` works only through `wheelchair_shell`.
- `lead.js` appends one generated **"Commands in this session"** block per profile, built from the tools actually offered. With a shell: "Run `wc.js` and `card.js` commands with `wheelchair_shell`." Without one: a table from operation to tool (result card, commit documents, fetch, read a file), then "An operation not listed is unavailable here. Do not try the command; say so in your result."
- The shared card rules gain one sentence: that block overrides command spellings elsewhere. Do not rewrite each role file.
- New read tools for reader profiles, pinned to the session's revision: text search, `git log`, `git diff --stat`. Mappers and designers also get a fetch with no arguments, which their instructions require (`protocol/app/mapper.md:38`, MAP).

**Known gap.** Terminal launches also provide `.mcp.json` servers, folder tools, keyed tools and Windows/Unity environment. Native leads have folder, screen and Windows tools; native workers and verifiers do not. D2 needs equality, so PR B adds those tools to both. PR B also brings `.mcp.json` servers to native agents (D11).

### 4. Transition (D4)

**One rule, in `selection.js`, new `family(service, input)`:** a child takes its parent's transport. Everything else is native.

- Parent = the session named by `started_by`, live, same thread, matching instance. Terminal parent: `required()` returns false and the launch uses tmux. Native parent: native, pinned as now.
- The machine reads the parent from its own records, so a request cannot claim a terminal parent. The hub already pins only when the parent is native and required.
- A live terminal sub-lead that outlives its lead's restart finishes its own work in terminals. Everything the new lead starts is native.

| Path | Today | New outcome |
|---|---|---|
| New child of a live terminal lead or sub-lead (`service.js:2597`) | 409 once required | Terminal |
| New thread, any project | Terminal, or native if listed | Native |
| Restart of a terminal lead, live or stopped | Native if eligible, else 409 | Native, single and multi-repo |
| Multi-repo stopped lead (`selection.js:103`) | 409 | Native after workspace checks |
| Succession from a terminal lead (`succession.js` `tryReserve`) | No pin; may 409 | Native successor |
| "Native lead restart requires a compatible machine with the pilot enabled" (`live-restart.js`) | 409 | Only for an older machine: "Update Wheelchair on <machine>, then restart the lead" |
| Account switch, terminal lead | Allowed | Allowed, stays terminal |
| Account switch, native (`service.js:2755`) | 409 | Still 409; see section 6 |
| Terminal build in progress | New workers 409 | Workers stay terminal |
| Standalone guarded worker or verifier; non-Codex standalone sub-lead; non-Codex comparison without bwrap; group worker | 409 | Native |
| Handoff import | New lead on the destination | Native; ownership and branch 409s unchanged (`handoff-import.js:9,39,51`, MAP) |
| Assistant, project lead | Native only with `special` | A live terminal one stays; its next start is native |
| Changed project or workspace, missing checkout (`selection.js:32,60`; `service.js:1891,2368`, MAP) | 409 | Still 409: these protect the wrong checkout |
| Pinned launch, machine without the native route (`machine-client.js:78-89`) | 409 | Still 409, with the update text |

`discovery()` advertises only restart sources that `select()` would admit, so the two must change together, including for the assistant and project leads.

Alternative: save a transport on the thread. Rejected: a second record that can disagree with the parent session.

### 5. Install, update and "can't start" messages (D6)

- The policy is code, so an update plus its normal service restart switches an install. `install.sh` does not change.
- **Service restart with agents running:** native runners are detached and reattach; terminals are found again.
- **Mixed versions:** the hub refuses new sessions when the machine's version differs ("machine service out of date", `sessions.js`), in either order. Running agents continue. Remote machines switch when updated.

**Old agent programs.** Minimums live in the connectors: Codex 0.178.0, Claude 2.1.348, Pi 1.10.0, Antigravity 1.5.31, Kimi 2.10.1. Today a failure is 422 "Unsupported native configuration for <cli> <version>" (`lead.js:463`).

- Each connector exports its minimum as data, used by its own adapter too.
- Machine status adds `native: {ok, found, required}` per CLI.
- `viewer/app/ready.js` `checkWithStatus` adds a line when `ok` is false: "hearth: Claude Code 2.1.300 is too old. Wheelchair needs 2.1.348 or newer. Update it, then try again." It appears wherever Ready results do. The start failure card uses the same sentence when placement picks another CLI.
- An unknown version gives no warning; the launch decides. A different launch error is shown as itself, never as "too old".

Alternative: check only at launch. Simpler, but the user learns after pressing Start.

### 6. Usage limits (W5)

**Today.** A native lead that hits a limit gets `native_limit`, which holds its queue with "No inferred reset time, account switch or resubmit" (comment in `sessions.js`, `turn-failed`). Helpers only report failure to their starter. Terminal agents switch account or continue at reset. Succession can move a native lead when usage is high, but `deliver()` returns at `canDeliver` before `tryReserve`, so a held lead appears unable to use it. **Not good enough as the default.**

**Smallest change, in the hub:**
1. On a native limit failure, look up the account's reset time in `usage.readings`. If it is in the future, set `limited_until` and the existing resume state instead of the open-ended hold.
2. Record that limit as owned by the thread, so `tryReserve` can replace the lead on another eligible account. No in-place switching.
3. If no account is free, the existing expiry path sends one `Continue.` at reset.
4. Helpers get the same, and the starter's notice includes the time. Comparison verifiers keep their pinned-turn rule and are replaced.
5. No known reset time: keep today's hold.

Sign-in and context failures are unchanged. Never resend the failed message. Alternative: in-place native switching, rejected for size.

### 7. Stuck messages (D7)

**Owner:** `viewer/app/message-start.js` decides when a message counts as not started, who is told and when. Terminal chains already live there. Native receipts, which stay `pending` silently today (`lead.js:113`), feed it a "not started" signal 60 seconds after dispatch, matching `WINDOW_MS`. The signal is not proof of failure and never causes a resend.

| Moment | Action |
|---|---|
| Start not confirmed: terminal retries used up or unsafe screen; native 60 s | Notice to the current live lead (`currentLiveLead`). If another live session, such as a sub-lead, sent the message, it also gets today's "leave it with Wheelchair" notice |
| **5 minutes** after that, still unconfirmed | User card "An agent may have missed a message" |
| Stuck agent is the lead, or no lead is live | User card at once |

**Notice text:** "[wc:from app] <agent> has not started on a message from <sender>. Wheelchair still has it, so do not resend it. Check the agent with session list. If it is working, do nothing. If it is stopped or stuck, stop it and start a replacement with the same brief. The user gets a card in 5 minutes if this is not resolved."

Five minutes lets the lead finish a short turn and act. Two would often fire while the lead is busy; ten leaves a stall hidden too long.

- **Saved on the chain:** `lead_notified_at`, `user_card_due_at`, `card_id`. A hub restart keeps the deadline. One notice and one card per chain; a replaced lead gets one fresh notice and the deadline does not move.
- **Closing:** confirmed start, target stopped or replaced, or thread archived closes the card and removes an undelivered notice.
- **Turn end just after the alert:** a turn end alone is not proof this message ran. Do one status lookup on that event and another just before posting the card.
- **Lead messages** skip terminal chains (`startWatchedDelivery`). Feed their unresolved `lead-input` receipts to the same owner at 60 seconds. `delivery-status.js` stays display only.
- **Provider-held messages** keep their 10-minute rule before the first notice.
- **Dismissing the card** still allows one safe retry on terminals; on native it only triggers a lookup.
- **Watchdog:** `hasLegitimateWatchdogHold` (`delivery-checks.js`) stays quiet for any open alert. Limit that to the time before `user_card_due_at` or while the card is open.

Alternative: a separate native watcher. Rejected: two owners for one rule.

### 8. Wording, guide, routers and tests

- **UI:** the card says "clear any prompt or unrelated draft"; for native use "Open the agent from Agents to see what it is doing". Hide terminal-only actions by session `transport`. Sign-in terminals stay.
- **Guide:** `docs/guide/threads.md` ("Can my lead run the full test suite" becomes wrong), `agents-and-models.md`, `machines.md`, `projects-and-tools.md`, `multi-repo.md`, `settings.md`, the `README.md` index and shifted `Source:` lines.
- **Routers and API:** `machine/AGENTS.md`, `machine/API.md` (native rows, `:503-521`), `viewer/AGENTS.md`, `viewer/app/API.md`.
- **Tests that assume tmux:** the installed entry point applies the built-in policy; the service constructor does not unless given `nativeDefault: true`. Existing fixtures stay unchanged and new tests opt in. One test must start through the real entry point with no config, or this split could hide a default that never applies.

### Owners

| Rule | Owner |
|---|---|
| Default policy, enrollment, family transport, admission, group comparison | `machine/lib/native/selection.js` |
| Who gets a shell, per-command checks | `machine/lib/native/shell.js` |
| Tools per profile | `machine/lib/native/tools.js` |
| "Commands in this session" text | `machine/lib/native/lead.js` |
| Minimum program version | `connectors/<cli>/native.js` |
| Too-old message | `viewer/app/ready.js` |
| Message did not start: when and who | `viewer/app/message-start.js` |
| Limit reset and replacement | `viewer/app/sessions.js`, `succession.js` |

### Non-goals
Removing sign-in terminals; moving live terminal families; in-place native account switching; an off switch; more access than terminal agents have; deleting `check.js` and `edit.js`.

### Build tasks and cut lines

**PR A, stuck messages.** Independent and useful now.
- A1: `message-start.js`, `delivery-checks.js`, alert and receipt wiring in `sessions.js`.
- A2: guide and API text.

**PR B, capability, still behind today's enrollment.** After 2d9edbe33ea9.
- B1: `selection.js`, `documents.js`, `build.js`: groups, standalone builds, ordinary workers.
- B2: `shell.js`, `tools.js`, `runner.js`: shell, read, folder, screen and Windows tools.
- B3: `lead.js` command block and the protocol sentence. After B2.

**PR C, the switch.**
- C-1: native limits (`sessions.js`, `succession.js`).
- C-2: connector minimums, machine status, `ready.js`.
- C-3: family rule, restart paths, 409 texts (`selection.js`, `service.js`, `live-restart.js`).
- C-4: built-in policy and entry-point test. Last code task.
- C-5: guide, routers, UI wording.

If only two are wanted, join B and C. Do not ship the policy before B and C-1: projects would lose standalone builds, and leads would stall at limits.

**Riskiest, in order:** the policy at service start (a throw stops every agent on that machine); the family rule (a wrong answer strands running builds); bindings across the update; limits; the overlap with 2d9edbe33ea9.

### Validation
Targeted commands only. Extend these files:

```bash
node --test machine/test/native-runner.test.js machine/test/native-providers.test.js
node --test machine/test/comparison-service.test.js machine/test/multi-repo-workspace.test.js
npm --prefix viewer test -- test/app-message-start-recovery.test.js test/app-queue-watchdog.test.js
npm --prefix viewer test -- test/app-native-pilot.test.js test/app-native-special.test.js
npm --prefix viewer test -- test/app-live-restart.test.js test/app-lead-succession.test.js test/app-handoff.test.js test/app-usage.test.js
```

Cases that must exist:
1. No config, real entry point: an unlisted project starts native.
2. Old config with stale projects, a bad `sandbox` path and an unknown key: the service starts.
3. A child of a live terminal lead gets tmux; after that lead restarts, native. Repeat for a group.
4. A base branch change on a live group lead breaks no child start or document write.
5. Worker and verifier, each provider, both build modes, no bwrap: a command runs in their own checkout. Auto and sandboxed sessions and reader roles: refused.
6. The token is absent from the CLI environment and from shell output.
7. Each command block names only tools that profile offers.
8. A limit with a known reset sends one `Continue.`; with another account free, the lead is replaced.
9. Lead told once; card at 5 minutes with an injected clock; card at once for a lead; a late start closes it; a turn end alone does not.
10. A program below its minimum gives the Ready line and no tmux launch.

**Check once built:** a real update with one terminal and one native thread running; one macOS worker and verifier run.

### Unchecked
- How a user releases `native_limit` today, and whether each provider's limit failure leaves a usable reset time in `usage.readings`.
- Whether every stored form of old binding can be recomputed as section 2 describes.
- Whether native helpers report message-start support to the hub today, which decides how A1 attaches.
- Whether an in-app update action exists for each agent program; if not, the message should give the command.
- The effort of `.mcp.json` support per provider.
- The exact entry point for `nativeDefault`, and the viewer test path form above.
- No tests were run. Thread 2d9edbe33ea9's branch was not read; its behaviour is taken from PLAN.md.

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
