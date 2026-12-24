---
slug: lead-answers-mid-wait
date: 2026-12-23
implemented-by: "standard / gpt-6.1-terra (T2, T3, T4; T1 at xhigh effort after two Standard attempts), light / gpt-6-luna (T5); T4 Source remap finished by the sub-lead (claude-opus-5-5)"
verified-by:
  - round: 1
    lane: top / gemini-4-neon
    checks: standard and light / gpt (gpt-6.1-terra, gpt-6-luna)
  - round: 2
    lane: top / gemini-4-neon
    checks: standard and light / gpt (gpt-6.1-terra, gpt-6-luna)
---

# Completion Report — Leads answer you while they wait

Written for a hostile reviewer: every claim checkable, no claim without evidence.

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| 1. Replies after a steered message are public (`steeredTurns` manifest flag, `inputShow`, `renderTurn` skips `after` inheritance for steered turns) | this run | `connectors/claude/manifest.js:3`; `connectors/contract.js:77`; `connectors/registry.json` (regenerated); `viewer/app/follow-through-publication.js:72-75`; `viewer/app/follow-through.js:32`, `:125-127`; `connectors/hub-common.js:303`, `:309`, `:319` | `viewer/test/app-follow-through-publication.test.js`: `native Claude steers start public turns without inheriting private replies`, `steered publication and reply-due result filtering`, `publication respects connector and transport for mid-turn input`; `machine/test/connectors-contract.test.js` `steeredTurns is an optional boolean`; `node connectors/export.js --check` |
| 2. Native Claude steered rows become their own turn, `steered: true` | this run | `connectors/claude/hub.js:51-55` (`steeredInput`), `:60-61` | publication test above (fixture shape from Finding 5, and negative cases without `hostsOwnTurn`, without `delivery_id`, other sessionId); live CLI check below |
| 3. A steered record settles from its own reply (`record.steered`, never `shared`; Codex unchanged) | this run | `viewer/app/follow-through.js:108` (`reserve`), `:159` (later steers), `:164-165` (`delivered`), `:433` (`weigh`) | `viewer/test/app-follow-through.test.js`: `native Claude steers settle their own replies while opening input stays shared`, `Codex native mid-turn input retains the shared continuation rule`, existing `a shared turn cannot answer; the separate turn can` |
| 4. Rules wording | this run | POLICY `viewer/app/follow-through.js:28`; `machine/lib/native/tools.js:75` (shell_wait), `:173` (disposition); `machine/lib/native/lead.js:3-5`; `protocol/app/lead.md:32`, `:134-135`; `protocol/app/project-lead.md:39` (Project memory, after the first paragraph), `:100` (Speak only) | `node --test viewer/test/protocol-rules.test.js` 86/86; rendered text read (Log, T4 acceptance) |
| 5. Safety net `reply-due.js` (activation on `reportsText`, items (a)/(b), nudge at call start, max 3, clear at turn end, reminder texts) | this run | `machine/lib/native/reply-due.js:3-46`; `machine/lib/native/tools.js:609-610`, `:793`, `:805-812`; `machine/lib/native/runner.js:171-178` | `machine/test/native-runner.test.js`: `reply-due follows disposition text, call start order, turn boundaries and the nudge limit`, `text-reporting adapter signals one reminder for an accepted steer and none for a late receipt`, `reply-due bounds text by bytes and preserves structured tool results` (cases 1-11 mapped in `reports/T1.md`) |
| 6. Text reporting (Claude `assistant` frames, Codex `agentMessage`; memory only, 64 KiB) | this run | `connectors/claude/native.js:10`, `:50-53`; `connectors/codex/native.js:40`, `:120`; buffer bound `machine/lib/native/reply-due.js` `text()` | `machine/test/native-providers.test.js`: `Claude reports active assistant text without changing events`, `Codex reports active agent messages without changing events`; live CLI frames below |
| 7. Steer wiring (`observe` returns `{accepted:'steer', turn}` after journaling, active turn only) | this run | `machine/lib/native/protocol.js:101`, `:111-112`, `:198-200`; `machine/lib/native/runner.js:173-178` | `machine/test/native-runner.test.js`: `steer acceptance is returned once after journaling and never after settlement` |
| 8. Reminder never shows in chat | this run | `connectors/hub-common.js:230-233` (`foldResults`: standalone content item and trailing paragraph) | publication test `steered publication and reply-due result filtering` (string paragraph, bare-array item, plain result) |
| 9. Guide | this run | `docs/guide/threads.md:70` (What does Send now do?), `:280` (Can I take control of a native agent?); `docs/guide/README.md:8`, `:14`; shifted `Source:` references across `docs/guide/` | difflib remap check (Log, T4 acceptance): every changed reference cites the same text as at `fd3e9b538`, or a new line opened and confirmed |
| 10. Lesson Lb27106 | not this build | — | The lead's job at completion (brief) |
| Router | this run | `machine/AGENTS.md:37` (`lib/native/reply-due.js` row) | read |

## Deviations from plan

None in behaviour. Implementation notes: `tools.create` takes `reportsText` as a trailing argument (runner passes `adapter.reportsText`); `inputShow` takes a `steeredTurns` argument derived by `publication()` from the target's manifest; the Claude steered turn keeps its `after` link and only the inheritance of hidden replies is skipped.

## Routers

`machine/AGENTS.md`: new row for `lib/native/reply-due.js` (in-memory per-turn reply reminders and text matching for native agent tools). No other router named a touched file in a way that became false.

## Validation evidence

Integrated build at `264edcc68` (all code merged; later commits change only `docs/` and `protocol/`, `git diff --stat 264edcc68 HEAD -- . ':(exclude)docs' ':(exclude)protocol'` is empty):

