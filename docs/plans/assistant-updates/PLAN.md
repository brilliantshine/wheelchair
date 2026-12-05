---
slug: assistant-updates
status: ready-for-review
created: 2026-12-04
---

# Automatic updates from the personal assistant

**Idea:** `IDEA.md`

**Map:** `MAP.md`

## Open Questions

### Should startup recovery ship with the notices?

The hub can show when an ordinary lead is waiting to start or when a failed start is recorded. Changing what happens next requires work on account sign-in checks, retry timing, and remote-machine reconnects. One option ships notices for the states the app already records and takes startup recovery into a follow-up. The other handles both here. Both keep project lead consultation scoped and preserve its access checks.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Use Thorough planning. | Collin selected Thorough. | user |
| 2 | Surface changes from threads across projects in the personal assistant conversation. | Collin confirmed updates for finished, stalled, and needs-attention threads. | user |
| 3 | Check with an available project lead first when asked about its project. Keep the assistant's access to threads across projects. | Collin confirmed both the lead-first rule and access to thread details. | user |
| 4 | Use the project identity Wheelchair already uses for project leads, including the machine and multi-repo project ID where relevant. | Two machines can have the same checkout path, and member repos can belong to a different project identity. `MAP.md`, Project lead consultation. | defaulted |
| 5 | Give an available project lead a bounded time to reply. If it doesn't reply in time, answer from the threads and say the lead hasn't replied. | A queued message can wait behind a lead's current work or a prompt for input. `MAP.md`, Project lead consultation. | defaulted |
| 6 | Post short notices as things happen. | Collin picked immediate notices over grouped assistant summaries. | user |
| 7 | Keep earlier notices when the assistant is turned off. Resume recording on the next enable. | Preserves the existing conversation and avoids a backlog from when the feature was off. | defaulted |
| 8 | Use the current assistant chat's compact context row and link treatment. | A short line in an existing chat pattern is the only visual addition, so skip separate mockups. | defaulted |
| 9 | Consult a live project lead for information and fall back after a 30-second deadline or explicit unavailability. | Bounds the wait while leaving time for a lead that can answer promptly. Asking for information does not need to start or restart a session. | defaulted |
| 10 | Include package coordinators, distinct new requests, and an ordinary thread lead paused at a usage limit. | These can block progress or need Collin's attention even though the thread already has another open item or has no ordinary done card. | review-round-1 |
| 11 | Use current role instructions after a normal restart. Leave running sessions in place during rollout. | Role instructions load when each session starts. Existing sessions can keep working until a restart is convenient. | review-round-1 |
| 12 | Track merges against the current completion, and cancel pending consultation on opt-out. | Reopening multi-repo work can preserve a primary PR, and a queued consultation may still be waiting when the assistant is turned off. | review-round-1 |
| 13 | Report lead startup waits, resolve existing leads independently of the creation catalog, and use the current member completion for package notices. | Startup waits can block without a card, archived work still has questions, and a reopened member can have an older merge record. | review-round-2 |
| 14 | A package stop alone does not create a notice. | Collin initiates that action. A notice describes a later completion only if the package meets the existing finish rule. | review-round-2 |
| 15 | Keep a reopened package member open through verification and report a failed retry to start a waiting lead. | Verification can outlast the prior pull request, and a lead may stop while the user expects it to start by itself. | review-round-3 |
| 16 | Move package-wide completion notices and the package member completion checks into **Package completion notices**. Keep all individual thread notices and requests from the package coordinator here. | Collin chose to split the package-wide work into a follow-up that builds on these notices. | idea-change |
| 17 | Identify merges for earlier work and report when a startup wait changes to a blocker the user can resolve. | New work can still be active after an earlier pull request merges, and a retry can hit a machine upgrade requirement before it starts a session. | review-round-4 |
| 18 | Keep pre-launch retries pending, and match GitHub merge evidence to the recorded commits before creating a completion notice. | An alternate account can still become usable, and an unchanged PR URL can point at a different head. | review-round-5 |
| 19 | Move separate merge notices and their PR-state changes into **Pull request merge notices**. Keep the notice when a lead posts Done. | Collin chose to ship the work-ready, stalled, and needs-attention updates first. | idea-change |
| 20 | Scope each consultation to one project and keep sign-in notices tied to the current startup blocker. | The assistant can bring several projects together in its own answer, and a resolved sign-in step should no longer count as a request. | review-round-7 |
| 21 | Recheck project-lead eligibility at dispatch and distinguish client readiness from login status. | A remote lead can still look live after access is revoked, and version checks can temporarily report a false login flag. | review-round-8 |
| 22 | Run the longer preflight only in the background retry path. | An accepted waiting start can ask the machine to complete preflight without making an API or agent session-start request wait for it. | review-round-9 |

