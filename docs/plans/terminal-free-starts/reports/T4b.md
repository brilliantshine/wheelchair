# T4b — Native start placement

Base: `60da1249452f997338084b68a91421513bc71d0c`. Original placement report inherited from `4d74a7fce`; code tip for the final first validation: `d0360426a`. The original tables below are retained with current references.

## Work items

| Item | Implementation and evidence |
|---|---|
| 0 | Start refusals and wait guard: `viewer/app/sessions.js:1166`, `viewer/app/sessions.js:5093`; placement argument checks: `viewer/app/balancer.js:197`, `viewer/app/agy-placement.js:94`. The marked and deliberately unmarked checks are enumerated below. |
| 1 | Native kind, requirement, grants and unenrolled parent: `viewer/app/start-problems.js:19`; launch body: `viewer/app/sessions.js:1071`. |
| 2 | Shared sign-in evidence and cause table: `viewer/app/start-problems.js:9`, `viewer/app/start-problems.js:36`; sign-in diagnosis uses it in `viewer/app/balancer.js:84`. |
| 3 | Block before reserve, family, request and pin: `viewer/app/balancer.js:213`, `viewer/app/balancer.js:220`, `viewer/app/balancer.js:224`, `viewer/app/balancer.js:235`, `viewer/app/balancer.js:241`; inherited pool persistence and request boundary: `viewer/app/launch-admission.js:10`, `viewer/app/sessions.js:4998`. |
| 4 | Save and restore a pinned lead's AI and pool: `viewer/app/sessions.js:1003`, `viewer/app/sessions.js:1035`, `viewer/app/sessions.js:1500`. |
| 5 | Skip notes: `viewer/app/start-problems.js:53`, `viewer/app/balancer.js:370`, `viewer/app/sessions.js:1385`; safe agent answer: `machine/lib/native/tools.js:876`. |
| 6 | Problem wait, quota reset and stored wait fields: `viewer/app/start-problems.js:65`, `viewer/app/balancer.js:456`, `viewer/app/sessions.js:565`, `viewer/app/sessions.js:1302`; no sign-in diagnosis is returned for a problem wait at `viewer/app/balancer.js:457`. |
| 7 | Terminal parent's helper refusal: `viewer/app/balancer.js:215`. |
| 8 | Status cache invalidation for `native_program`: `viewer/app/sessions.js:487`, `viewer/app/sessions.js:500`, `viewer/app/sessions.js:1107`. |
| 9 | Planning selection, wait and note: `viewer/app/planning.js:413`, `viewer/app/planning.js:424`, `viewer/app/planning.js:443`; project-lead wait cleanup and recovery: `viewer/app/project-lead.js:284`, `viewer/app/project-follow-recovery.js:520`. |
| 10 | CLI wait output: `viewer/app/wc.js:523`. |
| 11 | Native minimum and readiness: `viewer/app/harnesses.js:25`, `viewer/app/harnesses.js:38`, `viewer/app/ready.js:51`. |
| 12 | Public session and Agents projections already pass through the fields: `viewer/app/sessions.js:387`, `viewer/app/agents.js:144`. The new test checks the live and cached projections. |
| 13 | Recovery-verifier selection bypasses the new filtering: `viewer/app/balancer.js:216`. |

## Requested test map

