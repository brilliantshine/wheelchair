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
| 4 | Run a shared background retry with bounded preflight, preserving the existing dispatch boundary. | A slow refresh or a brief disconnect before dispatch should neither delay acknowledgements that trigger the retry nor consume the accepted start. | defaulted |
| 5 | Offer the existing Settings sign-in flow from an open request, even when the login poll reports signed in. | A conclusive preflight refusal can disagree with a login poll. | review-round-1 |
| 6 | Check background support on a lightweight machine endpoint and run both machine preflight modes asynchronously. | An older service or a concurrent short preflight can otherwise block the machine. | review-round-1 |
| 7 | Recheck current eligibility just before dispatch. Preserve new requests during restart cleanup and allow a fresh request after a blocker clears and recurs. | Settings can change while a retry is waiting, and a prior dismissal should only cover its occurrence. | review-round-1 |
| 8 | Reuse the existing needs card, link style and sign-in UI without a mockup. | The visible change is a link to a preselected account and machine in the existing Settings flow. | defaulted |
| 9 | Keep full status subprocess probes asynchronous and defer pinning the lead until promotion. | A slow probe must leave readiness and preflight cleanup available. A provisional choice should not change future retries. | review-round-2 |
| 10 | Revalidate model eligibility after preflight and both special-lead switches at promotion. Bind Settings sign-in to the open request. | Changes made while a retry or a Settings tab is open must apply before the next action. | review-round-2 |
| 11 | Report verified absence of a named credential slot from current machine inventory. | A newly created named account can be unsigned on this machine before its directory exists. | review-round-2 |
| 12 | Return completed status observations within the hub’s deadline and check the service version on every background retry, including waits with no selectable account. | A slow probe should not hide a ready account or an upgrade that can unblock the wait. | review-round-3 |
| 13 | Check the lead’s current tier and settle an opted-out pending start through stop. | Recovery must use current Settings and honor a switch already saved before a hub restart. | review-round-3 |
| 14 | Show the provider label and require an open request for each sign-in action started from it. | Several accounts can be named default, and an old Settings tab should not restart login after its request closes. | review-round-3 |
| 15 | Ship confirmed sign-out and pre-launch reconnect recovery first. Save Codex refresh diagnosis and longer checks for a follow-up. | Collin chose to ship the basics first. This supersedes the extended preflight, shared background-pass changes, full-status scheduling changes and special Settings action in decisions 4–14. | idea-change |
| 16 | Check disabled leads and machine compatibility before preflight, and check the resolved model at promotion. | These checks keep an outdated machine or a changed setting from consuming a pending start. | review-round-4 |
| 17 | Resolve a sign-in request when new evidence disproves it, and disambiguate duplicate account names in Settings. | The card must still point to the step that can unblock the wait. | review-round-4 |
| 18 | Apply current model and effort after machine checks. Reconcile existing sign-in requests from local Settings before machine checks. | A network wait cannot hide a committed setting change, and an offline machine does not prevent using locally saved account information. | review-round-5 |
| 19 | Admit and prepare the launch from one current Settings snapshot inside the promotion save. | A committed permission change must reach the launch payload, including when it was queued before promotion. | review-round-6 |

## Spec

### 1. Name the provider, account and machine when sign-out is confirmed