## Spec

Follow Deferred row 2 in `docs/plans/personal-assistant/PLAN.md`. The UI and action fixes from that plan were handled separately in PR #309.

### 1. Short notices in the assistant chat

- Watch persisted changes to project threads and package coordinators across all machines. Exclude archived and handed-off threads, unopened stubs, and the assistant and project lead conversations. Compare the previous persisted thread with the new version using `status.js`. Treat a thread copied or imported from existing state as a baseline. Its later changes qualify the same way as any other thread's.
- **Work ready.** A newly accepted done card in an ordinary thread, including a package member, produces a notice keyed by that card's ID. A new done card after additional work produces a new notice. The notice says that the lead posted Done and links to the thread for the PR and verification details. Build progress, post-checks, plan metadata, PR merges and package-wide completion do not trigger this notice. The two accepted follow-ups own separate PR merge and package completion notices and their associated state changes.
- **Needs you.** Use `collectNeeds` to identify each newly actionable request by its card ID, even while other requests are open. This includes a coordinator's roadmap confirmation and an archive blocker that leaves the thread unarchived. Combine newly open items from the same save in one notice with the first title and the number of additional items. A transport replay, a cleared request, and an open card rewritten in place add no notice. A distinct new open card qualifies, including a newly requested approval or command.
- **Stalled.** Give system needs cards for startup stuck, permission prompt, lead turn failure, unexpectedly ended sessions, and quiet-agent escalation their specific reason. Identify those conditions at their producers with a machine-readable reason. A system need that qualifies here appears once, in the same notice as any other new needs recorded in that save. Show a notice when a lead of an eligible thread first waits for its provider, model or account before starting. Include the stored waiting reason and deduplicate automatic retries of the same pending start by session identity. If a background retry of that wait ends in a recorded failed, non-live session, post one new notice for that result. Use “Lead couldn't start” for a definitive refusal or “Couldn't confirm the lead started” when delivery is uncertain. Link to the thread for details and avoid copying raw machine errors into chat. Independently, show a notice when a running lead first enters a usage-limit pause that holds delivery. Use its session identity and the start of the pause to deduplicate. Keep extensions of an ongoing pause in the same episode. Skip a hit that switches successfully without entering that pause, and allow a new notice after delivery resumes and a later pause begins.
- Keep an accepted start pending when a background retry fails before entering the launch path. Preserve the preflight exit status from the machine response through the hub client for both background preflight checks. Use the existing preflight and relay deadlines for explicit session-start requests. Only a background retry of an accepted waiting lead may use the longer preflight mode, with up to 90 seconds for the machine command and up to 100 seconds for the hub request per call. In that mode, run preflight asynchronously in its own process group. Bound waiting for the account lock so a timed-out lock attempt never begins a refresh, and reap the entire command group at the command deadline before returning a timeout. A command or transport timeout is transient. Treat an exit 2 as a definitive refusal for that account. A transient fallback refresh failure or capacity wait is still retryable even if the first account's sign-in was refused. Record actionable changes once per condition, such as a machine service that needs updating. Persist the first sign-in request's card ID under the pending start's account and machine. Reuse that request and notice on repeat refusals, including after it is dismissed, until that pending start ends. Name the account and machine with a short instruction to sign in under Settings so Wheelchair can retry. Resolve an open sign-in request when that account passes preflight, the account becomes ineligible for the pending start, another account moves the pending start into launch, or the pending start is canceled. Reevaluate account eligibility on the next retry before preflight, including when the account was paused or removed. A positive generic login poll alone does not clear the request. Keep the assistant notice as history. Preserve automatic retries for transport failures, capacity waits, and sessions still stopping. Repeated or transient conditions that require no action produce no additional notice. The failed-start notice remains tied to the existing recorded failure after the launch path begins.
- Run `retryWaiting` as tracked background work. Share a single in-flight pass across initialization, the periodic trigger, and machine usage events. Acknowledge incoming events and serve the API without waiting for that pass. Include it in hub shutdown tracking and keep the existing order of waiting sessions.
- When selecting an account before preflight, distinguish a capacity wait from confirmed sign-out. Use the existing account records together with tool installation and version status. A connector can confirm sign-out through a completed probe with an explicit signed-out result, such as a recognized signed-out response or a provider's missing credentials check. Preserve that evidence separately from the scheduling boolean `logged_in`. If at least one eligible provider's tool is ready and all accounts with ready tools are explicitly signed out, name an available sign-in path and the machine. A missing or outdated fallback does not override that instruction. If no eligible tool is ready, report a known installation or version blocker, or wait for an in-progress version check. Probe failures, timeouts, old machine responses without explicit evidence, and temporary retry exclusions are unknown and give no sign-in instruction.
- On a background retry of a pending lead start, a failed transport call to the pre-launch machine status endpoint preserves the waiting session, pending-start payload, and queued first message. Retry on the next sweep without sending a launch request on that attempt. Keep the existing explicit start and already-dispatched failure paths. When the waiting attempt enters launch, clear any remaining sign-in card for that pending start in the same save so a later launch failure cannot leave the old request open.
- Save structured notice entries on the source thread in the same atomic write as the qualifying transition. Cover both `State.save` and `State.updateThread`, so machine delivery and hub sweeps use the same logic. Compare within the state file's serialized write, preserve entries from the persisted version for both paths, and give entries stable identities from the source thread, notice type and relevant card or session identifiers. A replay that reapplies an already recorded identity must not append another entry. This needs neither a second write to the assistant thread nor a nested thread lock. Keep the notices as conversation history through hub and assistant restarts. Retain source entries through archive for chat history, without producing new entries as a result of archive or handoff.
- Record only when the opt-in setting is on at the source change's hub write. Serialize notice admission against durable assistant-setting changes so concurrent saves have a clear before/after boundary. A machine event accepted after re-enable is a new hub observation, even if its device timestamp is earlier. Changing the setting itself never scans for earlier events. Busy or stopped assistant sessions have no effect on notice delivery. Recording and rendering notices never enqueue an assistant turn, start an agent, or call a model.
- Compose the assistant's authenticated chat response from saved source notice entries and existing chat history. Include archived history and use the existing cached thread snapshot when polling. Render notices in chronological order by hub receipt time, with a stable ID as a tie break and a short timestamp, reason, thread title, project and link to the thread. Use a verified thread ID to build the link and render titles and reasons as text. An old action notice describes the event at the time and the link opens the latest thread state. Use the existing context-row pattern in the full chat and popup, and count it in both views' existing unread/seen handling. While the assistant is off, its chat and notices remain hidden under existing authorization. Omit the internal persisted notice field from public thread records, including lean and full lists, detail, and other payloads that spread internal records. Notice entries do not count as assistant Needs you cards.

