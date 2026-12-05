---
slug: startup-recovery
status: ready-for-review
created: 2026-12-05
---

# Recovering a waiting lead start

**Idea:** `IDEA.md`. Current code and the earlier review findings are mapped in `MAP.md`. The parent shipped waiting and failed-start notices in `docs/plans/assistant-updates/PLAN.md`, Spec 1. Startup recovery was split out in its Decision 23. The earlier proposed rules are in that plan at commit `1e29421ce`.

## Open Questions

None.

## Watch List

None.

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Use Thorough mode and recover accepted starts up to launch dispatch. | Collin chose Thorough and confirmed the scope. | user |
| 2 | Require explicit sign-out evidence and identify an eligible account and its machine. | A failed check or an account at its usage limit gives the user no reason to sign in. | defaulted |
| 3 | Keep one sign-in card per account and machine for the life of each waiting start. Close it when its blocker ends. | Repeated retries should leave the user with one next step while preserving the original notice. | defaulted |
| 4 | Run a shared background retry with bounded preflight, preserving the existing dispatch boundary. | A slow refresh or a brief disconnect before dispatch should neither block other requests nor consume the accepted start. | defaulted |

## Spec

### 1. Diagnose a waiting lead with explicit evidence

- Reuse the existing lead provider order and pin, configured models, enabled providers, unpaused accounts and canonical target machine. Preserve account selection, usage and capacity behavior. Add an optional explicit login observation to connector status and the machine-account cache, independent of the scheduling `logged_in` flag. Use a completed provider-specific sign-out response or conclusive missing credentials check. Timeouts, execution or parse errors, legacy responses without evidence, missing or unready tools, and retry-local account exclusions never establish sign-out. Where a connector has no dependable signed-out result, report unknown. Publish only the classification and existing machine/account metadata. Keep raw probe and preflight output out of cards and assistant notices.
- On a lead's initial wait and on retries, if no account was selected and every eligible account with a ready tool is explicitly signed out, request sign-in for the first eligible ready account in the existing provider order, using a stable order within the provider. Require at least one such account. A ready account with capacity pressure or unknown evidence prevents this diagnosis. Ignore missing or outdated fallback tools when a ready account supplies a sign-in path. If no eligible tool is ready, report a known installation or upgrade blocker using the existing readiness information. If a version check is still pending and could yield a ready tool, wait for its result. Keep provider and model Settings blockers and the ordinary retry when evidence is inconclusive. On a known outdated machine service during the pre-launch check, keep the start pending and tell the user which service to update once for that blocker.
- An exit 2 from either preflight on a background retry supplies direct sign-in evidence for the tested account on the target machine, even if an otherwise eligible fallback is waiting for capacity or its check fails transiently. A launchable fallback proceeds and closes the sign-in requests in the promotion save. Retry exclusions are local to the retry and do not overwrite shared login evidence or prevent other starts from considering the account. A preflight pass applies only to the specific tested account and machine.

**Targeted check:** `node --test viewer/test/app-balancer.test.js viewer/test/app-usage.test.js viewer/test/app-switch.test.js`. Extend the machine and hub fixtures to cover explicit CLI sign-out, failed or timed-out and legacy probes, capacity, a pending version check, upgrade, and ready signed-out provider with an uninstalled fallback. Check definitive refusal on either preflight and a transient or capacity-blocked fallback. Confirm existing selection and account switching still work.

### 2. Keep the accepted start through a slow check or brief disconnect

- Give the hub one tracked in-flight retry pass shared by initialization, the periodic timer, machine usage events, and idle usage polling. Schedule it after the triggering state is persisted and outside the event's thread lock. The calling API or event handler acknowledges its own work without waiting for the pass, and the hub serves requests while preflight is running. Include the pass in shutdown tracking and prevent new passes after close. Keep creation order and re-read waiting state inside the per-thread lock. A coalesced trigger can rely on the next periodic pass if its newly recorded state arrives after the current pass has visited that thread.
- Use the longer preflight mode on the two possible preflight calls only in a background retry of an already accepted waiting lead. Keep the existing explicit-session-start relay, account-switch and approval request paths and deadlines. Return a typed, allowlisted preflight result through the hub client. Exit 0 succeeds, exit 2 requires sign-in, and exit 1, command timeout, transport failure, unrecognized exits or missing result evidence are retryable. An older machine's generic error supplies no sign-in evidence. Distinguish a known machine upgrade blocker from an uncertain response. Prevent a retryable first result from bypassing the existing fallback selection or becoming a final failure.
- Run the long mode asynchronously on the machine in its own process group, with a wall-clock deadline of at most 90 seconds for the command and 100 seconds for the hub request. Keep lock acquisition bounded within the command budget, allowing the existing refresh and atomic write-back to finish within that budget. A lock timeout returns a transient result before starting a refresh. At the command deadline terminate the group, including the lock waiter and refresh subprocess, and wait for cleanup before returning a timeout. Keep the account lock and atomic replacement contract. Validate the account directory and authenticate the request through the existing endpoint. Preserve the existing short mode for callers and machines on the established path.
- If a background retry of a waiting lead cannot get a valid response from the pre-launch machine status check, return a waiting outcome without calling `/v1/sessions`. Do the same for a transport failure in other required pre-launch machine checks and for the existing previous-session-still-stopping wait. Keep the same durable session identity, pending payload, and queued first message. The next pass retries the same accepted start. Automatic project-lead recovery that has already recorded a wait treats these outcomes as waiting and keeps its queued messages and replacement attempt. Existing explicit starts and definitive policy refusals keep their established paths. The existing starting save and dispatch path still owns failures and uncertain delivery once the launch is committed, including same-attempt resume behavior. Transient waits add no failure notice.