- Reuse the lead’s existing provider order and pin, role tier, configured models, enabled providers, unpaused accounts and canonical target machine. Keep the scheduler’s existing login and capacity inputs. Add a separate, optional explicit login observation to connector status and to the hub’s machine-account cache. Use completed provider-specific evidence, such as a recognized signed-out result or a conclusive missing credentials check. A timeout, failed command without a recognized result, malformed result, legacy response without evidence or retry-local exclusion is unknown. Keep raw probe output out of the request and notice. Retain existing login status fields and their scheduling interpretation.
- For providers with named credentials isolated to the managed account directory, confirmed absence of a configured slot also establishes sign-out. The authenticated machine status reports whether slot inventory completed and the valid slot names present. A successful read or confirmed absent root is complete. A present slot with a missing or invalid marker or unavailable probe result is unknown. An incomplete read or legacy response cannot confirm absence. Selection does not seed credential directories.
- When no account is selected, offer a sign-in request only if at least one eligible account has an installed, ready tool and all eligible accounts on ready tools are explicitly signed out. A ready account that is signed in, at capacity or unknown prevents the inference. Known missing or outdated fallback tools do not veto a ready sign-in path. Unknown or pending tool readiness cannot establish sign-out or missing installation. Use the first eligible ready provider in existing preference order and stable configured account order when several accounts qualify. Keep the existing generic wait and provider/model Settings reasons when there is no actionable observation.
- Reuse the system needs card and the assistant’s existing notice settings and thread link. Name the provider, account and machine in both. Display the same registered machine label as the Accounts row, including for the local service, and keep canonical identity for matching. The needs request belongs to the waiting thread. The assistant notice retains the existing ordinary-thread eligibility rules and excludes Personal assistant and project-lead conversations. Direct users to the existing **Settings → Accounts → Sign in** action for the pair. If two accounts under the provider share the same display name, append their existing stable account IDs to the visible Settings names and accessible action labels. Use the same qualified name for the chosen account in the request and notice. Use the existing account row state and sign-in flow. When evidence confirms sign-out for an unseeded account, the existing signed-out row is the action. This release does not create a link that forces login for an account showing signed in. An initial waiting save with the new request gives one specific notice in place of the generic waiting notice. A later sign-out adds one specific notice. Preserve the other waiting and failed or uncertain notices and the existing handling of Codex preflight refusals.

**Targeted checks:** `node --test viewer/test/app-balancer.test.js viewer/test/app-usage.test.js viewer/test/app-switch.test.js viewer/test/assistant.test.js` and `node --test machine/test/service.test.js machine/test/name-guard.test.js`. Cover confirmed sign-out when a ready provider can sign in, distinguish built-in defaults across providers, ready signed-out plus missing fallback, signed-out plus unknown or capacity-blocked ready account, pending version check, unseeded named accounts, failed inventory, unverified slots, and unknown or legacy probes. Assert existing scheduling and account switching remain compatible.

### 2. Keep the request current

- Under the thread lock, persist the request’s card ID against the accepted waiting session, canonical machine and account. Persist the card and request together, and deduplicate assistant notices by that card occurrence. Keep the same ID across overlapping retry triggers, a hub restart and dismissal while the observation persists. Dismissal closes the card. A verified clear or loss of eligibility ends the occurrence and permits a new request if the blocker later recurs. Keep prior notices visible.
- At retry entry, reconcile open and dismissed request occurrences against local Settings before making machine calls or returning from the version check. Apply a removal or pause even when the machine is offline or outdated. Refresh the active card’s account label if it changed, including when a new name collision requires a qualifier. Keep its ID and existing notice history. An observed loss of eligibility ends a dismissed occurrence too, so a later eligible account can request sign-in again. Then use fresh machine evidence when available. Close a request when its account is paused, removed, no longer eligible for this lead, or has conclusively signed in. Close or supersede it if a different account becomes the sign-in instruction. Also close the request when fresh evidence disproves the all-ready-accounts-signed-out diagnosis, including when another eligible ready account is confirmed signed in but has no capacity. Keep the occurrence when only reachability, tool readiness or login evidence temporarily becomes unknown. Close the requests in the same thread save as launch promotion, stop, cancellation or any transition that terminally ends the wait. Keep requests belonging to a newly waiting lead when restart cleanup closes old special-thread cards. Omit private request metadata from public session payloads. Leave legacy preflight cards and their deduplication on the existing path.