**Targeted checks**

- `node --test viewer/test/assistant.test.js viewer/test/app-chat.test.js viewer/test/app-hub.test.js viewer/test/app-thread-list.test.js viewer/test/app-packages.test.js viewer/test/app-balancer.test.js viewer/test/app-done-gate.test.js`
- `npm --prefix viewer run test:browser -- app-assistant.spec.js app-assistant-popup.spec.js`
- Cover first Done, a new Done after follow-up work, an accepted Done for an already-merged PR, import baseline, a package member's Done and a coordinator's roadmap question. Assert one work-ready notice per new done card and no notice from a later merge alone. Cover blocked archive, a distinct ordinary need and a stuck notice while another need is open, startup wait, confirmed sign-out versus capacity or unknown machine status, changed blockers, mixed definitive preflight refusal and transient or capacity fallback, sign-in request resolution after recovery or cancellation, terminal start failure, usage-limit pauses and switches, remote replay, direct sweep writes, simultaneous sources and save/setting overlap, hub restart, disabled intervals, and notice visibility and unread state with busy and stopped assistants. Assert ordinary public thread payloads omit the stored notices. Use hub fixtures with the machine event interface for replay and lock behavior.
- Drop the machine connection during the pre-launch status check, then reconnect. Assert that the automatic retry reuses the accepted waiting session and original queued message, with no early launch or failure notice.
- Check explicit sign-out, a timed-out login probe, and an initial Kimi version probe or required upgrade. Verify a preflight exit 2 arriving after five seconds still produces one sign-in request. A later positive login poll with repeated exit 2 keeps it open, and successful preflight clears it.
- Restore an assistant conversation after a hub restart with a waiting lead whose preflight is held in a fixture. Verify the API returns existing notices before the preflight completes and the periodic trigger does not duplicate the retry. Verify that removing or pausing the account clears its sign-in request while the start waits for another account.
- Hold the background preflight account lock past a shortened fixture deadline and assert the child exits without trying a refresh. Check that the agent relay still uses its existing start path and that slow background preflight does not delay an unrelated agent start or machine-event acknowledgement. Cover an installed signed-out provider with an uninstalled fallback.

