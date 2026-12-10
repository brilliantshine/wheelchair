---
slug: antigravity-usage-split
status: ready-for-review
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

## Spec

### 1. Models, Usage and provider settings

Show **Antigravity (Gemini)** and **Antigravity (third party)** in the existing Models, model order and Usage layouts. The Gemini entry has Gemini models. The third-party entry has supported Claude and GPT models served by Antigravity. Keep one Antigravity install, sign-in, account settings, Ready check and provider enable/pause control per current physical account. The standalone Claude and GPT model rows, accounts, quotas and review preferences keep their current behavior.

Keep the Antigravity connector's physical provider `gemini`, CLI `agy` and physical account `default-gemini`. Use the selection keys `gemini` and `gemini-third-party` for pins, model order and Usage projections. Carry an explicit `quota_pool` of `gemini` or `third-party` on new Antigravity starts and headless turns. Centralize the mapping to physical provider and account. A filter for a physical provider spans its entries. A request for a specific entry stays in that entry. Keep non-Antigravity routes and connector lookup keyed as they are today. Regenerate the connector registry if its manifest changes.

### 2. Model choices and existing pins

- Use the current `agy models` discovery and effort-level parsing. Recognize the `gemini-`, `claude-` and `gpt-` ID families. A catalog row may identify a custom ID by its model name if the family is unambiguous. Exclude Auto and disagreeing or unknown family signals from the picker. Repeat classification at write and launch admission. Retain the existing handling of known effort levels. A standalone suffix such as `gpt-oss-120b-medium` stays part of the ID unless discovery establishes variants of the same base model.
- Keep `codex/model.sh` the pin authority. Use the existing lock and atomic write to save the split schema, with a versioned sibling of the configured pin file so pre-upgrade data stays intact. Before the first write, legacy pins project the same split view that gets written. Afterwards, read the split file as authoritative, preserving standalone pins and skips. An explicitly malformed source follows the existing error path. Retain distinct missing, disabled and explicit cells in the split format.
- For each legacy slot, carry explicit Gemini IDs and effort to Gemini. Move explicit Claude/GPT IDs and effort to third party and turn off that Gemini cell. Legacy explicit `none` stays off. Keep shipped Gemini defaults for missing slots. Third-party slots start off unless migrated. Migrate raw lead and sub-lead cells before applying inheritance. An absent sub-lead follows lead within each entry. An explicitly saved sub-lead retains its migrated value and does not inherit from the other entry. Preserve an unclassifiable saved ID and its effort visibly for repair, and make the affected cell unavailable until identified or replaced.
- Keep role tiers and custom order. On upgrade, where a saved order includes Antigravity and there are migrated third-party pins, insert third party immediately before Gemini to preserve the effective choice at affected tiers. Preserve explicit orders that omit Antigravity. The shipped order places the entries together with the third-party cells off by default. Persist the order upgrade once, so later edits and removals survive. Keep existing wait, leave-margin and fallback rules for entries a ladder actually contains. If an explicit request targets an entry, report why it is unavailable and preserve the request. For compatibility inputs that specify the old Antigravity transport, use the lane that holds the migrated pin at the selected slot. Update both API writes and UI so changing a pin or order refreshes the projections and rechecks waiting placement.

### 3. Choose and retain the model at launch

- Before ranking candidates, resolve the Antigravity entry, slot, requested model and effort from hub settings. Carry that selection through placement and every start path, including planning assignments, waiting/start retry and lead restart. Save the pool, physical account, target machine, model and effort in the existing durable start identities. A retry of an admitted attempt reuses the stored identity. A later settings edit affects new attempts and leaves the admitted one alone. Launch receives the selected model/effort from the hub and may adjust effort within that same model using the target's discovery. Always pass the explicit model. An unavailable model must produce a visible failure or wait using the existing path.
- A third-party machine must be signed in and eligible under existing controls, support the split protocol, report that model in its own catalog and have a usable third-party quota observation with room. A valid pin can be saved before a remote machine reports support. Refresh missing or stale catalog evidence at admission with a bounded request and cache; recheck before spawning. A successful list missing the model means unavailable. A failed list means unknown. Gemini keeps its existing tolerance of missing quota/catalog evidence and can still try a recognizable custom Gemini ID explicitly.
- For already running sessions and previously admitted turns, recover pool from the saved model or trusted bound machine/transcript model evidence. Keep the existing process and conversation. An unknown legacy pool can finish and report a turn, but a restart or new dispatch requiring a pool waits for evidence or an explicit selection. Never classify a running session from current pins. On quota events, use the bound session or turn identity. If trusted actual-model evidence conflicts with that identity, report the discrepancy and withhold quota attribution. Error text alone cannot identify a pool.
- Headless asides, resumes and Think harder keep the parent Antigravity entry, physical account, machine and existing conversation identity. Standard and Heavy use that entry's configured cells and the same model/quota admission as starts. Persist pool and model/effort with the turn before dispatch and reuse them on replay. When the model or pool cannot be used, keep the pending input and show the existing retry path with the reason. Apply a quota error to its known pool once through the durable result path. Preserve existing Full access and fork/resume checks.

