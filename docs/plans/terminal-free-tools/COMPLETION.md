---
slug: terminal-free-tools
date: 2026-12-27
implemented-by: standard (gpt-6.1-terra) for T2-T13; heavy (gpt-6.2-sol) for T1's last attempt; sub-lead claude
verified-by:
  - round: 1
    lane: top tier, claude
    checks: gpt (standard and heavy)
  - round: 2
    lane: top tier, claude
    checks: gpt (standard and heavy)
---

# Completion Report — Project tools for agents without terminals

Paths are at the commit that added this report. "NR" is `machine/test/native-runner.test.js`, "FT" `machine/test/folder-tools-launch.test.js`, "NP" `machine/test/native-providers.test.js`, "WS" `machine/test/win-tool-service.test.js`, "PI" `viewer/test/app-native-pilot.test.js`.

## Spec coverage

Every row's origin is **this run**; the plan had no Prior Work.

| Spec item | Implemented at | Validated by |
|---|---|---|
| Who gets tools (full grant and a tools role) | `machine/lib/native/lead.js:372` | NR `native project tool eligibility follows role and full grant` (spec test 3) |
| One preparation for both kinds of launch | `machine/lib/tool-preparation.js:17,175,186,200,222`; `machine/service.js:3189` | FT `terminal launches match the captured preparation fixture` (test 1), 30 launches; same test and fixture pass on the pre-move code `273f89177` |
| One connector `context`; `launchExtras` terminal-only | `machine/lib/tool-preparation.js:31`, `machine/service.js:2026` | unchanged `machine/test/char-service-branches.test.js` |
| Keyed scripts decided by the adapter | `machine/lib/tool-preparation.js:70` | NR `native Claude bridge includes a keyed script` (test 4); FT `native preparation bridges keyed Claude scripts...` |
| Native warning rows keep their version | `machine/service.js:2044,2070,2079` | `machine/test/project-tools-service.test.js:192,227`; NR `old native provider versions keep their warnings...` (test 2) |
| Launch order, 30 s Windows limit, `afterLaunch` | `machine/lib/native/lead.js:372-404,572` | WS `native Windows launch writes waiting and passes values to CLI and shell before role`; NR environment test |
| Instructions, long scripts, one `wc.js tool` description | `machine/lib/native/tools.js:289-315`, `machine/lib/native/lead.js:399` | NR `delayed native lead initialization...` (test 12), `Antigravity names only bridge scripts...` (test 13), `Kimi and Pi retain warnings...` (test 9) |
| `nativeServers` for every connector, four named differences | `connectors/claude/machine.js:356,369`, `connectors/codex/machine.js:176,214,429`, `connectors/agy/machine.js:332,367`, `connectors/kimi/machine.js:491`, `connectors/pi/machine.js:98` | `machine/test/project-mcp.test.js` `native and terminal translations agree on loaded rows and skips`; `project-mcp-codex.test.js`, `project-mcp-agy.test.js` (test 2) |
| Version floors | manifests line 3; `connectors/common.js:27`; `connectors/contract.js:80` | `project-mcp.test.js` `native version floors, defaults and group directories`; NR old versions test |
| Claude servers through an unnamed file on fd 3 | `machine/lib/native/runner.js:422-434`, `connectors/claude/native.js:8-20` | NR `native Claude receives project servers on an unlinked descriptor` (test 5) |
| Claude resource tools | `connectors/claude/native.js:9` | NR `native Claude and Antigravity offer resource tools only with loaded servers` (test 14) |
| Codex over stdin on start and resume | `connectors/codex/native.js:28` | NP Codex tests; NR `native Codex resends the same project servers after manual control` (test 6) |
| Antigravity over ACP | `connectors/native-acp.js:160` | NP `Antigravity delivers and approves only recorded project server calls` |
| Keys: only surviving servers, holdback over all entries | `machine/lib/tool-preparation.js:186` | FT `keyEnv filters surviving servers...`; NR `native server environment filters...` (test 8) |
| Server environment, removed sign-in names | `machine/lib/native/lead.js:375-390`, `machine/lib/tool-preparation.js:222`, `connectors/common.js:15` | NR `native server environment filters...` (test 8) |
| Names and approval; `wheelchair` alias | `connectors/common.js:32`, `connectors/native-acp.js:15-31` | NR `native Claude aliases a project server named wheelchair...` (test 7); NP Antigravity tests |
| Refusal label and the hub's follow-up | `connectors/native-acp.js:31`, `machine/lib/native/runner.js:89` | NP `Antigravity labels refused project calls safely`; PI `native Antigravity server refusal names the call and keeps call_mcp_tool` (test 15) |
| Lifetime: nothing saved, nothing prepared again | `machine/lib/native/runner.js:422` | NR descriptor test (after SIGKILL) and manual control test |
| `heldNativeNames()` and its three callers | `machine/service.js:1379,1498`, `machine/lib/win.js:789` | `machine/test/win-tool-sweep.test.js:29`, `machine/test/win-forward-service.test.js:239`, `machine/test/win-tool-ready.test.js:114`; WS restart tests (test 10) |
| `timeoutMs` for `beforeLaunch` | `machine/lib/win.js:352,414` | `machine/test/win-tool-ready.test.js:92,103` |
| Startup limit 25 s | `machine/lib/native/lead.js:397`, `owners.js:67`, `runner.js:435` | NR `ACP startup deadline extends only when a project server is sent`; PI `slow native Windows copy and server join the hub retry` (test 16) |
| Groups: the primary's servers only | `machine/lib/tool-preparation.js:20` | `machine/test/multi-repo-workspace.test.js` `native group loads only the primary repository servers from its checkout` (test 11) |
| Documents | `machine/AGENTS.md`, `machine/API.md`, `connectors/README.md`, `protocol/tools.md`, `docs/guide/` | guide reference check, `reports/T5.md` |
| Real checks R1-R4 | — | `reports/T6.md` |
| Real checks R5 | — | `reports/T8.md`, `reports/T11.md`, `reports/T12.md`, `reports/T13.md` |

