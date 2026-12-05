---
slug: assistant-updates
status: verifying
created: 2026-12-04
---

# Automatic updates from the personal assistant

**Idea:** `IDEA.md`

**Map:** `MAP.md`

## Open Questions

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
| 23 | Move sign-in diagnosis and retry changes into **Waiting lead startup recovery**. Report the existing waiting and failed states here. | Collin chose to ship the notices before changing startup recovery. | idea-change |
| 24 | Bind consultation actions to the authenticated machine and include queue admission in the response deadline. | A machine relays session identity, and a busy thread can hold its admission lock longer than the assistant should wait. | review-round-10 |

## Spec

Follow Deferred row 2 in `docs/plans/personal-assistant/PLAN.md`. The UI and action fixes from that plan were handled separately in PR #309.

```mermaid
flowchart TD
  change[A thread posts Done, stalls, or starts needing you] --> enabled{Is the assistant switched on?}
  enabled -->|Yes| history[Keep the update with the thread]
  history --> visible[Show a short notice and link in assistant chat]
  enabled -->|No| skip[Skip the notice]
```

```mermaid
flowchart TD
  ask[You ask about a project] --> available{Is its project lead available?}
  available -->|Yes| consult[Ask the project lead]
  consult --> reply{Did the lead reply in time?}
  reply -->|Yes| answer[Answer using the reply and thread details as needed]
  available -->|No| fallback[Answer from the project threads]
  reply -->|No| fallback
```

### 1. Short notices in the assistant chat

- Watch persisted changes to project threads and package coordinators across all machines. Exclude archived and handed-off threads, unopened stubs, and the assistant and project lead conversations. Compare the previous persisted thread with the new version using `status.js`. Treat a thread copied or imported from existing state as a baseline. Its later changes qualify the same way as any other thread's.
- **Work ready.** A newly accepted done card in an ordinary thread, including a package member, produces a notice keyed by that card's ID. A new done card after additional work produces a new notice. The notice says that the lead posted Done and links to the thread for the PR and verification details. Build progress, post-checks, plan metadata, PR merges and package-wide completion do not trigger this notice. The two accepted follow-ups own separate PR merge and package completion notices and their associated state changes.
- **Needs you.** Use `collectNeeds` to identify each newly actionable request by its card ID, even while other requests are open. This includes a coordinator's roadmap confirmation and an archive blocker that leaves the thread unarchived. Combine newly open items from the same save in one notice with the first title and the number of additional items. A transport replay, a cleared request, and an open card rewritten in place add no notice. A distinct new open card qualifies, including a newly requested approval or command.
- **Stalled.** Give system needs cards for startup stuck, permission prompt, lead turn failure, unexpectedly ended sessions, and quiet-agent escalation their specific reason. Identify those conditions at their producers with a machine-readable reason. A system need that qualifies here appears once, in the same notice as any other new needs recorded in that save. A newly recorded `waiting` lead session produces a notice once per session. Use fixed text for the existing provider-disabled and model-settings wait categories and “Lead is waiting to start” for other waits. A newly recorded `failed`, non-live lead session produces “Lead couldn't start”, or “Couldn't confirm the lead started” when `unanswered_start` is set. Link to open the thread and use short fixed text instead of raw start reasons or errors. The failed-start link does not promise more detail on the thread page. A start can get both notices if it waits and later fails. Rewrites of the same state, including a wait with a new retry estimate, add no notice. When a retry creates a Codex preflight needs card for an existing waiting lead, tag it with that waiting session and blocker type for notice deduplication. Repeated cards for the same blocker in that wait produce one notice while the underlying retry and card behavior stay in the **Waiting lead startup recovery** follow-up.
- A running lead's first recorded usage-limit pause that holds delivery produces a notice. Deduplicate by session and pause episode. Extensions stay in the same episode. Skip a hit that switches successfully without entering the pause. A later pause after delivery resumes qualifies again.
- If an existing waiting lead's recorded reason changes to a provider-disabled or model-settings blocker, show that reason once per blocker category and waiting session. If the initial wait already used that category, it is the same notice. A changed retry estimate alone adds no notice. Observe the existing state without changing the retry.
- Save structured notice entries on the source thread in the same atomic write as the qualifying transition. Cover both `State.save` and `State.updateThread`, so machine delivery and hub sweeps use the same logic. Compare within the state file's serialized write, preserve entries from the persisted version for both paths, and give entries stable identities from the source thread, notice type and relevant card or session identifiers. A replay that reapplies an already recorded identity must not append another entry. This needs neither a second write to the assistant thread nor a nested thread lock. Keep the notices as conversation history through hub and assistant restarts. Retain source entries through archive for chat history, without producing new entries as a result of archive or handoff.
- Record only when the opt-in setting is on at the source change's hub write. Serialize notice admission against durable assistant-setting changes so concurrent saves have a clear before/after boundary. A machine event accepted after re-enable is a new hub observation, even if its device timestamp is earlier. Changing the setting itself never scans for earlier events. Busy or stopped assistant sessions have no effect on notice delivery. Recording and rendering notices never enqueue an assistant turn, start an agent, or call a model.
- Compose the assistant's authenticated chat response from saved source notice entries and existing chat history. Include archived history and use the existing cached thread snapshot when polling. Render notices in chronological order by hub receipt time, with a stable ID as a tie break and a short timestamp, reason, thread title, project and link to the thread. Use a verified thread ID to build the link and render titles and reasons as text. An old action notice describes the event at the time and the link opens the latest thread state. Use the existing context-row pattern in the full chat and popup, and count it in both views' existing unread/seen handling. While the assistant is off, its chat and notices remain hidden under existing authorization. Omit the internal persisted notice field from public thread records, including lean and full lists, detail, and other payloads that spread internal records. Notice entries do not count as assistant Needs you cards.
- Both chat views share a browser-local record of seen notice IDs for the assistant thread. Mark a notice seen when its row is visible in the active conversation's scroll viewport. A rendered row outside the viewport stays unread. On opening the conversation, bring the first unseen notice into view if it would otherwise be above the initial scroll position. New notices received during an open conversation follow the normal scroll behavior and stay unread until seen. Treat an unseen ID as unread even if its display timestamp is earlier than a message Collin has already seen. Continue using the existing timestamp marker for other chat activity.

