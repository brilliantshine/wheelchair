---
slug: startup-recovery
status: verifying
created: 2026-12-05
---

# Sign-in instructions for waiting leads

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
| 20 | Ship confirmed sign-in instructions alone, and move pre-launch reconnect recovery into its own follow-up. | Collin chose to split reconnect recovery. This supersedes the launch changes in decisions 15, 16, 18 and 19. Keep the sign-in request and account label work here. | idea-change |
| 21 | Explain the sign-in wait on the thread and name an account that can run once signed in. | The waiting line and request should point to the same useful action. | review-round-7 |
| 22 | Use confirmed absence of a configured managed Kimi slot as Kimi sign-out evidence. Treat existing Kimi setups as unknown for sign-in guidance. | Collin chose confirmed absence only after verification found that effective credentials can differ from the OAuth record. Keep legacy login and scheduling behavior. | user |

## Spec

```mermaid
flowchart TD
  A["A lead is waiting for an account"] --> B{"What do the eligible account checks show?"}
  B -->|"Confirmed sign-out and an account with room after sign-in"| C["Name the provider, account and machine"]
  B -->|"Capacity or unclear evidence"| D["Continue the ordinary wait"]
  C -->|"Evidence changes or the wait ends"| E["Close the sign-in request"]
```

### 1. Name the provider, account and machine when sign-out is confirmed

- Reuse the lead’s existing provider order and pin, role tier, configured models, enabled providers, unpaused accounts and canonical target machine. Keep the scheduler’s existing login and capacity inputs. Add a separate, optional explicit login observation to connector status and to the hub’s machine-account cache. Use completed provider-specific evidence, such as a recognized signed-out result or a conclusive missing credentials check. A timeout, failed command without a recognized result, malformed result, legacy response without evidence or retry-local exclusion is unknown. Keep raw probe output out of the request and notice. Retain existing login status fields and their scheduling interpretation.
- For providers with named credentials isolated to the managed account directory, confirmed absence of a configured slot also establishes sign-out. The authenticated machine status reports whether slot inventory completed and the valid slot names present. A successful read or confirmed absent root is complete. A present slot with a missing or invalid marker or unavailable probe result is unknown. An incomplete read or legacy response cannot confirm absence. Selection does not seed credential directories. Kimi uses only confirmed absence of a configured named slot for sign-out evidence. Existing Kimi setups, including the default account, remain unknown for sign-in guidance when their effective credentials would need interpretation. Keep the ordinary wait when no sign-in diagnosis can be established.
- When no account is selected, offer a sign-in request only if at least one eligible account has an installed, ready tool and all eligible accounts on ready tools are explicitly signed out. A ready account with signed-in or unknown login evidence prevents the inference. Among the confirmed signed-out candidates, use the existing capacity rule as if they had signed in. Choose the first candidate with room in existing provider preference and stable configured account order. If no candidate has room, keep the ordinary wait. Known missing or outdated fallback tools do not veto a ready sign-in path. Use the connector’s completed and successful tool check to establish readiness, and require a recognized unsupported version to classify a tool as outdated. An eligible tool with pending, failed or malformed version evidence remains unknown and blocks the diagnosis until it can be classified. Preserve existing scheduler, launch-gate and Settings warnings about tool readiness. Keep the existing generic wait and provider/model Settings reasons when there is no actionable observation.
- Reuse the system needs card and the assistant’s existing notice settings and thread link. Name the provider, account and machine in both. Display the same registered machine label as the Accounts row, including for the local service, and keep canonical identity for matching. The needs request belongs to the waiting thread. The assistant notice retains the existing ordinary-thread eligibility rules and excludes Personal assistant and project-lead conversations. Direct users to the existing **Settings → AI providers → Accounts → Sign in** action for the pair. If two accounts under the provider share the same display name, append their existing stable account IDs to the visible Settings names and accessible action labels. Use the same qualified name for the chosen account in the request and notice. Use the existing account row state and sign-in flow. When evidence confirms sign-out for an unseeded account, the existing signed-out row is the action. This release does not create a link that forces login for an account showing signed in. An initial waiting save with the new request gives one specific notice in place of the generic waiting notice. A later sign-out adds one specific notice. While sign-in is the confirmed waiting reason, show “Waiting for sign-in” on the thread in place of the refill estimate, including after dismissal of the request. Restore the normal line when the diagnosis clears or the wait ends. Preserve the other waiting and failed or uncertain notices and the existing handling of Codex preflight refusals.