| Test | Evidence |
|---|---|
| 0 | Tier limit, preflight and waiting retry through HTTP: `viewer/test/app-hub-delivery.test.js:872`, `viewer/test/app-hub-delivery.test.js:855`, `viewer/test/app-hub-delivery.test.js:798`. The HTTP role guard after a real branch settlement: `viewer/test/app-hub-delivery.test.js:777`. The internal startSession check that settles the branch during that same call is exercised directly at `viewer/test/app-new-thread.test.js:852`: the HTTP role guard rejects an unknown role before it can reach that inner check. |
| 1 | Causes, every manifest minimum, prerelease, unreachable and uncertain probes: `viewer/test/start-problems.test.js:62`. Status is made by `MachineService.status()` at `viewer/test/start-problems.test.js:26`. |
| 2 | Kinds, modes and inherited/terminal parents: `viewer/test/start-problems.test.js:34`. |
| 3 | Ordinary and special roles: `viewer/test/start-problems.test.js:381`; planning drafter: `viewer/test/start-problems.test.js:471`; guarded build modes: `viewer/test/start-problems.test.js:542`; start-tool note/no-note/waiting: `machine/test/native-runner.test.js:621`. |
| 4 | Saved AI, definite refusal and unknown outcome: `viewer/test/start-problems.test.js:193`. |
| 5 | Family, requested worker, exclusion, lead reserve and verifier recovery: `viewer/test/start-problems.test.js:105`. |
| 6 | Explicit and inherited pool, including retry after waiting: `viewer/test/start-problems.test.js:322`; forged inherited mark rejected over HTTP: `viewer/test/app-hub-delivery.test.js:838`. |
| 7 | Grants and both modes through actual session launch: `viewer/test/start-problems.test.js:542`; machine-reported grant matrix: `viewer/test/start-problems.test.js:91`. |
| 8 | Problem plus quota and identical quota-only wait: `viewer/test/start-problems.test.js:155`. |
| 9 | Stale status, one rejected launch and next start: `viewer/test/start-problems.test.js:245`. |
| 10 | Terminal request body and placement equality: `viewer/test/start-problems.test.js:446`. |
| 11 | Stop and start: `viewer/test/start-problems.test.js:419`, `viewer/test/start-problems.test.js:322`; planning failure, retry and retirement: `viewer/test/start-problems.test.js:471`. Project-lead cleanup calls the same helper at `viewer/app/project-lead.js:284`. |
| 12 | CLI start-problem and quota output: `viewer/test/app-harnesses.test.js:256`. |
| 13 | Native-on/off Settings and Ready, old and unsupported: `viewer/test/start-problems.test.js:286`. |

## Finishing work items

| Item | Implementation |
|---|---|
| 1 | Lead-kind start problems determine the reservation; the current start still uses its own problems: `viewer/app/balancer.js:213`, `viewer/app/balancer.js:220`, `viewer/app/balancer.js:222`. |
| 2 | The ranked order is saved before the review-family cut and feeds skip notes: `viewer/app/balancer.js:268`, `viewer/app/balancer.js:370`. |
| 3 | A single private saved-selection restore function handles the pre-dispatch and definite responses: `viewer/app/sessions.js:1157`, `viewer/app/sessions.js:1172`, `viewer/app/sessions.js:1491`, `viewer/app/sessions.js:1500`; resumed split and ordinary starts: `viewer/app/sessions.js:717`, `viewer/app/sessions.js:753`. Dispatch is marked at the machine call: `viewer/app/sessions.js:497`; success discards the snapshot: `viewer/app/sessions.js:1545`, `viewer/app/sessions.js:5557`. Public filtering: `viewer/app/sessions.js:410`, `viewer/app/chat-comparisons.js:17` (the one additional small file). |
| 4 | The named native starter remains authoritative after ending; a lead inherits only from the latest lead: `viewer/app/start-problems.js:31`, `viewer/app/start-problems.js:32`; launch body: `viewer/app/sessions.js:1071`. |
| 5 | Review-family reporting applies verifier start problems: `viewer/app/balancer.js:135`. |
| 6 | Replacement placement carries the target starter, build and purpose: `viewer/app/sessions.js:925`. |
| 7 | Ready distinguishes old from unsupported versions: `viewer/app/ready.js:53`. |
| 8 | Placement keeps each reset's provider and exact time: `viewer/app/balancer.js:421`, `viewer/app/balancer.js:456`; the text owner formats local time and the AI: `viewer/app/start-problems.js:74`. |
| 9 | The isolated hub is a child process. Its existing fresh-status route calls `usage.clearCache(hub)` at `viewer/app/harnesses.js:20`; the fixture calls that route after option changes at `viewer/test/app-planning-remote-single.test.js:13` and `viewer/test/app-planning-remote-single.test.js:159`. The intentional stale-status machine refusal retains a real pre-change observation at `viewer/test/app-planning-remote-single.test.js:1175`. |

## Finishing test map