**Targeted checks**

- `node --test viewer/test/assistant.test.js viewer/test/app-chat.test.js viewer/test/app-hub.test.js viewer/test/app-thread-list.test.js viewer/test/app-packages.test.js viewer/test/app-balancer.test.js viewer/test/app-done-gate.test.js`
- `npm --prefix viewer run test:browser -- app-assistant.spec.js app-assistant-popup.spec.js`
- Cover first Done, a new Done after follow-up work, an accepted Done for an already-merged PR, import baseline, a package member's Done and a coordinator's roadmap question. Assert one work-ready notice per done card and no notice from a later merge alone. Cover blocked archive, a distinct ordinary need and a stuck notice while another need is open, a recorded waiting start and repeated updates, recorded start failure including uncertain delivery, usage-limit pauses and switches, remote replay, direct sweep writes, simultaneous sources and save/setting overlap, hub restart, disabled intervals, and notice visibility and unread state with busy and stopped assistants. Assert ordinary public thread payloads omit the stored notices. Use hub fixtures with the machine event interface for replay and lock behavior.
- Change the recorded reason for a waiting lead from a capacity wait to an existing Settings blocker. Verify a notice appears once and subsequent retry-estimate updates add no notice.
- Drive repeated Codex preflight failures through the waiting lead retry path. Verify the existing cards are still recorded and that there is one notice for that blocker. Assert the fixed provider-disabled and model-settings labels separately.
- Delay the publication of an earlier Done notice until after the user has seen a newer chat item. Include enough history to place the earlier notice above the viewport. Verify the unread dot appears. In both chat views, verify the notice remains unread until it enters the viewport.

### 2. Project lead first for project questions

