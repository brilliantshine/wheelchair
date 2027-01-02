# `viewer/` — the graph viewer: a Node server and the browser pages it serves

Owned by [the repo root](../AGENTS.md). Started by an agent turn, never read as guidance.
The graph format and the drawing rules live in `protocol/artifacts.md`; nothing here carries
its own copy of them except the few constants named below.

The organizing idea: **the server is the one place graph validation and layout live, and
an agent's write is held to a stricter contract than a person's.** Pages only render and
send edits; a rule that decides whether a graph is accepted belongs in `server.js`, never
in a page. When a lead posts a graph card, `app/card.js` reuses `server.js`'s validator and
layout pass to write canonical positions in place for unpositioned or stacked graph files
inside `docs/plans/<plan>/(artifacts|graphs)`.

| File | Role |
|---|---|
| `server.js` | The whole server, with no runtime dependencies: routes, token and remember-cookie auth, graph validation, the layout pass, the app-hub glue, the agent-write contract, the lock and registry kept under the cache root. Its header comment is the route and error-code list |
| `app/rounds.js` | Round boundaries, current cards and sessions, earlier rounds and frozen facts. |
| `app/round-start.js` | Round admission, saved next rounds and lists, activation and finishing. |
| `app/base-switch.js` | The hub half of switching a running thread to another base: the pending switch, the pull request's base, refusals and saving the new base. |
| `app/branch-name.js` | Decides and settles a new thread’s branch name and keeps its naming state private. |
| `app/tool-cli.js` | Agent CLI commands to create, list, check and run folder tools. |
| `app/multi-repo.js` | Shared multi-repo identities, validation and primary-repo helpers. |
| `app/state.js` | Hub-state paths, atomic JSON writes, per-file transaction queues, thread persistence written as compact one-line JSON, and session-brief compaction (`compactThread`, `sweepSessionBriefs`, `readSessionBrief`, `deleteThread`). `readSentBody(id, entry)` loads an offloaded `sent` body; ended sessions' full steps and turns go to the `threads/<id>.sessions.jsonl` sidecar, read with `readSessionHistory(id)`. `allThreads()` and `threadSnapshot(id)` serve shared, deep-frozen records from a bounded, stat-checked cache; `pollingThreads()` and `pollingThread(id)` serve compact identity-checked projections, and `withListUpdate()` bounds list-triggered authoritative updates. Code that mutates or saves reads with `thread(id)` (or clones the one record). |
| `app/helper-recovery.js` | Exact-launch roster evidence, private stopped helper messages and drafts, custody, reminders, authenticated settlement and recovery status. |
| `app/session-briefs.js` | Private content-addressed session brief storage outside `threads/`, also holding large hidden `sent` bodies offloaded by `compactRecord` (which also drops duplicate `visible_text` and trims old ended sessions into the sessions sidecar); fallback titles, and compaction of finished, non-recoverable session payloads. |
| `app/thread-work.js` | Write-driven per-work-kind thread ID index for frequent scheduled hub ticks and hot callers (`aside_pump`, `aside_cancel`, `archive_operation`, `private_secret`, `queue_retry`, `quiet_check`, `project_follow_reconcile`, `project_schedule`, `live_restart`, `post_verify_cancel`, `non_archived`, `waiting_on_parent`, `limited_live`, `waiting_command`, `merge_watch`, `package_merge_watch`, `package_reconcile`, `package_reconcile_pending`, `retry_waiting`, `maybe_active`, `project_lead_stop`, `has_live_session`). The `queue_retry` index includes native usage-limit candidates; placement preview checks quota room without reserving it. `snapshotsFor(hub, kind)` returns the snapshots in one bucket whose predicate still holds, so a job reads only those thread files. |
| `app/archive-confirmed.js` | Browser Archive admission, private operation and queue history, shared cleanup dispatch and write fences, exact machine receipts and retry scheduler, and public warnings and cleanup status. |
| `app/message-start.js` | Ordinary non-lead message start confirmation, durable attempt identity, proof settlement, retry timing, private stall reports and acknowledgement. The queue and first-delivery effects live in `app/sessions/queue.js` and `app/sessions/deliver-legacy.js`. |
| `app/machine-client.js` | The authenticated client for machine-service routes, native-only launch routing and receipt checks, JSON status and body pass-through. |
| `app/comparison-media.js`, `app/comparison-results.js`, `app/comparison-rounds.js`, `app/comparison-delivery.js`, `app/chat-comparisons.js` | Exact mockup bindings and published media, private result identity, planned verifier roster, atomic admission and receipts, and allowlisted chat projection. |
| `app/comparison-workflow.js`, `app/comparison-fallback.js`, `app/comparison-publication.js` | Bind and retire planned verification attempts, record provider fallback, register selected reports, and authorize machine checkpoint proof and pair checks. |
| `app/report-lookup.js`, `app/comparison-recovery.js`, `app/comparison-replacement.js` | Durable private report lookup, exact historical status and read access, and recovery launch reservation and settlement. |
| `test/app-comparison-{delivery,fallback,launch,launch-integration,publication-integration,results,rounds,verifier-delivery,workflow,workflow-integration}.test.js`, `test/app-comparisons.test.js`, `test/card-comparisons.test.js` | Focused comparison admission, launch, identity, roster, media and CLI fixtures. |
| `app/completion-merges.js` | Completion snapshots and attribution of merge evidence. |
| `app/polling.js` | Pure compact thread projections for read-only polling routes; ordered history is reduced to public output and derived facts. |
| `app/status.js` | Canonical thread status, action needs, working state and finished boundaries. |
| `app/cards.js`, `card.js` | Hub card handling, including hidden `resolve` and `retract` cards, and the agent-side card validator/CLI. |
| `app/card-admission.js`, `done-rows.js` | Which cards the assistant and project leads may not post, and matching a pressed `done` row to its saved text. |
| `app/card-press-requests.js` | Press handlers for `reach` and `permit` cards, moved out of `threads.js`. |
| `app/stub-append.js` | Shared append helper for adding text to an unopened stub idea (`cards.js` and `linear-setup/runner-rows.js`). |
| `app/lead-recipient.js` | Same-thread delivery to the thread's active lead (including leads that took over by account succession) and designer feedback eligibility. |
| `app/succession.js` | Lead account succession: attempt reservation, candidate preparation and fence, atomic promotion, the initialization gate, gated recovery and Restart, Archive/Freeze cancellation, and the handoff context. |
| `app/succession-policy.js` | Pure succession policy: usage trigger, receipt capability, approval hold and successor choice. |
| `app/history.js` | Ordered readable thread history (user messages, lead replies, card decisions) with an opaque cursor, served by `wc.js session history`. |
| `app/private-secrets.js` | Durable private request admission, broker reconciliation, run-local status notices and the archive/handoff gate. |
| `app/peer-log.js` | Peer message limits, durable cross-thread forwarding, log retention and held-queue cleanup. |
| `app/peers.js` | Same-machine peer and linked-thread discovery and lead summaries. |
| `app/native-activity.js` | Short-lived runner activity from the existing machine roster for agent status and queue warnings. |
| `app/delivery-checks.js` | Hub idle verdicts, queue and screen stall detection, safe cancellation and reports to the quiet ladder. |
| `app/delivery-status.js`, `app/retry-delivery.js` | Private delivery evidence, queue status projection and the authenticated retry handler; the page shows a queue count and an available retry action. |
| `app/quota-pending.js` | Durable pending quota evidence, exact launch holds and background attribution. |
| `app/sessions.js` | The only entrance to session modules from outside the folder. |
| `app/wc.js` | Agent-side CLI, including `wc.js git` and `wc.js screen`. |
| `app/sessions/agent-requests.js` | Requests agents make about other agents. |
| `app/sessions/applied-trace.js` | Log when an event was applied. |
| `app/sessions/deliver-enrolled.js` | Sends with a saved receipt. |
| `app/sessions/deliver-legacy.js` | Sends without a saved receipt. |
| `app/sessions/deliver.js` | Send the next waiting message. |
| `app/sessions/delivery-gates.js` | Decide whether a message may be sent now. |
| `app/sessions/delivery-wakes.js` | Run sends outside the thread lock and wake waiting messages. |
| `app/sessions/event-continue.js` | The signal to go on to the next step. |
| `app/sessions/event-finish.js` | Prompts, bookkeeping, save and deliver. |
| `app/sessions/event-intake.js` | Load, check and classify an event. |
| `app/sessions/event-limits.js` | Readings and usage limits. |
| `app/sessions/event-turns.js` | Failed, ready and ended turns. |
| `app/sessions/event.js` | Run the steps for one agent event. |
| `app/sessions/follow-up-prompts.js` | Text of automatic follow-ups, and which waiting messages are pinned. |
| `app/sessions/manual-retry.js` | Retry a message or agent check when the user asks. |
| `app/sessions/message-watch.js` | Check that a sent message really started a turn. |
| `app/sessions/placement.js` | Choose the provider, account, model and effort. |
| `app/sessions/public-view.js` | What the browser may see of an agent and its waiting messages. |
| `app/sessions/queue-retries.js` | Retry waiting messages on a timer. |
| `app/sessions/queue.js` | Add, take back and restore waiting messages. |
| `app/sessions/quota-pools.js` | Tell which quota pool a start uses. |
| `app/sessions/readiness.js` | Decide that an agent is ready or idle. |
| `app/sessions/reconcile.js` | Restore threads after an app restart. |
| `app/sessions/reports.js` | Pass a helper's report to whoever started it. |
| `app/sessions/roster-poll.js` | Notice agents that ended. |
| `app/sessions/send-now.js` | Send now, and moving a message to the front. |
| `app/sessions/session-lookup.js` | Find an agent in a thread by name. |
| `app/sessions/start-checks.js` | Rules for who may start what, and how a waiting start is recorded. |
| `app/sessions/start-request.js` | Build a start and send it to the machine. |
| `app/sessions/start-resume.js` | Resume a start the machine never answered. |
| `app/sessions/start-split.js` | Starts that draw on a split quota. |
| `app/sessions/start.js` | Start an agent. |
| `app/sessions/stop.js` | Stop an agent and tell its starter. |
| `app/sessions/switching.js` | Move an agent to another account. |
| `app/sessions/tool-status.js` | Record project tool problems and their card. |
| `app/sessions/turns.js` | Begin and end a turn, and record its steps and thinking. |
| `app/sessions/usage-holds.js` | Hold messages at a usage limit and release them. |
| `app/sessions/verifier-recovery.js` | Open, settle and recover verification rounds. |
| `app/sessions/waiting-starts.js` | Retry starts that are waiting. |
| `app/sessions/work-reads.js` | Read a thread for background work. |
| `app/launch-admission.js` | Coalesces authorized launch attempts, bounds receipt waits, and records launch timing by hop. |
| `app/planning.js`, `app/planning-contract.js` | The remote single-project fixture covers a native lead retrieving and closing a draft and approved sub-lead receipts on both transports, including a native worker reporting a committed task. `test/app-planning-remote-single.test.js` covers pinned multi-repository drafts, pinned verifiers, missing verdicts, early delivery and replacement races. Background planning assignments (a sub-lead with `purpose: planning`): admission and slot, placement and launch outside the thread lock and their reconciliation, stop, supersede, archive and exact retirement, the private result, lead notices and adoption after a lead is replaced. The contract file holds the result limits and notice marker shared with `card.js` and the public projections. |
| `app/follow-through.js`, `app/follow-through-consent.js` | Confirmed lead requests, bounded follow-through after accepted turn end, and linked consent, disposition and restart policy. |
| `app/follow-through-publication.js` | Trusted follow-through transcript attribution, private input visibility and public projection filters. |
| `app/follow-up-children.js` | Durable child reservation, approved board placement, and publication checks for scoped follow-ups. |
| `app/typing.js`, `app/typing-transfers.js` | Bounded manual typing admission, exact Archive fencing, and transferred-attempt custody; the machine owns pane arbitration and receipt identity. |
| `app/native-control.js` | Native lead status, command and helper tool reviews, turn keys, saved interruptions and retries. `test/app-native-pilot.test.js` covers mixed and fully native child delivery and local takeover. `test/app-native-history.test.js` covers the isolated stream-JSON lead. `test/app-native-special.test.js` covers native assistant, project lead, consultation, researcher and follow delivery. |
| `app/turn-input.js` | Native open-turn input admission, helper report classification, and report notices to the running turn. |
| `app/lead-input.js` | Lead input enrollment, queue receipts, original-session reconciliation, and delivery holds used by Archive and Handoff. |
| `app/lead-recovery.js` | Protected GPT lead downgrade detection, durable switch replay, submission boundary reconciliation, and the recovery hold; a failed recovery is reported to `quiet.js`. |
| `app/signin-requests.js` | Waiting-lead sign-in request persistence, local/selection reconciliation, card text refresh and terminal cleanup. |
| `app/stall-reasons.js` | Retired stall-card reason codes shared by recovery and notice filtering. |
| `app/quiet.js` | The recovery ladder on the queue retry timer: private stall reports, inactivity-guarded helper stops, recovery reminders, idle-lead reminder, old-card cleanup and Restart lead card timing. |
| `app/auto-merge.js` | The opt-in auto-merge run after a `check` card is accepted: gates, GitHub readiness re-check, the exact-head REST merge, the attempt record per head and the "Not merged automatically" `needs` card. |
| `app/harness-update.js` | Scheduled agent program updates, idle checks and update state. |
| `app/auto-update.js` | Hub-side auto-update controller: active-turn detection, machine-service delegation, boot-commit restart verification, periodic scheduler, and idle follow-through. |
| `app/background.js` | Shared appearance metadata, bounded authenticated image requests, immutable image storage, revision checks and cleanup, both through the settings file queue; one hub writer per state directory. |
| `app/theme.js` | Shared theme settings (`mode`, `preset`, `accent`, `custom` themes, `revision`), strict validation, revision-checked updates and `GET`/`PUT /settings/theme` routes through the settings file queue. |
| `pages/background-format.js` | Pure bounded image-container validation and GIF loop normalization shared by hub and local previews. |
| `pages/thread-list-rules.js` | Pure project order, counts and package classification used by both list pages through `threads.js`; also imported by Node tests. `threads.js` owns index jumps, selection and package disclosure. |
| `pages/branch-picker.js`, `pages/branch-picker.css` | The branch list and create form shared by New thread, Projects settings and the thread page. |
| `pages/message-send.js` | Shared thread and popup message receipts. Reuses the unresolved send's ID across retries, including reload in secure contexts with tab storage. |
| `pages/project-lead-draft.js` | Revisioned IndexedDB project-lead draft store shared by browser views, with serialized edits, files, send captures and take-back recovery. |
| `app/report-filter.js`, `test/report-filter.test.js` | Report text filtering and its focused tests. |
| `app/problem-report.js`, `test/problem-report.test.js` | Report gathering, machine requests, filtering and integration tests. |
| `pages/problem-report.js`, `pages/problem-report.css`, `pages/browser-errors.js`, `test/problem-report.spec.js` | Report dialog, browser error capture and browser tests. |
| `pages/credential-guard.js` | Recognized credential patterns shared by browser draft guards and hub ingress validation. |
| `pages/private-entry.js` | Pure strict HTTPS origin parser and origin-scoped per-machine browser storage helper for private entry enrollment. |
| `pages/background.js`, `pages/background.css` | Saved appearance renderer, token-scoped local preview ownership, Settings editor and opaque content surfaces; signed-in top-level pages only. |
| `pages/theme-palette.js` | Pure dual-environment curated theme presets (dark + light), custom theme surface derivation from five core colors, WCAG 2.1 contrast derivation and checks, and spinner SVG generation. |
| `pages/theme.js` | Synchronous pre-paint theme bootstrap (built-in and custom themes), monotonic revision gate, `localStorage` cache of the full theme including custom themes, OS `prefers-color-scheme` and hub polling sync, and preview token ownership. |
| `pages/theme-editor.js` | Settings → You Theme editor UI, saved custom themes and the inline Custom Theme Creator (create, edit, delete), live preview draft state, hex validation, low-contrast control safeguard, and revision-checked save/conflict handling. |
| `app/settings.js` | The Settings store (`settings.json` in the hub state dir), templates and writing style, the `role_layers` text sent at session start, and the style preview; models are read and written only through `codex/model.sh`. |
| `app/asides.js` | Aside records, prompts, turn lifecycle and graph handling, and the shared cancellation sweep used by export and legacy Archive. |
| `app/handoff.js` | Thread handoffs: the export format and validator, including v7 Linear binding and local preview, history text, export eligibility and the frozen guard, per-attempt export staging and exact publication, the handed-off banner, Download again and the `handoffs/` start-up sweep. |
| `app/handoff-groups.js` | The version 5 handoff projection of mockup replies, agreements and read-only approval questions: export allowlist, strict import validation, pre-claim conflict check and idempotent restore. |
| `app/handoff-ops.js` | Handoff operations (Create, Advance, Undo): the saved operation record, pre-claim checks, claims, Retry and Cancel, Archive ownership settlement and scoped reopen, the Linear issue-link reservation and durable pickup receipt before lead resume, and the cancelled-claim revoke list and sweep. |
| `app/handoff-import.js` | `POST /threads/import`: validation, repository, branch and stage checks, Linear workspace admission and proof for v7, and the outcome table that opens, creates or advances a thread. |
| `app/documents.js` | Plan document eligibility, listing and live reads. |
| `app/agreed-mockups.js` | Parses explicitly agreed legacy mockup sets from plan Markdown. |
| `app/gallery.js` | Mockup gallery versions, publication (including designer replies with caption, notes and reply target), recovery, agreement acceptance, and the public projection of replies, approvals and per-screen source versions. |
| `app/gallery-built.js` | Finds each gallery screen’s newest paired built picture for chat and compact projections. |
| `app/gallery-approval.js` | Exact mockup approval: admits a question carrying a frozen ordered set, and the `agree` and `restore-agreed` transitions that make an approved set current. |
| `app/mockup-files.js` | Authenticated mockup member resolution from stored cards and thread checkout metadata. |
| `app/remote-plan.js` | Remote document reads and background discovery cache. |
| `app/zip.js`, `app/html-download.js` | Stored ZIP creation and inert HTML download transformation. |
| `app/assistant-notices.js` | Derives persistent assistant notices from qualifying source-thread changes and maintains the write-driven `NoticeIndex`. |
| `app/consultation.js` | Project lead consultation requests, admission, delivery and replies. |
| `app/assistant.js` | Assistant setting visibility, thread lifecycle and page status, and the shared `special` check for conversation threads. |
| `app/boards.js` | Per-project kanban board store, groups, lane and group placement, and lifecycle hooks. |
| `app/project-lead.js` | Project lead lifecycle, status, canonical project and generation admission, and stopping current or retired sessions. |
| `app/project-lead-memory.js` | Project lead memory reads, revision-checked writes and source resolution shared by the browser and agent actions. |
| `app/project-memory-proof.js` | Validates the delivered human input and current machine turn before applying a chat correction. |
| `app/project-lead-fence.js` | Orders project-lead actions against removal before either takes ordinary project or thread locks. |
| `app/project-follow.js` | Same-project follow membership and generations, the source fact journal, durable intake, and recent activity reads. |
| `app/project-follow-delivery.js` | Private follow-update delivery through the lead queue, exact receipt reconciliation, and chat delivery status. |
| `app/project-follow-recovery.js` | Follow-update recovery ownership, confirmed replacement, and saved user input through the Resume chat action. |
| `app/project-lead-attachments.js` | Scoped project-lead upload registry, reference resolution, delivery trailer formatting, and public chat attachment projection. |
| `app/project-schedule.js` | Project-lead schedule records, timing, run delivery and settlement, cancellation and public rows. |
| `pages/project-schedule.js`, `pages/project-schedule.css` | Scheduled list, editing and cancellation shared by the project-lead page and pop-up. |
| `app/project-delegation.js` | Active thread delegations on a project lead: target finishes, boundary notes, stop/retirement lifecycle, `PAIR_LIMIT` budget helpers, and public/cache projections. |
| `app/package-completion.js` | Current merge evidence and reopened work for owned package members. |
| `app/packages.js` | Package roadmap, member actions, and durable finish reconciliation after Archive and handoff ownership settle. |
| `app/project-lead-actions.js` | Project lead action authorization, project-scoped reads and writes. |
| `app/project-lead-linear.js` | Project lead Linear setup read and save actions and `linear-create-ask`. |
| `app/project-lead-overview.js` | Bounded native project-lead thread overview: waiting cards, stub context, and recent chat only from a valid existing chat cache entry. |
| `app/project-lead-handoffs.js` | Durable project-lead file handoff operations, machine copy dispatch, pair-limit reservations, and target queue/receipt recovery. |
| `app/project-lead-attachment-history.js` | Paginated project-lead sent-attachment history lookup and trusted reference resolution across current and spilled turns. |
| `test/project-lead-handoffs.test.js`, `test/project-lead-attachment-history.test.js` | Focused project-lead handoff transaction, reservation, and attachment-history lookup fixtures. |
| `app/assistant-actions.js` | Personal assistant action authorization, reads and writes. |
| `app/chat.js`, `threads.js`, `views.js` | Transcript tail proof and chat assembly, thread lifecycle, and view data. |
| `app/chat-cache.js` | Conditional `/chat` response variants and cache, dependency proof validation, and public JSON privacy filtering (`serializeChatJson`); search bypasses response caching. |
| `app/chat-search.js` | Literal phrase matching and bounded excerpts for public compact history search. |
| `app/chat-mockups.js` | Public chat projection of mockup design replies and exact approval questions: stable group rows, ordered preview ids, reply-target resolution and the private-field filter. |
| `app/compact.js`, `app/chat-sent.js` | Compact timeline paging, search candidates and revisions (design replies and approval rows stay unsplit across pages, targets resolve before slicing), durable sent input reuse, and indexed transcript receipt reconciliation. |
| `app/chat-notices.js`, `app/chat-encoding.js` | Assistant chat notice discovery and deltas, plus negotiated chat JSON encoding and representation-specific validators. |
| `app/live-restart.js` | Durable live-lead restart state machine, eligibility, attempt projection, delivery holds, and reconciliation. |
| `app/linear-board/store.js` | Per-project Linear board settings, links, issues, changes, problems, automatic-update records (`entry.updates`), `trackedIssues` and `unstartedPart`. |
| `app/linear-board/match.js` | Pure lane, state, category, label and finish-state matching. |
| `app/linear-board/sync.js` | Full reads (including `trackedIssues` without board placement) and watcher events for Linear boards, including persisted assignment observations for handoff offers. |
| `app/linear-board/changes.js` | Queued board changes, issue finish/cancel/reopen wishes, settlement, retry and dismissal. |
| `app/linear-board/actions.js` | Linking, creating (`reserveCreate` shared with automatic creation), moving, assigning, taking on issues issue-link reservations during handoff, and refusing Link/Start on unstarted parts. |
| `app/linear-board/index.js` | Board service entry, settings (including `new_issues` and `new_issues_team`), searches, issue projections and recipient handoff discovery. |
| `app/linear-board/routes.js` | Linear board HTTP routes and validation, including sender and recipient handoff actions. |
| `app/linear-handoffs.js`, `app/linear-handoff-context.js`, `app/linear-handoff-publication.js` | Sender offers and durable transfer journal, live Linear context, exact-byte attachment publication and cancellation. |
| `app/linear-handoff-recipient.js`, `app/linear-handoff-receipts.js` | Recipient discovery and pickup checks, authenticated attachment proof, and durable pickup receipts corroborated by native Git evidence. |
| `app/linear-updates/index.js` | `hub.linearUpdates`: automatic Linear issue creation, status comments, key moments, rewording, finishing/reopening, reminders and `session list` state. |
| `app/linear-updates/steps.js` | Pure step selection and fixed wording for status, key-moment comments, descriptions and suffixes. |
| `app/linear-updates/runs.js` | Scope checks, per-round run creation and link-change resets, and board lookup. |
| `app/linear-updates/outbox.js` | Outgoing comment and rewording queue rows, handover to `writes.add` and settlement. |
| `app/linear-updates/parts.js` | Package sub-issue reservation, cancellation of removed items, handoff on part start and missing-part reporting. |
| `app/linear-updates/card.js` | Acceptance of `issue` cards and clearing `blocked` on `done`. |
| `app/linear/index.js`, `app/linear/workspace.js`, `app/linear/projects.js`, `app/linear/attempts.js`, `app/linear/upgrade.js` | Linear service entrance, per-workspace services, project choices, sign-in attempts and earlier-layout upgrade. |
| `app/linear/registration.js`, `app/linear/signin.js`, `app/linear/routes.js` | Linear registration, stored sign-ins and settings routes. |
| `app/linear/client.js`, `app/linear/reads.js`, `app/linear/writes.js`, `app/linear/changes.js` | Linear transport and limits, reads, durable write queue and change checking and delivery. |
| `app/linear/notifications.js` | Read-only workspace mention polling, its activation boundary, saved cursor and connection fence. |
| `app/linear-comments/` | Workspace comment and mention routing, lead ownership and transfers, guarded replies and project routing notices. Regression fixtures for ownership, reply recovery, and scoped reads live in `test/linear-comment-authority.test.js`. |
| `app/linear-comment-delivery.js` | Authenticated lead actions, private notification queue and enqueue receipts, and delivery eligibility for legacy and enrolled sessions. |
| `app/linear/files.js`, `app/linear/file-handle.js`, `app/linear/attachments.js`, `app/linear/upload-plans.js` | Workspace-scoped file negotiation and transfer, signed PUT retry, authenticated downloads, and durable attachment writes. |
| `app/linear/resources.js`, `app/linear/refusals.js`, `app/linear/route-errors.js` | Shared Linear resource validation and lookups (`label`, `team`, `state`, `project`), refusal sentences, and HTTP error mapping. |
| `app/linear-setup/store.js`, `app/linear-setup/items.js`, `app/linear-setup/labels.js`, `app/linear-setup/edits.js`, `app/linear-setup/issues.js`, `app/linear-setup/states.js`, `app/linear-setup/upkeep.js`, `app/linear-setup/view.js` | Linear setup job store (`linear/setups.json`), row rules, derived labels, edits, open-issue search, state transitions, list upkeep and page projection. |
| `app/linear-setup/runner.js`, `app/linear-setup/runner-labels.js`, `app/linear-setup/runner-rows.js`, `app/linear-setup/runner-state.js`, `app/linear-setup/wake.js`, `app/linear-setup/notice.js` | Setup runner (labels, creates/links/leaves, merges, drops), lead wake and restart cycles, and system `needs` notices (`reason: 'linear_setup'`). |
| `app/linear-setup/creations.js`, `app/linear-setup/creations-run.js`, `app/linear-setup/routes.js`, `app/linear-setup/index.js` | `linear_create` card ask/press/runner, setup HTTP routes (`/wheelchair/api/linear-setup`), and service entry. |
| `app/routes.js`, `hub.js`, `API.md` | App HTTP dispatch, including Project tools forwarding, module composition, and the page-facing JSON contract. |
| `app/names.js`, `agents.js` | Lead name allocation and the public agent tree and machine reachability view. |
| `app/internal-agents.js` | Private provider child lifecycle and retention, with the opaque Internal tile projection used by the Agents tree. |
| `app/providers.js` | Hub provider names, CLI mappings and labels, built from the connector manifests in `connectors/` (the user-facing names are Claude, GPT, Antigravity, Kimi Code and OpenRouter; provider ids and CLIs are in `connectors/README.md`). |
| `app/harnesses.js` | Harness status, placement eligibility and first-run checklist. |
| `app/agy-catalog.js` | Authenticated Antigravity target model discovery, per-machine cache and Models options. |
| `app/agy-admission.js` | Fixed-target Antigravity model and quota checks for launches, restart and asides. |
| `app/agy-placement.js` | Antigravity entry selection and eligibility for the placement ladder and lead reserve. |
| `app/start-problems.js` | Definite native start problems, skip notes, waiting text and the system start-problem card. |
| `app/harness-update.js` | Provider update requests, job state and retry of waiting starts. |
| `app/balancer.js` | Provider and account placement, constraints and waiting decisions. |
| `app/usage-poll.js` | Account usage polling, including live weekly forecast probes, and machine selection. |
| `app/usage.js` | Account usage persistence, machine sign-in state, forecasts and ranking. |
| `app/agy-usage.js` | Third-party Antigravity quota readings, history and holds scoped to a machine and sign-in generation. |
| `app/ready.js` | The Ready check before Start building: each machine reachable, on the hub's commit, and its CLIs logged in. |
| `index.html` | The graph page, at `/wheelchair/?path=<graph>`; `/wheelchair/` with no path redirects to the app's Threads page. Holds the second copy of the box and group size constants the server's layout reserves room for |
| `doc.html`, `doc.js` | The plan document page, read from a plan's `docs/plans/<slug>/`; its Markdown renderer is the shared `pages/markdown.js` |
| `pages/settings-categories.js`, `pages/linear-settings.js`, `pages/linear-settings.css`, `pages/linear-return.html`, `pages/linear-return.js`, `pages/linear-common.js`, `pages/project-linear.js`, `pages/project-linear.css` | Settings categories, Linear workspace list, project settings, shared page handling and sign-in return. |
| `pages/project-overflow.js` | Projects stage overflow controls, split out of `projects.js`. |
| `pages/picture-viewport.js` | Shared zoom, pan, bounds and external view state (`window.WCPictureViewport.attach`) for picture pages, image popups and mockup views; includes toolbar, wheel, drag, pinch, keyboard input and click suppression for spot comments. |
| `pages/diagram.js` | Inline artifact and mockup previews, legacy preview loading and spot comments. |
| `pages/mockup-html.js` | Prepares sandboxed mockup HTML, loads originals and tracks confirmed missing files. |
| `pages/mockup-layout.js` | Pure arrangement of screens on the All screens canvas. |
| `pages/mockup-board.js` | All screens canvas tiles, loading limit, selection and settling. |
| `pages/mockup-views.js` | Popup view and interaction choices, built picture selection and split lifecycle. |
| `pages/mockup-views.css` | Styles for popup views, controls and comparisons, plus chat card preview backgrounds and edges. |
| `pages/mockup-split.js` | Linked Built vs mockup viewports and built picture loading. |
| `pages/mockup-popup.js` | One sandboxed original (`window.WCMockupPopup.create`), its comment, stale-load guard, re-check, unavailable state and download actions; the views owner mounts it and `thread/mockup-overlay.js` owns the dialog. |
| `test/app-mockup-html.spec.js`, `test/mockup-layout.test.js` | Mockup HTML preparation and pure canvas layout tests. |
| `test/app-mockup-board.spec.js`, `test/app-mockup-views.spec.js` | Canvas and popup view behavior tests. |
| `test/app-mockup-split.spec.js`, `test/app-mockup-opening.spec.js` | Linked comparison and popup opening tests. |
| `test/helpers/mockup-popup.js` | Shared mockup popup browser fixture. |
| `pages/image-popup.js`, `pages/image-popup.css` | The image popup (`window.WCImagePopup.attach`): attached and sent images in threads, Files, comparisons and the conversation pop-up open over the page in the shared viewport; Back closes it. `thread.html` loads it; `nav.js` waits for the page scripts, then loads missing helpers with the conversation pop-up elsewhere |
| `pages/picture-export.js` | The picture page's PNG export: a graph cloned from the graph viewer's SVG (pan/zoom removed, bbox plus 24 px margin, computed styles inlined) and form drawers on a canvas, 2x capped at 8192 px, saved via a blob URL |
| `pages/file.html`, `file.js`, `file.css` | The sent-file preview page at `/wheelchair/app/file?thread=&file=`: Markdown through `renderMarkdown` (external links only), other text in a `<pre>`, "Too big to preview" past 2 MiB; `file.js` also exposes `window.WCFilePreview.previewable(name, size)` and `.href(thread, stored)` for the thread page |
| `pages/board-linear.js` | Linear issue cards, notes, banners and dialogs on the board, including pickup, return and access checks. |
| `pages/board-linear.css` | Linear board card and dialog styles. |
| `pages/project-linear-board.js` | Project settings for following Linear issues and matching lanes. |
| `pages/linear-setup.js`, `pages/linear-setup.css`, `pages/linear-setup-editor.js`, `pages/linear-setup-progress.js`, `pages/linear-setup-proposal.js` | Linear setup page (`#linear-setup`): proposal review, inline row editor, progress/paused/stopped/finished views. |
| `pages/linear-create-card.js`, `pages/linear-create-card.css` | Shared `linear_create` card renderer and styles for the thread page and conversation pop-up. |
| `pages/new.js` | New thread and handoff file import, including retaining a Linear file while the user connects the matching project workspace. |
| `pages/new-linear.js` | New thread from a Linear issue and take-on checks. |
| `pages/multi-repo-sheet.js` | Multi-repository project creation and editing sheet shared by New thread and Projects. |
| `pages/project-board.js` | Projects page Board tab: priority and topic views, group filters and management, lane and group controls, and thread links. |
| `pages/project-tools.js` | The Projects page's Settings tab: machine and project picker, unified active list of folder tools and `.mcp.json` servers, browseable built-in wheelchair tools catalog, custom tool form, keys list, save and remove-key calls, the Runs on Windows switch and its status line, and the Godot location controls. |
| `pages/aside.js` | Thread-page aside selection, panel, marks and list. |
| `pages/attachment-body.js` | Shared user-message attachment trailer split for chat rendering and search. |
| `pages/md.js` | Markdown renderer for chat and agent reports, and visible-text extraction shared with search. |
| `pages/archive-floor.js` | Local confirmed Archive receipt state shared by the thread page and thread list to fence stale reads of the same incarnation. |
| `pages/assistant-popup.js`, `assistant-popup.css` | The conversation pop-up: desktop floating button, mobile launcher mounted in the shared nav, sheet / side panel, chat items and cards for the assistant and, on a project thread's page or when a project is selected on the Projects page, that project's lead (a switch when both are offered; opening the lead side creates its record), unread dot per conversation (`wc-seen:<thread id>`, also written by the thread page); `nav.js` decides what a page offers from `GET /assistant` and `GET /project-lead` and never offers the conversation whose own thread page it is |
| `pages/voice.js`, `voice.css` | Browser speech recognition and synthesis behind swappable engines, `window.WCVoice`, composer mic and Mic on strip, the spoken-replies switch `thread/head.js` puts in the ⋯ menu, speech queue and Stop speaking, push-to-talk shortcut, card speech classification, and browser-local `voice-*` settings; loaded by `thread.html` and `settings.html`, and lazily by `nav.js` for the pop-up |
| `pages/project-lead-memory.js`, `pages/project-lead-memory.css` | Project memory review and correction on the full conversation, including search, repoll, and the revision used by an open editor. |
| `pages/` | The app's pages (threads, thread, doc, projects, agents, settings, terminal); `thread/navigation.js`, `thread.html` and `thread.css` own the responsive thread history search openers and panel, its request state and compact-row navigation; `thread/mockups.js`, `thread/gallery.js`, `thread/mockup-overlay.js` and `thread.css` also own the mockup surfaces: designer reply groups, the exact approval group on a question card, the Mockups popup frame (Open full size opens it; `mockup-views.js`, `mockup-board.js`, `mockup-split.js` and `mockup-popup.js` own its views) and the legacy gallery row, and `picture.js` still serves direct picture URLs and returns to a reply row or the popup; `projects.html`/`projects.js` implement Projects in place of the former `features.html`/`features.js` and load `multi-repo-sheet.js`, shared with `new.js`, for the multi-repo project create/edit sheet. Pages are served at `/wheelchair/app/<page>` behind the remember cookie; `/wheelchair/app/features` redirects to `/wheelchair/app/projects`; page polls go through `window.wcPoller` (defined in `nav.js`), which pauses while the tab is hidden; their scripts and styles are public assets under `/wheelchair/assets/pages/`. `agents.html`/`agents.js` show the lead sidebar, agent tree, side panel and bottom terminal panel. `term-view.js` is the terminal view (xterm, View only / Typing switch, mouse-report filter, scrollback history) that both the Agents panel and `terminal.html`/`terminal.js` mount. `threads.js` groups by machine plus normalized folder path (trailing slashes stripped) and pins the assistant's row and each project lead's row; `thread/thread-data.js` identifies assistant and project leads as plain conversation threads (`special`). `doc` opens a thread's MAP/IDEA/PLAN in the app (`doc.html`/`doc.js`/`doc.css`), and `markdown.js` is the Markdown renderer it shares with `doc.js` above, taking a link resolver and drawing ```` ```mermaid ```` blocks in the theme's colors |
| `pages/thread.js` | Thread page entry: imports and starts the feature modules in order. |
| `pages/thread/page.js` | Ids, elements, requests, small builders; imports nothing. No changing values. |
| `pages/thread/thread-data.js` | What the loaded thread says. Changing values: `data`, `sigs`. |
| `pages/thread/chat-view.js` | Which part of the chat is loaded. Changing values: `compactView`, `compactLatest`, `compactBehind`, `viewEpoch`, `navigationToken`, `olderRequest`, `timelineVersion`, `olderError`, `sourceNotices`, `sourceNoticeRevealed`, `sourceNoticeLimit`, `sourceNoticeRevision`, `sourceNoticeNext`, `sourceNoticeRequest`, `sourceNoticeVersion`, `noticeOpening`. |
| `pages/thread/navigation.js` | Search, jumping to an entry. Changing values: `searchGeneration`, `searchAction`, `searchSnapshot`, `initialHash`. |
| `pages/thread/layout.js` | Scroll place, sticky heights, jump buttons, side columns. Changing values: `decisionId`, `cachedThread`, `isPersonalAssistant`, `listCollapsed`, `applySideCollapsed`. |
| `pages/thread/composer.js` | Message box, files, sending. Changing values: `uploading`, `plUploadingId`, `plFailedIds`, `attachments`. |
| `pages/thread/drafts.js` | Paused and shared drafts. Changing values: `composerWarnEl`, `composerPaused`, `pausedSafeDraft`, `pausedLiveDraft`, `draftReady`, `plStore`, `plUnsub`, `plSnap`, `plBaseText`, `plInitPromise`, `plFlushPromise`, `plFlushNeeded`, `plSignalPromise`, `plSignalNeeded`, `plReconcilePromise`, `plReconcileNeeded`, `composerConflictEl`. |
| `pages/thread/messages.js` | Pending, send now, take back. Changing values: `pending`, `startError`, `takingBack`, `restoredTakeBacks`, `pendingRecoveries`, `sendingNow`, `matchedLegacyRows`. |
| `pages/thread/waiting-bubbles.js` | Messages not yet delivered, the delivery note, Retry and Resume chat. Changing values: `deliveryRetrying`, `resumingChat`, `queuedNoteSig`. |
| `pages/thread/head-menu.js` | Menu, Stop, verification, group. Changing values: `groupSaving`, `groupSeq`, `groupError`, `verifySaving`, `verifySeq`, `verifyError`, `menuOpen`, `stoppingTurn`, `stopError`, `headDirty`, `pointerDownInHead`, `pressedMenuAction`, `verifyRefocus`. |
| `pages/thread/head.js` | Header, handoff card. Changing values: `handoffState`, `handoffKey`. |
| `pages/thread/linear-handoff.js`, `pages/thread-linear-handoff.css` | Sender offer, exact-file review, approval and transfer status in the thread header. |
| `pages/thread/archive.js` | Archive confirmations and requests. Changing values: `archiveAsk`, `exportAsk`, `archiveRequest`, `archiveSending`, `archiveEpoch`, `archiveFocusHead`, `mergedArchiveAsk`. |
| `pages/thread/follows.js` | Followed threads, schedules, delegation bar. Changing values: `follows`, `followsLoaded`, `followsLoading`, `followsError`, `followsOpen`, `followsLoadedThread`, `followListSig`, `followStopping`, `followsSeq`, `schedules`, `delegationEpoch`, `delegationStopping`, `delegationStopError`. |
| `pages/thread/files.js` | Files panel, file links, Your copy. Changing values: `copy`. |
| `pages/thread/stub.js` | Saved idea and failed start forms. Changing values: `stubEditing`, `stubSaving`, `stubEditError`, `stubEditGen`, `stubBase`, `stubDraft`, `stubConflict`, `stubRecovery`, `stubFields`, `baseCard`, `baseRetrying`, `baseRetryError`, `ideaIssue`, `issueTimer`. |
| `pages/thread/lead-status.js` | Lead waiting or gone, helper strip. Changing values: `accountNames`, `leadStep`, `helpers`, `helpersSig`, `helpersFetching`, `helpersSeq`, `helpersOpen`. |
| `pages/thread/chat.js` | Drawing chat rows. Changing values: `seenCutoffKey`, `seenCutoff`, `humanDetails`, `itemSigs`, `chatRenderSeq`. |
| `pages/thread/voice-replies.js` | Voice playback and submission. Changing values: `voiceDrawnKeys`, `voiceHighWater`. |
| `pages/thread/private-entry.js` | Private credential entry. Changing values: `privateSecretSending`, `privateSecretCopied`, `privateSecretForms`, `dismissedExposedWarnings`, `privateEntryStorageRev`, `privateEntryExpiryTick`, `privateEntryExpiryTimer`. |
| `pages/thread/card-actions.js` | Pressing and answering cards. Changing values: `cardErrors`, `pressing`, `copied`, `declining`, `commandAsk`, `commandSending`, `commandRefreshSeq`, `commandRefreshTokens`, `answerFocus`, `answerDrafts`, `answerCaret`. |
| `pages/thread/cards.js` | Picks the drawing function; pictures, files, small cards. Changing values: `formCache`, `groupNames`, `groupNamesRead`. |
| `pages/thread/cards-plan.js` | Plan and approval cards. Changing values: `ideaOpen`, `deferredOpen`, `followUpOpen`. |
| `pages/thread/cards-progress.js` | Round and progress cards. Changing values: `roundFolds`, `progressOpen`, `chatProgressOpen`, `gapProgressOpen`, `chatGapProgressOpen`, `pinnedGapDetails`, `chatGapDetails`. |
| `pages/thread/cards-finish.js` | Completion and check cards. Changing values: `nextAsk`. |
| `pages/thread/cards-requests.js` | Permission and command cards. No changing values. |
| `pages/thread/pins.js` | Pinned strip, package data. Changing values: `packageSummaries`, `packageSummariesLoaded`, `packageSummariesLoading`, `packageStages`, `pinsFolded`. |
| `pages/thread/gallery.js` | Gallery row, comparison groups. Changing values: `gallerySelection`. |
| `pages/thread/mockups.js` | Versions, groups, replies, approvals. Changing values: `groupPicks`. |
| `pages/thread/mockup-overlay.js` | Mockups popup. Changing values: `overlay`, `draftScreens`. |
| `pages/thread/refresh.js` | Fetching and drawing the page, and the agent permission prompt. Changing values: `chatEtags`, `pollInFlight`, `reviewing`, `deciding`, `reviewKey`, `reviewHelper`. |
| `vendor/` | Vendored browser libraries for the app pages (xterm.js; Mermaid, loaded by `pages/markdown.js` only when a document has a diagram), public assets under `/wheelchair/assets/vendor/`; a request with `?v=` is cacheable, so change the version in the page's URL when replacing a file. The app's fonts are not here: `/wheelchair/assets/fonts/<name>.woff2` serves four allowlisted files from `node_modules/@fontsource` (`FONT_FILES` in `server.js`) |
| `signin.html` | What a browser with no remember cookie gets before it is signed in |
| `playwright.config.js` | Every spec runs in Chromium; whole rendering/touch/pixel/zoom specs in `viewer/test/firefox-specs.js` and `{ tag: '@firefox' }` tests in other specs also run in Firefox (see `CONTRIBUTING.md#test-hygiene`). Workers from `test-support/browser-workers.js`: a full run alone gets up to 6, one starting beside n other live full runs gets `max(2, floor(6 / (n + 1)))` (fixed at its start), and non-full runs get 2; `--workers` still overrides |
| `package.json` | Viewer dependencies (Playwright, the Inter and JetBrains Mono fonts, and lint tools) and the `test` and `test:browser` commands |
| `test/linear-handoffs.test.js`, `test/app-handoff-linear.test.js` | Synthetic Linear transfer and pickup, v7 export and staging, and integration with the native handoff flow. |
| `test/linear-board*.test.js`, `test/linear-guarded-writes.test.js` | Linear board matching, synchronization, actions, guarded writes and recovery tests. |
| `test/linear-updates*.test.js` (including `linear-updates-moments.test.js` for key-moment lifecycles), `test/helpers/linear-updates.js`, `test/helpers/package-linear.js` | Automatic Linear thread-issue steps, runs, outbox, package sub-issue and handover tests and helpers. |
| `test/app-board-linear.spec.js`, `test/app-new-thread-linear.spec.js` | Linear board and issue-start browser tests. |
| `test/helpers/linear-board.js` | Shared Linear board test setup. |
| `test/linear-client.test.js`, `test/linear-changes.test.js`, `test/linear-signin.test.js`, `test/linear-writes.test.js`, `test/linear-hub.test.js`, `test/linear-privacy.test.js`, `test/linear-fake.test.js`, `test/linear-isolation.test.js`, `test/linear-upgrade.test.js`, `test/linear-workspaces.test.js`, `test/linear-settings.spec.js`, `test/project-linear.spec.js`, `test/helpers/linear.js`, `test/helpers/linear-service.js` | Linear service, isolation, upgrade, hub, privacy and browser tests and fake service fixtures. |
| `test/linear-resource-writes.test.js`, `test/linear-board-on.test.js`, `test/linear-setup.test.js`, `test/linear-setup-edits.test.js`, `test/linear-setup-runner.test.js`, `test/linear-setup-thread-issues.test.js`, `test/linear-setup-refusals.test.js`, `test/linear-setup-wake.test.js`, `test/linear-create-card.test.js`, `test/project-lead-linear.test.js`, `test/linear-create-card.spec.js`, `test/linear-setup.spec.js`, `test/helpers/linear-setup.js` | Linear resource writes, setup job, edits, runner, automatic thread issue interaction, refused lookups, wake, `linear_create` card, project-lead Linear actions, browser specs and setup test helper. |
| `test/` | The suites. See below |

