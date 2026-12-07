---
slug: codex-stop-hook-recovery
date: 2026-12-07
implemented-by: GPT Standard / gpt-6.1-terra and GPT sub-lead / gpt-6.2-sol
verified-by: [GPT verifier attempt 5]
---

# Completion Report — Move Codex to structured Stop hooks

## Spec coverage

Source references in the initial coverage table are relative to verification target `52d3f8ed67a6cabef558df9d50bf12496f95e2ba`. Later changes are described under Remediation.

| Spec item | Origin | Implemented at | Validated by |
|---|---|---|---|
| S1 launch-scoped registration and policy-aware compatibility | this run | `connectors/codex/stop-launch.js:10`, `connectors/codex/machine.js:498` | Installed interactive start and resume, unrelated saved trust and concurrent shared account fixture. Effective managed-only, disabled, older and unreadable policy fixtures. |
| S1 unattended hook review and initial input | this run | `connectors/codex/machine.js:549` | Real service and tmux launch at the shared pane dimensions. The startup splash can show a composer before hook review, so readiness waits for the loaded composer. Both real review overlays were dismissed with Escape. |
| S1 clean structured stdin intake and legacy bridge compatibility | this run | `machine/hook.sh:8`, `machine/lib/hook-in.js:10`, `connectors/contract.js:32` | Private spool, stalled endpoint, invalid input, Bash bridge path and legacy behavior in the hook suites. Installed Codex used the actual bridge. |
| S2 normalized identity, verified first binding and deferred terminal verification | this run | `connectors/codex/stop-evidence.js:12`, `connectors/codex/stop-evidence.js:87`, `machine/lib/structured-turns.js:167` | Installed CLI first binding and same-turn continuation. Fixtures for claimed path containment, nullable answer or absent path, partial rows, adjacent turn, failed continuation and abort. |
| S2 offline admission, independent panes, durable preparation and replay | this run | `machine/lib/structured-turns.js:72`, `machine/lib/structured-turns.js:194`, `machine/lib/structured-turns.js:252` | Pending restart, durable-before-raw-retirement restart, late second raw observation, stalled relay and independent panes in `machine/test/codex-stop-completion.test.js`. |
| S2 turn-scoped quota, ordinary exhaustion and original reading time | this run | `connectors/codex/stop-evidence.js:56`, `connectors/codex/stop-evidence.js:74`, `viewer/app/sessions.js:1242` | Exact and windowless marker, ordinary or compatible bucketless data, mixed ordering, named reserve and unfamiliar buckets, workspace and generic errors, markerless 100%, weekly-only and staggered resets, delayed account readings. |
| S2 original report, receipt and protected assignment ownership | this run | `machine/lib/structured-turns.js:44`, `machine/service.js:180`, `machine/service.js:2392`, `viewer/app/lead-recovery.js:250`, `viewer/app/sessions.js:1385` | Paused relay status and same-ID retry with acceptance and turn attribution. Verified report from the earlier turn, empty answer, success at quota, older failure and downgrade isolation, once-only model and effort reassessment, and no fabricated ordinary limit. |
| S2 reset ownership, Continue guard and queue order | this run | `viewer/app/sessions.js:759`, `viewer/app/sessions.js:1307`, `viewer/app/sessions.js:1329`, `viewer/app/sessions.js:1477` | Staggered resets, both hub expiry paths after persisted restart, success before and after reset, independent account switch, delayed interrupting limit, and exact guarded Continue. |
| S2 scanner success and ordinary-limit compatibility | this run | `connectors/codex/managed-turn.js:282`, `machine/lib/managed-turns.js:268`, `machine/lib/managed-turns.js:310`, `viewer/app/sessions.js:783` | Both arrival orders, stable prepared event and guard, windowless bucketless no-Stop recovery, abort attribution without scanner-only failure settlement, and exact empty-queue same-ID retry after restart. |
| S3 connector, API, router and guide updates | this run | `connectors/README.md`, `machine/AGENTS.md`, `machine/API.md`, `viewer/app/API.md`, `docs/guide/threads.md`, `docs/guide/README.md` | Registry export check and source-reference remap against the comparison commit. |

## Check Once Built