**Targeted checks:** `node --test viewer/test/app-balancer.test.js viewer/test/app-usage.test.js viewer/test/app-switch.test.js viewer/test/assistant.test.js` and `node --test machine/test/service.test.js machine/test/name-guard.test.js machine/test/kimi.test.js machine/test/pi.test.js`. Cover confirmed sign-out when a ready provider can sign in, distinguish built-in defaults across providers, ready signed-out plus missing fallback, signed-out plus unknown or capacity-blocked ready account, two confirmed signed-out accounts with only one having capacity, pending, failed and malformed tool version checks, a verified outdated fallback, unseeded named accounts, failed inventory, unverified slots, and unknown or legacy probes. Verify Kimi waits ordinarily with missing OAuth storage or a model-level API key, and offers sign-in when its eligible named slot is confirmed absent. Assert existing scheduling and account switching remain compatible.

### 2. Keep the request current

- Under the thread lock, persist the request’s card ID against the accepted waiting session, canonical machine and account. Persist the card and request together, and deduplicate assistant notices by that card occurrence. Keep the same ID across overlapping retry triggers, a hub restart and dismissal while the observation persists. Dismissal closes the card. A verified clear or loss of eligibility ends the occurrence and permits a new request if the blocker later recurs. Keep prior notices visible.
- At retry entry, reconcile open and dismissed request occurrences against local Settings before making machine calls. Apply a removal or pause even when the machine is offline or outdated. Refresh the active card’s account label if it changed, including when a new name collision requires a qualifier. Keep its ID and existing notice history. An observed loss of eligibility ends a dismissed occurrence too, so a later eligible account can request sign-in again. Reconcile the account observations produced by selection before preflight or version checks can return a refusal, whether selection picks an account or returns another wait. Close a request when its account is paused, removed, no longer eligible for this lead, or has conclusively signed in. Close or supersede it if a different account becomes the sign-in instruction. Also close the request when fresh evidence disproves the all-ready-accounts-signed-out diagnosis, including when another eligible ready account is confirmed signed in but has no capacity. Keep the occurrence when only reachability, tool readiness or login evidence temporarily becomes unknown. Close the requests in the same thread save as the existing launch promotion, stop, cancellation or other terminal transition. Keep existing retry and launch outcomes, including machine-version, transport and preflight handling. Keep requests belonging to a newly waiting lead when restart cleanup closes old special-thread cards. Omit private request metadata from public session payloads. Leave legacy preflight cards and their deduplication on the existing path.

**Targeted checks:** `node --test viewer/test/app-balancer.test.js viewer/test/app-hub.test.js viewer/test/assistant.test.js viewer/test/project-lead.test.js`. Verify one request and one specific notice across retry, dismissal and hub restart. Exercise initial and later evidence, confirmed sign-in followed by a preflight refusal or version mismatch, uncertain evidence, different target, a second ready account signing in while at capacity, pause or removal and recurrence with the machine offline, including an occurrence already dismissed, a renamed or newly ambiguous account, the local machine’s registered label, alternate account promotion, terminal cleanup and special-thread restart. Verify notice opt-out, unchanged notice eligibility for ordinary and special threads, and public payloads.

**Browser checks:** `npm --prefix viewer run test:browser -- app-settings.spec.js app-threads.spec.js`. Give two accounts under one provider the same name and verify the qualified row and Sign in label match the account named in the request. Confirm the ordinary action starts that account’s existing login flow. Check the thread shows a sign-in wait and restores the normal waiting line when the diagnosis clears.

### 3. Update the guide and API contracts

- Update the matching assistant and project lead guide entries and the guide index for the sign-in instructions, the existing Settings action and the confirmed evidence required. Refresh their source references and check the heading and index links. Update `machine/API.md` for the account observations and inventory fields and `viewer/app/API.md` for any affected page-facing account labels and notice behavior.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| A synthetic OpenRouter limit reading can leave an incorrect sign-in request. | Normal OpenRouter reporting has spend evidence without usage windows or limit readings. The reproduction injected a limit into persisted hub state. | verification-4 |

The Codex refresh design and its accepted risk are in this plan at commit `c50426cfa`. The reconnect and final admission design is at commit `4bdfdbb85`. Both belong to their respective follow-ups.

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