## Thread page modules

Each changing value above is assigned only by its owner. Callers import it; these setters assign and return the new value for writes from other files. Shared objects such as `sigs`, `cardErrors`, `pressing` and `copy` can still be changed in place by any file.

| Setter (owner) | Callers |
|---|---|
| setData (thread-data) | installView, acceptArchive, fetchChat |
| setCompactView, setCompactBehind (chat-view) | fetchChat |
| setCompactLatest (chat-view) | acceptArchive, fetchChat x2 |
| setNavigationToken (chat-view) | focusChatTarget, startChatFocus, fetchChat x2, startJumps |
| setNoticeOpening (chat-view) | render, fetchChat |
| setInitialHash (navigation) | fetchChat |
| setGallerySelection (gallery) | focusChatTarget x4 |
| setPending (messages) | renderChat, fetchChat |
| setStartError (messages) | renderDead |
| setIsPersonalAssistant, setDecisionId (layout) | render |
| setArchiveAsk (archive) | setMenuOpen, renderHead x2 |
| setExportAsk (archive) | setMenuOpen, renderHead x3 |
| setArchiveFocusHead (archive), setFollowsLoadedThread (follows) | renderHead |
| writeMenuOpen (head-menu); `setMenuOpen` already exists | acceptArchive |
| setHeadDirty (head-menu) | renderHead x2, render |
| setHandoffState, setHandoffKey (head) | fetchChat x3 each |
| setAttachments (composer) | applyPlSnapshot |
| setAnswerFocus (card-actions) | drawMerged |