| Check | Evidence |
|---|---|
| 1. Reversed provider turn IDs | `viewer/test/app-codex-stop.test.js:155` applies both events and records increasing machine sequence values separately. |
| 2. Continued turn and shared account observation time | `machine/test/codex-stop-evidence.test.js:85` anchors expiry to the terminal turn's reading after the early Stop. The installed CLI ran two same-ID Stops. `viewer/test/app-codex-stop.test.js:186` preserves the final rollout time after an intervening account reading and replay. |
| 3. Staggered exhausted windows | `machine/test/codex-stop-evidence.test.js:41` selects the weekly reset with both windows exhausted. `viewer/test/app-codex-stop.test.js:304` holds through the earlier reset. |
| 4. Paused outbound relay and protected status or retry | `machine/test/codex-stop-completion.test.js:76` verifies a running accepted receipt, attributed provider turn and same generation, and rejects a second paste. |
| 5. Exact windowless reached marker | `machine/test/codex-stop-evidence.test.js:71` admits exact reached evidence. `machine/test/codex-missed-turn-end.test.js:867` exercises the windowless compatibility case through either winning path and checks the original observation plus the existing inferred hour. |
| 6. Completed quota hold and restarted hub | `viewer/test/app-codex-stop.test.js:203` restarts with both queue items and exercises retry and expiry-sweep ordering. The first message sends once with no added Continue or result. |
| 7. Original answer despite later answer and once-only report | `machine/test/codex-missed-turn-end.test.js:867` appends a later answer after scanner preparation and replays the original recovery. `viewer/test/app-codex-stop.test.js:244` delivers the original verified report once and refuses transcript fallback for an empty answer. |

## Deviations from plan

None. The guide and tests retain the planned scope around currently enrolled scanner recovery. Scanner scheduling and input matching outside the exact same-ID retry exception, new scanner-only failure settlement, and recovery with no first Stop are deferred follow-ups.

## Routers

`machine/AGENTS.md` now routes the two hook transports and the structured completion library. `connectors/README.md` documents optional verification methods and their manifest contract. Guide citations moved with their source, using the comparison tree's lines as the remap input.

## Validation evidence

### Targeted tests

```bash
node --test machine/test/char-hook.test.js machine/test/char-hook-suppression.test.js machine/test/hook-timing-lookup.test.js machine/test/service.test.js machine/test/adapters-loaded.test.js machine/test/connectors-contract.test.js machine/test/name-guard.test.js machine/test/codex-stop-launch.test.js machine/test/codex-stop-completion.test.js machine/test/codex-stop-evidence.test.js machine/test/codex-missed-turn-end.test.js machine/test/codex-lead-recovery.test.js
node --test viewer/test/app-codex-stop.test.js viewer/test/app-codex-missed-turn-end.test.js viewer/test/app-switch.test.js viewer/test/app-thread-work.test.js
node --test machine/test/codex-stop-completion.test.js
node connectors/export.js --check
git diff --check
```

```text
Machine target run: tests 255, pass 255, fail 0
Hub target run: tests 64, pass 64, fail 0
Machine completion rerun after adding the stalled relay fixture: tests 5, pass 5, fail 0
Connector registry export: exit 0
Whitespace check: exit 0
```

### Installed CLI

`python3 machine/test/fixtures/codex-stop/installed.py` ran with the installed `codex-cli 0.172.0` in an isolated home and printed:

```text
PASS interactive start and resume, concurrent shared account; real Wheelchair structured Stop spool
```

The separate real machine-service check used loopback model and hub endpoints, a fresh HOME and CODEX_HOME, a private tmux socket, and stand-ins for systemd commands. It used the project's normal start, account-switch, and submit routes. It seeded one trusted fixture hook to ask for continuation, plus an unrelated untrusted command that would leave a marker if it ran. Both account fixtures preserved their hook files. The temporary harness is `/tmp/wc-stop-build.wjI4G9/service-installed.cjs`. Run it from the checkout with:

```bash
fixture_dir=$(mktemp -d /tmp/wcs.XXXXXX)
mkdir -m 700 "$fixture_dir/home"
env -i HOME="$fixture_dir/home" CODEX_HOME="$fixture_dir/home/.codex" PATH="$PATH" LANG=C.UTF-8 TERM=xterm-256color WHEELCHAIR_SPOOL_INTERVAL_MS=400 \
  node /tmp/wc-stop-build.wjI4G9/service-installed.cjs "$PWD" "$fixture_dir" "$(command -v tmux)" "$(realpath "$(command -v codex)")"
```

```text
Installed CLI start bound the rollout. Two real Stop calls shared a turn ID and produced one verified final completion.
Installed CLI account-switch resume retained the session ID, used a new turn ID and safe overlay dismissal, and relayed the verified completion once.
```

The comparison commit is `acd6f30b12e0d5fb4db7ca917f8f9e48e46e40ec`. Durable lead message delivery was not on that base. The current base includes the committed-thread queue work index, covered by `viewer/test/app-thread-work.test.js` and the restarted empty-queue retry test.

## Known gaps / residual risks

Older CLI selection was exercised through an effective-policy fixture. Only Codex 0.172.0 was available for installed-CLI integration. A CLI whose policy response is unavailable or incomplete receives no Wheelchair registration.

## Remediation rounds

### Verification 1