### Round 7 — 2026-12-05

**Lanes** — Intent, GPT / gpt-6.2-sol. Mechanics, GPT / gpt-6.2-sol. Cross-family, no.

**Changed since Round 6** — The idea and Spec now cover confirmed sign-in instructions and their lifecycle. Reconnect and launch changes moved to their own thread. Review the narrower Spec across sign-out evidence, the request lifecycle, notice behavior and the existing Settings action.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | A refill estimate can contradict the sign-in request. | upheld | Show “Waiting for sign-in” while sign-in is the diagnosis. |
| Intent | minor | A limited signed-out account can hide the sign-in path on another account with room. | upheld | Choose among signed-out accounts that would have room after sign-in. |
| Intent | minor | The instructions omit the AI providers section. | upheld | Name the whole Settings path. |
| Mechanics | minor | Failed or malformed tool checks can look outdated or ready. | upheld | Require a completed recognized observation and keep other results unknown. |
| Mechanics | minor | Preflight or compatibility can refuse a selected account before an obsolete request closes. | upheld | Reconcile conclusive account evidence from selection before those checks. |
| Mechanics | minor | Targeted checks omit the Kimi and Pi connector test suites. | upheld | Add both suites. |
| Mechanics | minor | The Settings path skips a navigation level. | upheld | Use the same complete path in the card and notice. |

## Prior Work

The parent's waiting and failed-start notices are the integration surface. Its verified build did not include the recovery behavior in this Spec.

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|
| T1 | Connector login and tool observations, slot inventory | connectors/, machine status, machine API and tests | Standard / gpt-6.1-terra | wc-9979df47138b-worker-12 | Spec machine Node suites and connector contract | done |
| T2 | Lead eligibility and diagnosis from machine evidence (tricky) | viewer/app/balancer.js, viewer/app/usage.js, app-usage and selection fixtures | Standard / gemini-4-hydrogen | wc-9979df47138b-worker-3 | Spec selection, usage and switch Node suites | done |
| T3 | Persist and reconcile sign-in requests and notices (tricky) | Hub session transitions, restart cleanup, notices, public projection and lifecycle Node tests | Standard / claude-sonnet-5-5 | wc-9979df47138b-worker-9 | Spec hub lifecycle Node suites | done |
| T4 | Match the request in Accounts and show the thread waiting line | Settings account labels, thread and Settings pages, browser specs | Standard / claude-sonnet-5-5 | wc-9979df47138b-worker-10 | Spec Settings and Threads browser suites | done |
| T5 | Update guides, guide index and viewer API | docs/guide/, viewer/app/API.md | Standard / gemini-4-hydrogen | wc-9979df47138b-worker-5 | New links and source references checked against integrated code | done |
| T6 | Clear stale requests after fallback or verified tool loss | Viewer selection, sessions, request reconciliation and focused tests | Standard / gpt-6.1-terra | wc-9979df47138b-worker-13 | Hub and diagnosis Node suites | done |
| T7 | Keep malformed Kimi configuration unknown | Kimi connector and tests | Standard / gpt-6.1-terra | wc-9979df47138b-worker-15 | Kimi and connector contract Node suites | done |
| T8 | Restore the shared command result and preflight response | Machine service and service tests | Standard / gpt-6.1-terra | wc-9979df47138b-worker-14 | Machine service and name guard Node suites | done |
| T9 | Validate Kimi TOML and recognize the documented login shape | Kimi connector and tests | Standard / gpt-6.1-terra | wc-9979df47138b-worker-18 | Kimi and connector contract Node suites | done |
| T10 | Render sign-in account names literally | Needs card rendering and Threads browser test | Light / gpt-6-luna | wc-9979df47138b-worker-16 | Focused Chromium and Firefox check | done |
| T11 | Close a stale request if fallback identifies a new target | Hub request reconciliation and focused lifecycle test | Standard / gpt-6.1-terra | wc-9979df47138b-worker-17 | Hub request and selection Node suites | done |
| T12 | Recognize installed version output and reject invalid readiness evidence | Connector version observations and machine tests | Standard / gpt-6.1-terra | wc-9979df47138b-worker-20 | Machine service, version and connector tests | done |
| T13 | Close a sign-in request after known capacity loss | Hub diagnosis and lifecycle tests | Standard / gpt-6.1-terra | wc-9979df47138b-worker-19 | Focused lifecycle and diagnosis tests | done |
| T14 | Qualify Kimi credential storage and optional TOML validation | Kimi connector and tests | Standard / gpt-6.1-terra (high) | wc-9979df47138b-worker-23 | Kimi and connector tests with both Python modes | done |
| T15 | Require guaranteed directory isolation for named slot evidence | Claude capability, registry and focused tests | Standard / gpt-6.1-terra | wc-9979df47138b-worker-22 | Connector and viewer diagnosis tests | done |
| T16 | Require complete recognized Kimi credential configuration | Kimi connector and tests | Standard / gpt-6.1-terra | wc-9979df47138b-worker-25 | Kimi and connector tests | done |
| T17 | Preserve literal account names in the assistant pop-up | Assistant pop-up browser renderer and tests | Standard / gpt-6.1-terra | wc-9979df47138b-worker-24 | Assistant pop-up browser checks | done |
| T18 | Apply confirmed slot absence only for Kimi sign-in guidance (tricky) | Kimi connector, machine fixtures and viewer sign-in regression fixtures | Standard / gpt-6.1-terra | wc-9979df47138b-worker-27 | Kimi, connector contract and viewer diagnosis Node suites | done |
| T19 | Refresh the version-status characterization fixture | machine/test/char-service-branches.test.js | Light / gpt-6-luna | wc-9979df47138b-worker-28 | Machine characterization test and diff check | done |