At load, each file only declares functions and initializes values in their old source order within that file. A file may read another file's value or call its function during loading only from `page.js`, which imports nothing. All effects belong in exported start functions called once from `thread.js` in their existing order.

To add a file, add its module tag in `thread.html`, import it where needed, and add its router row above.

## Boundaries

- **A graph path is accepted only inside a plan's `artifacts/` or legacy `graphs/` directory or the cache root.**
  `server.js` resolves symlinks before checking, so a path that merely looks like one of
  those is refused. A change to path handling is a change to what the server will write.
- **An agent's `PUT /graph` may not claim a position in its prose.** That check sits in
  `checkAgentProse`, not in `validateGraph`, which also runs on every read: refusing a
  committed graph there would make it unopenable.
- **Layout constants exist twice and must change together.** `server.js` and `index.html`
  share no module, and both copy `protocol/artifacts.md`. The browser suite is what catches
  them drifting, so a change to one side runs it.
- **Unknown keys are dropped by canonicalization.** A write carrying a field the running
  build predates returns `200` with the field gone. This is why the root router forbids
  checking the viewer against a server already running.
- **The pages carry no token.** The first visit's redirect sets the remember cookie, and
  `/wheelchair/assets/*` is served without one, including `/wheelchair/assets/tools.js`, which
  carries the connector manifests (without `install`) to the pages. Anything a page needs that is not public
  goes through an authenticated route.
