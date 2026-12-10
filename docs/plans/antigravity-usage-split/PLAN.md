---
slug: antigravity-usage-split
status: verifying
created: 2026-12-09
---

# Split Antigravity model usage

**Idea:** `IDEA.md`

## Open Questions

None.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|


## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Use Thorough planning. | Cover the full split and carryover of existing settings. | user |
| D2 | Reuse the existing Models and Usage row layouts. Skip mockups. | The visible change adds an entry using controls and usage windows the pages already display. | defaulted |
| D3 | Both entries use the existing Antigravity sign-in. | Both model groups are served by the same CLI and the same Google account. | defaulted |
| D4 | Keep one physical provider and carry the selected quota pool with the session. | Launches, accounts, installation and sign-in already resolve through one Antigravity connector. | defaulted |
| D5 | Carry recognizable old pins into their matching entry and surface pins whose family is unknown. | A fix to usage accounting should preserve the model the user chose. | defaulted |
| D6 | Qualify third-party models and quota on the machine that will run them. | The CLI does not expose a stable Google account ID we can use to match sign-ins across machines. | defaulted |
| D7 | Keep the same-commit machine gate. | Usage reads can use the older response during an update, and starting work still follows Ready. | review-round-1 |
| D8 | Preserve a recognized source pool for a restart or an existing aside. | The conversation can continue within the quota it already used. | review-round-1 |
| D9 | Preserve measured Gemini quota and recheck ambiguous old error holds. | Both model groups could previously write a generic hold to the Gemini account. | review-round-1 |
| D10 | List selectable models from observed machine catalogs and specify the pool explicitly in start requests. | A model may be available on a remote machine, and the older provider field identifies the shared transport. | review-round-1 |
| D11 | Scope active third-party quota observations and holds to a sign-in generation. | Wheelchair cannot identify whether a new Google sign-in uses the previous account. | review-round-2 |
| D12 | Resolve the source pool before stopping a lead. Offer a pool choice at Retry for an existing aside with no model evidence. | Preserve the active lead and aside input while resolving their pool. | review-round-2 |
| D13 | Treat authenticated login attempts and positive sign-out as the evidence for quota generation changes. | Repeated login status and an older turn’s model cannot identify who is signed in now. | review-round-3 |

## Spec

```mermaid
flowchart TD
  A[Sign in to Antigravity once] --> B{Choose an Antigravity model entry}
  B -->|Gemini| C[Gemini models use the Gemini quota]
  B -->|Third party| D[Claude and GPT models share the third-party quota]
  C --> E[Start the chosen model when it is available and has room]
  D --> E
```

### 1. Models, Usage and provider settings

Show **Antigravity (Gemini)** and **Antigravity (third party)** in the existing Models, model order and Usage layouts. The Gemini entry has Gemini models. The third-party entry has supported Claude and GPT models served by Antigravity. Keep one Antigravity install, sign-in, account settings, Ready check and provider enable/pause control per current physical account. The standalone Claude and GPT model rows, accounts, quotas and review preferences keep their current behavior.

Keep the Antigravity connector's physical provider `gemini`, CLI `agy` and physical account `default-gemini`. Use the selection keys `gemini` and `gemini-third-party` for pins, model order and Usage projections. Carry an explicit `quota_pool` of `gemini` or `third-party` on new Antigravity starts and headless turns. Centralize the mapping to physical provider and account. A filter for a physical provider spans its entries. At hub start entry points, use the optional `quota_pool` field (CLI option `--quota-pool`) for an explicit Antigravity entry request. Validate the two values and reject conflicts with another requested provider or transport. Keep `provider: gemini` or CLI `agy` without a pool as the legacy transport request. Explicit entry requests stay in that entry. Keep non-Antigravity routes and connector lookup keyed as they are today. Regenerate the connector registry if its manifest changes.

### 2. Model choices and existing pins

- Use the current `agy models` discovery and effort-level parsing. Recognize the `gemini-`, `claude-` and `gpt-` ID families. A catalog row may identify a custom ID by its model name if the family is unambiguous. Exclude Auto and disagreeing or unknown family signals from the picker. Include the union of model choices observed in eligible signed-in machines’ catalogs in Models, even when the hub has no local Antigravity catalog. On Models entry, request the catalogs for reachable, eligible, signed-in machines using the existing authenticated path and start bounded, coalesced discovery for empty or stale caches. Show the saved choices while loading and refresh the options when discoveries complete without requiring a launch, a save or navigating away. Deduplicate matching IDs and combine only their observed effort variants for the picker. Repeat classification at write and use the chosen target’s own family and effort evidence at launch admission. Retain the existing handling of known effort levels. A standalone suffix such as `gpt-oss-120b-medium` stays part of the ID unless discovery establishes variants of the same base model.
- Keep `codex/model.sh` the pin authority. Use the existing lock and atomic write to save the split schema, with a versioned sibling of the configured pin file so pre-upgrade data stays intact. Before the first write, legacy pins project the same split view that gets written. Afterwards, read the split file as authoritative, preserving standalone pins and skips. An explicitly malformed source follows the existing error path. Retain distinct missing, disabled and explicit cells in the split format.
- For each legacy slot, carry explicit Gemini IDs and effort to Gemini. Move explicit Claude/GPT IDs and effort to third party and turn off that Gemini cell. Legacy explicit `none` stays off. Keep shipped Gemini defaults for missing slots. Third-party slots start off unless migrated. Migrate raw lead and sub-lead cells before applying inheritance. An absent sub-lead follows lead within each entry. An explicitly saved sub-lead retains its migrated value and does not inherit from the other entry. Preserve an unclassifiable saved ID and its effort visibly for repair, and make the affected cell unavailable until identified or replaced.
- Keep role tiers and custom order. On upgrade, where a saved order includes Antigravity and there are migrated third-party pins, insert third party immediately before Gemini to preserve the effective choice at affected tiers. Preserve explicit orders that omit Antigravity. When choosing between the two Antigravity entries for the lead reserve, use the resolved lead slot and skip an entry whose cell is disabled, unresolved or unavailable on the target. Preserve reserve selection for other providers. Worker-only pins cannot move the Antigravity lead reserve. The shipped order places the entries together with the third-party cells off by default. Persist the order upgrade once, so later edits and removals survive. Keep existing wait, leave-margin and fallback rules for entries a ladder actually contains. If an explicit request targets an entry, report why it is unavailable and preserve the request. For compatibility inputs that specify the old Antigravity transport, use the lane that holds the migrated pin at the selected slot. Update both API writes and UI so changing a pin or order refreshes the projections and rechecks waiting placement.

### 3. Choose and retain the model at launch