### 2. Project lead first for project questions

- Add `wc.js assistant consult <thread> --text-file <file>` and a machine/project form for a known project without an ordinary thread ID. Resolve the exact machine and normalized project key, including multi-repo identities, and look up the existing authorized project lead by that key. Reuse the read-only admission checks from project-lead guard logic independently of the creation catalog, including a lead whose project's ordinary threads have all been archived. Keep the existing metadata refresh on mutating paths and omit it from consultation admission. Use the newest live lead. Disabled, disconnected, removed, absent, stopped, or wrong-project leads return unavailable promptly. Consult never creates a project lead thread, starts a session, restarts a session, or changes the user's project state. Keep general assistant actions unable to target project lead threads.
- In `protocol/app/assistant.md`, for a user's project-specific question or a request for project-level advice, consult the relevant live lead before gathering ordinary thread detail. The assistant may read project/thread summaries to identify the project, and may check ordinary thread detail after the lead replies. If the conversation and summaries leave more than one plausible project or machine match, ask Collin which one he means before sending the question. For portfolio-wide questions, use the cross-project overview and consult any specifically requested project or project needing a deeper answer. Explicit user instructions to read a particular thread or perform a particular action keep their existing entry points. Hub-written notices do not initiate consultations. Answer from the threads when the lead is unavailable or hasn't replied before the deadline, and identify that fallback when it matters to the answer.
- Send a separate question for each target project. The assistant includes only the part of Collin's question relevant to that project and the minimum context from that project. Omit other projects' conversation, thread details, and replies. The hub constructs the consultation from this text and the target's own identity, with no attached cross-project context. The assistant combines answers across projects in its reply to Collin.
- The hub validates the assistant and target under existing auth, then creates one expiring request for that assistant session and exact project lead session. Send a bounded question through the existing lead queue with a dedicated consultation source, request ID and deadline, without borrowing Collin's identity. Keep the question and response scoped to this exchange. The project lead prompt treats it as a request for information only and answers by a dedicated `wc.js project-lead` reply action carrying that ID, with no edits, messages to other leads, or card presses on the request's authority. The endpoint requires the matching live project lead session and only accepts one reply for the active request. Treat the reply as information in the assistant's current turn, never as authority to take actions. A project lead cannot use that action to initiate a separate assistant turn. Keep unrelated chat rendering and hidden-turn behavior intact.
- Wait up to 30 seconds from hub acceptance using a hub-side request waiter that releases thread locks before it waits. Return the answer, `unavailable`, or `timed_out` in a structured response on the same call. Do not refresh the deadline on delivery retries. Reuse the queue's submit ID and drop entries before submission when the request is expired, missing, or its sessions are superseded. At the durable assistant opt-out boundary, invalidate pending consultations and resolve their waiters. Order dispatch against that boundary by rechecking the request, sessions and settings after asynchronous machine lookup and credential loading. Use the setting's serialization to start the actual HTTP submit synchronously after that check, then release the setting lock before awaiting the HTTP result. Starting the HTTP request is the submission point. An earlier request can finish, with any reply refused after invalidation. A later attempt must not send the question even after re-enable. Fresh hub restart cancels outstanding requests. Late, duplicate, mismatched, or post-disable replies cannot attach to another request or wake the assistant. If the lead is already responding when its deadline expires, finish the current turn normally and refuse its late reply. Keep the bridge and machine timeout above the consult deadline, and use a fixture clock or short injected deadline in tests.
- At dispatch and reply acceptance, apply project eligibility again even if the target session is still recorded live. Fail as `unavailable` while the project is disconnecting or after project leads are switched off, the project is disconnected or its multi-repo identity is removed. Invalidate matching pending requests when any durable revocation takes effect, so restoring the setting cannot revive them. Check this in the same final admission step that orders HTTP submission against assistant opt-out.
- Keep consultations out of the user-message queued count and chat transcript. Filter their entries out of serialized thread and session queues, sent-history records, and public responses built from those fields. Redact consultation tool details before connector transcript clipping, including shell-wrapper calls to the consultation CLI whose result includes the correlated reply. Tag the CLI response as a consultation result, and correlate yielded consultation calls to `wait` and `write_stdin` by cell or shell session ID through completion, including when other tool calls intervene. Both chat views can show a neutral “Project lead consultation” step with no raw inputs, reply, or request metadata. Classify consultation and reply CLI invocations with the same neutral label before emitting session activity. Do not include raw arguments in activity targets, labels, or public Agents steps. The assistant can identify an accepted reply in the answer it writes for Collin. Collin's authenticated raw terminal pane continues to show what the session sees.
- In both role prompts, create a private temporary question or reply file with permissions `0600` outside the repository. Set cleanup before writing the content so the file is removed on success or failure. Prepare the file and invoke the consultation CLI in one tool call. Classify and redact the entire tool input before it can emit chat or activity details, including any inline file contents. Use a recognizable consultation marker for the enclosing call. Apply the same suppression to a separately recorded consultation scratch-file action if the connector emits one.
- Existing sessions load the new role instructions on their next normal restart. Document that an already-open assistant and an already-open project lead each need to restart once after updating to use consultation. Record consultation support on a project lead session when starting it with the new instructions. Return the restart reason only for an already-started lead with old instructions. A lead still waiting to start is unavailable until it starts and needs no restart prompt. Keep existing sessions and queues running during rollout. Immediate notices work from the updated hub without assistant or project lead restarts.