The verifier checked `52d3f8ed67a6cabef558df9d50bf12496f95e2ba`. Its prescribed S1, S2 and focused checks passed, including installed CLI, but four edge probes failed and the recovery route description was incomplete. We reproduced an additional first-binding ownership case. [REMEDIATION-1.md](REMEDIATION-1.md)

- A verified first Stop can bind the originating pane even when a later provider turn now owns activity. Stop verification waits for the existing pane submission lock so a delayed completion cannot change the sequence observed by a newer paste.
- The hub records structured receipt settlements at application. A later same-ID reply or reconciliation cannot restore an already settled active receipt. The regression also exercises completion without a managed generation.
- Successful quota hold metadata survives an independent account switch that overlaps reset. Ready then releases the original queue without adding a carry-on prompt.
- Quota-interrupted startup completes with a guard stamped from the verified terminal rollout boundary. Eligible leads use the ordinary guard path. Other structured roles can submit the single guarded Continue without scanner enrollment. A nonempty composer blocks the guarded paste.
- The API contract describes the ordinary-limit abort exception and guarded startup resume. Guide citations and the committed whitespace check were refreshed.

The targeted machine remediation run passed 65 tests. The targeted hub remediation run passed 67 tests. The installed sandboxed service replay again passed interactive first binding, two same-turn Stop calls delivering one final answer, and account-switch resume. No rare paths were accepted.

### Verification 2

The verifier checked `bf29575cf010cfa3bb5d4eabeeb40a3930a3b523`. Its 327 prescribed and focused tests passed. Two independent reproductions found a pending Stop could be dropped when a different Stop first bound the rollout, and an in-flight receipt lookup could overwrite a terminal acknowledgement. Those reproductions and the 59 machine remediation tests now pass. The receipt and guarded-submit route descriptions document when acknowledgement and scanner enrollment apply. [REMEDIATION-2.md](REMEDIATION-2.md)

### Verification 3

The verifier checked `25cc2fa7e007102debf4700d95760b75e958d964`. The pending-binding and receipt-acknowledgement probes passed, including a restart with two already-pending Stop observations. The installed CLI checks passed, along with 329 prescribed and focused tests and 92 adjacent launch and switch tests. The existing project-tools argv fixtures expected a legacy hook even without an explicit launch selection. They now exercise the ordinary tool-only command and both approved hook modes, and check argument order and redaction after the change. The targeted run passed 32 tests. [REMEDIATION-3.md](REMEDIATION-3.md)

### Verification 4

The independent verifier checked `e0e8f011607fcbf1de91cf033aaa5b5afa6a5117` and passed S1–S3 and all seven Check Once Built rows. S1 passed 202 tests, S2 passed 84, and the focused Stop checks passed 35. Isolated Codex 0.172.0 confirmed interactive start, resume, and one completion from two Stops on the same turn. [Verifier report](/tmp/wc-stop-build.wjI4G9/verify-4-result.md)

The full suite on that commit found two additional regressions. The stale legacy turn-end event can again clear the existing failure card and wait for a newer turn end before releasing queued work. The version probe is now recorded separately by the project keys test, which checks that it receives none of the selected or held-back fixture keys. The fixed scratch tree passed 185 viewer tests and 35 machine launch tests. The all-diagram Chromium check also timed out during the full run and passed in isolation at both the comparison and reviewed commits. [REMEDIATION-4.md](REMEDIATION-4.md)

### Verification 5

The independent verifier passed `f899713b677b316efda6db2736d2e23ba90b3397`. The remediation checks passed 185 hub tests, 35 launch tests, and the Chromium all-diagram test. The picker passed 749 viewer tests and 40 machine tests. The prescribed suites, focused probes, and isolated installed Codex 0.172.0 acceptance again covered S1–S3 and all seven Check Once Built rows. The installed machine fixture verified one final completion from two Stops on the same provider turn, followed by a successful account-switch resume. [Verifier report](/tmp/wc-stop-build.wjI4G9/verify-5-result.md) · [Installed CLI](/tmp/wc-stop-build.wjI4G9/retry-exact-installed.log) · [Machine service](/tmp/wc-stop-build.wjI4G9/retry-exact-service.log)

## Full repository run

The full command ran with `WHEELCHAIR_BROWSER_WORKERS=4` to reduce contention after the first run's browser timeout. The browser diagram check completed in 22.6 seconds in Chromium. No failures were accepted as baseline and no rare paths were accepted.

```text
commit f899713b677b316efda6db2736d2e23ba90b3397
suite viewer-browser exit 0 seconds 1326
suite viewer-node exit 0 seconds 201
suite machine exit 0 seconds 628
suite test-support exit 0 seconds 82
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 19
suite install exit 0 seconds 44
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 35
```