- Before ranking candidates, resolve the Antigravity entry, slot, requested model and effort from hub settings. Carry that selection through placement and every start path, including planning assignments, waiting/start retry and lead restart. Save the pool, physical account, target machine, model and effort in the existing durable start identities. A retry of an attempt the machine accepted returns its original receipt or result with the stored identity. At first machine admission, reject a third-party dispatch with a stale or unknown admission generation before starting a process. A missing lookup or request error is insufficient to replace an identity. A repeat of the exact request uses the same identity. To change the admission tuple for the preserved logical request, first ask the target to retire the exact old dispatch if it has yet to admit it. Under the same machine-side synchronization as admission, this authenticated operation either returns the admitted identity for normal reconciliation or durably records that the ID cannot be admitted. It never stops accepted work. Both the first POST and any late retry check that record before accepting. Use existing start retirement where it has these semantics and extend the aside turn ledger to handle unadmitted turns. Keep retirement records across machine restart, separate from result acknowledgment. Allocate a new dispatch ID and run fresh model/quota admission only after the retirement receipt. If retirement or the admitted result is uncertain, continue reconciling the old identity. A later settings edit affects new attempts and leaves the admitted one alone. Launch receives the selected model/effort from the hub and may adjust effort within that same model using the target's discovery. Always pass the explicit model. An unavailable model must produce a visible failure or wait using the existing path.
- A third-party machine must be signed in and eligible under existing controls, support the split protocol, report that model in its own catalog and have a usable third-party quota observation with room. A valid pin can be saved before a remote machine reports support. Refresh missing or stale catalog evidence at admission with a bounded request and cache; recheck before spawning. A successful list missing the model means unavailable. A failed list means unknown. Gemini keeps its existing tolerance of missing quota/catalog evidence and can still try a recognizable custom Gemini ID explicitly.
- For already running sessions and previously admitted turns, recover pool from the saved model or trusted bound machine/transcript model evidence. Keep the existing process and conversation. An unknown legacy pool can finish and report a turn, but a restart or new dispatch requiring a pool waits for evidence or an explicit selection. Never classify a running session from current pins. Resolve and persist the source session’s pool on the restart operation before dispatching the stop request. Check the current lead slot within that pool before dispatching stop. If the pool is unknown, its lead cell is disabled or unresolved, or the target has confirmed its replacement model is unavailable, return a clear reason and leave the source live. Apply the same target catalog rule used at launch admission. If same-pool availability changes after the source stops, leave the replacement waiting in the saved pool until the user repairs the cell or capacity returns. Replayed admissions retain the previously saved model and effort. On quota events, use the bound session or turn identity. If trusted actual-model evidence conflicts with that identity, report the discrepancy and withhold quota attribution. Error text alone cannot identify a pool.
- A new headless aside inherits the parent Antigravity pool, physical account and machine. An existing aside keeps its own pool for resume and Think harder. For legacy asides with a conversation, prefer the admitted turn or bound evidence of that conversation’s last known model over the parent’s pool. For a legacy aside without any admitted turn or conversation, inherit the parent’s pool. If an existing conversation’s pool is unknown, retain its input and show the two Antigravity entries beside Retry. Use the same recovery for a legacy saved first turn without pool or conversation evidence once the target durably retires that unadmitted turn ID. Return its message to pending only after the retirement receipt. If the target has the turn or its state cannot be confirmed, continue looking up the old ID without redispatching. Recheck bound model evidence on Retry. With no authoritative pool, Retry requires an explicit `quota_pool` choice and saves it to the aside before redispatching the preserved input. A choice cannot override a pool already established by bound evidence. Normal Retry has no new control. Standard and Heavy use that entry's configured cells and the same model/quota admission as starts. Persist pool, model/effort and admission generation with the turn before dispatch. Apply the first-admission and retry rules above to reconcile any accepted turn and to retire an unadmitted ID before creating its replacement. A new admission keeps the original pending input and the known pool. When the model or pool cannot be used, keep the pending input and show the existing retry path with the reason. Apply a quota error to its known pool once through the durable result path. Preserve existing Full access and fork/resume checks.

### 4. Probe, display and enforce two quotas

- Use a versioned opt-in on the authenticated machine usage route. One `agy -p /usage --output-format json` execution returns both observations per eligible machine per normal poll interval. A signed-in live response on 2026-12-09 confirmed `Gemini Models` with `gemini-weekly` and `gemini-5h`, and `Claude and GPT models` with `3p-weekly` and `3p-5h`. They use `weekly` and `5h` windows and finite numeric remaining fractions. Keep percentages when reset times are null or unusable. Validate status, command, group and bucket independently. Distinguish a successful absent pool, a missing window and an invalid or failed observation. A bad sibling cannot discard valid data.
- Gemini keeps the existing `default-gemini` measured quota windows, weekly history and forecast, reserve settings and selected-machine publication rule. During upgrade retain measured Gemini quota blockers, including probe-derived holds supported by the existing records. For a legacy generic limit hold, use the bound session or turn only when retained observations identify an unambiguous source and prove the pool. Match the saved expiry and require the observation time to precede or equal the persisted reading time, because a newer probe can carry the old hold with a newer timestamp. If an independent measured blocker has that expiry, preserve the measured blocker under Gemini. If multiple plausible generic sources disagree on pool or third-party target, treat the generic hold as ambiguous. Keep a proven Gemini hold with Gemini. Carry a proven third-party hold to that source’s canonical target machine and third-party pool only when its original admission can be tied to the current sign-in generation. Otherwise preserve it for history and refresh the target. Preserve an ambiguous hold for history, remove its effect on placement in both pools, and request a fresh probe. Keep the measured Gemini windows and history even when a generic hold has to be separated from them. Run this reconciliation once through the serialized usage update before ranking under the split rules. Third-party readings, history, forecast, holds and placement state use a separate key scoped to the physical account and canonical target machine. Identify the machine when showing multiple third-party observations. Do not add their percentages or treat them as independent purchased capacity. The machine persists a nonsecret Antigravity sign-in generation and exposes it in authenticated status. Advance it once on a transition to a positive `signed_out` observation, or on successful completion of a distinct machine-managed login attempt that presented a sign-in prompt and subsequently has positive `signed_in` evidence. Persist the attempt ID and that a sign-in prompt was shown before forwarding the prompt or entering the authorization response. Record successful completion and the new generation together exactly once. Recover the same attempt and its prompt evidence after a service restart. Keep the evidence to the fact of the challenge and the attempt identity. A repeat `done`, a probe with no definite login observation or opening the login UI when already signed in cannot advance it. An outside sign-in and sign-out that the CLI never exposes has no reliable signal; use the normal freshness and re-probe policy. Previous-generation third-party readings, forecasts and all blockers become historical and cannot affect eligibility in the new generation. Capture the generation that authorized each third-party probe, session start or aside turn at admission and carry it with the bound identity. Apply a third-party hold only when that original generation matches the target’s current generation. A known model pool with unknown generation cannot establish a current hold. Older or unproven results still finish and report through the normal path, and may request a current probe. Never substitute the machine’s current generation for a legacy admission’s missing generation. Require a probe started after sign-in to evaluate the new generation, using only that generation’s recorded blockers for omitted windows. Never inspect credentials to match accounts across machines.
- Publish collectively observed pools under the existing serialized usage update, with per-key launch snapshots and monotonic guards. A newer hold or reading wins over older in-flight data. A failed probe keeps earlier readings and their timestamps. Third-party observations older than two normal probe intervals show as stale and do not qualify for a new launch. A successful absent third-party pool clears its active display/forecast and suspends its eligibility, preserving history. A present third-party pool with one valid window can qualify if that window has room and no outstanding blocker applies to the other. Zero valid windows suspend third-party eligibility. Gemini keeps its existing eligibility on absent, invalid or partial observations subject to previously observed blockers. Missing means unknown in Usage.
- Enforce each pool's own five-hour and weekly thresholds and reset times. An exhausted window with no reset shows the percentage without an ETA and stays blocked until a newer valid observation of that window shows room or establishes an elapsed reset. A missing or failed window cannot clear such a blocker. If both windows block, any displayed time must account for both. For a generic quota failure, preserve the existing bounded retry hold when there is no reset, and request a refresh for the affected machine. Use actual reset times for quota ETAs and label a retry time as such. A newer successful reading with room can clear the temporary retry hold when no observed blocker remains. Unknown legacy events finish and surface normally without charging either pool. A third-party limit does not affect Gemini or standalone Claude/GPT availability.

### 5. Rollout compatibility

Advertise split support in authenticated machine status. New hubs use the legacy Gemini probe on older machines. Preserve the existing same-commit gate across Ready, planning, interactive starts and lead restart. Apply the same-commit check before posting a new Antigravity aside turn to either pool. Existing turn lookups, acknowledgments and result delivery continue during an update. New third-party launches and asides require split support. Older untagged events from bound sessions remain readable. New machines retain the unversioned Gemini usage response and accept valid unversioned Gemini launches. Refuse new unversioned third-party or unclassifiable starts and aside turns with an upgrade reason. Preserve lookups and idempotent acknowledgments for prior attempts and turns. The supported rollout updates the hub first. Hub downgrade does not merge, overwrite or delete saved split pins.

### 6. Verification and docs

Use the repository's isolated fixture services, model file helpers and browser test wrappers. Extend existing fixtures with the confirmed group/window shape and nullable reset. Cover these scenarios:

- Model controls partition choices, validate family and effort and keep a single Antigravity sign-in. Verify legacy partial and rendered pin files, explicit off, lead/sub-lead inheritance, a moved Claude and GPT pin, an unknown custom pin, concurrent writes, role order, reload and unchanged standalone settings.
- Gemini and third-party launches carry the correct explicit model to the target even if the remote local pins differ. Exercise a remote-only model appearing the first time Models opens with an empty cache, unavailable third-party quota, explicit Gemini versus legacy requests, independent ladder choices, lead reserve with a third-party worker pin, retries and legacy reads during a machine upgrade. Delay a first POST past a missing lookup, change the pin in the same sign-in generation, and confirm the old ID is either reconciled or retired permanently before any replacement runs. Include durable planning and restart starts, an already-running legacy session and a replacement with current pins in another pool and an unknown source pool and an off or unresolved same-pool lead cell that both leave the lead live.
- Probe both groups once, reorder them, omit a group/window, include invalid values and null resets, and deliver an older probe after a newer hold. Assert Gemini history and reserves survive, missing telemetry does not newly block Gemini, proven and ambiguous legacy holds follow their migration rules, and an older or unproven sign-in generation cannot restore eligibility or block a fresh partial reading. Verify that distinct completed sign-ins invalidate once even when periodic status misses sign-out, and repeated login reads and inconclusive status do not invalidate. Include a machine restart between a recorded sign-in challenge and a confirmed completed login.
- Same-entry aside fork/resume and Think harder keep pending input on failure. Verify an existing aside whose bound model belongs to a different pool than its parent, explicit recovery of an existing conversation and an unadmitted first turn with no bound pool, and result collection during a machine update. Duplicate result delivery cannot double-apply a hold. Assert mismatched or unknown legacy attribution leaves both pools untouched. Browser assertions cover separate percentages and unknown reset, independent Models dropdowns and one sign-in control.