| Test | Evidence |
|---|---|
| 1 | Forecast hold is asserted and the worker chooses Codex; then an old lead program moves the reserve: `viewer/test/start-problems.test.js:661`, `viewer/test/start-problems.test.js:664`, `viewer/test/start-problems.test.js:665`. Mutating each reserve filter made this case fail. |
| 2 | Reviewer and verifier both choose Claude and receive the skipped-Codex note: `viewer/test/start-problems.test.js:129`, `viewer/test/start-problems.test.js:132`. |
| 3 | Marked/unmarked 422, outdated service, local pre-dispatch throw and lost reply: `viewer/test/start-problems.test.js:200`, `viewer/test/start-problems.test.js:230`. A real new hub instance resumes the ordinary and split saved starts: `viewer/test/start-problems.test.js:738`, `viewer/test/app-agy-balancer.test.js:562`. |
| 4 | Waiting helper's ended starter still gives a native launch: `viewer/test/start-problems.test.js:803`, `viewer/test/start-problems.test.js:807`; latest terminal lead overrides a historical native lead: `viewer/test/start-problems.test.js:56`. |
| 5 | Placement and `reviewFamilies` agree with a blocked family: `viewer/test/start-problems.test.js:130`, `viewer/test/start-problems.test.js:133`. |
| 6 | A build-worker grant denies and then permits replacement of the limited worker: `viewer/test/start-problems.test.js:769`, `viewer/test/start-problems.test.js:772`, `viewer/test/start-problems.test.js:775`. |
| 7 | Exact Claude Ready sentences: `viewer/test/start-problems.test.js:308`, `viewer/test/start-problems.test.js:311`; exact local waiting text and unchanged time: `viewer/test/start-problems.test.js:678`. |
| 8 | A `not_enabled` wait advances through `retryWaiting` on refreshed status with exactly one launch: `viewer/test/start-problems.test.js:705`, `viewer/test/start-problems.test.js:710`. |
| 9 | The real HTTP role guard's 403 and no launch: `viewer/test/app-hub-delivery.test.js:776`; settled-branch unused-tier marker: `viewer/test/app-hub-delivery.test.js:789`; direct unknown role and no saved session: `viewer/test/app-hub-delivery.test.js:782`. The direct `startSession` check is only a backstop behind the route's own check. |

## Cause and observations

The previous placement used the current role's grants to choose a reserve, lost blocked ranks after family narrowing, and kept the previous lead selection only in transient finish-start context. The other faults were the live-only historical parent check, missing verifier/build context and formatting the wrong version/reset information. The owners and the correction points are mapped above.

The initial single-case diagnostic before the fixture change returned exactly:

```text
# DIAGNOSTIC_WAIT [{"provider":"gpt","machine":"far","cause":"not_enabled","version":null,"minimum":"0.178.0","managed":false}]
```

That was the Codex build grant just enabled by the fixture. After refreshing every changed option, the strict machine-refusal test alone initially failed because its intentionally stale status was no longer stale; its unchanged assertion passed after the fixture supplied the real pre-change status explicitly. The full remote suite subsequently passed 35/35.

The original report's Kimi version observation was addressed on the feature branch before this takeover (PLAN log). No live hub, real account change, model turn, browser suite, full Node suite or installer was used. Local time uses the hub process time zone. The lead was informed of the extra private-field filter file and of the fixture observation.

## Choices

- `viewer/app/start-problems.js`: use the selected AI's provider label and the blocked program's display name; reset text uses local time as requested, replacing the previous ISO choice.
- `viewer/app/balancer.js`: retain only the native-required boolean in the launch selection; represent quota reset candidates with their provider and time so the text owner names the earliest.
- `viewer/app/sessions.js`: retain the old selection in a private `_previous_lead` session field and mark dispatch immediately before the machine call, preserving the existing transport retry and its option.
- `viewer/app/chat-comparisons.js`: add the private field to the existing recursive public-data filter as the one additional small file.
- `viewer/app/sessions.js`: keep conflicting prior attempts unmarked unless a saved definite refusal exists and no pending or confirmed launch remains.
- `viewer/test/start-problems.test.js`: construct status with `MachineService.status()`, controlled probe data and isolated model pins; exercise hub restart by opening a new Hub against the same isolated state.
- `viewer/test/app-planning-remote-single.test.js`: call the existing fresh harness-status route to clear the child hub's cache; capture and replay its actual prior native status only for the existing stale-status refusal case.
- `viewer/test/app-hub-delivery.test.js`: use the existing fake machine call log and an explicit worker tier to prove role and model refusals through HTTP.
- `viewer/test/app-agy-balancer.test.js`: use the existing split-pool fixture with two Hub instances to exercise persisted split-start settlement.