## Check Once Built

| Row | Owner | Result |
|---|---|---|
| C1 | T6 | **Passed twice** with real Codex 0.180.0. The server took 8 s to start; its tool was called in the first turn, which finished in 18.1 s and 17.7 s (`reports/T6.md`) |

## Deviations from plan

- The Spec's T5 became T5 (documents), T6 (R1-R4, C1) and T8 and T11-T13 (R5); Spec tests 10, 15 and 16 moved from T4 to T7.
- The version warning uses the program's full name, so Claude's reads "Claude Code 2.1.358 or newer".
- `machine/lib/project-keys.js` was edited, though it is not in the Spec's file table: its `${NAME}` pattern became one shared helper instead of a second copy.
- `reports/T6.md` marks Antigravity's keyed `.mcp.json` server as failed because it got no key. The Spec's table gives those keys to Claude and Codex only, and an Antigravity terminal does not get them either (`connectors/agy/manifest.js`, `injectProjectKeys: false`), so this is not a deviation.

## Routers

`machine/AGENTS.md` has a row for `lib/tool-preparation.js` and updated rows for `service.js`, `lib/win.js` and `lib/native/{lead,runner,owners,tools}.js`. `connectors/README.md` documents the new contract fields.

## Validation evidence

Run by the sub-lead on the merged build (`6ef451503`, all code and tests):

```text
node --test folder-tools-launch project-tools-service char-service-branches remediation-r5   tests 105  pass 105  fail 0
node --test project-mcp project-mcp-codex project-mcp-agy native-providers connectors-contract   tests 122  pass 122  fail 0
node --test native-runner comparison-launch multi-repo-workspace   tests 228  pass 228  fail 0
node --test win-tool-service win-tool-sweep win-forward win-forward-service win-service win-tool-ready   tests 111  pass 111  fail 0
npm --prefix viewer test -- test/app-native-pilot.test.js   tests 36  pass 36  fail 0
node connectors/export.js --check   exit 0
```

The picker selects all nine suites. They passed on T5's branch, which held T1-T4 (`reports/T5.md`).


### Real checks