Run focused checks for changed paths, including these suites for the listed changes:

```bash
bash codex/test/run.sh
node connectors/export.js --check
bash machine/test/run.sh machine/test/accounts.test.js machine/test/agy-launch-service.test.js machine/test/aside-turns.test.js machine/test/connectors-model-roundtrip-real.test.js machine/test/connectors-contract.test.js machine/test/name-guard.test.js
npm --prefix viewer test -- test/app-settings.test.js test/model-options.test.js test/app-balancer.test.js test/app-usage.test.js test/app-asides.test.js test/app-harnesses.test.js
npm --prefix viewer run test:browser -- app-settings.spec.js app-accounts.spec.js app-asides.spec.js
```

Document the settings and machine request/response changes in the corresponding API files. Update the relevant guide pages for models, settings, limits and aside availability, their source references and the guide index. Explain one Google sign-in, separate quotas and model availability on the machine running the session.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| Restart of an Antigravity lead with no model saved in the hub ignores the model the machine reports, so an explicit `quota_pool` that contradicts it is accepted. | Rare path: the hub always saves the resolved model when it launches a lead, both before and after this change. Without the contradicting explicit choice, the lead stays live with a clear "pool unknown" reason. | verification-9 |
| Discovery can merge one alias whose Low and High variants carry Claude and GPT labels into a single choice. | Rare path: the real `agy models` output never labels variants of one alias with different families. | verification-9 |

## Check Once Built

| # | What to check | Round | Validation owner |
|---|---------------|-------|------------------|
| 3 | Request a restart with an enabled pin whose model is missing from a successful target catalog response. The source remains live, the machine receives no stop request, and the user sees the model availability reason. | 5 | T5 (hub starts) |
| 2 | Save a start or aside dispatch, advance the target sign-in generation before the first POST, then replay. No process starts using the previous quota. An already admitted attempt still returns its receipt or result. | 4 | T2 (machine admission) |
| 1 | Start a third-party probe, sign out and back in, then return the old response with room in both windows. The target stays ineligible until a probe started after sign-in returns usable quota. | 1 | T3 (hub usage) |
| 4 | Let the original planning or lead replacement POST win admission just before the retire-if-unadmitted request. The original session keeps running, the hub reconciles its receipt, and no replacement dispatch begins. | 6 | T16 (planning) with T2 machine coverage |
| 5 | Drop the retirement reply for an unadmitted aside turn and restart the target. Reconciling recovers the retirement receipt, the preserved input runs once under a new ID, and a delayed old POST cannot spawn. | 6 | Sub-lead (integrated T2 + T6) |

## Review Rounds

### Round 1 — 2026-12-09

**Lanes:** Intent and mechanics both GPT gpt-6.2-sol. Cross-family: no.

**Input:** `390df50f56997d02b95f19c2e0f26eea60e739d4`. **Outcome:** unclean.

**Changed since previous round:** Initial whole-Spec review.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | blocking | Mixed-version launch conflicts with same-commit check. | upheld | Keep the existing Ready, planning, start and restart gates. Limit mixed-version hub compatibility to usage reads and existing sessions. |
| Intent | major | Missing telemetry could block Gemini. | upheld | Apply fresh observation eligibility to third party only and retain known Gemini blockers. |
| Intent | major | A worker pin could change the lead reserve. | upheld | Select between the Antigravity entries for lead reserve using an enabled lead cell, independent of worker-only pins. |
| Intent | major | A remote-only catalog model may be absent from the picker. | upheld | Give Models options from observed eligible-machine catalogs, with target-specific admission. |
| Intent | major | Legacy transport and explicit Gemini selection both look like `provider: gemini`. | upheld | Use an explicit pool field for Antigravity start requests and preserve the legacy field semantics. |
| Mechanics | blocking | Old generic limit events may have charged both model families to the Gemini account. | upheld | Keep measured Gemini quota. Carry generic holds only when the bound source proves the pool. |
| Mechanics | major | Explicit Gemini and old provider-only starts are indistinguishable. | declined | Same resolution as the intent finding about the start request field. |
| Mechanics | major | Fresh restart could switch the source lead's quota pool. | upheld | Pin restart admission to the source lead's pool and wait on that pool if unavailable. |
| Mechanics | major | An existing aside may already use a different pool from its parent. | upheld | Recover the existing conversation's pool from its own bound model evidence first. |
| Mechanics | major | A shared sign-in without a lead slot check could move lead reserve. | declined | Same resolution as the intent finding about the lead reserve. |
| Mechanics | minor | An in-flight probe can complete after sign-out and re-sign-in. | check-once-built | Verify that an observation from an earlier sign-in cannot restore eligibility. |

### Round 2 — 2026-12-09

**Lanes:** Intent gpt gpt-6.2-sol; mechanics gpt gpt-6.2-sol. Cross-family: no.

**Input:** `e8878c42e1b5b3daab26c087d3fa44968d9e73f5`. **Outcome:** unclean.

**Changed since Round 1:** Explicit start pool and remote catalog choices, lead reserve slot, same-commit launch gate, restart and legacy aside pool continuity, migration of old generic holds, missing telemetry and sign-in generation.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | The initial Models visit may have no catalog for a signed-in remote machine. | upheld | Load empty catalogs when Models requests its options and refresh the displayed choices. |
| Mechanics | major | Restart could stop the source before finding out its pool is unknown. | upheld | Resolve and save the pool before requesting stop. |
| Mechanics | major | Retry cannot record a deliberate pool choice for an unknown legacy aside. | upheld | Add the choice to the existing retry controls for this specific failure. |
| Mechanics | major | A later probe can advance the reading timestamp while carrying an older generic limit. | upheld | Match retained bound evidence using expiry and ordered times, with an ambiguity fallback. |
| Intent | major | The picker may remain empty before any launch is attempted. | declined | Same finding as cold-cache discovery in mechanics. |
| Intent | major | A blocker from the previous sign-in can survive via a missing window in the new observation. | upheld | End active third-party readings and blockers with their sign-in generation. |
| Intent | minor | New Gemini aside dispatch may pass during a hub-first update. | upheld | Apply the same-commit gate before new Antigravity aside dispatch while preserving result collection. |

### Round 3 — 2026-12-09

**Lanes:** Intent gpt gpt-6.2-sol; mechanics gpt gpt-6.2-sol. Cross-family: no.

**Input:** `22b6c08074ae5a3838b72707aa09ffba88e37638`. **Outcome:** unclean.

**Changed since Round 2:** Populate remote catalog on Models entry, resolve pool before restart stop, add scoped Retry choice, match carried-forward hold evidence, close old sign-in blockers and enforce the version gate before new aside dispatch.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | Known-pool legacy events could be charged to a later sign-in when their generation is unknown. | upheld | Bind current third-party holds to the admitted generation. Preserve reporting and request a probe when generation cannot be proven. |
| Mechanics | major | An unadmitted legacy first aside turn can lack both a pool and conversation ID. | upheld | Allow the same Retry selection after confirming the old turn is absent on the target. |
| Mechanics | major | Repeated login completion does not identify a new Google sign-in. | upheld | Use durable identity from the machine login attempt and positive sign-out evidence. |
| Mechanics | major | A known restart pool can have no available lead model cell. | upheld | Check that cell before stopping and preserve the queue if availability changes after stop. |

### Round 4 — 2026-12-09

**Lanes:** Intent gpt gpt-6.2-sol; mechanics gpt gpt-6.2-sol. Cross-family: no.

**Input:** `8b880fc88f5465653644aa431851bbdf230891ba`. **Outcome:** unclean.