**Targeted checks:** `node --test viewer/test/app-balancer.test.js viewer/test/app-hub.test.js viewer/test/assistant.test.js viewer/test/project-lead.test.js`. Verify one request and one specific notice across retry, dismissal and hub restart. Exercise initial and later evidence, confirmed sign-in, uncertain evidence, different target, a second ready account signing in while at capacity, pause or removal and recurrence with the machine offline, including an occurrence already dismissed, a renamed or newly ambiguous account, the local machine’s registered label, alternate account promotion, terminal cleanup and special-thread restart. Verify assistant opt-out, notice eligibility for ordinary and special threads, and public payloads.

**Settings check:** `npm --prefix viewer run test:browser -- app-settings.spec.js`. Give two accounts under one provider the same name and verify the qualified row and Sign in label match the account named in the request. Confirm the ordinary action starts that account’s existing login flow.

### 3. Keep an accepted waiting start through a pre-launch disconnect

- Limit this change to the background retry pass for an already accepted waiting lead. Keep the existing trigger scheduling, explicit restart and initial start behavior, account-switch and approval paths, and existing preflight endpoints and deadlines. A transport failure during either existing preflight call on this path returns a waiting outcome before recording a refusal or excluding the account from shared login observations. Preserve the existing handling of an answered preflight refusal. A preflight output, including exit 2, does not supply sign-out evidence in this release.
- Use a lightweight authenticated machine service version check at background retry entry after local admission, before account selection or either preflight call, and again at the pre-launch check. Complete the last machine check before the final Settings check and promotion. It returns the service version without invoking full login/status probes. Reuse the existing version comparison. An unreachable or malformed response keeps the start waiting and sends no launch. A definitive version mismatch or a legacy response confirming the lightweight route is absent keeps the lead waiting with one instruction to update that machine, including when no account would be selectable. Use the existing needs-card and notice path for the upgrade instruction. Close its open card when version compatibility is confirmed or the wait ends. Transient changes alone add no notice.
- If another required pre-launch machine call loses transport or the existing multi-repo previous-session check says the session is still stopping, keep the same waiting record, pending payload and queued messages. The next scheduled pass tries that same record. Report a waiting outcome to automatic project-lead recovery so it keeps the accepted replacement attempt. Before the existing retry guards or any no-account return, check the relevant Personal assistant or Project leads switch. Check it again immediately before promotion. If it is off, use the existing stop lifecycle on the waiting record, close its requests in the same save and retain its queued messages. This includes the initialization retry when the switch is already off after a hub restart. After the last machine response, use the promotion save’s Settings lock and existing conditional-save hook to make final admission and the durable promotion one operation, including any lead-name save path. Apply current project admission and verify the selected account, provider, role tier, resolved model and effective effort or model level still match, with existing precedence for an explicit effort. Build the settings-dependent launch fields from that admitted snapshot, including permission mode, Codex mode, shared tools, compaction and role layers. Preserve the project-lead sandbox override. A missing or rejected promotion sends no launch. Apply a stop or continue waiting as appropriate after releasing the Settings lock. Keep network calls outside the lock. Treat a model resolver’s explicit newly disabled result as a waiting outcome, leaving unrelated resolver errors on their existing path. If a setting made the selection or resolved model obsolete, keep waiting for reselection. Do not persist a provisional provider pin. Save it at launch promotion.
- Keep launch dispatch and its explicit, uncertain and confirmed failure paths as they are. The accepted record is preserved only until that promotion. Keep existing same-attempt resume behavior and failure notices after dispatch.