## Log

- 2026-12-05 — Collin confirmed the idea. Mapped the earlier startup recovery findings against the current branch before drafting this Spec.

- 2026-12-05 — Paused after three review rounds. The current Spec includes the changes. Wait for Collin’s choice before running another round.

- 2026-12-05 — Collin chose to ship confirmed sign-out and reconnect recovery first. The Codex refresh follow-up starts from this branch at `c50426cfa` and the current map.

- 2026-12-05 — Asked Collin whether to ship confirmed sign-in instructions first and move reconnect recovery to its own thread. The current Spec is saved pending that choice.

- 2026-12-05 — Collin chose to split reconnect recovery into its own thread. This thread now covers confirmed sign-in instructions and the request lifecycle.

- 2026-12-05 — Ready check passed on hearth. The hub and machine responded, service versions matched, and the lead’s enabled Codex account was signed in and passed preflight. Build awaits Collin’s Start building press.

- 2026-12-05 — Choice: T2, observation cache: duplicate account observations are unknown; observed rows may omit the provider when their CLI identifies it, and empty diagnoses are omitted from the selector response.
- 2026-12-05 — T2 accepted (band: self): reconciled the diff with the Spec and report, and reran 138 viewer tests successfully. T1 integration covers the production manifest flag.
- 2026-12-05 — T5 accepted (band: scout): checked the API and guide changes and independently verified 123 local guide links. Integrated source lines and the final lifecycle wording are checked after code lands.

- 2026-12-05 — Redispatched T1 on its existing branch after bigger-scout review found successful malformed tool output accepted as ready, ambiguous login evidence, and an Antigravity legacy login interpretation change. The revised brief requires complete recognized observations and compatible legacy behavior.
- 2026-12-05 — Choice: T2, inventory validation: reject an asserted complete inventory with any invalid slot name. A targeted cache test checks this boundary.

- 2026-12-05 — Redispatched T3 on its existing branch after acceptance review found a sign-in notice could be hidden by aggregation with another new needs card. The revised brief also requires real T2 integration coverage and removes branch-only production fallbacks.

- 2026-12-05 — Resumed T1, T3 and T4 in their existing worktrees on Claude after Antigravity stopped each turn at its quota. The Chromium phone S4 failure in T4 also reproduced at the comparison commit with the same answered-label mismatch.

- 2026-12-05 — Choice: T4, account labels: the Settings page derives the qualified name for older hub payloads and uses it in Usage as well as Accounts.
- 2026-12-05 — T4 accepted (band: scout): both feature checks passed in Chromium and Firefox. Independent Settings and Threads browser run reported 469 passed, two skipped and one phone S4 failure, reproduced at the comparison commit with the same answered-label mismatch.

- 2026-12-05 — Redispatched T1 to resolve narrower issues found on the corrected evidence path: malformed Kimi entries and version lines, unverified credential alternatives, empty tool lookup results and recognized Codex API-key status.