**Changed since Round 3:** Durable login and admission generation evidence, pre-stop lead cell validation, Retry recovery for a legacy first turn only after confirmed absence.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | A saved but unaccepted third-party turn may first execute after the sign-in changes. | upheld | Re-admit first execution under the current generation only after confirming the earlier admission is absent. |
| Intent | major | A confirmed missing replacement model could leave a restart stopped. | upheld | Include target catalog availability in the pre-stop model check. |
| Mechanics | major | A known-unavailable model passes the pre-stop cell check. | declined | Same finding as the intent catalog check. |
| Mechanics | major | Login prompt evidence can disappear on service restart before completion is recorded. | upheld | Persist the authentication challenge observation on the same durable login attempt. |
| Mechanics | minor | A saved dispatch can reach the machine after a sign-in change. | check-once-built | Verify generation mismatch blocks first admission and preserves an existing receipt. |

### Round 5 — 2026-12-09

**Lanes:** Intent gpt gpt-6.2-sol; mechanics gpt gpt-6.2-sol. Cross-family: no.

**Input:** `0d46ab352c7b44129625a9de29a07ce4a78779da`. **Outcome:** unclean.

**Changed since Round 4:** Reject a stale first admission before spawn, reconcile prior admissions, reject known-unavailable replacement models before stop, persist the login challenge observation.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | A lookup can report missing while the first POST is still in flight. | upheld | Require durable retirement of an unadmitted identity before any replacement dispatch. |
| Mechanics | minor | Verify confirmed catalog absence leaves the current lead live. | check-once-built | Added pre-stop scenario. |
| Intent | major | A delayed first POST and a new ID could both run the same input. | declined | Same finding as the mechanics delayed-dispatch race. |
| Intent | minor | Verify catalog absence leaves the source lead running without a stop request. | check-once-built | Same pre-stop scenario already recorded. |

### Round 6 — 2026-12-09

**Lanes:** Intent gpt gpt-6.2-sol; mechanics gpt gpt-6.2-sol. Cross-family: no.

**Input:** `24db6f1969d124b69138394c0e08d6abad15688e`. **Outcome:** clean.

**Changed since Round 5:** Retire unadmitted dispatch IDs durably before sending replacements. Reconcile accepted attempts under their original ID.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | Verify that retire-if-unadmitted never stops an accepted planning or lead replacement start. | check-once-built | Added the case where original admission wins the race. |
| Mechanics | minor | Verify the retirement receipt survives machine restart and a lost reply. | check-once-built | Added a delayed-POST recovery case. |

## Prior Work