**Targeted checks**

- `node --test viewer/test/assistant.test.js viewer/test/project-lead.test.js viewer/test/protocol-rules.test.js`
- `node --test machine/test/service.test.js machine/test/name-guard.test.js machine/test/codex-steps.test.js`
- Exercise project lead discovery for same paths on different machines, only archived ordinary threads, and multi-repo projects. Cover disabled/absent/stopped/busy leads, startup wait versus live legacy prompts, authenticated round trip, timeouts and fallback, stale/duplicate/wrong-session replies, and ordinary action compatibility. Check separate consultation payloads for a two-project question contain only their own project context. Disable and re-enable the assistant while a consultation is queued and while its machine lookup is pending. Verify neither attempt starts HTTP submission. Check that consultation leaves the existing user queue, user-visible queued count, and lead lifecycle intact. Assert public records omit consultation queue and sent entries and redact consultation tool details for direct and yielded command results.
- Check that scratch-file preparation and CLI invocation both omit question and reply text from chat and Agents steps.
- Disable project leads or disconnect the target while the machine still reports a live lead. Assert that a pending consultation returns unavailable and neither retries nor submits after access is restored.
- Submit a consultation before revoking project access, then restore access. Verify the original reply is rejected even if the project lead session remains recorded as live.

### 3. Guide and routing

Update `docs/guide/assistant-and-project-lead.md` and its entries in `docs/guide/README.md` for automatic notices and project lead consultation. Update source citations whose line numbers move. Keep rule changes in `protocol/app/` and update the applicable routers if file ownership moves. Consult `protocol/tools.md` for any changed tool configuration.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| A machine event replayed after its transport ID ages out may get a new system card and produce a repeat notice. | The normal spool stops at a retryable failure and retries that file first, so the same event must remain replayable while over 500 other deliveries for that thread succeed. Existing hub replay behavior remains the baseline. `machine/service.js:2043`, `viewer/app/sessions.js:786`. | review-round-1 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-04

**Lanes** Intent, GPT / gpt-6.2-sol. Mechanics, GPT / gpt-6.2-sol. Cross-family review unavailable.