- Add `wc.js assistant consult <thread> --text-file <file>` and a machine/project form for a known project without an ordinary thread ID. Resolve the exact machine and normalized project key, including multi-repo identities, and look up the existing authorized project lead by that key. Reuse the read-only admission checks from project-lead guard logic independently of the creation catalog, including a lead whose project's ordinary threads have all been archived. Keep the existing metadata refresh on mutating paths and omit it from consultation admission. Use the newest live lead. Disabled, disconnected, removed, absent, stopped, or wrong-project leads return unavailable promptly. Consult never creates a project lead thread, starts a session, restarts a session, or changes the user's project state. Keep general assistant actions unable to target project lead threads.
- In `protocol/app/assistant.md`, for a user's project-specific question or a request for project-level advice, consult the relevant live lead before gathering ordinary thread detail. The assistant may read project/thread summaries to identify the project, and may check ordinary thread detail after the lead replies. If the conversation and summaries leave more than one plausible project or machine match, ask Collin which one he means before sending the question. For portfolio-wide questions, use the cross-project overview and consult any specifically requested project or project needing a deeper answer. Explicit user instructions to read a particular thread or perform a particular action keep their existing entry points. Hub-written notices do not initiate consultations. Answer from the threads when the lead is unavailable or hasn't replied before the deadline, and identify that fallback when it matters to the answer.
- Send a separate question for each target project. The assistant includes only the part of Collin's question relevant to that project and the minimum context from that project. Omit other projects' conversation, thread details, and replies. The hub constructs the consultation from this text and the target's own identity, with no attached cross-project context. The assistant combines answers across projects in its reply to Collin.
- The hub validates the assistant and target under existing auth, then creates one expiring request for that assistant session and exact project lead session. Send a bounded question through the existing lead queue with a dedicated consultation source, request ID and deadline, without borrowing Collin's identity. Keep the question and response scoped to this exchange. The project lead prompt treats it as a request for information only and answers by a dedicated `wc.js project-lead` reply action carrying that ID, with no edits, messages to other leads, or card presses on the request's authority. The endpoint requires the matching live project lead session and only accepts one reply for the active request. Treat the reply as information in the assistant's current turn, never as authority to take actions. A project lead cannot use that action to initiate a separate assistant turn. Keep unrelated chat rendering and hidden-turn behavior intact.
- For both consultation actions, derive the authenticated machine identity from the matched machine secret. Require its canonical identity to match the machine of the recorded calling session. A match to distinct machines is ambiguous and must be refused. Preserve existing machine route behavior for unrelated actions. Continue to require the exact recorded session and request ID for a reply.
- Use a hub-side request waiter that releases thread locks before it waits. Return the answer, `unavailable`, or `timed_out` in a structured response on the same call. Delivery retries share the original deadline. Reuse the queue's submit ID and drop entries before submission when the request is expired, missing, or its sessions are superseded. At the durable assistant opt-out boundary, invalidate pending consultations and resolve their waiters. Order dispatch against that boundary by rechecking the request, sessions and settings after asynchronous machine lookup and credential loading. Use the setting's serialization to start the actual HTTP submit synchronously after that check, then release the setting lock before awaiting the HTTP result. Starting the HTTP request is the submission point. An earlier request can finish, with any reply refused after invalidation. A later attempt must not send the question even after re-enable. Fresh hub restart cancels outstanding requests. Late, duplicate, mismatched, or post-disable replies cannot attach to another request or wake the assistant. If the lead is already responding when its deadline expires, finish the current turn normally and refuse its late reply. Keep the bridge and machine timeout above the consult deadline, and use a fixture clock or short injected deadline in tests.
- At dispatch and reply acceptance, apply project eligibility again even if the target session is still recorded live. Fail as `unavailable` while the project is disconnecting or after project leads are switched off, the project is disconnected or its multi-repo identity is removed. Invalidate matching pending requests when any durable revocation takes effect, so restoring the setting cannot revive them. Check this in the same final admission step that orders HTTP submission against assistant opt-out.
- When the hub records that the target project lead session has ended, resolve any pending waiter for that session as `unavailable`, including a request that has already been submitted. A replacement session cannot answer the old request.
- Set the 30-second deadline on receipt of the authenticated consultation call before waiting for any thread lock. Return timeout to the caller at the deadline even if queue admission is still waiting. After acquiring a lock, check that the request is active and within its deadline before writing to a queue. A lock that becomes available after expiry cannot enqueue or dispatch the request.
- If delivery discards an invalid consultation at the front of the queue, continue to the next eligible entry in the same pass. Keep the existing readiness and hold checks before submitting any entry.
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
- Submit a consultation and then record that the target session ended. Verify the caller gets `unavailable` before the deadline.
- Reject both a consultation and a reply sent with a different registered machine's secret. Reject authentication that matches distinct registered machines. Accept a round trip with the recorded `hub` alias resolving to the registered hostname. Hold the target thread lock past the deadline and verify the caller times out and no consultation is queued when the lock becomes available. Put an ordinary user message behind an expired consultation and assert that the same delivery pass submits it.