| Spec item | State | Evidence | Confidence |
|-----------|-------|----------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|
| T1 | tricky — Split pin storage, raw migration and shared family mapping | codex/model.sh, codex/test/run.sh, connectors/agy/selection.js | Standard · gpt-6.1-terra · high | wc-7cbb5fd6db18-worker-7 | codex fixtures | done |
| T2 | tricky — Machine protocol, durable sign-in and admission/retirement | machine/service.js, machine/API.md, machine sign-in and launch fixture files | Standard · gpt-6.1-terra · high | wc-7cbb5fd6db18-worker-8 | machine accounts and launch; #2 | done |
| T3 | tricky — Hub quota polling, migration, placement state and history | viewer/app/usage.js, usage-poll.js, new agy-usage module, viewer/test/app-usage.test.js | Standard · gemini-4-hydrogen · high | wc-7cbb5fd6db18-worker-20 | usage tests; #1 | done |
| T4 | tricky — Model options, persisted order and Settings API | viewer/app/settings.js, routes.js, associated Node fixtures and model.sh read-only cache seam if required | Standard · claude-sonnet-5-5 · xhigh | wc-7cbb5fd6db18-worker-27 | model options, settings API and harness checks | done |
| T5 | tricky — Placement, start and restart identities and retirement | viewer/app/sessions.js, live-restart.js, machine-client.js, viewer/app/wc.js, app-live-restart and existing app-balancer fixtures | Standard · claude-sonnet-5-5 · high | wc-7cbb5fd6db18-worker-30 | placement and live-restart tests; #3 | done |
| T6 | tricky — Aside admission, recovery and Retry UI | viewer/app/asides.js, viewer/pages/aside.js and necessary adjacent assets, aside Node/browser suites | Standard · gemini-4-hydrogen · high | wc-7cbb5fd6db18-worker-21 | aside Node and browser checks; integrated #5 with sub-lead | done |
| T7 | Update API and guide and validate citations | viewer/app/API.md, docs/guide/ | Standard · gpt-6.1-terra | wc-7cbb5fd6db18-worker-10 | citation and diff checks | done |
| T8 | tricky — Versioned probe parser, target catalog adapter and aside ledger | connectors/agy/machine.js and manifest, connector contract and registry, machine/lib/aside-turns.js, machine/test/aside-turns.test.js, machine/test/connectors-contract.test.js, dedicated parser fixture | Standard · gpt-6.1-terra · xhigh | wc-7cbb5fd6db18-worker-15 | connector and aside ledger fixtures | done |
| T9 | tricky — Expose authoritative target discovery and accept hub-observed custom aliases | codex/model.sh and codex/test/run.sh, after T1 | Standard · gpt-6.1-terra · high | wc-7cbb5fd6db18-worker-18 | strict catalog and remote alias fixtures | done |
| T10 | tricky — Share fixed-target Antigravity model and quota admission | viewer/app/agy-admission.js and dedicated unit fixtures | Standard · gpt-6.1-terra · high | wc-7cbb5fd6db18-worker-16 | fixed-target model and quota admission tests | done |
| T11 | tricky — Coalesce target model catalogs and project the signed-in union | viewer/app/agy-catalog.js and dedicated unit fixtures | Standard · gpt-6.1-terra · high | wc-7cbb5fd6db18-worker-17 | cold, failed and stale catalog fixture checks | done |
| T12 | tricky — Keep the original Antigravity pool when restarting a stopped lead | viewer/app/hub.js, threads.js and dedicated stopped-restart test | Standard · gemini-4-hydrogen | wc-7cbb5fd6db18-worker-19 | stopped lead restart, handoff and queue tests | done |
| T13 | tricky — Resolve Antigravity ladder entries and lead reserve choices | viewer/app/agy-placement.js and dedicated placement tests | Standard · gemini-4-hydrogen | wc-7cbb5fd6db18-worker-22 | pool selection and lead reserve tests | done |
| T14 | tricky — Separate Models and Usage rows with a single sign-in | viewer/pages/settings.js, settings.css and Settings/Accounts browser fixtures | Standard · gemini-4-hydrogen | wc-7cbb5fd6db18-worker-24 | isolated Settings and Accounts browsers | done |
| T15 | tricky — Wire both quota entries into placement and lead reserve | viewer/app/balancer.js and new provider placement fixture | Standard · gemini-4-hydrogen | wc-7cbb5fd6db18-worker-25 | balancer suite, target and quota checks | done |
| T16 | tricky — Preserve planning dispatch identity and safe retirement | viewer/app/planning.js and dedicated planning fixtures | Standard · claude-sonnet-5-5 · high | wc-7cbb5fd6db18-worker-28 | planning experience and remote suites; #4 | done |
| T17 | tricky — Keep split admission in gated and automatic lead succession | viewer/app/succession.js, succession-policy.js and dedicated succession fixtures | Standard · claude-sonnet-5-5 · high | wc-7cbb5fd6db18-worker-29 | succession policy, gated restart and live restart fixtures | done |
| T18 | tricky — Canonicalize the fixed Antigravity admission target | viewer/app/agy-admission.js and its fixtures | Standard · gpt-6.1-terra | wc-7cbb5fd6db18-worker-31 | registered hostname resolves for launch | done |
| T19 | tricky — Replay unchanged gated replacements | viewer/app/succession.js and gated restart fixtures | Standard · claude-sonnet-5-5 | wc-7cbb5fd6db18-worker-34 | restart, exact replay, safe receipt | done |
| T20 | tricky — Gate saved ordinary and planning POSTs on deployed commit | viewer/app/sessions.js, planning.js and their fixtures | Standard · claude-sonnet-5-5 | wc-7cbb5fd6db18-worker-35 | same-commit retry and durable receipts | done |
| T21 | tricky — Enforce measured Gemini quota through shared aside admission | viewer/app/agy-admission.js and its fixtures, shared lane with T18 | Standard · gpt-6.1-terra | wc-7cbb5fd6db18-worker-31 | exhausted unknown-reset aside stays pending | done |
| T22 | tricky — Recover bound evidence on admitted legacy aside results | viewer/app/asides.js and its fixtures | Standard · gemini-4-hydrogen | wc-7cbb5fd6db18-worker-33 | result-first recovery and exact aside retirement | done |
| T23 | tricky — Show omitted Gemini usage windows as unknown | viewer/app/usage.js and its fixtures | Standard · gemini-4-hydrogen | wc-7cbb5fd6db18-worker-32 | display and measured eligibility | done |
| T24 | tricky — Recheck quota before saved ordinary, planning and live POSTs | viewer/app/sessions.js, planning.js, live-restart.js and their fixtures | Standard · claude-sonnet-5-5 | wc-7cbb5fd6db18-worker-38 | no out-of-room first admission or changed ID | done |
| T25 | tricky — Continue a gated restart after quota wait or retirement | viewer/app/succession.js, succession-policy.js and gated fixtures | Standard · claude-sonnet-5-5 | wc-7cbb5fd6db18-worker-37 | no POST while exhausted; automatic continuation after receipt | done |
| T26 | tricky — Recheck quota before a saved aside POST | viewer/app/asides.js and aside fixtures | Sub-lead (Gemini lane unavailable) | wc-7cbb5fd6db18-sub-lead-2 | same-generation quota wait and admitted result | done |
| T27 | Show only known quota reset times in the thread page | viewer/pages/thread.js and thread browser fixtures | Sub-lead | wc-7cbb5fd6db18-sub-lead-2 | two browser engines, reset/retry/null | done |
| T28 | Update shared admission placement fixtures to provide quota evidence | viewer/test/app-agy-placement.test.js | Standard · gpt-6.1-terra | wc-7cbb5fd6db18-worker-36 | placement checks run against intended evidence | done |
| T29 | Cover the approved model family HTTP validation in characterization tests | viewer/test/char-hub-dispatch.test.js | Standard · gpt-6.1-terra | wc-7cbb5fd6db18-worker-36 | valid family and explicit unknown rejection | done |
| T30 | Refresh guide references after integration | docs/guide/ | Sub-lead | wc-7cbb5fd6db18-sub-lead-2 | source-reference and diff audit | done |
| T31 | tricky — Resume normal restart after a lost safe-retirement reply | viewer/app/live-restart.js and normal fixtures | Standard · claude-sonnet-5-5 | wc-7cbb5fd6db18-worker-40 | receipt recovered after store restart, no duplicate dispatch | done |
| T32 | tricky — Resume gated restart after a lost safe-retirement reply | viewer/app/succession.js and gated fixtures | Standard · claude-sonnet-5-5 | wc-7cbb5fd6db18-worker-42 | exact receipt resumes original attempt | done |
| T33 | tricky — Retire a saved aside whose frozen model is gone | viewer/app/asides.js, agy-admission.js and aside fixtures | Sub-lead (Gemini lane unavailable) | wc-7cbb5fd6db18-sub-lead-2 | confirmed catalog miss preserves input and same-pool Retry | done |
| T34 | tricky — Keep retry holds separate from observed refill times | viewer/app/usage.js, agy-usage.js and quota fixtures | Sub-lead (Gemini lane unavailable) | wc-7cbb5fd6db18-sub-lead-2 | both real pool projections preserve retry and observed resets | done |
| T35 | Show why an accepted restart is waiting | viewer/pages/agents.js, viewer/app/API.md and Agents browser fixture | Sub-lead | wc-7cbb5fd6db18-sub-lead-2 | reason after reload without duplicate POST in both engines | done |
| T36 | Correct and refresh feature guide citations | docs/guide/ | Sub-lead | wc-7cbb5fd6db18-sub-lead-2 | guide source reference and diff audit | done |
| T37 | tricky — Continue gated restart after a first admission refusal | gated succession and target catalog lane with T32 | Standard · claude-sonnet-5-5 | wc-7cbb5fd6db18-worker-42 | never cross pool or require a second user action | done |
| T38 | tricky — Preserve stopped lead context after replacing an unadmitted candidate | gated succession lane with T32 | Standard · claude-sonnet-5-5 | wc-7cbb5fd6db18-worker-42 | original recent reply, queued input and restart context | done |
| T39 | tricky — Resume a gated restart after its frozen sign-in generation is refused | viewer/app/succession.js and gated fixture | Standard · claude-sonnet-5-5 | wc-7cbb5fd6db18-worker-48 | fresh sign-in generation resumes the saved pool after exact retirement | done |
| T40 | tricky — Hold normal and gated Gemini replacement while the model is confirmed missing | normal and gated restart paths and related fixtures | Standard · claude-sonnet-5-5 | wc-7cbb5fd6db18-worker-46 and wc-7cbb5fd6db18-worker-48 | no repeated POST during confirmed omission; one same-pool replacement after restoration | done |
| T41 | tricky — Preserve active resetless retry deadline when measured windows are stale | viewer/app/agy-usage.js and usage fixtures | Standard · gemini-4-hydrogen | wc-7cbb5fd6db18-worker-47 | actual placement publishes a retry deadline without a reset or old-generation hold | done |
| T42 | Propagate confirmed model omission checks for restarts | viewer/app/agy-admission.js, agy-placement.js, balancer.js, sessions.js and guide references | Sub-lead | wc-7cbb5fd6db18-sub-lead-2 | scoped behavior for restart placement and unchanged regular launches | done |
| T43 | tricky — Diagnose a removed catalog-named model before family validation | machine/service.js and focused machine fixtures | Standard · claude-sonnet-5-5 (GPT preference fell back) | wc-7cbb5fd6db18-worker-49 | target rejects before spawn with the existing model-unavailable reason | done |
| T44 | tricky — Prevent overlapping gated senders from duplicating a completed check | viewer/app/succession.js and gated fixtures | Standard · claude-sonnet-5-5 | wc-7cbb5fd6db18-worker-50 | one new identity and spawn under load, controlled overlap and exact-retry coverage | done |
| T45 | Validate catalog-named model loss across both restart modes and refresh guide citations | isolated hub/machine integration fixtures and docs/guide/ | Sub-lead | wc-7cbb5fd6db18-sub-lead-2 | both modes wait and resume once when the target model returns | done |
| T46 | Provide the approved explicit model in existing Antigravity machine fixtures | machine/test launch, tools, Windows and service fixtures | Sub-lead | wc-7cbb5fd6db18-sub-lead-2 | fixture requests are valid and original assertions still run | done |
| T47 | Isolate the project-key fixture catalog and exclude probes from the launch log | machine/test/project-keys.test.js | Sub-lead | wc-7cbb5fd6db18-sub-lead-2 | cold isolated gate and no default catalog state | done |
| T48 | Use a scratch state directory in board relay fixture | machine/test/board-relay.test.js | Sub-lead | wc-7cbb5fd6db18-sub-lead-2 | board behavior and listener exit | done |
| T49 | tricky — Recover a saved Gemini aside after a confirmed catalog omission | viewer/app/asides.js and aside fixtures | Sub-lead (Gemini lane waiting for quota) | wc-7cbb5fd6db18-sub-lead-2 | one exact retirement and same-pool Retry after reload | done |
| T50 | tricky — Stop an aside before spawn when cancellation overlaps its initial save | machine/lib/aside-turns.js and command fixtures | Sub-lead (GPT lane waiting for quota) | wc-7cbb5fd6db18-sub-lead-2 | stopped response with zero spawns and existing durable receipts | done |
| T51 | Initialize isolated sign-in generation in Kimi status fixtures | machine/test/kimi.test.js | Sub-lead | wc-7cbb5fd6db18-sub-lead-2 | Kimi version and account eligibility assertions | done |
| T52 | Send a valid Gemini model in the picked project-tool warning fixtures | machine/test/char-lib-project-tools.test.js and machine/test/project-mcp.test.js | Sub-lead | wc-7cbb5fd6db18-sub-lead-2 | existing warning and launch-tool checks with isolated catalog | done |
| T53 | Align Settings reorder label with the Gemini entry | viewer/test/app-harnesses.spec.js | Sub-lead | wc-7cbb5fd6db18-sub-lead-2 | phone and desktop preserve switched-off index and saved order | done |
| T54 | Check actual OpenRouter selection metadata in Settings | viewer/test/app-openrouter-settings.test.js | Sub-lead | wc-7cbb5fd6db18-sub-lead-2 | manifest-derived OpenRouter and Pi tuple | done |
| T55 | Give the Antigravity version-gate fixture an explicit Gemini model | machine/test/char-service-branches.test.js | Sub-lead | wc-7cbb5fd6db18-sub-lead-2 | exact Pi and Kimi version errors and Antigravity worktree sentinel | done |
| T56 | Check the capitalized model pin refusal | machine/test/connectors-model-roundtrip-invalid-capital-model.test.js | Sub-lead | wc-7cbb5fd6db18-sub-lead-2 | invalid model rejected before writing | done |
| T57 | Check the unlisted effort pin refusal | machine/test/connectors-model-roundtrip-invalid-effort.test.js | Sub-lead | wc-7cbb5fd6db18-sub-lead-2 | invalid effort rejected before writing | done |
| T58 | Check the explicit missing light default diagnostic | machine/test/connectors-model-roundtrip-invalid-missing-light.test.js | Sub-lead | wc-7cbb5fd6db18-sub-lead-2 | missing default rejected for the right provider and slot | done |
| T59 | Verify installer pin initialization and legacy preservation in split storage | install/test/run.sh | Sub-lead | wc-7cbb5fd6db18-sub-lead-2 | fresh split file, byte-identical old pin, migrated value, ignored override paths and real-home sentinel | done |
| T60 | Seed current Settings schema for the Lessons browser fixture | viewer/test/app-lessons.spec.js | Sub-lead | wc-7cbb5fd6db18-sub-lead-2 | no migration races the isolated direct seed and all 26 Lessons checks pass | done |

