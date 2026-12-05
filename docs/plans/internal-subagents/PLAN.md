---
slug: internal-subagents
status: implementing
created: 2026-12-05
---

# Internal subagents on Agents

**Idea:** [IDEA.md](IDEA.md)

## Open Questions

None.

## Watch List

None.

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Use Thorough planning | Collin selected Thorough. | user |
| 2 | Confirmed IDEA.md | Collin agreed to show terminal-less internal subagents in the Agents tree with status where available. | user |
| 3 | Label the role **Internal** | Collin wrote “just label it "internal". but looks good otherwise” | user |
| 4 | Use the revised desktop and phone mockups | Collin approved the layout with the label change. The v2 files below incorporate it. | user |
| 5 | Use observed child lifecycles for Claude, Codex and Kimi | Claude documents dedicated hooks. Three local Codex child rollouts had explicit parent IDs and child turn records. Kimi documents per-agent wire logs. Fall back when status evidence is missing. | defaulted |
| 6 | Keep children attached to the Wheelchair session that observed them | A retry or replacement session cannot claim old work. Display the latest run when a provider reuses a child ID. | defaulted |
| 7 | Show children directly under their owning Wheelchair session, and omit them from finished review decks | The approved display shows one level. Internals have no Wheelchair review rounds or controls. | defaulted |
| 8 | Keep finished internal tiles individual and exclude unknown statuses from the sidebar numerator | Their tiles remain selectable without implying live work or opening a managed-session deck. | review-round-1 |
| 9 | Correct the desktop example to 3/5 agents | Two working managed sessions and one working internal make three active entries. The finished and unknown entries remain in the total. | review-round-2 |

## Spec

```mermaid
flowchart LR
  A[Provider records child activity] --> B[Machine matches child to its managed parent]
  B --> C[Hub records child status]
  C --> D[Agents shows the Internal tile]
  D --> E[Select tile to see details]
```

### S1. Read provider evidence