**Targeted checks:** `node --test viewer/test/app-balancer.test.js viewer/test/app-hub.test.js viewer/test/project-lead.test.js viewer/test/assistant.test.js` and `node --test machine/test/service.test.js machine/test/name-guard.test.js`. Use an isolated fake machine to drop the pre-launch version response, assert no launch call or failed notice, reconnect and verify the same session, pending payload and queued first message launch once. Cover transport failure on an existing preflight call, an answered refusal, a still-stopping session and automatic project-lead recovery. Verify an out-of-date or legacy service cannot receive preflight, a hub restart stops an already-disabled pending assistant or project lead without losing its queue, a model set to Not used during preflight returns to waiting, and a model or its Antigravity level replaced in the same tier while the final machine check is held cannot dispatch with the old value. Verify an account pause and a lead opt-out committed during the final machine check can prevent dispatch, and a switch from Unrestricted to Sandboxed during that check yields a sandboxed launch. Queue a Settings write before promotion and assert the admission decision and payload reflect the committed change. Verify no provisional provider pin survives a wait, and the existing post-dispatch failure behavior still works. Exercise authentication and show that the lightweight version endpoint does not run CLI probes.

### 4. Update the guide and API contracts

- Update the relevant assistant and project lead guide entries and its index to cover the sign-in instructions, waiting through reconnect and the existing failed and unconfirmed startup states. Refresh affected source references and check the heading and index links. Update `viewer/app/API.md` for accepted waiting retries and `machine/API.md` for the lightweight version route, account observations and inventory fields. Describe the existing explicit-start mismatch response alongside the waiting retry behavior.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

The pre-split refresh timeout risk belongs to the follow-up. Its record is in this plan at commit `c50426cfa`.

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-05

**Lanes** — Intent, GPT / gpt-6.2-sol. Mechanics, GPT / gpt-6.2-sol. Cross-family, no.

**Changed since prior round** — First round, whole Spec.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | blocking | Settings can hide the sign-in action after an exit 2. | upheld | Link to the existing flow for the precise account and machine even when the poll says signed in. |
| Intent | major | A synchronous short preflight can stall the machine behind a background lock holder. | upheld | Make both machine paths asynchronous and retain the short callers’ deadline and contract. |
| Intent | major | An older service can interpret background preflight as legacy synchronous preflight. | upheld | Check support through lightweight readiness first and use a separate background endpoint. |
| Intent | major | Turning Project leads off during preflight can let the replacement proceed. | upheld | Recheck current admission before promotion and test a revocation during preflight. |
| Intent | minor | Lifetime deduplication hides a recurring blocker after it clears. | upheld | Keep one request per occurrence. Verified clearance or loss of eligibility ends the occurrence. |
| Mechanics | blocking | The selected account can still appear signed in and have no Settings action. | upheld | Same targeted Settings action and positive-poll fixture as the intent finding. |
| Mechanics | major | The synchronous short path can prevent background timeout and cleanup. | upheld | Test concurrent short and background checks for the same account. |
| Mechanics | major | A support check after an extended call is too late for legacy machines. | upheld | Check first and assert the old service receives no preflight. |
| Mechanics | major | A slow full status probe can consume every pre-launch check. | upheld | Use the lightweight readiness endpoint before launch. |
| Mechanics | major | An account paused or removed during preflight can still launch. | upheld | Recheck the chosen account against current settings before promotion. |
| Mechanics | minor | Restart cleanup can retract the new waiting lead’s request. | upheld | Preserve new requests and test automatic project-lead restart. |
| Mechanics | minor | Later events on the same thread can queue behind the retry’s lock. | upheld | Clarify handler and unrelated-thread responsiveness, and test same-thread serialization. |
| Mechanics | minor | A deadline can interrupt a refresh after the provider rotates its token. | accepted-risk | Reserve time for exchange and write-back. Record the remaining response-loss risk. |
| Mechanics | minor | Validation omitted the name-guard test selected for the affected areas. | upheld | Add its targeted command. |

### Round 2 — 2026-12-05

**Lanes** — Intent, GPT / gpt-6.2-sol. Mechanics, GPT / gpt-6.2-sol. Cross-family, no.

