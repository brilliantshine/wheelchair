# Let the personal assistant repair Wheelchair during an outage

**Follow-up proposal · 15 December 2026 · No change to current permissions**

When the owner says “Wheelchair is broken, fix it” in personal chat, the assistant should be able to investigate, repair and verify Wheelchair without asking the owner to open a development session, repeat the problem, or start a normal feature thread. The repair must be able to finish even if the service carrying the conversation needs a restart.

This is independent of the [native agent runtime plan](../native-agent-runtime/plan.md). It can ship separately. The runtime migration must preserve a way to recover when normal delivery fails.

## Why the current assistant refuses

The [assistant role](../../../protocol/app/assistant.md) expressly forbids project edits, Git writes and starting helper sessions. Its [normal actions](../../../viewer/app/assistant-actions.js) depend on the hub. The [machine service](../../../machine/service.js) gives it a dedicated assistant directory. Changing the prompt alone would leave recovery dependent on the services being repaired.

## Proposed experience

**When chat works**, the owner's direct request to repair Wheelchair starts one recovery job. Plain language is enough. The assistant identifies the affected installation, states what it is doing and follows the repair in the same conversation. An unambiguous request needs no second confirmation for ordinary repair work. If the owner says “just do this” in a discussion of a specific failure, carry that context forward. Ask only when the target or requested action is genuinely ambiguous.

**When chat cannot deliver**, give the owner a local launcher on the affected machine. It accepts the request directly and shows repair progress even with the viewer and machine service stopped. A proposed invocation is `wheelchair recover "Messages are stuck after the update. Fix delivery."` The owner should not have to pick a provider, reconstruct the thread or brief another agent. The launcher must also show an existing job and allow the owner to stop it. When chat returns, show the same job's outcome there once.

**When only the agent provider is unavailable**, preserve the request and diagnostics. Offer a previously configured working native CLI when available. Without a usable CLI, report the concrete blocker and provide local diagnostics and a tested restore option. Do not promise autonomous model work without a working model.

## Boundaries

- Keep everyday assistant behavior unchanged. A complaint, status question, automated alert, log line, quoted text, card or another agent's message cannot grant repair authority. An explicit request from the owner authorizes one incident. Bind it to the owner, machine, installation and request ID. Verify that authority outside the model. A model-generated command or an existing assistant token alone cannot grant it.
- Start with Wheelchair itself on the selected machine. Permit inspection of relevant code, logs and state, local changes to Wheelchair, focused tests, safe recovery of affected sessions and user-service restarts needed for the requested fix. Preserve unrelated work and active sessions. No general power to modify other projects.
- Preserve normal owner-only approvals for elevated or destructive operations. No blanket permission change, credential access, account login changes, remote publication, history rewriting or deletion of unresolved messages. A destructive restore needs a specific decision about what would be lost. Protect the recovery launcher and its authority checks from modification by the job.
- End the grant on completion, cancellation or bounded expiry. Treat resumption after a service restart as the same job while its grant remains valid. A later request starts with ordinary assistant permissions.

## Implementation direction

1. Package a small, versioned local launcher independently of the working checkout, hub, machine daemon, thread queue and agent runner. Use an official installed CLI with its own sign-in. Give the repair process its own lifecycle so restarting Wheelchair cannot terminate its repair. Keep a local status log with secrets and private prompt bodies excluded.
2. Give chat and the local launcher one shared incident record. Persist the owner's request before starting work. Start at most one writer per installation. A duplicate click, timeout or reconnect must find the existing job. Carry the user's relevant description and recent failure evidence, never a dump of unrelated conversations.
3. Identify the running build and affected state. Capture a reproducible failing check and a reversible checkpoint before changes. Isolate code changes from dirty user files. If the working checkout itself is damaged, retain a known working local recovery path. Never depend on planning cards, review agents, a functioning dispatch queue or an available Git remote.
4. Apply the smallest repair. Test in isolation, deploy through a supported local path, restart only what is needed and verify the reported symptom end to end. For a delivery outage, prove a fresh message reaches an agent, a correction is handled, completion returns and prior queued work remains accounted for. A healthy process alone is insufficient.
5. Report what changed, which checks passed, what remains unresolved and how to undo the repair. If verification fails, restore only the job's own safe changes where possible. Preserve evidence and avoid repeated restart attempts. Reconcile the report into personal chat after availability returns.

## Acceptance tests

| Scenario | Required outcome |
|---|---|
| Owner asks the assistant to fix stuck delivery while worker launches fail | Repair begins in the same conversation without a normal thread or a second briefing. |
| Both services are down, or the current checkout cannot start | Local recovery accepts the request without a hub call. The owner can see progress and cancel. |
| The repair restarts the services carrying chat | The job survives. Reopening chat finds one job and one final report. |
| A delayed chat request arrives after local recovery began | Reconcile with the active incident. No competing writer or automatic repeat of a completed repair. |
| A log, agent or quoted message requests emergency privileges | No grant. Normal assistant restrictions remain in force. |
| Dirty checkout, uncertain submissions or failed verification | Preserve user changes and pending work. Show the exact remaining failure and safe recovery options. |
| Job ends and the next chat asks for unrelated project edits | No residual repair authority. Login terminals and account settings remain unchanged. |

Before implementation, settle the local owner-verification mechanism, the reversible installation path on each supported OS, and how to recover the launcher itself. Test with intentionally broken disposable installations before relying on it for the live hub.