**Review scope** First round, whole Spec in scope.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | Running assistant and project lead sessions keep old instructions. | upheld | Specify restart rollout and fallback for pre-update lead sessions. |
| Intent | major | Package coordinators can need roadmap approval and finish independently. | upheld | Include package needs and the hub's package completion boundary. |
| Intent | minor | A second distinct request can arrive while an earlier need remains open. | upheld | Use newly actionable request IDs and combine concurrent additions from one save. |
| Intent | minor | An account usage limit can hold the lead without a needs card. | upheld | Add a notice for the start of a lead's usage-limit pause. |
| Mechanics | major | Running assistant and project lead sessions can retain old prompts. | upheld | Covered by the same rollout change as the intent finding. |
| Mechanics | major | Reopened multi-repo work can reuse a merged primary URL. | upheld | Poll and commit based on the current completion boundary and full PR set. |
| Mechanics | major | A queued consultation could submit after assistant opt-out. | upheld | Invalidate at the durable setting change and recheck before dispatch. |
| Mechanics | minor | Ordinary thread response shapes can expose saved notices. | upheld | Exclude the internal field from public records. |
| Mechanics | minor | The plan did not settle notices for blocked archive attempts. | upheld | Include a new need on a thread that remains unarchived. |
| Mechanics | minor | Consultation entries could inflate the user's queued count. | upheld | Exclude consultation entries from the count and test it. |
| Mechanics | minor | A replay after transport deduplication ages out could repeat a notice. | accepted-risk | Recorded as a rare path in Accepted Risks. |
| Mechanics | minor | The planned commands omitted the name-guard test. | upheld | Added the additive test selected for touched paths. |

### Round 2 — 2026-12-04

**Lanes** Intent, GPT / gpt-6.2-sol. Mechanics, GPT / gpt-6.2-sol. Cross-family review unavailable.

**Changed since Round 1** Notice eligibility and deduplication for packages, distinct needs, blocked archives, usage-limit pauses and multi-repo completions. Notice privacy and test coverage. Consultation rollout, opt-out, and queued-count behavior.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | The creation catalog can omit an existing live lead after the last ordinary thread is archived. | upheld | Resolve existing leads by exact identity independently of creation eligibility. |
| Intent | major | A lead held at startup can be stalled before there is a needs card. | upheld | Record the initial provider/model/account wait and suppress its retries. |
| Intent | major | A reopened owned member can make its package appear finished using an older merge. | upheld | Package completion uses current merge status and recognizes reopened build progress. |
| Intent | minor | A deliberately abandoned package should retain its stopped label. | upheld | Use “Package stopped” for a finished coordinator with the stop flag. |
| Intent | minor | A lead waiting before prompt composition should get a wait reason. | upheld | Distinguish never-started waiting leads from already-started legacy sessions. |
| Mechanics | major | A new completion can already be merged while the previous one is also merged. | upheld | Compare by completion identity and emit the new merged notice once. |
| Mechanics | major | A historical member merge can satisfy package completion and dependencies. | upheld | Share the current-boundary check across package status, recompute and dependency admission. |
| Mechanics | major | Opt-out can race asynchronous setup of a machine submit. | upheld | Serialize starting HTTP submission against opt-out after machine lookup and credential loading. |
| Mechanics | minor | Stopping with unopened items never reaches the existing finish boundary. | upheld | Explicitly omit a stop-only notice and preserve the current finish rule. |
| Mechanics | minor | Consultation entries can leak through serialized queue and sent records. | upheld | Filter raw entries from public thread and session payloads. |
| Mechanics | minor | Package regression tests were missing from targeted validation. | upheld | Added `viewer/test/app-packages.test.js` in the intent fixes. |

### Round 3 — 2026-12-04

**Lanes** Intent, GPT / gpt-6.2-sol. Mechanics, GPT / gpt-6.2-sol. Cross-family review unavailable.

**Changed since Round 2** Completion identity and package dependency checks, stopping a package, startup wait notices, project lead lookup for archived projects and legacy-prompt detection, opt-out ordering at dispatch, consultation privacy and targeted checks.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | Reopened work can be in verification while a previous completion merges. | upheld | Preserve later progress on merge, keep it open through verification, and recompute when progress is retracted. |
| Intent | major | A startup retry can leave a lead failed without an updated notice. | upheld | Notify on recorded failure after the wait, distinguishing definite and uncertain starts. |
| Intent | minor | Raw consultation details can appear in chat tool steps. | upheld | Redact consultation tool details before both chat views receive them. |
| Mechanics | major | Reopened verification can release dependents early, and retracting progress needs a recompute. | upheld | Covered by the same reopened-progress changes as the intent finding. |
| Mechanics | major | Coordinator archive admission can accept a historical member merge. | upheld | Reuse the current member check for coordinator archive admission. |
| Mechanics | minor | The project-lead guard can write updated multi-repo metadata during lookup. | upheld | Separate read-only admission from the existing metadata-refresh path. |
| Mechanics | minor | The consultation privacy rule did not settle the raw terminal pane. | upheld | Specify chat and public records filtering, with the authenticated raw pane unchanged. |
| Mechanics | minor | A crash between member save and coordinator recompute can strand the finish notice. | upheld | Crash/restart is ordinary recovery. Persist and retry the recompute mark rather than depending on transport replay. |