## Mutation checks

Each change below was temporarily reversed, its focused test failed, and the source was restored: lead reserve using worker grants, ignoring a blocked lead in the reserve, cut order in notes, saved-selection restore (ordinary and split), pre-dispatch settlement, live-only parent, review-family blocking, replacement build context, Ready text, reset text, required-native launch body, automatic waiting sweep, role marker, model marker, and the deliberately stale observation. The pre-change fixture diagnostic above independently demonstrated the stale-cache failure. No mutation was retained.

## Validation output

The first command ran on `d0360426a`; the second and third ran on `bca595245`; the fourth ran on `67e9058cb`. The later commits before the report changed only test assertions or fixture code outside the earlier command's affected inputs. Outputs below are the exit line and last 80 lines of each log.

### `npm --prefix viewer test -- test/start-problems.test.js test/app-balancer.test.js test/app-agy-balancer.test.js test/app-agy-placement.test.js test/app-harnesses.test.js test/app-hub-delivery.test.js test/app-new-thread.test.js test/app-ended.test.js`

```text
exit 0
ok 239 - stopping a start-problem wait clears its waiting details
  ---
  duration_ms: 8.827955
  type: 'test'
  ...
# Subtest: terminal placement and start bodies do not depend on native version floors
ok 240 - terminal placement and start bodies do not depend on native version floors
  ---
  duration_ms: 7.871321
  type: 'test'
  ...
# Subtest: planning drafter uses the same native placement and note
ok 241 - planning drafter uses the same native placement and note
  ---
  duration_ms: 30.772773
  type: 'test'
  ...
# Subtest: build roles use the machine grant in both modes before sending a launch
ok 242 - build roles use the machine grant in both modes before sending a launch
  ---
  duration_ms: 103.045247
  type: 'test'
  ...
# Subtest: public session and Agents data include the reason and note without tokens
ok 243 - public session and Agents data include the reason and note without tokens
  ---
  duration_ms: 0.854369
  type: 'test'
  ...
# Subtest: new machine grants become available after the status cache is refreshed
ok 244 - new machine grants become available after the status cache is refreshed
  ---
  duration_ms: 7.929883
  type: 'test'
  ...
# Subtest: lead reservation follows lead grants independently of build worker grants
ok 245 - lead reservation follows lead grants independently of build worker grants
  ---
  duration_ms: 14.4291
  type: 'test'
  ...
# Subtest: waiting text names the first reset in local time
ok 246 - waiting text names the first reset in local time
  ---
  duration_ms: 0.373817
  type: 'test'
  ...
# Subtest: a waiting start retries itself after the native grant changes
ok 247 - a waiting start retries itself after the native grant changes
  ---
  duration_ms: 17.315858
  type: 'test'
  ...
# Subtest: an unanswered lead restores its saved selection after a hub restart settles a refusal
ok 248 - an unanswered lead restores its saved selection after a hub restart settles a refusal
  ---
  duration_ms: 12.786468
  type: 'test'
  ...
# Subtest: replacement placement uses a limited worker build grant
ok 249 - replacement placement uses a limited worker build grant
  ---
  duration_ms: 7.838968
  type: 'test'
  ...
# Subtest: a waiting helper still requires native after its starter ends
ok 250 - a waiting helper still requires native after its starter ends
  ---
  duration_ms: 19.380939
  type: 'test'
  ...
1..250
# tests 274
# suites 0
# pass 274
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 18945.468551
```

### `npm --prefix viewer test -- test/app-native-pilot.test.js test/app-native-special.test.js test/app-planning-split.test.js test/app-signin-diagnosis.test.js test/app-verification-options.test.js test/app-comparison-launch.test.js`