### 3. Guide and routing

Update `docs/guide/assistant-and-project-lead.md` and its entries in `docs/guide/README.md` for automatic notices and project lead consultation. Update source citations whose line numbers move. Keep rule changes in `protocol/app/` and update the applicable routers if file ownership moves. Consult `protocol/tools.md` for any changed tool configuration.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| A machine event replayed after its transport ID ages out may get a new system card and produce a repeat notice. | The normal spool stops at a retryable failure and retries that file first, so the same event must remain replayable while over 500 other deliveries for that thread succeed. Existing hub replay behavior remains the baseline. `machine/service.js:2043`, `viewer/app/sessions.js:786`. | review-round-1 |
| A local atomic rename already started before a consultation deadline may finish after the waiter times out. | The verifier delayed the filesystem rename after the final in-lock deadline check and observed one private queue entry and zero machine submissions. The rename must straddle expiry after staging and admission have completed. The expired request is inert, filtered from public payloads, and dropped at delivery. | verification-4 |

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

### Round 10 — 2026-12-04

**Lanes** Intent, GPT / gpt-6.2-sol. Mechanics, GPT / gpt-6.2-sol. Cross-family review unavailable.

**Changed since Round 9** Startup recovery moved to its accepted follow-up. The startup notice reports observed waiting or failed state. Consultation keeps dispatch and reply checks for revoked access, with the corresponding tests.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | Preflight retries can create fresh needs cards for the same pending blocker. | upheld | Deduplicate those notices by waiting session and blocker type. |
| Intent | minor | A generic wait line omits known Settings blockers. | upheld | Use fixed labels for existing provider-disabled and model-settings waits. |
| Mechanics | minor | The failed-start notice implied the thread showed the raw reason. | upheld | Describe the link as opening the thread, with fixed notice text. |
| Mechanics | major | A different registered machine could claim to be the replying session. | upheld | Permission bypass is always fixed. Bind both consultation actions to authenticated machine identity. |
| Mechanics | minor | A busy thread lock could extend the consultation beyond its deadline. | upheld | Measure from authenticated receipt and check expiry before enqueue. |

### Round 11 — 2026-12-04

**Lanes** Intent, GPT / gpt-6.2-sol. Mechanics, GPT / gpt-6.2-sol. Cross-family review unavailable.

**Changed since Round 10** Consultation machine identity and queue deadline, plus fixed startup labels and one notice per repeated preflight blocker.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | A pending capacity wait can turn into an actionable Settings blocker without a new notice. | upheld | Use the recorded reason change to show one notice per Settings blocker category during the wait. |
| Mechanics | minor | Dropping an expired consultation can delay an ordinary user message behind it. | upheld | Skip invalid consultations and continue in the same delivery pass. |
| Mechanics | minor | A late-persisted notice can have an earlier timestamp than the browser's seen marker. | upheld | Track seen notice IDs in both views, independently of timestamp order. |
| Mechanics | minor | Machine authentication tests omit ambiguous secrets, wrong-machine requests, and the hub alias. | upheld | Add those verification cases. |
| Mechanics | minor | Retry tests do not drive duplicate preflight cards or verify fixed Settings labels. | upheld | Exercise the actual producer and assert both labels. |

### Round 12 — 2026-12-04

**Lanes** Intent, GPT / gpt-6.2-sol. Mechanics, GPT / gpt-6.2-sol. Cross-family review unavailable.