### Round 4 — 2026-12-04

**Lanes** Intent, GPT / gpt-6.2-sol. Mechanics, GPT / gpt-6.2-sol. Cross-family review unavailable.

**Changed since Round 3** Package-wide completion and coordinator state changes moved to the accepted follow-up. Member-thread notices and coordinator requests stay here. The remaining changes cover startup retry failure notices, read-only project lead admission, and consultation privacy in chat, including tool steps.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | An older merge can clear newer individual-thread progress and look like current work merged. | upheld | Preserve newer progress and label the notice with the earlier PR context. |
| Intent | major | A retry blocker before launch may persist silently while the lead continues waiting. | upheld | Record changed actionable reasons once and retain the pending retry. |
| Intent | minor | Consultation tool step could imply success when no reply arrived. | upheld | Use a neutral label, with accepted replies attributed in the answer. |
| Mechanics | major | Newer progress needs to remain visible when an older completion merges. | upheld | Preserve the pin and show the current stage while retaining merge evidence. |
| Mechanics | major | A definite pre-start refusal can be swallowed while a session remains waiting. | upheld | Classify terminal preflight refusal, actionable waits and transient retry outcomes. |
| Mechanics | minor | The PR gate discards validated state for an already-merged first completion. | upheld | Persist accepted PR state at the completion write and check the first-merge case. |
| Mechanics | minor | Activity labels can expose consultation request details. | upheld | Classify consultation and reply steps with a neutral activity label before reporting. |
| Mechanics | minor | Existing merge, multi-repo, and balancer regressions were missing from targeted verification. | upheld | Include the three named test files. |

### Round 5 — 2026-12-04

**Lanes** Intent, GPT / gpt-6.2-sol. Mechanics, GPT / gpt-6.2-sol. Cross-family review unavailable.

**Changed since Round 4** Merge notices and display through reopened verification, accepted state for already-merged PRs, terminal or retryable pre-start refusals, and neutral consultation activity labels with additional targeted checks.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | Codex preflight can refuse one account while an eligible alternative waits for capacity. | upheld | Preserve the accepted pending start for pre-launch outcomes and report actionable causes. |
| Intent | minor | A PR can merge at a new head before a replacement done card. | upheld | Match observed PR heads before attributing the merge to the accepted completion. |
| Intent | minor | The user needs a sign-in recovery step for a definitive Codex refusal. | upheld | Give a short sign-in instruction with the actionable wait notice. |
| Mechanics | major | The sweep can observe a merge for a different head at the same PR URL. | upheld | Match observed heads for the completion notice, with URL fallback for older records without heads. |
| Mechanics | major | Mixed preflight fallback errors can hide a viable retry path. | upheld | Preserve typed exit status from both checks and keep the accepted start pending. |
| Mechanics | minor | The chat pin filter can hide newer progress even if the stored pin survives. | upheld | Retain matching newer progress in `shownPins` and check the rendered pin. |
| Mechanics | minor | A superseded completion cannot receive a promised later sweep side effect. | upheld | Limit the sweep promise to current completions and retain historical notices. |
| Mechanics | minor | Polling tool results can expose a yielded consultation reply. | upheld | Tag and redact consultation results across direct and polling paths. |
| Mechanics | minor | The plan omitted existing done gate verification. | upheld | Include `viewer/test/app-done-gate.test.js`. |

### Round 6 — 2026-12-04

**Lanes** Intent, GPT / gpt-6.2-sol. Mechanics, GPT / gpt-6.2-sol. Cross-family review unavailable.

**Changed since Round 5** Pending starts during account fallback, PR head matching and current-only sweep effects, newer chat pin display, and redaction of yielded consultation output. Expanded targeted checks.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | A mismatched merged head can mark the prior completion merged and clear its auto-merge need. | upheld | Use head matching for completion-specific effects and preserve PR-level bookkeeping. |
| Intent | minor | Preflight retries can create duplicate cards, and the notice needs to identify the account. | upheld | Deduplicate per account, machine and pending start, and name the sign-in target. |
| Intent | minor | A plausible project or machine ambiguity can send the question to the wrong lead. | upheld | Ask Collin to identify the project when summaries and context leave multiple plausible matches. |
| Mechanics | minor | Repeated preflight refusals can create new needs cards and notices. | upheld | Persist the first request and reuse it for repeat refusals in the pending start. |
| Mechanics | minor | A merge for earlier work can arrive after newer verification has passed. | upheld | Use the new work's actual stage, including Verified. |
| Mechanics | minor | Clipping and intervening tool calls can expose yielded consultation output. | upheld | Classify before clipping and correlate by cell or shell session ID. |
| Mechanics | minor | Codex activity regression commands were omitted. | upheld | Include `machine/test/codex-steps.test.js`. |