**Changed since Round 1** — Account-specific Settings action and recurring requests. Lightweight readiness and version gating, asynchronous short preflight, and final admission. Restart cleanup, lock scope, and targeted coverage.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | Model revocation can throw before final admission and spend a project lead’s recovery attempt. | upheld | Classify model revocation as waiting, including when the resolver detects it during a setting change. |
| Intent | major | An assistant retry can launch after Personal assistant is turned off. | upheld | Check both special-lead settings at admission and preserve the queued messages for the stop path. |
| Intent | minor | The Settings action can outlive the request that opened it. | upheld | Check the exact card and live wait when the action is used. |
| Intent | minor | The fixture could confuse avoiding full-status probes with proving responsiveness during an overlapping probe. | upheld | Test that the retry skips full status after selection and separately exercise real machine concurrency. |
| Mechanics | major | A concurrent full-status probe can stall lightweight readiness and preflight cleanup. | upheld | Make those external probes asynchronous and test the real service with a probe held open. |
| Mechanics | major | A model disabled during preflight bypasses the proposed promotion check when resolution throws. | upheld | Check before resolution and classify revoked models detected by the resolver as waiting. |
| Mechanics | major | A waiting save can pin a previously unpinned lead to a provisional provider. | upheld | Persist the provider and CLI with launch promotion. |
| Mechanics | major | An unseeded named account can veto a sign-in instruction indefinitely as unknown. | upheld | Expose completed slot inventory to confirm missing isolated credentials without seeding the account. |
| Mechanics | minor | An obsolete request can still start login if only its account and machine are validated. | upheld | Validate the exact open card occurrence on POST. |

### Round 3 — 2026-12-05

**Lanes** — Intent, GPT / gpt-6.2-sol. Mechanics, GPT / gpt-6.2-sol. Cross-family, no.

**Changed since Round 2** — Full-status probe scheduling and unseeded named-account evidence. Model revocation before and during resolution, final special-lead admission and provider pinning. Settings action tied to the live card, with corresponding coverage.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | One timing-out probe can hide a healthy account and strand a wait. | upheld | Set a whole-snapshot deadline and retain completed observations. |
| Intent | major | A role tier changed during preflight can still start the old model. | upheld | Return to waiting when the current slot changes and verify the model at promotion. |
| Intent | minor | Start again can lose the request ID and bypass the request check. | upheld | Retain request identity on repeated starts from the same Settings action. |
| Intent | minor | Default account labels are shared across providers. | upheld | Include the provider in the card and notice. |
| Mechanics | major | The hub’s deadline can discard all account evidence from a slow status response. | upheld | Test that the hub receives ready and unknown observations in one bounded response. |
| Mechanics | major | Checking the old tier still allows the wrong tier at launch. | upheld | Match the resolved tier and model to current Settings at promotion. |
| Mechanics | major | A legacy machine without a selectable account never reaches the requirement to upgrade. | upheld | Run the lightweight check before selection on an accepted background retry. |
| Mechanics | major | The asynchronous stop task can be lost after an off setting is saved. | upheld | Settle already-disabled pending special leads locally on initialization and retry. |

### Round 4 — 2026-12-05

**Lanes** — Intent, GPT / gpt-6.2-sol. Mechanics, GPT / gpt-6.2-sol. Cross-family, no.

**Changed since Round 3** — Collin chose the first release. Keep confirmed sign-out instructions and reconnect recovery with the existing short checks. Remove the long preflight, full-status scheduling changes and request-specific Settings action. Recheck the new scope across the whole Spec.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | A disabled lead can hit the guard or return waiting before the stop check. | upheld | Check both switches at retry entry and promotion. Cover an already-off setting on restart. |
| Mechanics | major | Model revocation during resolution or a same-tier change can bypass promotion checks. | upheld | Treat revocation as waiting and check the currently configured model at promotion. |
| Mechanics | minor | Another account can sign in while at capacity and leave a stale request open. | upheld | Close on conclusive evidence against the diagnosis, and keep the occurrence through unknowns. |
| Intent | major | Existing preflight can refuse an outdated service before the version gate. | upheld | Check lightweight version before selection and preflight, and again at promotion. |
| Intent | major | Model changes within the same tier can still launch the old model. | upheld | Verify the resolved model against current Settings just before promotion. |
| Intent | minor | Duplicate account names can point to identical Settings actions. | upheld | Use the matching stable account ID in the Settings row, action label and request when names collide. |
| Intent | minor | Confirmed evidence can suppress a new request without closing the open one. | upheld | Reuse the creation diagnosis to invalidate requests when fresh evidence disproves it. |

