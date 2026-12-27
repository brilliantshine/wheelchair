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