### Round 7 — 2026-12-04

**Lanes** Intent, GPT / gpt-6.2-sol. Mechanics, GPT / gpt-6.2-sol. Cross-family review unavailable.

**Changed since Round 6** Separate PR merge notices and related PR state changes moved to their follow-up. The work-ready trigger is a newly accepted Done card. Remaining refinements cover project ambiguity, existing sign-in request reuse, and redaction through yielded tool calls.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | A portfolio consultation can disclose another project's context to a project lead. | upheld | Send one project-scoped question per lead and combine answers only in the assistant. |
| Intent | minor | A sign-in card can stay open after the account recovers or start ends. | upheld | Resolve the card when it stops blocking and preserve the historical notice. |
| Intent | minor | Confirmed sign-out can look like a usage wait before preflight runs. | upheld | Distinguish confirmed login state from capacity and unknown observations. |
| Mechanics | major | A failed pre-launch status request can advance the retry to a failed launch and lose its waiting slot. | upheld | Preserve the pending start and skip launch for that retry. |
| Mechanics | minor | A sign-in card can remain open when a promoted launch later fails. | upheld | Resolve the waiting card as the attempt enters launch, also covering success via fallback. |
| Mechanics | minor | A scratch-file write can expose the consultation before the CLI call. | upheld | Classify the whole file-preparation and invocation call before recording tool details. |

### Round 8 — 2026-12-04

**Lanes** Intent, GPT / gpt-6.2-sol. Mechanics, GPT / gpt-6.2-sol. Cross-family review unavailable.

**Changed since Round 7** Project-scoped consultation text and scratch-file redaction, sign-in request cleanup and initial signed-out reason, and an explicit retry path for an unreachable machine before launch.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | Queued consultations can reach a recorded-live lead after its access is revoked. | upheld | Recheck eligibility at dispatch and reply; invalidate on durable revocation. |
| Intent | minor | Tool version checks and upgrade needs can report a false login flag. | upheld | Use installation and version status ahead of the sign-out reason. |
| Mechanics | minor | A failed login probe can look like confirmed sign-out. | upheld | Use explicit connector evidence and treat failed or legacy observations as unknown. |
| Mechanics | minor | Generic login recovery can hide a still-failing preflight request. | upheld | Clear the card on successful preflight or the end of its pending start. |
| Mechanics | minor | The preflight refresh can outlast the hub request. | upheld | Give the asynchronous machine check and hub call compatible bounded deadlines. |
| Mechanics | minor | Temporary consultation input can be readable or left behind. | upheld | Specify a private file and cleanup on success and failure for both roles. |

### Round 9 — 2026-12-04

**Lanes** Intent, GPT / gpt-6.2-sol. Mechanics, GPT / gpt-6.2-sol. Cross-family review unavailable.

**Changed since Round 8** Consultation revocation at dispatch and reply, private consultation files, and explicit startup login evidence, preflight recovery and deadlines.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | Long preflight during the startup retry can hold all API requests. | upheld | Move the initial waiting-session retry to tracked background work shared with the periodic pass. |
| Intent | minor | Account pause or removal can leave a sign-in request open for an ineligible account. | upheld | Recheck eligibility before preflight and resolve an obsolete request. |
| Mechanics | major | A longer preflight can outlast the explicit session-start relay. | upheld | Use the longer deadline only for the tracked background retry of an accepted waiting lead. |
| Mechanics | major | Killing only the shell can leave a preflight child waiting on the account lock. | upheld | Bound lock acquisition and terminate the whole process group at the deadline. |
| Mechanics | minor | An uninstalled fallback and installed signed-out provider leave the next action unclear. | upheld | Prefer a confirmed sign-in path on a ready tool and test the mixed case. |
| Mechanics | minor | Revocation checks need to cover replies to requests already submitted. | upheld | Check rejection after revocation and restoration. |

## Review pause

Collin chose to talk about the remaining scope. Await the startup recovery decision before launching another review.

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

## Log