- **The app hub owns app state and queue rules.** Browser pages may not infer session
  readiness, validate cards, or talk to a machine service directly. `server.js` applies
  the same cookie/origin boundary to browser app writes as graph writes; machine callbacks
  authenticate with their per-machine secret instead.

## Children without a router

| Directory | What it holds |
|---|---|
| `test/` | The node and Playwright suites; `fixtures/` holds the graph files they open, `helpers/server.js` starts a server on a free port with its own cache root, `helpers/pi-editor.js` submits fixture inputs through the installed Pi editor, `helpers/app-planning.js` puts a holdable proxy with the planning start and retirement contract in front of the machine double, separate temporary hub state and cache directories from `test-support/run-dir.js`, and `hooks/` holds fault seams selected by an environment variable, used only by tests |

## Tests

```bash
npm --prefix viewer test              # supervised viewer Node tests; pass `-- <file>` for targeted runs
npm --prefix viewer run test:browser  # supervised Playwright tests; every spec in Chromium, listed specs also in Firefox
```

Every spec runs in Chromium; whole rendering, touch, pixel, zoom, and scroll-anchoring specs in `viewer/test/firefox-specs.js` and individual `{ tag: '@firefox' }` tests in other specs also run in Firefox. Follow `CONTRIBUTING.md` (`### Test hygiene`) when adding or changing tests.