```
node --test machine/test/native-runner.test.js machine/test/native-providers.test.js machine/test/connectors-contract.test.js
# tests 140
# pass 140
# fail 0
node connectors/export.js --check        -> exit 0
npm --prefix viewer test -- test/app-follow-through-publication.test.js test/app-follow-through.test.js test/app-chat.test.js
# pass 185
# fail 0
```

At `1c7ca8814`: `node --test viewer/test/protocol-rules.test.js` → `# pass 86`, `# fail 0`.

Broad-suite notes from worker reports (outside the changed files, each re-run alone and passing): `machine/test/service-live-restart.test.js` "protected submission boundary persists across restart…" and `machine/test/service.test.js` "idle usage timeout kills the child…" (pass 2/2 alone); `test-support/test/full-run.test.js` overlap timing (15/15 on the feature branch alone); `machine/test/...` "manual control waits for exclusive ownership…" (passed on isolated repeat). All failed only while other suites ran concurrently.

### Check Once Built (sub-lead-owned)

- **C1** (native Claude lead mid-wait answer shows, wait resumes, no end-of-turn repeat): checked in parts; the whole app path with a live native lead on this code needs the installed service, which runs from the canonical clone. Evidence:
  - Live `claude -p` 2.1.348 (haiku, stream-json, `--replay-user-messages`, three sequential `sleep 15`; second user message written at t=5 s): `1.1 tools=['sleep 15']`, `16.1 user replay 'is it done? …'`, `17.8 assistant 'PINEAPPLE\n\nNot done yet. The first sleep 15 finished, and two remain.'`, `17.9 tools=['sleep 15']`, `34.0 tools=['sleep 15']`, `49.8 result` — answer at the next tool boundary, wait resumed in the same turn.
  - That run's on-disk transcript row for the steer is exactly the Finding 5 shape (`queued_command`, `commandMode: prompt`, `rowSource: local`, `hostsOwnTurn: true`, `delivery_id`, no `origin`, `entrypoint: sdk-cli`). `viewer/app/chat.js` `transcriptItems('claude', raw, native thread)` on the real file gives: human "Run these…", tool Bash, **human "is it done?…"**, **assistant "PINEAPPLE…"**, tool Bash, tool Bash, assistant "All three…" — the steer is its own turn with its answer.
  - The real stream frames fed to the merged Claude adapter call `agentTool.text` with the started turn id for the PINEAPPLE text mid-turn.
  - No end-of-turn repeat: `app-follow-through.test.js` `native Claude steers settle their own replies…` (no continuation queued).
- **C3** (mid-turn text in the thread within ~10 s): the PINEAPPLE row's timestamp (23:25:55.550Z) is 32 s before the turn's last row (23:26:27.626Z): Claude writes it to its transcript mid-turn. The hub reads native transcripts through the machine on each chat read (`viewer/app/chat.js:31`, `machine/service.js` `transcript()` copies the source on each call), so the row is visible on the next chat poll. Not timed end to end in the app.
- **C4** (native project lead replies mid-turn): delivery eligibility — scratch variant of `app-durable-lead-delivery.test.js` "a native lead steers direct messages in order…" with `thread.project_lead = true` and project leads on (reverted afterwards): `WRITES [["begin","ordinary"],["is it done?","send_now"]]`, pass 1. `nativeCorrection` (`viewer/app/sessions.js`) has no project-lead exclusion; `project-follow-delivery.js` `blocksSendNow` blocks only during follow-update turns (unchanged, per Spec). Rendering of a trailer-less steered turn: publication test case 5. Not run with a live project lead.

### Full run and later checks

Full run (`bash test-support/full-run.sh <log-dir>`), started by the sub-lead after verification attempt 2 passed. Tested commit `85f3890cc`, which is the verified commit `1330fbf5c` plus one PLAN.md Log line (`git diff --stat 1330fbf5c 85f3890cc`: `docs/plans/lead-answers-mid-wait/PLAN.md | 1 +`). `summary.txt`, unedited:

```
commit 85f3890cc471e082070c3b9629e2484e89b25e02
suite viewer-browser exit 0 seconds 687
suite viewer-node exit 0 seconds 288
suite machine exit 0 seconds 213
suite test-support exit 0 seconds 66
suite sensitivity exit 0 seconds 1
suite codex exit 0 seconds 26
suite install exit 0 seconds 56
suite sudo-helper exit 0 seconds 0
suite secret-helper exit 0 seconds 1
```

No failures; nothing to confirm on main.

Focused checks on later commits: None (the full run tested the verified tree plus a plan-only line).

## Known gaps / residual risks

- Accepted Risk (planning): one unneeded reminder when Claude's MCP call reaches the runner before the stdout frame with the text written just before it.
- An item (a) opens when the disposition relay resolves, including an `unconfirmed` hub reply; worst case is one reminder.
- A tool call while the runtime is in `starting_turn` keys reply-due state by the submit id; that state is cleared only at runner exit (small, bounded).
- GPT (Codex) answers may stay hidden until the turn ends (D10, split to its own thread).
- C1/C3/C4 were not run end to end against a live installed app on this code (see above).

## Remediation rounds

### Remediation 1 (verification attempt 1)

Gap: whitespace-only assistant text closed open steer reminder items (Spec 5 (b)). Fix (T6, light / gpt-6-luna, commit 89c4e9a32): `machine/lib/native/reply-due.js:30` returns early when the whitespace-normalised text is empty. Cause: `text()` treated any non-empty string as visible text; reply-due.js owns what counts as visible text for reminders. Test: `machine/test/native-runner.test.js` `reply-due follows disposition text, …` now asserts `"\n\n"` and `"   "` after a steer leave reminder (b) open; `node --test machine/test/native-runner.test.js` → `# pass 95`, `# fail 0` (re-run by the sub-lead on the merged branch).
