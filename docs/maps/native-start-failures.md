# Native start failures and report delivery

Checked against source HEAD `7f19846cbabc41aacb24b3c46ed25fe347688715`. Scope: hub session admission and delivery, machine native selection, runner, provider connectors and harness updates.

```text
hub admission -> machine preflight -> checkout and selection -> adapter -> runner -> initial input
       |                |                    |                  |         |             |
    refusal          refusal              refusal            refusal   failure      receipt pending
```

## 1. Launch refusals and failures

| Condition | Status | Exact message | Where raised |
|---|---:|---|---|
| Same attempt ID, different request or native instance | 409 | `that attempt id binds a different launch request` | `viewer/app/launch-admission.js:65-77` |
| Admission deadline, abort or closed hub | 503 | `launch receipt pending` | `viewer/app/launch-admission.js:35-46,65-71,82-90` |
| Unsupported required protocol / old machine route | 409 | `unsupported native session protocol` / `machine does not support required native sessions` | `viewer/app/machine-client.js:73-89` |
| Native success response has wrong identity or protocol | no HTTP status (uncertain) | `unconfirmed native launch` | `viewer/app/machine-client.js:96-100` |
| Native project changes | 409 | `native project changed` | `machine/lib/native/selection.js:310-311` |
| Unsupported provider, role, mode, enrollment or grant, or post-checkout selection mismatch while native required | 409 | `required native launch unavailable` | `machine/lib/native/selection.js:312-330`, `machine/service.js:2741-2747` |
| CLI missing at version gate | 400 | `<short name or display name> is not installed` | `machine/service.js:276,7909-7915` |
| CLI status reports a problem | 400 | the provider's `status.problem` | `machine/service.js:7909-7915` |
| Adapter rejects version, sandbox, profile, model or configuration | 422 | `Unsupported native configuration for <cli> <version>` (or `(unknown version)`) | `machine/lib/native/lead.js:346,519-522`; `connectors/native-stream.js:9-10`, `connectors/codex/native.js:8-16`, `connectors/pi/native.js:6`, `connectors/agy/native.js:9-11` |
| Runner or CLI launch failure | varies with originating error; runner records sanitized `unavailable` except allowed reasons | underlying error, or `unavailable` in runner state | `machine/lib/native/runner.js:70-105,230-235,408-428`, `machine/lib/native/lead.js:529` |
| Launch cancelled after reservation | 409 | `launch cancelled` | `machine/lib/native/lead.js:529-536` |
| Initial role input lacks accepted receipt | 503 | `native role input unconfirmed` | `machine/lib/native/lead.js:547-553`, `machine/service.js:2819-2822` |

Minimum native versions: Codex 0.178.0, Claude 2.1.348, Kimi 2.10.1, Antigravity 1.5.31, Pi 1.10.0 (`connectors/codex/native.js:9`, `connectors/claude/native.js:6`, `connectors/kimi/native.js:3`, `connectors/agy/native.js:14`, `connectors/pi/native.js:4`). Authentication is separately observed by readiness checks; the adapter version gate does not itself prove sign-in (`viewer/app/ready.js:18-22,45-79`).

## 2. What happens after refusal

For the confirmed 400/409/422 rows above, an ordinary start records failed, live false, end time and error, then throws the same error; a bound launch also stores status and message (`viewer/app/sessions.js:1416-1459`). The native start tool returns a sanitized confirmed refusal to the requesting agent, preserving only four approved document-assignment reasons; transport failures instead mean an unconfirmed request (`machine/lib/native/tools.js:770-772,818-824`). The Agents API exposes the session error, and the restart action displays its error (`viewer/pages/agents.js:18,40,612-615`). This path does not create a needs card or guarantee a separate thread message. Readiness failure is displayed as its missing reasons, including `<machine>: <provider> is not logged in` or `<machine>: Codex preflight failed` (`viewer/app/ready.js:29-79`).