### Round 5 — 2026-12-05

**Lanes** — Intent, GPT / gpt-6.2-sol. Mechanics, GPT / gpt-6.2-sol. Cross-family, no.

**Changed since Round 4** — Early machine compatibility and disabled-lead checks, model changes during resolution and before launch, matching sign-in creation and closure evidence, and duplicate account labels.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | Changing a model level can leave the base model unchanged and launch the old level. | upheld | Validate the resolved model and effective effort together after all machine checks. |
| Intent | minor | A failed compatibility check can skip local cleanup after account pause or removal. | upheld | Reconcile local account settings before contacting the machine. |
| Intent | minor | A renamed or newly duplicate account can make the active card stale. | upheld | Refresh the label on the same card and keep notice history. |
| Mechanics | major | A final Settings check followed by a machine request can miss a committed settings change. | upheld | Complete all machine checks before final Settings admission and promotion. |
| Mechanics | major | The effective effort can change even if the model and tier match. | upheld | Check effort and model together, including the provider’s model-level setting. |
| Mechanics | minor | Early version failure can leave a request open for a locally ineligible account. | upheld | Reconcile from local settings before contact and distinguish unknown machine evidence. |
| Mechanics | minor | An internal machine alias may differ from the label in Accounts. | upheld | Use the registered Accounts label for display and retain the canonical key internally. |
| Mechanics | minor | Notice coverage for special conversations is ambiguous. | upheld | State existing ordinary-thread eligibility explicitly. |

### Round 6 — 2026-12-05

**Lanes** — Intent, GPT / gpt-6.2-sol. Mechanics, GPT / gpt-6.2-sol. Cross-family, no.

**Changed since Round 5** — Final admission after machine checks and effective model effort. Local cleanup and label refresh before machine contact, registered machine labels, and unchanged notice eligibility.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | A launch can still carry an obsolete unrestricted Codex mode after admission passes. | upheld | Build settings-dependent fields from the final admitted snapshot and test the permission switch. |
| Intent | minor | The new route and waiting behavior would leave the API contracts stale. | upheld | Update both API contracts with the relevant routes and cases. |
| Mechanics | major | A stale launch permission can bypass the changed mode despite valid account admission. | upheld | Use the same admitted snapshot for the durable promotion and payload. |
| Mechanics | major | A queued settings write can commit between admission and promotion. | upheld | Use the existing Settings lock in the promotion save. Settings writes and the promotion already share the queue, and permission restrictions must hold even for a close race. |
| Mechanics | minor | A dismissed occurrence can survive a locally observed eligibility loss. | upheld | Reconcile open and dismissed occurrences before contacting the machine. |

## Prior Work

The parent's waiting and failed-start notices are the integration surface. Its verified build did not include the recovery behavior in this Spec.

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

## Log

- 2026-12-05 — Collin confirmed the idea. Mapped the earlier startup recovery findings against the current branch before drafting this Spec.

- 2026-12-05 — Paused after three review rounds. The current Spec includes the changes. Wait for Collin’s choice before running another round.

- 2026-12-05 — Collin chose to ship confirmed sign-out and reconnect recovery first. The Codex refresh follow-up starts from this branch at `c50426cfa` and the current map.

- 2026-12-05 — Asked Collin whether to ship confirmed sign-in instructions first and move reconnect recovery to its own thread. The current Spec is saved pending that choice.