```text
exit 0
ok 52 - Spec 1: signedIn tracks conclusive evidence even when tool temporarily becomes unknown
  ---
  duration_ms: 18.752662
  type: 'test'
  ...
# Subtest: Spec 1: two confirmed signed-out accounts with only one having capacity picks the one with room; none with room disproves
ok 53 - Spec 1: two confirmed signed-out accounts with only one having capacity picks the one with room; none with room disproves
  ---
  duration_ms: 22.528187
  type: 'test'
  ...
# Subtest: Spec 1: unseeded named account isolation, failed inventory, and unverified present slots
ok 54 - Spec 1: unseeded named account isolation, failed inventory, and unverified present slots
  ---
  duration_ms: 42.488416
  type: 'test'
  ...
# Subtest: Kimi guidance uses missing named slot evidence, not existing credentials
ok 55 - Kimi guidance uses missing named slot evidence, not existing credentials
  ---
  duration_ms: 110.718418
  type: 'test'
  ...
# Subtest: Spec 1: legacy status, non-lead roles, and retry-local preflight exclusions do not fabricate observations
ok 56 - Spec 1: legacy status, non-lead roles, and retry-local preflight exclusions do not fabricate observations
  ---
  duration_ms: 31.212434
  type: 'test'
  ...
# Subtest: signInEligibility returns canonical machine and eligible configured unpaused accounts with no network calls
ok 57 - signInEligibility returns canonical machine and eligible configured unpaused accounts with no network calls
  ---
  duration_ms: 14.434444
  type: 'test'
  ...
# Subtest: verification settings normalize and resolve overrides
ok 58 - verification settings normalize and resolve overrides
  ---
  duration_ms: 4.023822
  type: 'test'
  ...
# Subtest: role layers reach rendered lead and sub-lead prompts only for lighter levels
ok 59 - role layers reach rendered lead and sub-lead prompts only for lighter levels
  ---
  duration_ms: 11.265852
  type: 'test'
  ...
# Subtest: settings, creation, overrides and chat expose verification state
ok 60 - settings, creation, overrides and chat expose verification state
  ---
  duration_ms: 596.442137
  type: 'test'
  ...
# Subtest: thread guards and notices use live sessions and status
ok 61 - thread guards and notices use live sessions and status
  ---
  duration_ms: 441.709223
  type: 'test'
  ...
# Subtest: session list returns effective verification
ok 62 - session list returns effective verification
  ---
  duration_ms: 305.881255
  type: 'test'
  ...
# Subtest: wc session list retains the verification field in compact output
ok 63 - wc session list retains the verification field in compact output
  ---
  duration_ms: 44.139505
  type: 'test'
  ...
1..63
# tests 83
# suites 0
# pass 83
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 49748.653807
```

### `npm --prefix viewer test -- test/app-planning-remote-single.test.js`