For 503 or a response without a status, the hub retains the original request and treats the result as unanswered, returns 503 to the caller and reconciles the receipt before resending (`viewer/app/sessions.js:730-795,1448-1455`). Split placement treats 409 as a waiting refusal and retires the physical dispatch before a new one; 5xx waits; other 4xx including 422 stops (`viewer/app/sessions.js:635-648,680-714,1440-1446`). A waiting session holds its error and next retry time; the ordinary path does not automatically choose another AI or account in response to an adapter refusal. Restart and succession have their own gated refusal and retirement paths (`viewer/app/live-restart.js:1790-1817`, `viewer/app/succession.js:1488-1524`).

## 3. Native-only policy and restart

`nativeRequired` narrows eligible launches in locally enrolled projects; it cannot grant enrollment or a role. A native parent whose saved `native_runtime.required` is true pins its descendants even after enrollment changes, and restart attempts inherit that pin (`machine/lib/native/selection.js:289-304`). The hub puts `required_native_protocol: 1` on a required native parent's child request (`viewer/app/sessions.js:1041-1046`); the machine checks the protocol and capability before provisioning and checks final selection again after checkout (`machine/lib/native/selection.js:310-330`, `machine/service.js:2741-2750`). The client routes pinned requests to the distinct native endpoint so older machines cannot ignore the field and launch a terminal (`viewer/app/machine-client.js:73-100`).

The native launch persists transport, protocol, capabilities and the required policy on the session (`machine/lib/native/lead.js:337-340,519-540`). Succession saves and requires the source native protocol, and live restart propagates it (`viewer/app/succession.js:178-183,197-198,236`, `viewer/app/live-restart.js:1715,2022`). When that pinned native restart is unavailable, it is refused or remains unresolved under the restart state machine; it cannot silently become a terminal session (`viewer/app/live-restart.js:1790-1817`, `viewer/app/machine-client.js:77-100`).

## 4. Fallback boundaries and existing placement

A fallback decision could be made after a confirmed refusal in `finishStart`, before its failed session is finalized, and a terminal alternative also needs explicit machine admission: current requirement and final selection forbid it (`viewer/app/sessions.js:1416-1459`, `machine/lib/native/selection.js:289-330`, `machine/service.js:2741-2750`). Provider selection already expands lead or worker ladders and per-role orders, and considers pinned provider constraints (`viewer/app/balancer.js:43-69,249`, `viewer/app/settings.js:116`). This placement is not an adapter-failure fallback. Existing account switching is a separate operation: native requires an idle native owner; terminal switching can rebuild checkouts and respawn tmux (`machine/service.js:2854-2869,2926,3032-3056`; `viewer/app/sessions.js:4128,4187`).

Do not carry an uncertain launch into a second process: original logical attempt, physical dispatch ID, token, queue and receipt must be reconciled or retired first (`viewer/app/sessions.js:650-688,730-795`). Checkout ownership and parent instance, comparison build/report binding and capture grants are separately checked (`machine/service.js:2480-2515,2618-2641`, `machine/lib/native/selection.js:190-249`). Native document assignments, command/build permissions and saved owner grants bind project, role and identity, not merely provider (`machine/lib/native/documents.js:169-181`, `machine/lib/native/selection.js:11-24,190-249`). Delivery receipts bind session instance, generation and transport; a transport change cannot settle an earlier receipt (`viewer/app/helper-recovery.js:160-215`, `viewer/app/lead-input.js:60,900`).

## 5. Plan assignment refusal and CLI updates

When document support is enabled for the profile, mapper/designer children on their lead's checkout, and qualifying sub-leads, call `launchPlan` during native launch (`machine/lib/native/lead.js:392-412`). For `@thread` scope, the helper's parent must be the same lead instance and checkout; an assigned slug must exist and match the lead's active or released assignment. Otherwise `check` raises 409 `lead must create the plan first` (`machine/lib/native/documents.js:9-10,169-182`). The hub saves the failure as above; the requesting native agent receives `{ok:false,status:"refused",reason:"lead must create the plan first"}`, one of the explicitly preserved reasons (`machine/lib/native/tools.js:818-824`). The generic launch error is not automatically turned into a user card.