| Check | Result | Evidence |
|---|---|---|
| R1 Claude, Codex, Antigravity | Passed on 2.1.358, 0.180.0 and 1.6.4; see Deviations for Antigravity's `.mcp.json` key | `reports/T6.md`; keyed folder server and script on Antigravity in `reports/T8.md` |
| R2 Kimi, Pi | Passed | `reports/T6.md` |
| R3 Codex takeover and return | Passed | `reports/T6.md` |
| R4 Antigravity HTTP, slow start, 65 s bridge script, 185 s script through the shell | Passed | `reports/T6.md` |
| R5 `windows-live.sh` | Bridge, Unity import, Unity test and editor launch passed. The Unity MCP instance step **failed**, exit 1, with the same error at the merge-base | `reports/T8.md` |
| R5 native agent, Windows server and forwarded HTTP server, before and after a service restart with no `wc-` tmux session | Passed with Antigravity 1.6.4 and Codex 0.180.0 | `reports/T8.md`, `reports/T11.md` |
| R5 native Unity instances and call | Passed with Codex 0.180.0 and Unity 6000.5.0f1: exactly one instance listed, at the fixture's path, then one read of the active scene. One of the two allowed attempts used | `reports/T13.md` |

### Full run and later checks

- Full run: passed on `5c035091b`, which differs from the verified `9a62c4f8c` only in `PLAN.md`. No failures. The runner uses the project's test cache by default: it ran the 8 test files whose inputs had no cached pass and reused stored passes for the rest.

```text
commit 5c035091b4a9e42a1be9ece73cf1443330711551
suite viewer-browser exit 0 seconds 89
suite viewer-node exit 0 seconds 48
suite machine exit 0 seconds 2
suite test-support exit 0 seconds 56
suite sensitivity exit 0 seconds 1
suite codex exit 0 seconds 0
suite install exit 0 seconds 0
suite sudo-helper exit 0 seconds 0
suite secret-helper exit 0 seconds 0
```

Focused checks on later commits: None.

## Known gaps / residual risks

- The Unity check ran with Collin's approval, with their settings backed up first. The worker reports that every MCP for Unity setting was restored and matched the backup. That rests on the worker's report alone: the sub-lead could not repeat the comparison, because the backup was gone. **Not restored:** Unity's own `kProjectBasePath`, `kWorkspacePath` and `LastUsedProjectPath`. They point at the check's deleted fixture copy, because the backup was deleted before they were put back. The lead decided to leave them. Unity also updated its own session count and session id. An added usage log (`UnityMCP/Logs/unity_mcp_server.log`) was left as it is.
- The first Codex check on Windows (T11) left two trust entries for its deleted scratch folder in `~/.codex/config.toml` there. They have been removed, with T13's own.
- Open fault that was there before this change: `windows-live.sh` fails at its Unity instance step on this build and at the merge-base. Its message says to set the transport to Stdio, and `reports/T8.md` repeats that as the cause, but the setting was already on Stdio (`reports/T12.md`) and a native agent found the fixture's editor with it (`reports/T13.md`). The cause is **not known**.
- On Windows, Antigravity and Codex were checked with the real programs. Claude was not.
- The machine service restart in R5 was made inside an isolated harness (old service closed, new one started on the same state), not by restarting a systemd service.
- No Mac was available. Mac coverage is GitHub's Mac checks after the push; the fd 3 tests do not use `/proc`.
- Two empty scratch entries stay in Kimi's shared project list, because no Kimi command removes them.

## Remediation rounds

### Remediation 1

Verification attempt 1 checked `84f6c47e0` and found two gaps, both in tests (`REMEDIATION-1.md`). No product code changed.

| Gap | Cause | Fix | Evidence |
|---|---|---|---|
| G1: the unknown-server refusal in Spec test 7 was not proved | The test recorded one valid call and asked about different ones, so the recorded-call rule refused them first | Each case records and asks about its own call: `machine/test/native-providers.test.js:1535-1565` | `reports/T9.md`: six breaks, each caught. Sub-lead: 70 tests, 0 fail; own break of the server name check fails the test |
| G2: the server in Spec test 15 never loaded | The fixture's commit was not pushed to the scratch origin the thread starts from | The fixture pushes; the test asserts that `sample` was sent, a matching call is approved and a changed one refused: `viewer/test/app-native-pilot.test.js:1269-1351` | `reports/T10.md`: three breaks caught; passes with the private server off, as on a Mac. Sub-lead: 36 tests, 0 fail |

### Verification attempt 2

Checked `9a62c4f8c`: PASS, no gaps. The verifier broke each rule behind G1 and G2, and both ends of Spec test 16, and the tests caught every break.