- 2026-12-05 — Resumed the focused machine fixes on GPT in the same worktree after Claude reached its weekly quota.

- 2026-12-05 — Choice: T3, persistence and notices: store the occurrence privately on the waiting session, project a public boolean, and use the card body for its own assistant notice. Apply terminal cleanup in both thread write paths.
- 2026-12-05 — Choice: T3, retry reconciliation: preserve the existing retry when Settings checks cannot complete, and close a stale target observed removed, paused or disabled during selection.
- 2026-12-05 — T3 accepted (band: self): checked the reworked diff and independently reran 331 hub lifecycle tests with T2 and T4 integrated, including real balancer evidence, notice separation and special-thread restart.

- 2026-12-05 — Choice: T1, connector contract: declare isolated managed credential slots through an optional manifest field, and recognize complete versions through a connector hook where existing version gates do not apply.
- 2026-12-05 — Choice: T1, probe observations: retain the legacy status fields, accept shell lookup exit 1 or 127 as confirmed absence, and treat malformed output or unverified credentials as unknown. Match recognized Antigravity model output and Codex credential-mode output without forwarding their contents.
- 2026-12-05 — Choice: T1, fixture evidence: use synthetic masked values and empty shell lookup shims to assert that only the explicit observation appears.
- 2026-12-05 — T1 accepted (band: bigger-scout): reviewed the corrected machine evidence paths and independently reran 210 passing machine tests and connector registry validation. An earlier run hit a loopback port collision in an archive fixture and the isolated rerun passed.

- 2026-12-05 — Verification attempt 1 used GPT after the requested Claude lane resolved to GPT. The verifier reproduced four gaps and the Chromium phone S4 baseline failure. Dispatched three disjoint remediation lanes on GPT because the other contributing providers had hit their quota.

- 2026-12-05 — Choice: T7, Kimi evidence: treat unsupported TOML syntax and duplicate identities as unknown for diagnosis, and validate OAuth URLs structurally while retaining the existing region and compatibility fields.
- 2026-12-05 — T7 accepted (band: scout): verified the three reported examples and unsupported inline tables, checked the legacy fields and reran 45 passing tests.

- 2026-12-05 — Choice: T8, preflight compatibility: request subprocess details only from the two tool-status probes. A fake preflight subprocess tests success, refusal and spawn failure with the same public response shape.
- 2026-12-05 — T8 accepted (band: scout): checked the legacy normal and failure response and independently reran 149 passing machine service and name guard tests.

- 2026-12-05 — Choice: T6, evidence projection: report explicit missing or outdated tool evidence as eligible account IDs only when present. One lifecycle fixture covers both outcomes and retention when the tool check is unknown.
- 2026-12-05 — T6 accepted (band: scout): reproduced the stale request on the original commit, verified the fallback and tool-loss fixes and independently reran 342 passing viewer checks.

- 2026-12-05 — Verification attempt 2 confirmed the original four fixes and found additional Kimi TOML, literal display and fallback target cases. Dispatched the three disjoint remediation lanes on GPT.

- 2026-12-05 — Choice: T10, browser fixture: save the sign-in request and waiting session together so the test exercises literal display without requiring the earlier lead to post a card.
- 2026-12-05 — T10 accepted (band: scout): verified the literal account text while preserving the existing needs layout and independently reran the focused Chromium and Firefox checks.

- 2026-12-05 — Choice: T11, fallback target change: close the old occurrence in the refusal save and let the ordinary next retry offer the different sign-in target.
- 2026-12-05 — T11 accepted (band: scout): checked the different, same and unknown target behavior and independently reran eight lifecycle and nine diagnosis tests.

- 2026-12-05 — Choice: T9, Kimi validation: use optional Python tomllib on the original bytes with a 1 MiB input limit and one-second deadline. Keep legacy extraction, recognize the documented managed provider parent, and leave explicit evidence unknown when standards validation is unavailable.
- 2026-12-05 — T9 accepted (band: scout): checked raw-byte validation and legacy fields, the documented managed config with and without its credential, and the malformed cases. Independently reran 46 passing Kimi and connector tests.

- 2026-12-05 — Verification attempt 3 confirmed both prior sets of remediation. Started version and capacity fixes after the verifier exercised installed Antigravity output, malformed version syntax and a known capacity change with an unknown fallback.