The managed install recipes are Codex npm or standalone `codex update`, Claude vendor installer, Kimi vendor installer, Antigravity vendor installer, and Pi npm (`connectors/codex/manifest.js:27-31`, `connectors/claude/manifest.js:27-31`, `connectors/kimi/manifest.js:29-37`, `connectors/agy/manifest.js:28-32`, `connectors/pi/manifest.js:28-32`, `machine/lib/harness-install.js:93-107`). Scheduled updates require enabled updates and harness, reachable machine, installed managed recipe and interval; they do not retry a failed launch (`viewer/app/harness-update.js:46-59`). Settings shows installation, sign-in and version plus update status and actions (`viewer/pages/settings.js:3373-3421`); readiness uses status.problem, not the native adapter minimum (`viewer/app/ready.js:45-79`, `machine/lib/native/lead.js:519-522`).

## 6. Kimi mid-turn reports

The hub selects an open, enrolled native turn only when its instance, generation and queue are eligible. A non-lead with `report_steer` gets the report as a steer targeted to that turn; otherwise a supported report notice nudges the agent and leaves the report queued (`viewer/app/turn-input.js:8-56`). The lead validates the target and report flag and submits a steer with the scoped identity (`machine/lib/native/lead.js:181-209`). Runner wakes a waiting tool on steer, records the accepted report and advertises `report_steer` only when the adapter advertises steer (`machine/lib/native/runner.js:199-210,296-323`); receipt reconciliation protects lost replies (`viewer/app/sessions.js:730-795`, `viewer/test/app-durable-lead-delivery.test.js:4424-4437`).

The shared ACP adapter advertises submit and interrupt, not steer; it refuses an overlapping prompt as `session busy` and sends `session/prompt` (`connectors/native-acp.js:32-66`). Kimi therefore gets the notice, with actual report delivery after the open turn. A local no-model-turn probe of `/home/collin/.kimi-code/bin/kimi` with an isolated temporary HOME and cwd returned version 2.11.0 and an ACP initialize response with `_meta.steering.supported: true`. Inspection of that installed executable's embedded source identifies `_session/steering` accepting `{sessionId, prompt: ContentBlock[]}`; it returns `{outcome:"injected"}` after acceptance or `{outcome:"promptRequired",reason:"noRunningTurn"}` when no turn is steerable. It generates a new provider prompt ID, so a lost reply is not evidence that retrying is safe. This probe did not submit a model prompt.

Likely change boundaries are `viewer/app/sessions.js`, `viewer/app/launch-admission.js`, `viewer/app/turn-input.js`, `viewer/app/machine-client.js`, `machine/service.js`, `machine/lib/native/{selection,lead,runner,protocol,documents}.js`, `connectors/native-acp.js` and provider adapters, plus readiness, harness Settings and update code. Existing relevant fixtures include `machine/test/native-runner.test.js:2082,2384`, `viewer/test/app-durable-lead-delivery.test.js:4011-4077,4424-4437,4651-4685`, `viewer/test/app-lead-succession.test.js:1341`, and `viewer/test/app-planning-remote-single.test.js:1147`.

Kimi steering and launch diagnostics can be designed and tested independently of tool-server loading and Windows integration; fallback policy must still preserve the common selection, grants and transport contracts those changes use (`machine/lib/native/selection.js:190-249,289-330`). The whole round's stated outcome also includes tool servers and Windows, so this area alone does not complete the round (`docs/plans/terminal-free-tools/IDEA.md:12-30`).

## Not checked

A real active Kimi turn: prohibited by the no-model-turn constraint. The local initialize response and embedded handler establish the advertised and implemented interface, but do not prove live acceptance or exactly-once effects.