## Log

- 2026-12-09 — T24 accepted (band: self): 6d197d217 plus fail-closed placement errors. All 142 integrated checks passed. When usage changed while an ordinary, planning, or live replacement dispatch was still unadmitted, fresh placement held the frozen request. Previously admitted results could still be reconciled. The original verifier fixtures also passed.
- 2026-12-09 — T30 accepted: remapped guide sources through both remediation rounds and reviewed the affected admission and Usage citations in source. The final audit checked 1,205 citations across 19 files.

- 2026-12-09 — T25 accepted (band: self): e99372433 and a fail-closed integrated placement recheck. All 173 integrated gated restart and succession checks passed. A changed pin now continues the same request in its saved pool after a durable retirement. A previously missing POST stays frozen while there is no room.
- 2026-12-09 — T26 accepted: the Gemini worker could not start within the build window because the app reported no account room. The sub-lead used an isolated fallback. All 43 viewer aside, 13 machine and six browser tests passed. The frozen turn survived same-generation quota exhaustion and posted exactly once when allowance returned.
- 2026-12-09 — T28 and T29 accepted (band: scout): 4bd88d15d. The scout confirmed that the tests now use the shared quota dependency and valid Gemini-family pin inputs while preserving independent-pool and invalid-family assertions. The worker passed all 21 focused cases.

- 2026-12-09 — T27 accepted: 3eb3c301f. Four browser checks in Chromium and Firefox confirmed that the thread labels a measured reset, a retry, and an unknown reset distinctly and preserves the sign-in waiting message. T24 carries the observed reset and retry fields to the rendered session.

- 2026-12-09 — T19 accepted (band: self): d7e2d308f. The integrated live and gated restart, succession, initialization and routing checks passed all 172 cases. The first gated POST was dropped before reaching the target. After a hub restart, the same name and body replayed once with no retirement. All six verifier reproductions passed after remediation.

- 2026-12-09 — T23 accepted (band: self): fdbaace66 with additional preservation of a measured five-hour blocker at the first partial split probe after upgrade. The integrated usage/admission suites passed all 65 cases. The worker passed 146 Accounts browser checks in both engines. Omitted Gemini windows display as unknown while independently retained observations still block placement.

- 2026-12-09 — T20 accepted (band: self): 775f4c385. All 72 integrated restart, planning and balancer checks passed. During a target upgrade or a missing status response, an ordinary or planning retry keeps its frozen body and performs receipt lookup only. Once the target runs the same commit, a retry can send that exact body. The worker also passed both name-guard checks.

- 2026-12-09 — T22 accepted (band: self): bcecfc83c with a bound-account and pool validation at receipt application. The integrated aside and admission suites passed all 42 checks. A legacy turn recovered its model and pool from the authenticated admission receipt, delivered its result once, kept the original generation unknown when absent, and resumed in the recovered pool.

- 2026-12-09 — T18 and T21 accepted (band: self): 7592ab0ce plus a real authenticated POST fixture and a standalone exhaustion fixture. All 55 integrated admission and aside checks passed. Ready and the ordinary start agreed on the installer alias and transmitted the exact Gemini identity. A measured exhausted, resetless Gemini window kept the aside input pending without POSTing a turn.

- 2026-12-09 — T5 accepted (band: self): ccc0da992 with the integrated live replay and CLI transport corrections. The start, balancer, live/stopped/gated restart, planning and CLI run passed all 96 checks, and the name guard passed both checks. Check Once Built #3 also passed with the real hub catalog client, a successful remote response, one present legacy model and a missing current Heavy lead model. The source stayed live, no stop or replacement POST ran, and the missing model was named in the refusal.
- 2026-12-09 — Choice: T5 integration: save the frozen JSON for pooled live launches and replay it when a lookup is absent and the tuple has not changed. Keep the legacy Antigravity CLI transport on explicit CLI requests and leave the pool to the selected slot when the request omits it.

- 2026-12-09 — T17 accepted (band: self): d697a8f85 plus integrated explicit recovery for a legacy lineage lead. The integrated succession suite passed all 88 checks. The same-pool catalog failure leaves the current lead running, the post-stop wait keeps its pool, and safe retirement keeps an admitted launch. A user-supplied pool resolves an unknown lineage lead but cannot change a pool with bound evidence.
- 2026-12-09 — Choice: T17, succession: retain the existing cross-provider ladder for automatic succession, while Antigravity candidates carry the exact entry the ladder picked. A manual restart remains in the source pool. Ordinary retry stays in T5.

- 2026-12-09 — T5 stopped at 44655a368 after the same gate failed twice. The second failure compared object keys before and after JSON persistence, even though the frozen wire identity agreed. A fresh lane will finish ordinary dispatch retirement, correct the comparison, and verify against the integrated settings, usage and placement. Integration scoped an event-driven refresh to the machine that reported it and withheld both pools on conflicts. The usage and aside run passed 95 checks.

- 2026-12-09 — T17 owns the remaining gated and automatic lead paths. Review found those placements still obtained a generic model and discarded the Antigravity pool; the assignment applies Spec 3 without changing standalone succession. T16 supplied additional integrated evidence at e17b19244 for both timings of an original POST racing retirement.

- 2026-12-09 — T16 accepted (band: self): c397cc355 plus the integrated fresh-admission correction. The held real HTTP POST test pauses the original planning request beyond a missing lookup and a pin change, then releases it as safe retirement reaches the target. The hub adopts the original receipt with one POST and no stop. The authenticated MachineService fixture independently exercises this ordering, records the same receipt identity and spawns once. Required check #4 is assigned to T16 with T2 machine coverage.
- 2026-12-09 — Choice: T16 integration: retain the logical planning attempt across retirement, save a new dispatch ID with the receipt, and read placement again before issuing the replacement. A pin change during retirement is reflected in the new dispatch. Exact and non-Antigravity replays retain their existing IDs.

- 2026-12-09 — T7 accepted (band: scout): 83427320c. The guide and API include the split rules and account continuity. The worker audited 1,204 citations across 19 files with zero invalid anchors. The scout found no remaining issue after a3d44fd28 added same-pool restart and replay guidance and refreshed source anchors.
- 2026-12-09 — T4 accepted (band: self): 1469645c7. The combined settings, usage, aside, harness and placement run passed all 236 checks after the Ready preview was changed to reuse its status snapshot. The machine guard passed with display names derived from the connector, the pin script passed all 249 checks, and the reviewed machine admission suite passed all 16 fixtures.
- 2026-12-09 — Choice: T4 integration: keep the Settings projection nonblocking and read local pin evidence without discovery on save. Placement previews reuse their status, while dispatch admission obtains current target evidence. Exact split machine replays also compare the physical account and its directory, and the restart spawn rechecks a confirmed same-pool Gemini catalog miss.

- 2026-12-09 — T14 accepted (band: self): e9a647315 plus integration against the real usage row shape. Independent Settings and Accounts browser rerun passed 394 checks with two existing skips. The two-engine focused fixture also passed with one physical account and two distinctly labeled machine observations, no aggregate percentage, and an unknown reset.
- 2026-12-09 — Choice: T14, Models and Usage: use the existing entry layouts, refresh discovery every 350 ms while the lookup reports loading, and widen the Usage label to 112 px. Show the one machine's own forecast when applicable or identify individual targets when observations come from multiple machines.