- Handle native child activity for Wheelchair-managed Claude Code, Codex and Kimi Code sessions. Register no new provider integration for Antigravity or Pi (OpenRouter). Existing tool activity, chat, usage, managed session discovery and terminal access keep their behavior.
- Claude Code uses the existing per-session hook settings and authenticated bridge for `SubagentStart` and `SubagentStop`. Use `agent_id` and the short `agent_type`. Start means working and an observed stop means finished responding. Reuse the entry on a later start. Ignore stops without an observed start after accounting for out-of-order delivery. Do not consume prompt or transcript text. [Claude Code hooks](https://code.claude.com/docs/en/hooks#subagentstart)
- Codex uses durable child rollouts under the bound parent's Codex account, including for an already running parent if binding and files are available. Confirm first-record session metadata identifies a child and its direct parent via `source.subagent.thread_spawn.parent_thread_id` matching the managed session's bound Codex thread ID. A top-level ID can be used only when the metadata also explicitly identifies a spawned subagent. Require path containment and declared identity. Allow the structured nickname or role as the title. Use the child’s own `task_started` and `task_complete` or `turn_aborted` records for its current run. Prefer child turn state to a parent's tool call. Both legacy and v2 model modes can use matching child rollouts. Do not turn on unrelated hooks or change Codex hook trust. If the child format is unrecognized, skip it safely. For files with recognised child metadata and absent or unrecognized lifecycle evidence, surface the child with unknown status. [Codex rollout policy](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/rollout/src/policy.rs) · [Codex lifecycle hook schemas](https://github.com/openai/codex/tree/rust-v0.172.0/codex-rs/hooks/schema/generated)
- Kimi uses the already-bound compatible main wire log's session directory. Inspect sibling child `agents/<id>/wire.jsonl` files in that directory with the same protocol compatibility rule. Require matching non-main `agentId` on child turn rows. Use that child’s `turn.prompt` and `turn.ended`, keyed by `turnId`. Ignore unknown reasons for end-state purposes. If a peer log is unreadable, unrelated or incompatible, skip only that file. Pick a short role or title only from an unambiguous structured field. Use a generic title if a provider supplies none. Use the existing connector's supported wire fixture to mirror the turn fields, and add synthetic child fixtures based on the actual supported lifecycle shape. [Kimi session storage](https://github.com/MoonshotAI/kimi-code/blob/main/docs/en/guides/sessions.md#session-storage)
- Watch these files during the ordinary machine polling cadence, including after the parent turn ends while the session still runs. Reuse the managed parent’s existing account and transcript binding. Use bounded directory reads and byte reads, reuse results across polls, and only parse complete rows. Recover progress from persisted state or a bounded replay after a restart, with tests for state already recorded in the hub. Associate a child with one managed session. Ignore unrelated account logs and symlinks that leave the bound root. Do not promote ordinary helper tool calls, tool failures, asides, or agents belonging to another Wheelchair session into this tree.

### S2. Track state through the machine and hub

- Use the existing authenticated machine event route and durable delivery. Persist only a child identity, optional short display label, first observed timestamp, latest evidence timestamp and state on the owning hub session. Strip raw provider IDs and child records from ordinary session APIs. Project an opaque, stable key into the Agents view for selection. Validate provider event payloads and ignore invalid or stale updates without poisoning delivery. Make a repeat event idempotent. Tie-break equal timestamps with terminal state taking precedence for the same run. A later run with the same identity can return to Working. Terminal evidence arriving before a delayed start for its run must win.
- Use three public states: Working after an explicit child start, Finished after its own observed run ends (including a provider-reported failure or cancellation), and No status reported when existence is known but its current lifecycle state cannot be determined. Do not equate Finished with success. A parent turn ending leaves the child’s state alone. If a parent session exits for good, keep the child’s last observed terminal state and surface an unfinished child as No status reported. After daemon restart, keep recorded children and resume evidence where the parent can be followed. For a tokenless session recovered from tmux, use `recovered: true` from the authenticated machine session listing to show previously working children as No status reported. For a bound source that becomes definitively unavailable, use the internal-agent event path to report loss of tracking for the affected child or session. Keep the last known lifecycle evidence so a reader that resumes can apply a completion by its source timestamp. A temporary read error or unsuccessful machine poll preserves the last observation. Keep children tied to their original parent when a new Wheelchair session replaces it. Existing rules for whether that parent appears in the tree also apply to its children.
- Keep at most 30 most-recent nonworking children per managed session, ordered by the latest evidence time with a stable key to break ties. Keep working children separate and bounded to at most 50 of the most recent starts, so finished children do not displace them. A later genuine child state transition may make the child visible again. Preserve the current UI order by first observed time among siblings. Use the app’s existing authenticated tree endpoint, enqueueing and mutation serialization. Never include child prompts, results, transcript paths, raw logs, account identifiers, session tokens, text from tool payloads, or any command or terminal affordance.

### S3. Show the approved Agents tree and details

- Add a distinct internal node kind scoped to the Agents view. It uses its own selection key and carries no managed session `name`. On desktop and phone put the child tiles in the same children row or list as managed children. Show **Internal** as the role, a short display title and the status. Keep the layout and status treatment from the approved drafts.
- Clicking or tapping a tile opens the usual details area with its visibility-only information and the explanation that there is no terminal. It never initiates a pane, brief, key, terminal-open, Compact or Stop request. Render display labels as text. Existing managed tiles and asides retain their actions and navigation.
- Include internal children in the header's total, and in Working or Finished counts when those states apply. A child with No status reported contributes only to the total, including in the sidebar fraction. The sidebar numerator counts nonfinished managed sessions and working internals. Keep internals out of the navigation badge, which counts live managed sessions. Use the existing Show/Hide finished agents switch for finished internals, and keep the existing selected-item visibility rule. Render finished internals individually even when two or more share a parent. Only named managed sessions can join any finished-agent deck. An internal child never changes managed-session status, waiting-on paths, thread completion or machine reachability.
- Update the matching user guide page and index, plus the relevant machine and viewer API documentation. The guide names provider coverage and explains how to find the tree and interpret the three statuses.

### Mockups

| File | Screen and state | Size |
|------|------------------|------|
| `artifacts/mockup-agents-desktop-v2.html` | Agents tree, working Internal selected, all status examples visible | 1280 × 800 |
| `artifacts/mockup-agents-phone-v2.html` | Phone Agents list, all status examples visible | 390 × 844 |

### Validation

- Capture or replay sanitized evidence for each supported connector through the ordinary machine entry point. Test overlapping children, reused IDs, parent turn ending before a child, unrelated account evidence, partial rows, unknown formats, durable restart or replay, and tracking loss while the parent is still listed as live. Test with `node --test machine/test/steps.test.js machine/test/codex-steps.test.js machine/test/kimi-turns.test.js machine/test/steps-turn-end.test.js machine/test/service.test.js` and the focused internal-agent machine tests.
- With `node --test viewer/test/app-agents.test.js viewer/test/app-kimi-hub.test.js` and the focused internal-agent hub tests, verify ingest and duplicate/out-of-order delivery, header/sidebar/nav counts, parent ownership, empty/old payloads and response data stripping. Cover that internal entries have no route into managed session actions.
- With `npm --prefix viewer run test:browser -- app-views.spec.js app-agents-decks.spec.js`, check both desktop and phone, status labels, selection and refresh, finished toggle, no terminal or brief requests, two finished Internal siblings staying separate, and ordinary managed tiles and finished decks. Exercise an existing managed terminal-opening case. Update the targeted test files as needed to include the new regressions.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-05

**Lanes** — Claude / claude-opus-5-5 (intent), Antigravity / gemini-4-neon (mechanics), cross-family yes.

**Changed since Round 0** — First round, whole Spec in scope.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | Sidebar treats no-status children as active | upheld | Specify separate numerator semantics in S3. |
| Intent | minor | The nav badge could treat working internals as live managed sessions | upheld | Keep internal nodes out of the nav count. |
| Mechanics | major | The UI decks any finished same-role siblings and assumes every member has a managed name | upheld | Keep all internal children out of finished-agent decks and exercise finished siblings in browser checks. |
| Mechanics | minor | OpenRouter was described as possibly using Codex | upheld | Name Pi as its connector. |
| Mechanics | minor | A still-live parent can lose tracking without the hub learning it | upheld | Use the recovered marker from the authenticated list and a tracking-loss event for unavailable sources. |

### Round 2 — 2026-12-05

**Lanes** — Claude / claude-opus-5-5 (intent), Antigravity / gemini-4-neon (mechanics), cross-family yes.

**Changed since Round 1** — Counts and the nav badge, individual finished tiles, provider coverage wording, and an explicit signal when tracking is lost.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | Desktop sidebar example includes unknown status in the active count | upheld | Corrected the sample to 3/5 in the approved desktop file. |
| Mechanics | minor | Desktop example conflicts with the sidebar counting rule | upheld | Same sample correction. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|
| T1 | tricky — Parse Codex and Kimi child evidence | Codex and Kimi connectors, provider fixtures and focused adapter tests | Standard GPT gpt-6.1-terra | wc-0ce570ef60dd-worker-7 | Spec provider commands and focused adapter tests | done |
| T2 | tricky — Persist and project internal agents | viewer/app JavaScript and API, viewer Node tests | Standard GPT gpt-6.1-terra | wc-0ce570ef60dd-worker-5 | Spec viewer Node commands and focused tests | done |
| T3 | tricky — Show internal agents and update the guide | viewer/pages, viewer browser tests, docs/guide | Standard GPT gpt-6.1-terra | wc-0ce570ef60dd-worker-8 | Spec browser command and desktop/phone captures | done |
| T4 | Deliver native child evidence from machine | Machine poller, connector contract, Claude hooks, service tests and machine API | Sub-lead GPT gpt-6.2-sol | wc-0ce570ef60dd-sub-lead | Spec machine commands and focused service tests | done |

## Log

- 2026-12-05 — All three initial Claude Standard workers hit the weekly limit. Retried at Standard on another provider in each original worker worktree.
- 2026-12-05 — T1 fallback returned a baseline-only report with no implementation. Rewrote T1 around provider descriptors and sanitized fixtures. The sub-lead took the machine reader, Claude hooks and durable service wiring as T4.
- 2026-12-05 — T3 stopped after two browser validation failures on overlapping tile and details selectors. Reused the committed implementation and assigned a focused selector and refresh retry at Standard.
- 2026-12-05 — T2 accepted (band: self) at 95b2b6263. Re-ran the two Spec Node files and the focused hub file together, with 27 passing.
- 2026-12-05 — Choice: T2, hub state. Bound pending Claude stops to 50, use a session-scoped hash for the opaque key, and fall back to “Subagent” when there is no label.
- 2026-12-05 — T1 accepted (band: self) at f7da90b5c. Re-ran the targeted provider and descriptor tests with 38 passing, then verified both descriptors through the new machine polling entry point.
- 2026-12-05 — Choice: T1, Codex descriptor. Prefer structured nickname over role, require a metadata timestamp and exact declared file identity, and prune date directories with a one-day allowance relative to managed session creation.
- 2026-12-05 — Choice: T1, Kimi descriptor. Require safe path components and a main file tied to the bound session directory. Derive the binding key from the main file's device and inode, and use the generic title for the observed wire shape.
- 2026-12-05 — T4 accepted. Authenticated Claude hook replay, Codex and Kimi service polling, oversized and partial rows, restart, tracking loss and existing machine test commands passed.
- 2026-12-05 — Choice: T4, machine reader. Persist bounded private byte cursors and inode checks. Use a synchronous local Claude hook acknowledgment to stamp lifecycle events before the next hook and drain the durable spool independently.
- 2026-12-05 — T3 retry found that phone Back intentionally clears selection and the nav lists managed sessions during a refresh. Integrated the partial branch at 096ac310b and corrected both assertions in the feature worktree. All 16 focused Chromium and Firefox cases passed.
- 2026-12-05 — T3 accepted (band: self) after the targeted browser run passed in Chromium and Firefox (208 passed, 34 scheduled skips). Captured both mockup states and posted the comparisons.
- 2026-12-05 — Choice: T3, selection and capture. Keep the phone Back flow, use tree-scoped tile selection and exercise the detail refresh before going back. Use Fit for the desktop picture and the approved scroll position for the phone picture.