Test temp folders come from `test-support/run-dir.js` (`makeTemp`/`makeTempSync`), which removes them when the test process ends; never allocate from `os.tmpdir()` directly in a test.

Each isolated test server receives its own `--state-dir`. Reusing an explicit state directory is supported only for sequential restart tests after stopping its previous server; concurrent hub writers sharing state are unsupported.

Session modules exporting only function declarations export before imports; modules exporting any `const` export at the bottom and must not be in a cycle. No module in the folder requires the front door, and imports between modules belong at the top (existing lazy requires stay lazy); `STEPS` in `app/sessions/event.js` owns event step order.

## Shared fields

A row covers a field and its nested values. Ownership documents meaning; it does not restrict writes. Copies in `public-view.js` are excluded.

| Fields | Owner | Other new files that write it | Main writers outside the split |
|---|---|---|---|
| `queue`, `thread.queues` | `queue` | deliver, deliver-legacy, delivery-gates, delivery-wakes, event-turns, follow-up-prompts, message-watch, roster-poll, send-now, start | lead-input, lead-recovery, succession, threads, live-restart, quiet, planning, follow-through, helper-recovery, project-follow-delivery, archive-confirmed, cards, handoff-ops, native-control, private-secrets, typing-transfers |
| in-flight sends (`splitState`) | `delivery-wakes` | deliver, deliver-enrolled | none |
| `live`, `status`, `ended_at`, `end_reason` | `stop` | event-finish, event-turns, readiness, roster-poll, start, start-resume, start-split, verifier-recovery | live-restart, planning, succession, threads, project-lead, archive-confirmed, handoff-ops, project-follow-recovery |
| `pending_start`, `unanswered_start`, `start_failure`, `start_unconfirmed`, `dispatch_attempt_id`, `local_run_id`, `build_press`, `comparison_build`, `expected_version`, `_comparison_plan`, `_placement`, `_previous_lead` | `start` | placement, roster-poll, start-checks, start-request, start-resume, stop, verifier-recovery | live-restart, planning, threads, succession |
| `turn_started_at`, `turn_ended`, `turn_ended_at`, `active_submit_id` | `turns` | deliver-enrolled, deliver-legacy, event-finish, event-intake, event-limits, event-turns, message-watch, readiness, reports, roster-poll, start, start-resume, verifier-recovery | lead-input, lead-recovery, project-follow-delivery, routes, succession |
| `context_tokens` | `event-turns` | event-finish | none found |
| `owes_reply`, `awaiting_answer`, `finished`, `_finished_at`, `_working_after_finish` | `reports` | deliver-enrolled, deliver-legacy, start, start-resume, turns | planning, live-restart, comparison-recovery, cards |
| `min_turn_end_seq`, `managed_turn_*`, `applied_turn_end_seqs`, `awaiting_turn_end_seq`, `awaiting_restart_context_start_seq`, `restart_context_min_turn_end_seq`, `legacy_completion_hold`, `thread.delivered_ids` | `event-finish` | deliver, deliver-enrolled, deliver-legacy, event-intake, event-limits, event-turns, roster-poll, stop, switching | lead-recovery, live-restart, cards, delivery-checks, project-follow-delivery, routes |
| `_native_empty_turn_streak`, `_carry_on_at` | `event-turns` | queue, start-resume | cards |
| `limited_until`, `native_limit`, `limit_resume`, `limit_observed_at` | `usage-holds` | deliver-enrolled, event-limits, event-turns, switching | lead-recovery, routes, succession |
| `compacting`, `compacting_since` | `delivery-gates` | deliver-enrolled, deliver-legacy, event-finish, stop | live-restart, planning, project-follow-delivery |
| `switching`, `last_switch` | `switching` | event-limits, event-turns | lead-recovery |
| `ready`, `launch_confirmed`, `roster_*`, `pane_generation`, `session_instance` | `readiness` | event-intake, event-limits, event-turns, message-watch, roster-poll, start, turns, verifier-recovery | live-restart, succession, threads, lead-recovery, lead-input |
| `hook_transport` | `event-intake` | deliver-legacy, event-limits | succession |
| session `project_tools` | `start` | start-resume | live-restart, planning, project-follow-recovery |
| `_helper_stop_pending` | `stop` | roster-poll | none found |
| `quiet_check_at` | `viewer/app/quiet.js` | deliver-enrolled, deliver-legacy, event-limits, event-turns, switching | lead-recovery |
| message `id`, `text`, `source`, `at`, `private` | `queue` | deliver-legacy, event-turns, message-watch | planning, lead-input |
| message `submit_id`, `_lead_input`, `_managed_retry` | `viewer/app/lead-input.js` | deliver, deliver-enrolled, deliver-legacy, send-now | message-start, project-follow-delivery |
| session `delivery_error` | `viewer/app/lead-input.js` | deliver-enrolled, deliver-legacy | project-follow-delivery |
| session `style_version` | `start` | deliver-legacy | lead-input, lead-recovery, live-restart |
| a card's `answered` | `viewer/app/cards.js` | event-finish, event-turns, tool-status | lead-input, lead-recovery, live-restart, private-secrets, project-follow-recovery, threads |
| `name`, `attempt_id`, `started_by`, `token` | `start` | start-resume | live-restart, planning |
| `model`, `effort`, `quota_pool`, `sign_in_generation`, `provider`, `cli`, `account` (session placement) | `start` | start-resume, switching (account) | live-restart, planning, lead-recovery, lead-input, succession |
| `thread.provider`, `thread.cli`, `thread.quota_pool` | `placement` | start-checks | balancer, hub, succession |
| `first_message` | `start` | start-resume, verifier-recovery | live-restart, planning, project-follow-recovery |
| `error`, `waiting_until`, `waiting_reason`, `waiting_provider` (session) | `start` | start-checks, start-resume, start-split | live-restart, planning |