**Changed since Round 11** Notices for changes to recorded Settings blockers, notice-ID unread handling, and skipping expired consultations without delaying the user's messages. Added coverage for machine identity and the retry producer.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | Opening chat could mark an earlier, offscreen notice seen. | upheld | Mark notice IDs only when visible and bring an earlier unread notice into view on opening. |
| Mechanics | minor | Rendering history above the viewport can incorrectly clear unread. | upheld | Verify an offscreen notice with enough history to put it out of view. |
| Mechanics | minor | A lead that ends after submission can leave the consultation waiting. | upheld | Resolve its waiter as unavailable when the hub records the end. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|
| T1 | tricky — Record and serve thread notices | Notice derivation, state/settings, chat, public filtering; assistant, chat and list tests | Standard, GPT gpt-6.1-terra | wc-19c7d51c7f55-worker-4 | Assistant, chat and list Node tests | done |
| T2 | tricky — Consultation CLI, prompts and privacy | viewer/app/wc.js, machine, connectors, role prompts, protocol tests | Standard, GPT gpt-6.1-terra | wc-19c7d51c7f55-worker-2 | Section 2 machine command, protocol-rules | done |
| T3 | tricky — Render notices and track unread rows | viewer/pages, both assistant browser specs, Firefox list | Standard, GPT gpt-6.1-terra | wc-19c7d51c7f55-worker-3 | Section 1 browser command | done |
| T4 | tricky — Admit, deliver and cancel consultations | Hub queue, waiter, revocation and route integration; after T1 and T7 | Standard, GPT gpt-6.1-terra | wc-19c7d51c7f55-worker-8 | Section 2 viewer Node command | done |
| T5 | Update the guide and source citations | docs/guide, applicable routers; after code | Standard, GPT gpt-6.1-terra | wc-19c7d51c7f55-worker-10 | Citation comparison and diff check | done |
| T6 | tricky — Identify notice-producing events | System-card and waiting-start producers; hub, package, balancer and Done tests | Standard, GPT gpt-6.1-terra | wc-19c7d51c7f55-worker-5 | Hub, package, balancer and Done Node tests | done |
| T7 | tricky — Resolve exact existing lead and machine identity | viewer/app/project-lead.js and machine-client.js, project-lead tests | Standard, GPT gpt-6.1-terra | wc-19c7d51c7f55-worker-6 | Project-lead Node tests | done |
| T8 | tricky — Finish notice boundaries and integration tests | viewer/app/assistant-notices.js, viewer/test/assistant.test.js | Standard, GPT gpt-6.1-terra | wc-19c7d51c7f55-worker-7 | Assistant, chat and list Node tests | done |
| T9 | tricky — Test notices through real hub producers | Hub, package, balancer, Done and switch tests | Standard, GPT gpt-6.1-terra | wc-19c7d51c7f55-worker-9 | Targeted Node integration suites | done |

## Log

- 2026-12-04. Ready check passed. The hub and thread machine answered, the machine version matched, and the configured Codex login and preflight passed. Build awaits Collin's Start building press.