- 2026-12-05 — Choice: T13, capacity evidence: reuse the existing capacity calculation for per-account clearance and use a fresh zero-usage reading to check request recurrence.
- 2026-12-05 — T13 accepted (band: scout): checked known capacity loss versus unknown-only retention and independently reran nine lifecycle and nine diagnosis tests.

- 2026-12-05 — Choice: T12, version evidence: use one strict SemVer check across the five connectors while leaving product-specific output recognition and existing legacy status interpretation in place.
- 2026-12-05 — T12 accepted (band: scout): matched the installed Antigravity version output and checked genuine and malformed version fixtures. An interrupted run was retried, and the independent rerun passed 215 tests.

- 2026-12-05 — Verification attempt 4 confirmed the earlier fixes. Dispatched work for valid TOML with unsupported authentication modes, tests on hosts without optional tomllib, and the Claude isolation assumption. Recorded the injected OpenRouter-limit scenario as a rare path.

- 2026-12-05 — Resumed T14 at high effort after the previous lane hit its twice-failed guardrail on a syntax error. The new brief identifies the exact parse error and runs the syntax gate before either test suite.

- 2026-12-05 — Choice: T15, Claude isolation: remove the provider-wide guarantee rather than infer isolation from the hub's platform. The fixture isolates the named account and pins the remaining connector flags.
- 2026-12-05 — T15 accepted (band: scout): checked the documented shared-login behavior and actual manifest inference, reran the connector export check and 17 passing tests.

- 2026-12-05 — Choice: T14, Kimi method qualification: require file-backed OAuth and an absent or empty managed API key for file-based evidence. Check the optional TOML module once when setting test expectations, while retaining legacy status checks in both modes.
- 2026-12-05 — T14 accepted (band: scout): verified supported and unsupported credential configurations, and independently reran 47 tests with standard TOML validation and 39 with a missing-module shim.

- 2026-12-05 — Verification attempt 5 confirmed the previous fixes and found incomplete or alternate Kimi authentication and a second sign-in card renderer in the assistant pop-up. Dispatched the corresponding scoped fixes.

- 2026-12-05 — Choice: T16, Kimi credential evidence: recognize the complete supported managed provider and OAuth shape. An empty managed provider can indicate absence, while a populated record without complete OAuth credentials remains unknown.
- 2026-12-05 — T16 accepted (band: scout): verified both reported inputs, documented credentials and legacy fields. Independently reran 48 machine and connector tests and two focused tests with a missing-module shim.
- 2026-12-05 — Choice: T17, popup fixture: seed both a sign-in needs card and an ordinary Markdown card through the existing hub payload to check literal account and machine text alongside ordinary rendering.
- 2026-12-05 — T17 accepted (band: scout): independently confirmed the literal sign-in body and ordinary Markdown behavior in Chromium and Firefox.

- 2026-12-05 — Verification attempt 6 confirmed the earlier cases and identified missing Kimi OAuth storage and model-level credential precedence. Escalated the surviving credential-evidence gap to the lead after corrective attempts T14 and T16. See REMEDIATION-6.md.
- 2026-12-05 — Collin chose “Use confirmed absence only” for Kimi. Supersedes the existing-setup credential interpretation in T7, T9, T14 and T16.
- 2026-12-05 — T18 connector changes preserve the legacy parser and login fields. The initial fixture omitted the default Kimi account, which Settings restored as eligible, and the service assertion still expected explicit sign-out. Redispatched T18 with both fixture corrections.
- 2026-12-05 — T18 accepted (band: self). Verified exact legacy Kimi parsing and login, and checked ready-tool behavior through the actual balancer. The focused suite passed 57 tests and the machine Spec suite passed 207. The fixtures keep the unknown default eligible in a separate case and preserve the existing Kimi wait text.
- 2026-12-05 — Independent verification passed on e4eb0e858. The full run uncovered an exact status fixture that still expects only legacy fields. The comparison reproduced the viewer failures, and the machine fixture passed there. See REMEDIATION-7.md.
- 2026-12-05 — T19 accepted (band: scout). The assertion now expects ready evidence for recognized Kimi and Pi versions and still checks all legacy fields and malformed versions. Independently reran all 12 characterization tests.
- 2026-12-05 — Independent verification passed on a4511934. The full run on that commit found only the eight reproduced comparison failures. COMPLETION.md records the exact suite summary and matching errors.