- 2026-12-09 — Review of T16 checkpoint a7719965c found unsafe rotation of unchanged and standalone planning retries. The retry keeps exact dispatches when unchanged and retires Antigravity IDs only before changing their admission tuple.

- 2026-12-09 — T15 accepted (band: self): c84061ed8 and integration fixes for explicit lead and verifier requests. The combined balancer, stopped-restart and aside suites passed 106 tests. The existing in-process balancer fixture now reports its same-commit version.
- 2026-12-09 — Choice: T15, lead reserve: apply the shared per-pool forecast for Antigravity entries and preserve the existing forecast and ranking for other providers. Wait responses retain a missing quota reset independently of the retry time.

- 2026-12-09 — T4 checkpoint 11dcd7346 passed the pin and name-guard suites and 65 of 66 focused Node checks. The counter fixture sampled its baseline after the first of the three writes it counted, so the next attempt checks each placement retry individually and covers the old order fixtures.

- 2026-12-09 — T6 accepted (band: self): 97c91dc65. Independent runs passed 38 worker-branch Node checks and six Chromium checks. The real hub plus authenticated machine test passed integrated Check Once Built #5 with 39 total Node tests. The old request had a saved model and stayed parked after the retirement reply was dropped; a restarted service recovered the receipt, Retry used a new ID once, and the old POST returned 409 without spawning.
- 2026-12-09 — Choice: T6, continuity and UI: freeze the private dispatch body, retain the original pending input and use an accessible Retry selector with no default. After T3 integration the quota writer supplies the bounded retry time, and retirement on a definite POST refusal applies to split asides only.

- 2026-12-09 — T3 accepted (band: self): a1f2a2e69 plus 1e7601218 and 0a0f86161. Combined usage, admission and catalog suite passed 66 tests; the worker-branch name guard passed. Required check #1 held a probe across sign-out and sign-in, rejected old room, and accepted fresh room.
- 2026-12-09 — Choice: T3, state: key third-party observations by account and canonical machine, archive up to 100 prior-generation entries, and throttle each machine/generation probe separately.
- 2026-12-09 — Choice: T3, legacy holds: recognize independent measured proof from window resets, probe limits and the exact reached-window fallback. Integration retained measured Gemini blocking while preserving a separately proven third-party hold and kept old aside events bound to their original generation evidence.

- 2026-12-09 — T5 has local evidence for the live source catalog refusal and is exercising the admitted replacement race. Balancer and planning ownership moved to T15 and T16 to finish against the accepted target and machine interfaces. T5 retains the two live-launch validation scenarios.

- 2026-12-09 — T12 accepted (band: self): 520100d84 with 7ebf1f42e using the shared role-slot resolver. Independently reran all 38 stopped-lead, handoff and queue tests and both name-guard checks successfully.
- 2026-12-09 — Choice: T12, stopped leads: if active lead identity is absent, use the latest non-candidate lead. Validate conflicts and resolve the source model before mutating restart state.
- 2026-12-09 — T13 accepted (band: self): db7358263 and integration commit de7efcad4. Five placement fixtures passed before and after integration, and the worker-branch name guard passed.
- 2026-12-09 — Choice: T13, selection: keep placement test dependencies injectable and return wait metadata from Gemini account ranking and third-party eligibility through the same caller interface.

- 2026-12-09 — T4 stopped at fb246383b after its focused Node gate failed twice and the browser suite failed. T4 now owns backend settings/order/HTTP and T14 owns the browser surface. The retry uses the existing T11 catalog helper and keeps model-save checks on existing cache evidence.

- 2026-12-09 — T6 checkpoint 6b8f99503 passed the integrated lost-reply preview with a restarted machine service and delayed old POST. It still requires fixes for definite admission refusals, parent-machine inheritance, generic retry timing and evidence from an unadmitted legacy turn. The fixture will rerun on the accepted build.

- 2026-12-09 — T3 returned checkpoint b01b9efe7. The stale-sign-in probe case passed, but the usage suite stopped after two failures. The retry corrects the forecast fixture separation and checks that legacy evidence uses the bound target.

- 2026-12-09 — The required integrated machine suite plus the split parser passed 45 tests, the connector registry check passed, and the isolated Codex suite passed 246 assertions on 49dcf5c09. Check #2 is included. The Settings lane identified a separate stopped lead restart entry point, now assigned to T12.

- 2026-12-09 — T9 accepted (band: self): 6dd87c737. Independent rerun passed 246 Codex fixture assertions and both name-guard tests.
- 2026-12-09 — Choice: T9, pin authority: retain authenticated catalog name evidence as per-cell comments in the versioned file. A catalog lock timeout preserves display data and reports target admission as unknown.
- 2026-12-09 — T10 accepted (band: self): af6e8138a plus integration corrections a38652c8f and d30f78292. The fixture and helper use T2's actual top-level status fields. Five focused admission fixtures and the five catalog fixtures passed together.
- 2026-12-09 — Choice: T10, eligibility results: retain typed target catalog failures and optional quota reset/retry metadata for caller waiting decisions.
- 2026-12-09 — T11's follow-up 261c1a710 was merged after the equivalent registry import change landed. The merge retained the integrated code and added the follow-up report evidence.

- 2026-12-09 — T8 accepted (band: self): b338c3e4f supplies both adapter exports required by T2 and independent partial-window semantics. Registry check and 24 owned fixture cases passed on independent rerun. The combined name guard remains an integrated gate with T9.
- 2026-12-09 — Choice: T8, connector: report invalid window names separately and validate default pool and pool-list consistency with the manifest.
- 2026-12-09 — Choice: T8, ledger: canonicalize request fields for fingerprints and retain compact admission receipts independently of acknowledgment.
- 2026-12-09 — Choice: T8, fixtures: exercise duplicate buckets and custom/conflicting adapter family evidence.
- 2026-12-09 — T11 accepted (band: self): cc2d6bed6 distinguishes unknown replies from known empty and fences generation changes. Five cases passed in the worker checkout and again with the registry-backed import at ba6de2248.
- 2026-12-09 — Choice: T11, catalog cache: use a 30-second freshness and failure interval, 15-second timeout and 128 targets per hub. Require advertised split support and retain generation on refresh.
- 2026-12-09 — Choice: T11, fixtures: use generation changes to exercise successive refreshes, including explicit unknown and missing-state replies.

- 2026-12-09 — Integration exposes the shared Antigravity model selection data through the one connector registry (011b09a70). Consumers use the registry rather than import a connector directly. Module smoke check passed. Worker tasks are contiguous in the progress table.

- 2026-12-09 — T9 checkpoint 68ff3e6fe passed 246 model fixtures but still failed the provider-name guard. The T9 retry updates the pin script to derive the physical provider from the existing manifest.

- 2026-12-09 — T10 and T11 fixture reruns passed, but review found a physical-provider literal in T10 and that T11 promotes an explicit unknown reply to a known empty catalog. Their branches are preserved while fresh attempts repair the scoped gaps.

- 2026-12-09 — T2 accepted (band: self): 3985bb102. Re-ran the machine accounts, launch, real pin round trip and name-guard suite on the task branch with 21 passed. Check #2 passed over authenticated HTTP with an isolated adapter and tmux fixture, including returning the same session instance after the generation advanced. The integrated connector and ledger run is still required.
- 2026-12-09 — Choice: T2, machine admission: use adapter-provided pool metadata and classification; the safe retirement operation returns the admitted session or a durable retired receipt.
- 2026-12-09 — Choice: T2, sign-in state: write attempt and challenge/completion flags with the generation and last definite observation in one atomic, nonsecret record.

- 2026-12-09 — T8 checkpoint af1720db7 passed the connector and ledger fixtures. Integrated review found a missing adapter export required by T2, and the combined name guard still fails on the T1 model script. T9 is fixing the guard at its source. The T8 retry has the exact adapter and partial-window contract.

- 2026-12-09 — Factored a shared target model/catalog admission boundary for starts, restart and asides. T10 owns the fixed-target admission helper. T11 owns the authenticated catalog cache and eligible-machine options projection. Existing task owners retain their entry points and validation scenarios.

- 2026-12-09 — T1 accepted (band: self): 254e8c9dc landed pin storage, raw migration, and shared selection mapping. Independent fixture rerun: 235 passed, zero failed. Strict discovery and remote custom aliases are T9.
- 2026-12-09 — Choice: T1, pin storage: retain sparse raw cells in the versioned file so unset sub-lead slots continue to inherit.
- 2026-12-09 — Choice: T1, legacy migration: consult the bounded discovery cache to classify legacy custom aliases before projecting the raw cells.