```text
exit 0
# machine service listening on 127.0.0.1:35005
# Subtest: a native multi-repository lead restarts in both original checkouts and takes a new turn via codex
ok 26 - a native multi-repository lead restarts in both original checkouts and takes a new turn via codex
  ---
  duration_ms: 11385.275267
  type: 'test'
  ...
# machine service listening on 127.0.0.1:39299
# Subtest: a native multi-repository lead restarts in both original checkouts and takes a new turn via claude
ok 27 - a native multi-repository lead restarts in both original checkouts and takes a new turn via claude
  ---
  duration_ms: 11711.586162
  type: 'test'
  ...
# machine service listening on 127.0.0.1:39943
# Subtest: a native lead shares a workspace file and its replacement builder inherits only a registered image
ok 28 - a native lead shares a workspace file and its replacement builder inherits only a registered image
  ---
  duration_ms: 2864.072137
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33259
# machine: launch hop=machine-start action=start attempt=strict elapsed_ms=1 outcome=terminal-refusal
# Subtest: strict native pilot refuses an ineligible drafter without opening a terminal
ok 29 - strict native pilot refuses an ineligible drafter without opening a terminal
  ---
  duration_ms: 1853.159467
  type: 'test'
  ...
# machine service listening on 127.0.0.1:34065
# Subtest: a stream reviewer reports committed evidence to the lead
ok 30 - a stream reviewer reports committed evidence to the lead
  ---
  duration_ms: 1765.916279
  type: 'test'
  ...
# machine service listening on 127.0.0.1:46473
# Subtest: a stream reviewer reports committed evidence to the lead across repositories
ok 31 - a stream reviewer reports committed evidence to the lead across repositories
  ---
  duration_ms: 1756.707222
  type: 'test'
  ...
# machine service listening on 127.0.0.1:35385
# Subtest: a stream mapper reports committed evidence to the lead
ok 32 - a stream mapper reports committed evidence to the lead
  ---
  duration_ms: 1556.025784
  type: 'test'
  ...
# machine service listening on 127.0.0.1:42577
# Subtest: a stream mapper reports committed evidence to the lead across repositories
ok 33 - a stream mapper reports committed evidence to the lead across repositories
  ---
  duration_ms: 1719.654123
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44755
# Subtest: a stream designer reports committed evidence to the lead
ok 34 - a stream designer reports committed evidence to the lead
  ---
  duration_ms: 1521.723155
  type: 'test'
  ...
# machine service listening on 127.0.0.1:45221
# Subtest: a stream designer reports committed evidence to the lead across repositories
ok 35 - a stream designer reports committed evidence to the lead across repositories
  ---
  duration_ms: 1796.268718
  type: 'test'
  ...
1..35
# tests 35
# suites 0
# pass 35
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 138563.803532
```

### `node --test machine/test/native-runner.test.js`

```text
exit 0
ok 145 - ACP startup deadline extends only when a project server is sent
  ---
  duration_ms: 2509.174885
  type: 'test'
  ...
# Subtest: machine version refusals agree with adapter admission for each native provider
ok 146 - machine version refusals agree with adapter admission for each native provider
  ---
  duration_ms: 64.389612
  type: 'test'
  ...
# Subtest: owner distinguishes stopped startup from an unconfirmed startup
ok 147 - owner distinguishes stopped startup from an unconfirmed startup
  ---
  duration_ms: 31.819981
  type: 'test'
  ...
# Subtest: a definite build startup failure settles its saved receipt
ok 148 - a definite build startup failure settles its saved receipt
  ---
  duration_ms: 8.385901
  type: 'test'
  ...
# Subtest: a replacement verifier stopped while starting keeps its retired receipt
ok 149 - a replacement verifier stopped while starting keeps its retired receipt
  ---
  duration_ms: 6.4432
  type: 'test'
  ...
# Subtest: a replacement verifier stopped while starting keeps its starting receipt
ok 150 - a replacement verifier stopped while starting keeps its starting receipt
  ---
  duration_ms: 5.815044
  type: 'test'
  ...
# Subtest: native tool reasons are filtered before truncation and uncertain writes are stable
ok 151 - native tool reasons are filtered before truncation and uncertain writes are stable
  ---
  duration_ms: 3.1565
  type: 'test'
  ...
# Subtest: uncertain tool replies and disposition reminders preserve their evidence
ok 152 - uncertain tool replies and disposition reminders preserve their evidence
  ---
  duration_ms: 24.305735
  type: 'test'
  ...
# Subtest: Codex MCP and Pi relay native tool failure text
ok 153 - Codex MCP and Pi relay native tool failure text
  ---
  duration_ms: 112.619658
  type: 'test'
  ...
# Subtest: an unanswered steer releases its slot when its turn settles
ok 154 - an unanswered steer releases its slot when its turn settles
  ---
  duration_ms: 0.547321
  type: 'test'
  ...
# Subtest: uncertain input receipt reports its own settled turn from the saved journal
ok 155 - uncertain input receipt reports its own settled turn from the saved journal
  ---
  duration_ms: 11.682288
  type: 'test'
  ...
# Subtest: a silent Codex steer cannot block the prompt after that turn settles
ok 156 - a silent Codex steer cannot block the prompt after that turn settles
  ---
  duration_ms: 159.350818
  type: 'test'
  ...
1..156
# tests 156
# suites 0
# pass 156
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 27143.600702
```

