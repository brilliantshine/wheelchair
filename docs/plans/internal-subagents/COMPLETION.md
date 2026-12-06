---
slug: internal-subagents
date: 2026-12-05
implemented-by: "GPT Standard gpt-6.1-terra and GPT sub-lead gpt-6.2-sol, with partial Claude Standard claude-sonnet-5-5 work carried into the hub and UI"
verified-by:
  - round: 1
    lane: GPT gpt-6.2-sol
    checks: GPT and carried Claude implementation
  - round: 2
    lane: GPT gpt-6.2-sol
    checks: GPT and carried Claude implementation
  - round: 3
    lane: GPT gpt-6.2-sol
    checks: GPT and carried Claude implementation
  - round: 4
    lane: GPT gpt-6.2-sol
    checks: GPT and carried Claude implementation
---

# Completion Report — Internal subagents on Agents

## Spec coverage

| Spec item | Origin | Implemented at | Validated by |
| --- | --- | --- | --- |
| S1. Claude native lifecycle | This run | `connectors/claude/machine.js:75`, `connectors/claude/machine.js:107`, `machine/service.js:2123` | Actual authenticated hook bridge replay from the Claude configuration in `machine/test/internal-agents.test.js`, using synthetic evidence. |
| S1. Codex bound child rollouts | This run | `connectors/codex/machine.js:105` | Sanitized named metadata and lifecycle fixtures, machine poll replay with overlapping children, sibling isolation, late completion, restart and symlink tests. |
| S1. Kimi bound compatible sibling wires | This run | `connectors/kimi/machine.js:108`, `connectors/kimi/machine.js:121` | Sanitized turn-zero fixture and actual Kimi main-wire binding inside the machine test, with peer and anchor cases. |
| S1. Bounded discovery and polling | This run | `machine/lib/internal-agent-files.js:29`, `machine/lib/internal-agent-files.js:81`, `machine/lib/internal-agent-files.js:168`, `machine/service.js:1398` | Machine tests for bounded chunks, partial rows, persisted cursors and parent turn independence. Connector contract and name guard. |
| S2. Durable hub lifecycle, source ordering and tracking loss | This run | `machine/service.js:1417`, `machine/service.js:2182`, `viewer/app/sessions.js:797`, `viewer/app/sessions.js:1159`, `viewer/app/internal-agents.js:56` | Hub tests for authenticated concurrent deliveries, repeats, time order, late terminal evidence, and recovered versus unavailable machine listings. |
| S2. Retention, ownership and API privacy | This run | `viewer/app/internal-agents.js:43`, `viewer/app/internal-agents.js:47`, `viewer/app/internal-agents.js:158`, `viewer/app/sessions.js:222`, `machine/service.js:152` | Focused hub caps, ownership and stripping checks, and the machine public session listing check. |
| S3. Internal tiles, selection, details and count behavior | This run | `viewer/app/agents.js:106`, `viewer/pages/agents.js:59`, `viewer/pages/agents.js:70`, `viewer/pages/agents.js:86`, `viewer/pages/agents.js:186`, `viewer/pages/agents.js:202`, `viewer/pages/agents.js:217` | Chromium and Firefox Agents tests exercise selection across refresh, the three labels, counts, finished toggles, named managed decks and terminal actions. |
| S3. Guide and API docs | This run | `docs/guide/agents-and-models.md:35`, `docs/guide/README.md:56`, `machine/API.md:127`, `viewer/app/API.md:197` | Read against the implemented projections and providers. Remapped existing guide source-line citations after integrating the feature. |
| Desktop mockup, 1280 × 800 | This run | `artifacts/mockup-agents-desktop-v2.html` | Captured a working Internal selected with Fit and all three public states on screen. |
| Phone mockup, 390 × 844 | This run | `artifacts/mockup-agents-phone-v2.html` | Captured the Agents list with all three states at the scroll position shown in the mockup. |

## Deviations from plan

The captures use one fixture lead with two live managed sessions. The mockups show an additional sidebar lead on desktop and a combined managed navigation count of four. The phone list retains the existing Leads back control above the captured scroll position. The tile order, state treatments and detail content match the approved states.

## Routers

The machine router now names the bounded child log reader. The viewer router names the private lifecycle module and its opaque projection. The connector router documents both optional entry points.

## Validation evidence

### Provider evidence