- 2026-12-04. T1 first attempt reported blocked after confirming the pre-change notice suites (304 passed), with no implementation diff. Split persistence from producer annotations and sent narrower briefs.
- 2026-12-04 — Choice: T2, connector transcript helpers: one recognizer and a neutral item with empty detail across five connectors.
- 2026-12-04 — Choice: T2, Codex transcript: retain correlated IDs for the lifetime of transcript parsing.
- 2026-12-04 — Choice: T2, CLI: reject mixed target forms and export the action builder for focused tests.
- 2026-12-04 — Choice: T2, capability test: simulate a legacy record by removing the flag from a launched fixture.
- 2026-12-04 — Choice: T2, test organization: add project-lead relay coverage and a Codex privacy fixture for intervening tools and clipping.
- 2026-12-04 — T2 accepted (band: self): consultation CLI, prompt and role-scoped privacy landed. Starter reproduced the machine and protocol passes (156 and 57 tests).
- 2026-12-04 — Choice: T1, notice identity: hash the source thread and transition identity with SHA-256.
- 2026-12-04 — Choice: T1, notice text: use short fixed labels for waits, system needs and usage pauses.
- 2026-12-04 — Choice: T1, replay and episode state: use a private per-source map.
- 2026-12-04 — Choice: T1, public output: strip the internal fields recursively from route JSON.
- 2026-12-04 — Choice: T1, test fixtures: use direct State writes for concurrency and an isolated hub for public chat.
- 2026-12-04 — T1 persistence accepted (band: self): source-write storage and chat projection landed. Starter reproduced 74 passing tests. T8 owns remaining exclusion and pause boundaries and missing restart and busy/stopped fixtures.
- 2026-12-04 — Choice: T7, session shape: use consultation_supported and expose a restart_required reason for legacy sessions to the hub caller.
- 2026-12-04 — Choice: T7, discovery result: return exact thread and session IDs instead of internal records.
- 2026-12-04 — Choice: T7, lead order: break creation-time ties by session array order and exclude waiting and pending sessions.
- 2026-12-04 — Choice: T7, machine matching: coalesce registrations of the same local name when resolving the hub alias.
- 2026-12-04 — Choice: T7, cases: group discovery and authentication into two tests.
- 2026-12-04 — T7 accepted (band: self): pure eligibility and matched-secret identity landed. Starter reproduced 64 passing tests.
- 2026-12-04 — Choice: T8, handoff boundary: suppress entry and exit of a persisted handoff operation so copied history remains a baseline.
- 2026-12-04 — Choice: T8, fixtures: grouped boundary assertions in State and used sequential isolated hub restart for retention.
- 2026-12-04 — T8 accepted (band: self): canonical Done, unopened stub and pause episode boundaries; verified 76 passing tests including restart and busy/stopped history.
- 2026-12-04 — Choice: T3, read state: share a JSON array of seen notice IDs per assistant thread in localStorage.
- 2026-12-04 — Choice: T3, notice row: use local short date and time and link only a verified source ID.
- 2026-12-04 — Choice: T3, browser fixtures: route typed notice items, with sixty history entries and stopped-to-busy transitions in each view.
- 2026-12-04 — Choice: T3, integration: require a structured source item, use the sticky header edge on initial reveal, and mark visible rows after resize.
- 2026-12-04 — T3 accepted (band: self): worker browser run passed 88. Starter rerun had one existing configuration-wait assertion time out; its isolated Chromium and Firefox rerun passed. Both new notice tests passed in both browsers after integration.
- 2026-12-04 — Choice: T6, retry fixture: clear the mock hub account cache to model a fresh status observation before the second preflight.
- 2026-12-04 — Choice: T6, quiet fixture: drive direct escalation using a persisted worker with an ended starter.
- 2026-12-04 — Choice: T6, ended-session annotation: tag both worker and lead ended needs.
- 2026-12-04 — T6 accepted (band: self): producer tags and preserved repeated preflight cards verified by 236 passing tests. T9 adds integrated notice assertions against those real transitions.
- 2026-12-04 — Choice: T5, guide organization: group notice types under one indexed FAQ and project consultation under another.
- 2026-12-04 — Choice: T5, guide wording: distinguish automatic notices from assistant-authored replies.
- 2026-12-04 — T5 accepted (band: scout): guide questions, router entries, remapped source links and all 11 index anchors checked. Starter will rerun the line map after consultation delivery merges.
- 2026-12-04 — Choice: T4, waiters: keep active requests in a per-hub map with an injectable timeout for fixtures.
- 2026-12-04 — Choice: T4, unresolved target: cancel on intervening settings writes while project identity is unresolved.
- 2026-12-04 — Choice: T4, legacy result: return unavailable with restart_required for an already-running lead with old instructions.
- 2026-12-04 — Choice: T4, delivery text: place the target project and machine on separate labeled lines followed by the scoped question.
- 2026-12-04 — Choice: T4, stored queue: omit consultation sends from sent history and drop expired queue entries when delivery next examines them.
- 2026-12-04 — Choice: T4, privacy projection: apply public queue filtering to both session/chat projections and the common response serializer.
- 2026-12-04 — Choice: T4, fixtures: combine fake-machine HTTP paths with direct hub lock and deadline controls. T5 owns the router entry.
- 2026-12-04 — Choice: T4, final integration: cap questions at 16 KiB of UTF-8, keep style trailers out of consultation turns, and recheck expiry after the last asynchronous eligibility lookup before submit or reply.
- 2026-12-04 — Choice: T9, hub fixture: combine ordinary, permission, startup, replay and quiet assertions with real production paths.
- 2026-12-04 — Choice: T9, wait fixture: switch actual provider/model settings and seed a stale estimate before retry.
- 2026-12-04 — Choice: T9, Done fixture: use the isolated hub and fake gh for member Done and merge-polling assertions.
- 2026-12-04 — Choice: T9, package fixture: use the abandoned completion case for notice absence.
- 2026-12-04 — Choice: T9, usage fixture: run pause episodes for both providers in the existing no-alternate-account test.
- 2026-12-04 — Choice: T9, mutation fixture: change the Done reason in a scratch test copy.
- 2026-12-04 — T4 accepted (band: self): authenticated, scoped consultations and cancellation landed. The starter's integrated assistant, project-lead and protocol check passed 168 tests, including expiry during final eligibility lookup.
- 2026-12-04 — T9 accepted (band: self): hub producer assertions landed. The integrated five-file check passed 249 tests.
- 2026-12-04 — Choice: T10, pause detection: use accepted sent history addressed to the lead. The starter treats delivery exactly at the deadline as resumed because the normal delivery gate allows it.
- 2026-12-04 — Choice: T10, fixtures: drive a Gemini lead without an alternate, expire the stored limit without waiting, and exercise both an expired-but-unreleased extension and accepted delivery.
- 2026-12-04 — T10 accepted (band: self): new pause after resumed delivery and unchanged episode before delivery. Integrated switch tests passed 14.
- 2026-12-04 — Choice: T11, guarded write: return null for declined guarded saves and otherwise preserve the existing save result.
- 2026-12-04 — Choice: T11, admission recheck: verify active assistant and newest eligible lead before commit, and finish an active ineligible request as unavailable.
- 2026-12-04 — Choice: T11, fixture: make the destination ready so it could submit if the queue write erroneously passed.
- 2026-12-04 — T11 accepted (band: self): blocked settings writes cannot admit a consultation after its deadline.
- 2026-12-04 — Choice: T12, fixture: retain the expired request in the active map and assert the persisted intermediate queue and submitted message.
- 2026-12-04 — T12 accepted (band: self): obsolete auto-group and expired consultation entries are skipped in one delivery pass.
- 2026-12-04 — Choice: T13, fixture: pause a real machine start with an older supported lead present and test false and absent legacy capability markers.
- 2026-12-04 — T13 accepted (band: self): a lead still launching reports unavailable without a restart reason.
- 2026-12-04 — Choice: T14, queue publication: use a narrow guard at atomic rename. The starter preserved the unguarded writer's return behavior and successful-path cleanup.
- 2026-12-04 — Choice: T14, fixture: hold the staged write for an unready destination and spy on delivery to distinguish queue publication from immediate cleanup.
- 2026-12-04 — T14 accepted (band: self): publication rechecks the deadline after asynchronous staging. Fifteen consultation checks passed after integration.
- 2026-12-04 — Choice: T15, fixture: delay the assistant response to populate the inactive popup and inspect stored notice IDs before and after scrolling.
- 2026-12-04 — T15 accepted (band: self): only rows visible after switching and scrolling are marked. Four targeted Chromium and Firefox cases passed.
- 2026-12-04 — Choice: T16, result tag: recognize multiple JSON escape backslashes before the closing quote in nested wrapper formats.
- 2026-12-04 — Choice: T16, correlation: flatten arrays with the existing result text helper while retaining object input serialization.
- 2026-12-04 — Choice: T16, fixture: use the captured Codex content-wrapper format, including intervening calls, and independently tag a long uncorrelated result.
- 2026-12-04 — T16 accepted (band: self): captured-format privacy reproduction and Codex step tests passed.
- 2026-12-04 — Verification attempt 4: all approved targeted checks and the captured privacy reproduction passed. The remaining finding required delaying an already-started atomic rename across expiry. Accepted as a rare path after confirming the expired entry was private and never submitted.
- 2026-12-04 — Choice: T17, project removal fixture: check machine/path scoping and cleanup after a later failure together.
- 2026-12-04 — Choice: T17, pending discovery: retain existing admission checks for requests that have yet to resolve a project.
- 2026-12-04 — T17 accepted (band: self): the removal path invalidates matching consultations synchronously. All 16 removal tests and 15 focused consultation tests passed.
- 2026-12-04 — Verification attempt 5 passed at `2793973f5cb5d5604686dc2be199301749521e6a`. The full rerun had only eight failures reproduced on the comparison commit. One new rare path was accepted during verification.