- 2026-12-09 — T8 stopped at 85e2075b3. Its focused fixtures passed, but the catalog adapter could treat stale discovery as current. T9 owns the authoritative catalog data and remote alias evidence in the pin script. The T8 retry uses that API and corrects durability on an unsuccessful retirement write.

- 2026-12-09 — T1 and T2 returned blocked with partial commits 81204384c and 3d4d33dc3. No implementation was accepted. T1 retries with exact fixture authority changes. T2 retries on the service boundary, with the independent connector and ledger work moved to T8.

- 2026-12-09 — Started build for approval 20d1452d-5b69-4bad-8218-659f6517b998 on 45d5231b7. Task owners recorded for four timing checks. The sub-lead owns integrated check #5.

- Ready check on 2026-12-09. Hub and local machine services answer. The current machine passed the hub compatibility gate when starting review sessions. Codex preflight passed. Antigravity was installed and returned signed-in usage.
- 2026-12-09 — T35 UI accepted: the actual Agents page displays the matching pending restart reason after reload without a second POST, then clears it when completion is published. Four browser runs passed across desktop and phone in Chromium and Firefox. T31 and T32 own the public outcome and its producer.
- 2026-12-09 — T34 accepted: both real pool projections expose a bounded retry after a resetless event without inventing a refill. A measured blocked window still supplies its observed reset. The newer room observation clears the hold. All 118 focused Node checks passed. Gemini lanes for T33 and T34 were queued until Dec. 12 and stopped before work started.
- 2026-12-09 — T33 accepted: a failed catalog lookup preserves the frozen aside. A successful catalog that omits the frozen third-party model allows exact safe retirement, leaves the original input once in the queue, and exposes Retry in its stored pool. Retrying reads the current pin and uses a fresh turn ID. The 49 focused viewer and 13 machine checks passed, including lost aside retirement receipt recovery across machine restart.
- 2026-12-09 — T31 accepted (band: self, 6f29883f3): exact retirement intent survives lost replies and the durable retired inspection closes the fence without another reply. An absent lookup while the fence is outstanding never replays even after the pin reverts. One fresh replacement proceeds in the original pool. All 53 normal restart checks and both original independent normal reproductions passed. The gated wait reason is read at the correct public boundary.
- 2026-12-09 — T32, T37 and T38 accepted (band: self, 7410dfb4c). The durable exact receipt resolves a lost gated retirement reply. The same request waits with a public reason after model refusal, refreshes catalog evidence and bounds repeated attempts to one per 30 seconds. Reranking retains the stopped lead and its recent reply as the conversational predecessor. The integrated suite passed 216 checks and the independent regression wrappers passed 9, including both restart modes and model absence/restoration.
- 2026-12-09 — T36 accepted: corrected the public Agents API anchor, remapped the source ranges through this round, and audited 1,208 citations in 19 guide and API files with zero errors.
- 2026-12-09 — T41 accepted (band: self, 20dda20ab): the isolated 19-minute-old retry reproduction passed. The current generation projects the original retry deadline through stale, absent and unusable readings with a null refill. Expired and old-generation holds stay excluded. All 134 focused usage and placement checks passed.
- 2026-12-09 — T39 and gated half of T40 accepted (band: self, 948ef51ed). The old generation cannot admit a new session. Its exact retirement is recovered and a fresh current-generation probe admits one replacement in the stored third-party pool. A successful catalog that omits the saved Gemini model holds the gated replacement in that pool and admission resumes under one new identity when the model returns. Both gated reproductions from GPT and the 221-check integrated suite passed.
- 2026-12-09 — T40 accepted (band: self, 7af2efbe8 and integrated cleanup): both restart paths read a fresh catalog once the refusal retry interval ends. A confirmed Gemini model omission keeps the accepted restart pending in Gemini with a public reason, and restoring the model sends exactly one new identity with the original attempt. The 221-check integrated suite and all four original verification reproductions passed.
- 2026-12-09 — T42 accepted (dd6354c9e): the strict confirmed-model check is scoped to restart placement and its final admission recheck. Ordinary Gemini launch allows the previous recognizable-model path. All 91 focused shared placement and planning checks passed. The source audit found 1,211 references in 19 guide and API files with zero errors.
- 2026-12-09 — T44 accepted (band: self, 4550b3c05): one sender holds the gated launch through its status check and POST. Both overlap reproductions passed, including real admission statuses 409 and 201 with one spawn after a lost retirement reply. All 215 integrated checks passed. Eight runs of two focused checks across four concurrent processes on one CPU passed all 16 checks. Exact replay remains covered by the normal ambiguous-transport fixtures.
- 2026-12-09 — T43 and T45 accepted (band: self for T43, 5e389cb23): the machine reports a confirmed catalog omission directly before family classification, with stale sign-in refusal still taking precedence for third party. Both named-model restart cases wait visibly with one refusal and resume the same attempt in Gemini after the model returns. The normal case adopts the replacement. Both gated sender reproductions pass and the approved machine command passed 43 checks. The source audit checked 1,211 citations.
- 2026-12-09 — T46 added after the worker surfaced an existing test request without a model. The folder-tools fixture fails on the split branch before its existing assertion and passes on comparison be105cff3. Other fixture starts for the same legacy Antigravity path also omitted the model. The repair supplies an explicit Gemini ID in test payloads while preserving the fixture assertions and runtime admission rule.
- 2026-12-09 — T46 accepted: the eight affected machine test files passed all 297 checks through the supervised machine fixture runner. The comparison commit passed the 53-check folder-tools suite, including the original bare launch before explicit-model admission was introduced. No launch, tools, forwarding or authentication assertion was removed.
- 2026-12-09 — T47 accepted (e2716d436): the cold-catalog test shim uses only its own fixture binary and pin directory, and discovery does not enter the four-launch log. The supervised exact gate passed five consecutive cold runs and the repo-owned path is no longer inherited.
- 2026-12-09 — T48, T51 and T52 accepted (b6d6dcf61): the board fixture owns its state directory, the Kimi fixtures initialize sign-in state in scratch, and the tool-warning fixtures use valid Gemini input and isolated catalog evidence. Their four selected files passed all 52 checks through the machine fixture runner.
- 2026-12-09 — T49 accepted: a saved Gemini aside retries the current pin only after an exact retirement of its omitted saved model. The unknown-catalog case retains the old ID, and an admitted result still wins. The integrated viewer group passed all 57 checks, including the isolated restart and both pool Retry cases.
- 2026-12-09 — T50 accepted: an explicit stop reaches a turn before the first save can dispatch a child. The admitted receipt and retirement ledger remain serialized. The delayed-save case returns failed/stopped with zero process spawns. The machine group passed all 73 checks, and both original Round 6 reproductions passed in all.
- 2026-12-09 — Provider routing for T49 and T50 waited for quota. The sub-lead stopped both unstarted lanes and integrated the tested equivalent changes in this isolated worktree. The lead authorized stopping verifier-10 without a verdict and starting fresh verification on the repaired commit.

- 2026-12-09 — Round 7 passed independently on `1fa9c46d4352116227e3417f2bea8d37a12ee6cb`, including all five required scenarios. The full run found seven fixture gaps. T53–T59 restore the checks against the approved behavior. The focused wrappers passed four browser, three viewer Node and 15 machine checks. The full installer fixture suite passed 219 installer and 49 bootstrap checks. Eight waiting-line failures match the comparison commit.

- 2026-12-09 — Round 8 passed independent fixture verification on `29a38d734386173aab83a115048a398fa84c1dbf`. The exact full run passed all five required scenarios and exposed a Lessons test seed that races the first-read order migration. T60 seeds current settings and passes all 26 Lessons browser checks. The held migration reproduction loses a lesson with the old seed and keeps it with the repaired one.

- 2026-12-10 — Round 9 on `75d4c7c174cd24fa3d7b061e74809948595c975e`: Claude passed all five required scenarios. GPT reported two gaps, a restart that ignores the machine-reported model when the hub has none saved, and a discovery alias whose variants disagree on family. Sub-lead-3 judged both rare paths and recorded them in Accepted Risks, so the merged gap list is empty. The first full run on that commit hit one machine (`screen.test.js` umask) and one Chromium (`app-mockups.spec.js:1377`) failure. The branch does not touch either file, and both passed when rerun alone (3 of 3 and 12 of 12). The full run is repeated on the plan-only tip.