**Targeted checks:**

- `node --test viewer/test/app-balancer.test.js viewer/test/app-hub.test.js viewer/test/project-lead.test.js`. Hold preflight past the former five-second deadline and return exit 2. Use a controlled fixture deadline where needed. Verify the initial API and machine usage event can finish while the retry is held, idle polling and overlapping triggers share one pass, shutdown awaits it, and an unrelated explicit agent start uses the original relay path. Drop the pre-launch status request and reconnect. Check the name, pending payload, and first message are preserved, there is no early dispatch or failed notice, and exactly one start delivers the original queue. Exercise the same retry in automatic project-lead recovery and keep the existing definitive and uncertain post-dispatch checks.
- `node --test machine/test/service.test.js` and `bash codex/test/run.sh`. Hold the account lock beyond a shortened fixture deadline, verify no refresh starts, and verify the command group is gone at timeout. While extended preflight is held, exercise an unrelated machine request and retain short-mode coverage. Use fixture credentials and a stub token endpoint.

### 3. Keep sign-in requests current and reuse the assistant notice

- Store the first system needs card ID under the pending start's account ID and canonical machine ID. Use stable identity across retries and hub restart, with the display account and machine names in the card and its assistant notice. Tell the user to sign into that account on that machine in Settings so Wheelchair can retry. Use the existing thread link and existing assistant notice eligibility and settings. A dismissal closes the card but keeps its recorded identity. Repeated evidence for the same account and machine during the same wait creates neither a replacement card nor a repeated notice. A new pending start can ask again. Old tagged preflight cards have no account-specific evidence. On the first retry of that waiting record, close any such stale card and let the current evidence produce a specific request.
- Resolve open requests under the thread lock, in the same save as launch promotion, cancellation or another terminal transition out of the wait. Reconcile account eligibility at the next retry even if capacity prevents preflight. Close requests for paused or removed accounts or accounts no longer eligible under current provider/model selection. A temporary loss of reachability or tool readiness cannot establish recovery. While the start remains waiting, close a request backed by a preflight refusal only after the same account passes preflight. For a probe-only request, a conclusive sign-in observation for that same account clears it if it has no preflight refusal recorded. Keep the existing dismissal and historical notice.
- Derive the specific notice from creation of the persisted actionable request and deduplicate by waiting start, account and machine. An initial wait recorded with a specific sign-in request gives the specific notice in place of the generic waiting notice. A wait that gains the blocker later adds one specific notice. Preserve the generic waiting and failed/uncertain-start notices for their existing cases, and avoid leaking pending request bookkeeping in public session records. An update request for an outdated machine service or an actionable tool-readiness blocker uses a fixed safe instruction and is emitted once per waiting start and distinct condition. Close an open readiness request when its blocker clears or the wait ends.

**Targeted checks:** `node --test viewer/test/assistant.test.js viewer/test/app-balancer.test.js viewer/test/app-hub.test.js`. Verify account and machine names reach one notice and one card across retries, dismissal and hub restart. Cover initial specific notice, later sign-in instruction, distinct account, fresh wait, legacy card, positive login poll after exit 2, successful preflight, pause or removal, fallback dispatch followed by failure, cancellation and opt-out. Assert historical notices persist and private bookkeeping stays out of public records.

### 4. Update the guide

- Update the matching assistant and project lead guide entries and the guide index for the new action in Settings, the waiting start surviving reconnect, and how those differ from a failed or unconfirmed start. Refresh the affected `Source:` references and inspect rendered headings and index links.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-05

**Lanes** — Intent, GPT / gpt-6.2-sol. Mechanics, GPT / gpt-6.2-sol. Cross-family, no.

**Changed since prior round** — First round, whole Spec.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

The parent's waiting and failed-start notices are the integration surface. Its verified build did not include the recovery behavior in this Spec.

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

## Log

- 2026-12-05 — Collin confirmed the idea. Mapped the earlier startup recovery findings against the current branch before drafting this Spec.