### 4. Probe, display and enforce two quotas

- Use a versioned opt-in on the authenticated machine usage route. One `agy -p /usage --output-format json` execution returns both observations per eligible machine per normal poll interval. A signed-in live response on 2026-12-09 confirmed `Gemini Models` with `gemini-weekly` and `gemini-5h`, and `Claude and GPT models` with `3p-weekly` and `3p-5h`. They use `weekly` and `5h` windows and finite numeric remaining fractions. Keep percentages when reset times are null or unusable. Validate status, command, group and bucket independently. Distinguish a successful absent pool, a missing window and an invalid or failed observation. A bad sibling cannot discard valid data.
- Gemini keeps the existing `default-gemini` readings, weekly history and forecast, reserve settings, holds and selected-machine publication rule. Third-party readings, history, forecast, holds and placement state use a separate key scoped to the physical account and canonical target machine. Identify the machine when showing multiple third-party observations. Do not add their percentages or treat them as independent purchased capacity. A confirmed sign-out or re-sign-in invalidates the target's eligibility until a fresh probe. Never inspect credentials to match accounts across machines.
- Publish collectively observed pools under the existing serialized usage update, with per-key launch snapshots and monotonic guards. A newer hold or reading wins over older in-flight data. A failed probe keeps earlier readings and their timestamps. Third-party observations older than two normal probe intervals show as stale and do not qualify for a new launch. A successful absent pool clears its active display/forecast and suspends its eligibility, preserving history. A present pool with one valid window can qualify if that window has room and no outstanding blocker applies to the other. Zero valid windows suspend eligibility. Missing means unknown in Usage.
- Enforce each pool's own five-hour and weekly thresholds and reset times. An exhausted window with no reset shows the percentage without an ETA and stays blocked until a newer valid observation of that window shows room or establishes an elapsed reset. A missing or failed window cannot clear such a blocker. If both windows block, any displayed time must account for both. For a generic quota failure, preserve the existing bounded retry hold when there is no reset, and request a refresh for the affected machine. Use actual reset times for quota ETAs and label a retry time as such. A newer successful reading with room can clear the temporary retry hold when no observed blocker remains. Unknown legacy events finish and surface normally without charging either pool. A third-party limit does not affect Gemini or standalone Claude/GPT availability.

### 5. Rollout compatibility

Advertise split support in authenticated machine status. New hubs use the legacy Gemini probe and valid explicit Gemini launches on older machines. New third-party launches and asides wait for machine support. Older untagged events from bound sessions remain readable. New machines retain the unversioned Gemini usage response and accept valid unversioned Gemini launches. Refuse new unversioned third-party or unclassifiable starts and aside turns with an upgrade reason. Preserve lookups and idempotent acknowledgments for prior attempts and turns. The supported rollout updates the hub first. Hub downgrade does not merge, overwrite or delete saved split pins.

### 6. Verification and docs

Use the repository's isolated fixture services, model file helpers and browser test wrappers. Extend existing fixtures with the confirmed group/window shape and nullable reset. Cover these scenarios:

- Model controls partition choices, validate family and effort and keep a single Antigravity sign-in. Verify legacy partial and rendered pin files, explicit off, lead/sub-lead inheritance, a moved Claude and GPT pin, an unknown custom pin, concurrent writes, role order, reload and unchanged standalone settings.
- Gemini and third-party launches carry the correct explicit model to the target even if the remote local pins differ. Exercise mixed machine catalogs, unavailable third-party quota, explicit waits, independent ladder choices, retries and old machine protocol. Include durable planning and restart starts and an already-running legacy session.
- Probe both groups once, reorder them, omit a group/window, include invalid values and null resets, and deliver an older probe after a newer hold. Assert Gemini history and reserves survive, unknown data remains visible, target sign-out invalidates eligibility and later observations can restore room.
- Same-entry aside fork/resume and Think harder keep pending input on failure. Duplicate result delivery cannot double-apply a hold. Assert mismatched or unknown legacy attribution leaves both pools untouched. Browser assertions cover separate percentages and unknown reset, independent Models dropdowns and one sign-in control.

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

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| 1 | Start a third-party probe, sign out and back in, then return the old response with room in both windows. The target stays ineligible until a probe started after sign-in returns usable quota. | 1 |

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

## Prior Work

| Spec item | State | Evidence | Confidence |
|-----------|-------|----------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

## Log