- Claude Code documents `SubagentStart` and `SubagentStop` with `agent_id` and `agent_type`. The fixture exercises the installed hook configuration and machine bridge with synthetic IDs. [Claude Code hook input](https://code.claude.com/docs/en/hooks#subagentstart)
- Codex CLI reported `0.172.0`. Structural inspection of 17 local child rollouts in Wheelchair account homes found a first `session_meta` record with `source.subagent.thread_spawn`, `parent_thread_id`, `agent_nickname`, `agent_role`, `agent_path` and `depth`. All 17 had child `task_started` and `task_complete` records with string `turn_id` and an outer timestamp among their first 1,000 lines. Abort behavior is covered by synthetic replay and the release's policy. [Codex 0.172.0 rollout policy](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/rollout/src/policy.rs)
- Kimi Code reported `2.9.0`. Five local non-main wire logs with main siblings had protocol and minimum protocol `1.5`. Each child prompt and end matched its directory's `agentId` and carried integer `turnId` 0 and millisecond `time`. All five observed ends carried `reason: completed`. The prompt's `origin.name: subagent` identifies the trigger. The fixture substitutes identities and times and omits prompt and result fields. [Kimi session storage](https://github.com/MoonshotAI/kimi-code/blob/main/docs/en/guides/sessions.md#session-storage)

### Targeted checks

`node --test machine/test/steps.test.js machine/test/codex-steps.test.js machine/test/kimi-turns.test.js machine/test/steps-turn-end.test.js machine/test/service.test.js machine/test/internal-agent-sources.test.js machine/test/internal-agents.test.js machine/test/connectors-contract.test.js machine/test/name-guard.test.js`

```text
# tests 201
# pass 201
# fail 0
```

`node --test viewer/test/app-agents.test.js viewer/test/app-kimi-hub.test.js viewer/test/app-internal-agents.test.js`

```text
# tests 29
# pass 29
# fail 0
```

`npm --prefix viewer run test:browser -- app-agents-decks.spec.js --grep 'internal agents'`

```text
16 passed (32.7s)
```

`npm --prefix viewer run test:browser -- app-views.spec.js app-agents-decks.spec.js`

```text
34 skipped
208 passed (5.2m)
```

`node connectors/export.js --check` and `git diff --check` exited 0.

## Known gaps / residual risks

The local Codex and Kimi evidence was inspected structurally, with payload text and identities excluded from captures and fixtures. Claude coverage was checked through its hook schema and authenticated fixture replay.

## Remediation rounds

### Remediation 1

The first verifier reproduced five gaps and passed all Spec command groups. The hub now retains unknown Kimi child existence without replacing known lifecycle state, classifies delayed starts after parent exit as nonworking, and ignores stale labels. The Agents phone tile text is top-aligned and the desktop details use the approved paragraph spacing.

The targeted machine and hub regressions passed all 15 tests. The focused browser checks passed all 16 tests in Chromium and Firefox. The measured desktop note starts at y=238 in both captures. On the phone, the Explore tile and its role differ from the approved top positions by one pixel. The updated captures use the two mockup leads and four managed sessions for the navigation count.

### Remediation 2

Verification closed the first five gaps and reproduced three additional cases. A pending Claude stop now determines the child's retained state before trimming. This keeps the newest completion when its delayed start arrives after a confirmed parent stop. Finished managed decks sort Internal and managed children by their respective observation and creation times. The phone tree uses the approved role inset for the managed tiles beside Internal children.

The authenticated stop-before-start reproduction now returns the delayed child as Finished with a maximum of 30 nonworking children. The targeted hub run passed all 32 tests, and the focused Chromium and Firefox runs passed all 16 cases. Both managed role labels begin 15 pixels below the phone tile top, matching the mockup.

### Remediation 3

Verification confirmed all eight previous cases. Package archive adds a distinct transition into inactive state. The hub now applies the same retention at state reads and writes so inactive parents follow the cap. The authenticated package test verifies both the Agents result and the record on disk. The targeted Hub, package and state tests passed all 74 cases.


## Final verification

The fourth verifier returned PASS at `e554e4e697d5eb92b35e5eaad0f2ecf93b67801e`. The authenticated package archive retained 29 Finished children and one No status reported child in both the Agents response and the saved coordinator. A delayed Claude stop moved the final child to Finished using source time. The verifier rechecked all eight previous fixes and the archive path, replayed provider and privacy checks, and compared both approved mockups. Desktop Fit read 69% against the mockup's 70%. The phone Explore tile started one pixel above its mockup position.

The final targeted run passed 201 machine tests, 33 hub tests, 74 hub, state queue and package tests, and 208 browser tests with 34 scheduled skips. No feature gaps or rare paths remained.

### Full pre-push run

```text
commit e554e4e697d5eb92b35e5eaad0f2ecf93b67801e
suite viewer-browser exit 1 seconds 1744
suite viewer-node exit 1 seconds 281
suite machine exit 0 seconds 319
suite test-support exit 0 seconds 41
suite sensitivity exit 0 seconds 8
suite codex exit 0 seconds 29
suite install exit 0 seconds 86
suite sudo-helper exit 0 seconds 10
```

The viewer Node suite passed 1,563 cases and failed one. The browser suite passed 2,573 cases, skipped 47 and failed nine. All ten failures reproduced on the comparison commit. The remaining six suites exited 0.

### Full-run comparison failures

The comparison checkout was `d45cc66871ec94b053162e92393ee6fd147ac624`. Each test below failed at the verified commit and reproduced the same assertion or timeout in that checkout. The full run used three browser and three Node workers after the initial launch exited before reporting a summary.

| Full-run check | Matching result on the comparison commit |
| --- | --- |
| `viewer/test/app-snapshot.test.js:76`, captured Threads list | The object added `board_lane: 'active'` and `show_in_threads: true` against the saved snapshot. |
| `viewer/test/app-asides.spec.js:51`, Chromium archive controls | The archive case exceeded 30 seconds and `page.unrouteAll` reported that the target was closed. |
| `viewer/test/app-hidden-tabs.spec.js:79`, Chromium aside visibility and poll | The click on `getByRole('button', { name: /Aside 1 ·/ })` exceeded the test's 30-second limit. |
| `viewer/test/app-threads.spec.js:973`, Chromium phone double tap | The answered tag returned `Answered` where the test expected `You picked Not quite`. |
| `viewer/test/background-network.spec.js:218`, Chromium late save and new draft | The DOM image identity assertion at line 232 expected `true` and received `false`. |
| `viewer/test/background-rendering.spec.js:285`, Chromium and Firefox Features panels at 1280 and 390 px | Both viewports expected eight `.v-group` elements and found nine. |
| `viewer/test/app-views.spec.js:748`, Chromium project discovery retry | The `#side-projects` assertion timed out waiting for `retry` and kept the same `fresh` sidebar after 5000 ms. |

The comparison runs used the same test files, browser project and named test cases. Where a timing-sensitive test passed on its first replay, repetitions in the unchanged comparison checkout reproduced the failure. The independent verifier also reproduced the snapshot assertion on the comparison commit.