### Earlier remote suite and isolated strict-case failure

The first remote validation after adding refreshes had 34 pass and one fail. The same strict case was rerun alone before it was corrected. Both failures were `Cannot read properties of undefined (reading 'result')` at the machine-launch assertion because the newly fresh status made placement wait; the single-case output is below.

```text
TAP version 13
# machine service listening on 127.0.0.1:44855
# Subtest: strict native pilot refuses an ineligible drafter without opening a terminal
not ok 1 - strict native pilot refuses an ineligible drafter without opening a terminal
  ---
  duration_ms: 9127.688741
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w52/viewer/test/app-planning-remote-single.test.js:1168:1'
  failureType: 'testCodeFailure'
  error: "Cannot read properties of undefined (reading 'result')"
  code: 'ERR_TEST_FAILURE'
  name: 'TypeError'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w52/viewer/test/app-planning-remote-single.test.js:1182:45)
    async Test.run (node:internal/test_runner/test:1054:7)
    async startSubtestAfterBootstrap (node:internal/test_runner/harness:296:3)
  ...
1..1
# tests 1
# suites 0
# pass 0
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 9247.820218
```

### Earlier full remote validation (before the stale-observation fixture correction)

```text
exit 1
# Subtest: a native multi-repository lead restarts in both original checkouts and takes a new turn via claude
ok 27 - a native multi-repository lead restarts in both original checkouts and takes a new turn via claude
  ---
  duration_ms: 11674.512561
  type: 'test'
  ...
# machine service listening on 127.0.0.1:32857
# Subtest: a native lead shares a workspace file and its replacement builder inherits only a registered image
ok 28 - a native lead shares a workspace file and its replacement builder inherits only a registered image
  ---
  duration_ms: 2947.098057
  type: 'test'
  ...
# machine service listening on 127.0.0.1:41069
# Subtest: strict native pilot refuses an ineligible drafter without opening a terminal
not ok 29 - strict native pilot refuses an ineligible drafter without opening a terminal
  ---
  duration_ms: 9120.357719
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w52/viewer/test/app-planning-remote-single.test.js:1168:1'
  failureType: 'testCodeFailure'
  error: "Cannot read properties of undefined (reading 'result')"
  code: 'ERR_TEST_FAILURE'
  name: 'TypeError'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-c2933bae8877-w52/viewer/test/app-planning-remote-single.test.js:1182:45)
    async Test.run (node:internal/test_runner/test:1054:7)
    async Test.processPendingSubtests (node:internal/test_runner/test:744:7)
  ...
# machine service listening on 127.0.0.1:42883
# Subtest: a stream reviewer reports committed evidence to the lead
ok 30 - a stream reviewer reports committed evidence to the lead
  ---
  duration_ms: 1726.905661
  type: 'test'
  ...
# machine service listening on 127.0.0.1:44305
# Subtest: a stream reviewer reports committed evidence to the lead across repositories
ok 31 - a stream reviewer reports committed evidence to the lead across repositories
  ---
  duration_ms: 1707.096048
  type: 'test'
  ...
# machine service listening on 127.0.0.1:45739
# Subtest: a stream mapper reports committed evidence to the lead
ok 32 - a stream mapper reports committed evidence to the lead
  ---
  duration_ms: 1600.063591
  type: 'test'
  ...
# machine service listening on 127.0.0.1:43081
# Subtest: a stream mapper reports committed evidence to the lead across repositories
ok 33 - a stream mapper reports committed evidence to the lead across repositories
  ---
  duration_ms: 1732.389438
  type: 'test'
  ...
# machine service listening on 127.0.0.1:33445
# Subtest: a stream designer reports committed evidence to the lead
ok 34 - a stream designer reports committed evidence to the lead
  ---
  duration_ms: 1528.558323
  type: 'test'
  ...
# machine service listening on 127.0.0.1:39559
# Subtest: a stream designer reports committed evidence to the lead across repositories
ok 35 - a stream designer reports committed evidence to the lead across repositories
  ---
  duration_ms: 1793.292915
  type: 'test'
  ...
1..35
# tests 35
# suites 0
# pass 34
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 145052.494796
```
