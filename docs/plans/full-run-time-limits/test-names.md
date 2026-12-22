# S3 no-loss test names

The names below are sorted with `LC_ALL=C sort`. TAP name extraction includes both `ok` and `not ok` result lines. All six TAP executions (three originals and three split unions) exited 0; each sorted-name diff was empty.

## `viewer/test/app-hub.test.js`

original at 63d567e95: 224 tests

split at 3c423df34410ff4cb9dbaa2dbff042ca43269e01: 224 tests

`diff -u original.names split.names`: (empty)

```text
C1: the lead answers a question while planning is still being provisioned
C2: a hub restart during provisioning keeps one attempt until its exact retirement
C3: a replacement lead reads a stopped drafter's report after inherited input, privately
Features includes an opened stub but not an unopened one, and needs need no slug
Hub conditionalChat skips assembly/serialization on repeated large 304s, preserves handoff/transcript locks, and cleans up on close
Tool steps: Hide leaves the lead's tool calls out of the chat
a Codex verifier report comes from the notify payload when present, once
a Kimi worker started with an effort stores none and sends none to the machine
a browser message stays queued and reports delivery failure without failing its route
a build that started under a press keeps holding planning even when its plan reads ready-for-review
a builder replacement under the same press may find the build under way
a builder waiting for capacity does not start when the corrected plan was saved as approved before a new card
a builder waiting for capacity is stopped if a correction sends its plan back to review
a builder waiting for capacity under an older press does not start when a newer press arrives
a builder with direct capacity is also checked against the committed revision right before its first start
a correction supersedes a draft before or after its result
a delegated build is refused when the committed plan is gone, and a fresh approval starts it
a delegated build on a remote machine reads the committed plan from that machine, and an unreachable one is retried
a diagram card registers its graph for the real viewer iframe route
a failed event submit records its delivery id and leaves its queue for a later retry
a failed result-card submit is accepted, queued, and never rejected
a first planning start on a remote machine discovers the plan itself
a fresh Claude lead with no first message takes its queue without a turn-ended event
a guarded builder launched from the account wait recovers its lost receipt on the next queue retry
a kept rebase makes a need and leaves the thread open
a lead resolve closes its needs card and removes it from the Needs strip
a machine reset during an upload returns 409
a mapper works in the thread worktree; a worker branches from the thread branch
a multi-repo planning start records every member revision and sends it to the machine
a multi-repo remote waiting builder whose primary plan cannot be read is also retried
a non-lead cannot retract, and a retracted offer stays in the conversation after a new offer
a planning assignment waiting for room keeps its purpose and input until it launches
a planning snapshot must pin the requested commit and every member
a planning sub-lead cannot act as a build and holds the slot until stopped
a press accepts only the plan it was pressed on, and threads without planning keep the old start
a press on an approval card is refused once the committed plan has moved past the revision the card was posted on
a press that follows an unhandled correction starts no build once the plan returns to review
a proven no-effect typing refusal can migrate when its lead ends
a refused launch tells the lead once and a replay does not start again
a remote machine that reports no plan revision fails closed, keeping a waiting build retryable
a reopened review releases the old answered approval for planning, and an open approval or a started build still holds it
a replacement builder waiting for capacity still launches once the build it replaces had started
a replacement sub-lead stops its predecessor worker, but a worker cannot stop a worker child
a resolve is refused for a system card, another kind, another thread and a missing card
a resolve retried with the same delivery id is a duplicate
a result is saved privately, queued behind waiting input and noticed once
a result received during inherited input waits for its last turn, not for newer messages
a second archive records the thread after a retained rebase worktree is removed
a stale thread save cannot revive a transferred attempt or expose its receipt
a start already sent to the machine is replayed after the plan changed, and a replacement under the press is recovered
a start the machine never answered is asked again by name, and a retry returns it
a start unanswered twice answers 503, and the retry finds the same session
a stop during provisioning retires that attempt before freeing the slot
a transferred in-flight receipt frees the slot for later identical chat
a turn ending after a permission prompt clears the hold and the card
a vanished drafter pane is retired before the slot frees and the lead is told
a verifier report from its transcript reaches the lead as its result
a verifier report survives a failed submit and the queue timer retries it
a verifier the lead starts is pointed at the thread branch
a waiting builder whose remote plan cannot be read stays one waiting reservation and starts when it can
accepts a valid card for its own lead
after restart Archive preserves a missing exact receipt and settles later ordinary evidence on the same pane
allows a lead to start only its permitted roles
allows a lead to stop a session it started
an older answered approval cannot be pressed again, and an approval needs a committed approved plan
an unrelated commit does not move the plan revision, and a card posted before delegation proof is not pressable
any PLAN change after the press, even an audit line or a restore after a correction, invalidates it
applied trace covers Claude turn-failed and valid limit-hit, and skips invalid limit-hit and unrecognized types
applied trace emits metadata-only record on stderr after durable save and releases queued submit
applied trace enforces target provider consistency and required UUID/timestamp guards
applied trace persists turn end and delivery before next submit even when diagnostic sink stalls or fails
approval replacement skips Needs and pins persist until accepted start or retraction
archive keeps thread open on upload removal failure and archives after success
archive retains only the admitted exact attempt while a manual reply is held
archived HTML route sends the static sandbox headers
archiving waits for an in-flight planning start to be gone
asks the machine service to archive the thread
chat refreshes changed status and hides progress superseded by done
closes a permission need and resumes the queue
concurrent threads get distinct persisted names and session model
creates an unstarted stub and opens it after a role turn ends
deduplicates a live start attempt
deferred validates, stays pinned and accepts only valid pull-backs
derives an opening title and lets only the lead rename it with title cards
diagram formats and lead-only image cards validate and persist
dismiss closes lead needs and refuses a live held system card
duplicate delivery_id and turn_id do not trace, and native provider IDs do not alter lifecycle or deduplication
duplicate mid-turn acknowledgement after lost response retains sequence guard
exact transferred receipt preserves the original outside dispatch and refuses stale actions
finds a worktree plan slug on thread and chat routes
first typing batch reaches the machine while an unrelated hub thread lock is held
groups features by the current plan status and lists open needs
holds a queued message until both readiness and a turn end
hub startup backfills existing unnamed leads with distinct names
keep going and talk about it close a lead needs card and reach the lead
keeps initialized hub state on disk across a new Hub instance
lead progress retains a live sub-lead snapshot, but replaces it without a live sub-lead
legacy running state cannot settle an exact transferred submission
legacy worker retries a typing refusal using the same reservation
limits offers to a second request after keep talking first
live HTTP GET /threads/:id/chat supports ETag 304, auth/404 guards, stub fields, and cross-thread dependencies
live hub keeps transferred receipt uncertain while later identical chat is delivered
locked status reads update a mutable record from a frozen snapshot
machine board requires a live ordinary lead and respects explicit placement
manual transfer reconciliation does not reserve a later queue entry
marks a result task finished and relays it to its starter
message identities and take-back HTTP preserve state and legacy entries
mid-turn submit carries its flag and normal delivery omits it
models per role: Claude always gets a model and effort, and preferences reach the machine
models per role: Claude family aliases do not become Codex tiers
models per role: leads, other agents, workers, aliases, and critical resolve through their provider cells
models per role: unknown tiers and unused provider cells are refused
no session starts while the machine service runs another commit
nonblocking system needs dismiss without notifying lead, including stale holds
once a replacement lead has finished what it inherited, a result keeps its place between new messages
only an explicit retirement frees the slot of a sent planning attempt
opens a waiting stub after the 10-minute check finds its parent merged
pending native role retries preserve the original launch and adopt its turn once
planning CLI sends the purpose, input commit and result actions
planning admission refuses unsupported machines and plans past review before launching
pollDead processes archived explicit post_verify cancellations without scanning idle archive
posts a permission need and holds the session queue while the prompt is open
posts and clears a stuck-session need
progress tasks persist in storage and chat, and omitted tasks remain absent
progress tasks validate their shape and counts
projects.json records each thread project once and GET /projects lists them
proxies pane reads and raw terminal keys through the machine service
puts restart context ahead of transferred queued messages
queue head cleanup skips an expired consultation and obsolete auto-group before a user message
queues a card press as a lead message
raises Sessions ended when the lead dies
reachable Sessions responses do not expose tokens
reads an unrecorded service pane but refuses its keys
reads archived IDEA.md with git show from the thread branch
reads archived MAP.md with git show from the thread branch
reads archived PLAN.md with git show from the thread branch
rechecks an approval in place and gates Start building on the fresh result
records a press and lets a lead resolve an open question only in its thread
refuses a browser write from the wrong origin
refuses a card a role may not emit
refuses a card envelope with a session from another thread
refuses a card with an unknown field
refuses a machine callback without its secret
refuses a second live sub-lead
refuses a second press on an answered question or offer and queues only the first
refuses archived documents outside MAP, IDEA and PLAN
registers a diagram plan before persisting its card
remote status reads use cached status without touching the local worktree
replaces a thread singleton card
replayed machine needs retain one annotated card and quiet escalation is annotated
reports a dead worker to its starter
researcher lifecycle, shared workspace and transcript report
restart context carries recent peer messages after import cutoff and omits empty history
restart context includes the latest twenty the user and card messages
restart preserves the queued stub input and all card kinds
restarting a failed lead answers its turn-failed card
retract validates targets, removes pins and refuses stale presses
returns every machine session and persists its last-seen time
routes a session message to the named target queue
runs Codex preflight before a lead start and records its failure as a need
scheduled queue, quiet, private-secret, and poll timers enforce non-overlap with failing and slow siblings and scope 404 pruning
send now hands a queued message to the lead mid-turn
send now waits out a permission prompt
sent history keeps 500 entries and appends older entries beside the thread file
serializes concurrent card and event arrivals without losing either
serializes concurrent cards and de-duplicates a delivered card
shownPins hides stale progress and keeps newer progress on merged threads
sign-in requests: (1) concurrent retry, (2) dismiss & restart, (5) unknown evidence, (6) supersede, (7) capacity disproval
sign-in requests: (4) confirmed sign-in before preflight refusal and version mismatch
sign-in requests: (8) offline pause/removal/recurrence, (9) rename/collision refresh, (10) local label, (11) terminal/promotion
sign-in requests: capacity loss clears the target despite an unknown fallback and can recur
sign-in requests: fallback closes a different explicit target without offering it until retry
sign-in requests: fresh fallback selection clears the request before preflight refusal
sign-in requests: real balancer and fake machine status drive the request and card pair as evidence changes
sign-in requests: suppressed fallback retains the same target and unknown evidence
sign-in requests: unavailable target clears despite unknown fallback, while unknown target remains
slow placement for a saved reservation leaves chat free and a stop wins over it
stale end, failure, and limit events do not emit applied trace even when they record side effects
stale limit events retain readings without ending or continuing the active turn
stale turn end preserves updates and holds queued work until a newer end
stale turn failure reports the error without ending the active turn
stamps when the user answers a card, so the thread moves up the list
stamps when the user last wrote in a thread, and only for their messages
starts a replacement lead after the old lead ends
state deleteThread fires afterThreadDelete and removes thread from threadWork
status reads cache archived branches and never read remote worktrees
steady-state private-secret, queue-retry, quiet, live-restart, and pollDead ticks do zero archive reads above cache capacity
stopped lead reports route to current lead while stopped sub-lead routes only researcher
stores an ISO timestamp on every card
stub additions validate and append only to unopened candidates
stub commits persist and reach the opened lead context
stub lead follows lead order instead of inheriting its parent provider
sub-lead build snapshots advance the pin without clearing a question or replacing verification
submit IDs survive a failed delivery and differ for the next message
submit failures retain uncertainty except an initial refused connection
successful submits record their destination, source, text, and time
superseding invalidates a saved result, while a normal stop keeps it
take-back HTTP refuses frozen, archived, ineligible and uncertain entries
take-back eligibility, history cap and lead priority
talking about an approval keeps it open for Needs you and Start building
terminal Enter marks its session busy before the next hook event
the Ready check covers only the thread family and uses account login status
the card CLI bounds a planning result
the chat reads the lead transcript through the machine service
the real viewer keeps its boot commit when its clone moves before the first app request
the sessions list passes unmanaged tmux sessions through as read-only
throttles persisted last-seen times and retries a failed write
two starts fired at once with one attempt id start one session
typing batch admission bounds text, entries and identity
typing dispatch starts without waiting for the thread lock and rechecks membership
typing rechecks lifecycle after machine credentials are prepared
unreachable sessions are public and marked unreachable
uploads and files stream through the hub and enforce admission
usage event receipt time is captured before waiting for the thread lock
uses the card CLI validator for a locally valid card
validates a resolve card and the targets it may close
validates progress stages and their counts
validates the optional question document name
verification on remote thread uses cached status instead of local plan
verify progress replaces build progress in the pin
waits for a dependent stub until the parent merges
wc session start includes effort only when supplied
worker effort overrides and escalation ceilings reject before starting
worker replacement reuses a dead worker worktree and branch only
```

## `viewer/test/project-lead.test.js`

original at 63d567e95: 123 tests

split at 3c423df34410ff4cb9dbaa2dbff042ca43269e01: 123 tests

`diff -u original.names split.names`: (empty)

```text
Codex receipt publishes wrapper-shaped file turns and excludes adjacent internal wrappers on both routes
GitHub PR variants are filtered while other PRs remain visible
HTTP list poll can finish while a large project read is scanning
POST /api/machine/project-lead passes authenticatedMachine to project-lead-actions.dispatch and requires the caller machine
S3-10. auto-group starts and silently restarts through startLead and cleans up on failure
_project_lead_file_handoffs and project_lead_handoff_receipts are omitted across all public and read projections while queued structured handoffs keep safe raw text and attribution
a dead lead restarts on a message and turn ends deliver queued messages
a project lead saves the first receipt before startup and publishes a later failure once
a stopped project lead with an unanswered question is not restarted
account switching keeps the project lead identity
all three structured sent writers store trusted raw_text and public renderers do not interpret literal markers on structured rows
another project lead is refused as a target of every targeted action
auto-group eligibility and pending decision cover stopped and live leads
auto-group guards decisions and sends only the stub identifier to a live lead
auto-group handles a stub deleted after initial eligibility
auto-group restart clears a published recovery error before a later exit
auto-merge ignores an otherwise eligible project lead record
background auto-group tracking waits for the request to finish
board actions isolate names, items, groups and moves
busy lead drops auto-group work when a question opens before turn end
closed reach and permit cards are absent from waiting and cards
concurrent first sends start only one lead and preserve order
concurrent opens share a record across the hub alias and hostname, with separate projects on a second machine
consultation checks expiry again after final project eligibility lookup
consultation deadline includes a held target lock and never enqueues after release
consultation deadline prevents persistence while the settings lock is held
consultation deadline prevents publication after staging the target thread
consultation machine authentication binds a unique canonical identity
consultation routes exchange a scoped hidden turn from a legacy assistant and reject a duplicate reply
consultation: canDispatchConsultation refusal blocks dispatch without calling machine
consultation: enrolled project lead uses consultation entry point with request_id and deadline and keeps private text out of sent history
cross-thread messages and recent chat omit other project identifiers but keep titles
delivery drops blocked auto-group work and keeps the following user message
deterministic machine project-lead route rejects a caller without its current copy
deterministic project-lead dispatcher fences refresh through downstream completion
disconnect and multi-repo deletion reject replies already in flight
disconnecting a project invalidates its queued request permanently
durable opt-out invalidates queued consultations even after re-enable
empty redaction lists preserve ordinary content
end-to-end HTTP project-lead handoff through real machine and production routes preserves attribution, bytes after source removal, privacy, and replacement recovery (symlink state: false)
end-to-end HTTP project-lead handoff through real machine and production routes preserves attribution, bytes after source removal, privacy, and replacement recovery (symlink state: true)
ending a target session resolves its queued waiter
every project lead action is refused when the setting is off
expired consultation at the queue head does not delay an ordinary message
expired consultation debris remains inert after a hub restart
failed restart removes auto-group entries and preserves other queued messages
failed starts retain queued messages in order and a later start carries them
features and peer discovery exclude project leads but Needs you keeps their open questions
idle auto-group submits the hidden prompt immediately without saved content
large redaction yields to an unrelated list poll
legacy slash URL and cached remote status are redacted
list and chat polls complete during slow project lead startup, keyed=false
list and chat polls complete during slow project lead startup, keyed=true
machine session polling resolves a waiter after the submitted lead dies
new board actions require an enabled live project lead
non-GitHub known URLs retain exact-link filtering
off refuses messages and failed stops retry on machine contact only while off
off stops sessions, hides records, and guards direct thread routes
opening a project lead starts it only on the first message
opt-out during asynchronous machine lookup prevents submission after re-enable
ordinary restart drops a failed waiting auto-group entry and carries other messages
ordinary threads still reject messages without a live lead
outside PR URLs match whole URLs without hiding local PR prefixes
outside object target PR URLs are removed from thread details
outside pull request URLs are removed from recent chat
outside titles do not erase local question text
package scoped detail refreshes referenced sibling states and rejects exported snapshots
project lead CLI retries thread reads and does not retry writes
project lead CLI sends files and retries reads only
project lead actions attribute starts, messages, presses and check cards, reject take-back and block privileged cards
project lead actions enforce project scope and redact cross-project content
project lead attachment admission binds ordered references and survives failed startup and take-back
project lead attachment admission, safe display names and take-back recovery survive HTTP hub restart with real machine
project lead delivers ordered attachment trailers initially and after restart without prompt replay
project lead recent chat retains pre-import history and redacts outside references
project lead sessions cannot use the machine session relay or receive cross-thread cards
project lead start places its new thread in up_next
project lead start uses unrestricted Codex mode and includes only the project role layers
project paths use whole components and the longest known owner
project revocation after submit refuses the original reply after restoration
project status accepts machine and project query params
project status is read-only and requires a non-archived ordinary thread in the project
protocol negotiation: start and pending/waiting start record follow_update_protocol >= 1 and delete absent/invalid
public thread intake and chat omit queued consultation while counting ordinary messages
read-only existing lead discovery uses exact project identity and current eligibility
real auto-group lifecycle hides queued and transcript turns in all wake modes
receipt-bound file turns interpret reserved prefixes literally on both chat routes
recovery: a confirmed dead lead with queued user text starts a replacement that carries and delivers the queue
recovery: a failed automatic start keeps the queue and a repeat poll does not retry it
recovery: a held recovery start does not hold up the next poll sweep for another project
recovery: a manual restart or a send that only waits for a slot keeps the published error
recovery: a replacement that dies with only attempted entries starts nothing; a later fresh message qualifies
recovery: a start that waits for a slot keeps the published error, then a real failure is published once and not repeated
recovery: a waiting start that finally succeeds clears the error a failed start published earlier
recovery: an automatic waiting start refused at admission ends once and publishes the error
recovery: an ordinary waiting start survives a transient admission failure and retries its queue
recovery: an ordinary waiting start that fails publishes nothing new
recovery: an outage, an intentional stop, the switch, auto-group alone and no user text are not eligible
recovery: an overlapping normal start wins, and a slot-waiting lead is pending, not dead
recovery: failed successor recovery leaves an inherited permission queue on its live original
recovery: the latest start error is persisted, replaced by a later failure and cleared by a start
recovery: the thread page data carries the latest published error over an older failed restart
refresh waits for a slow machine
regression: special restart keeps open cards and silent wake keeps card answers
removing a multi-repo identity invalidates its queued request
restart keeps card answers and renders the project lead fresh-context line
same-project text mentioning its project path remains in recent chat
save-idea does not feed auto-group back to the live project lead
save-idea validates before saving and reports placement failures
schedule conflict responses include only cleaned schedule and handoff fields
scoped detail redacts URL boundaries, queue keys and the last 30 surviving chat items
scoped read returns discovered on-disk status while the thread lock is held
scoped reads refresh only the selected thread and reauthorize chat
send now submits a queued restart divider before the resumed user message
separate project consultations contain only their own scoped text and identity
settings: actual Settings Off response while stop is pending confirms stop before re-enable with retained eligible queue
short other-project titles do not redact same-project text
sign-in requests: (12) project-lead restart preserves new waiting request and excludes notices
silent restart defers the divider until the next user message
silent restart transfers user messages once and preserves non-system questions
spilled structured sent items, handoff attribution, exact reconciliation, and legacy rows render once in full and compact chat
the merged-PR poller calls GitHub only for ordinary threads
the same path on another registered machine is outside the project
```

## `machine/test/service.test.js`

original at 63d567e95: 255 tests

split at 3c423df34410ff4cb9dbaa2dbff042ca43269e01: 255 tests

`diff -u original.names split.names`: (empty)

```text
/v1/preview refuses a bad request, a session token, and reports a non-zero exit with the last stderr line
/v1/preview runs claude -p with the prompt on stdin and returns trimmed stdout
/v1/preview times out with 504 without blocking the service, and reports claude not installed with 503
/v1/projects lists git folders, expands ~, and checks paths
Antigravity start, prompt polling, status and login completion
Claude command line has session, hooks, bypass permission, and appended role prompt
Claude first-run theme picker and security notes are answered with Enter alone, and are not ready
Claude login comes from claude auth status
Claude login menu is answered once across repeated login state reads
Claude trust dialog is answered Down then Enter
Claude trust is checked within a second instead of waiting for the two-second readiness poll
Codex account turn ends read only new rollout lines and report limits
Codex and Antigravity first messages point to prompt files
Codex binding rejects title notify and requires literal role marker plus rollout
Codex command line has session-name notify and inline projects trust
Codex effort is passed as model_reasoning_effort when set
Codex idle start emits attempt readiness without a role turn
Codex live hook retries the same prepared reading
Codex original-turn reader requires exact raw source and ignores later answers
Codex raw spool retries the same prepared reading
Codex researcher receives project tools and follows codex_mode
Codex rollout reader tails bounded chunks, reads appends once, and resets after truncation
Codex rollout reads persist complete lines, serialize reads, and flush before turn end
Codex without effort has no model_reasoning_effort setting
GET /v1/status advertises live_restart: 1
Kimi usage route protects credentials and reports usage failures
POST /v1/usage preserves quota_bucket and ordinary_allowed fields
a Bypass Permissions confirmation is answered Down then Enter, and the session is not ready until it clears
a Claude session gets the model the hub chose, and none when it chose none
a Claude transcript is found by session id before any Stop hook
a Codex notify payload is posted as turn-ended, keeping its last message
a bypass session is ready on the bypass status line, not on the auto one, and an auto session the reverse
a card stored before a hub 500 is queued and deduplicated on drain
a commit with no message is refused rather than titled for the agent
a delayed Codex hook completes the sent receipt when Archive refuses the prepared duplicate text
a delayed old session write cannot roll back a durably ready protected switch
a failed tmux listing reports running as unknown, and "no server" as not running
a hub 500 reaches the agent at once; a 502 is retried
a hub refusal detail reaches the agent
a hub refusal reaches the agent at once, without retries
a kept-open archive clears archiving and continues to accept uploads
a live session serves its kept transcript copy after the source transcript disappears
a live wc-* tmux session missing from sessions.json is rebuilt and tokenless
a new worktree links the clone's installed packages and git ignores the link
a pending journal result and ordinary cards of one thread send in stored order and a direct-only card is refused behind them
a refused card is returned to its worker, retained as rejected, and does not stop a following result
a refused spooled card moves aside and the following card drains
a refused start is a 400 with the reason
a relayed permission prompt is reported cleared when the pane shows input again
a replacement worker is refused while another worker still runs in its worktree
a retained non-rebase session cannot post an image after archive
a retained rebase worktree is removed by archive after the rebase is aborted
a slow git fetch in a session start does not hold up a status check
a slow systemd-run in a session start does not hold up a status check
a stopped session is not reported stuck while it shuts down
a thread branch made from origin/main tracks nothing
a verifier gets its own detached worktree at the lead's unpushed commit
a vouched upload is admitted without a lead session, but not for a closing or archived thread
a worker restart reuses its worktree and branch, while a missing worktree is refused
a worker start after an overlapping failed one skips the branch the other took
a worktree starts from origin trunk and records trunk as its default branch
aborted idle start kills a pane that becomes ready late without emitting ready
account starts bind the CLI environment, validate directories, and report account status
agent route refuses the machine secret
agent session forward retries then reports hub unavailable
agents cannot set approval warnings
an archived session's kept transcript is still served; an unknown one is not
an event timeout holds its own thread while another lead becomes ready
an event with changed ownership cannot use the earlier thread reservation
archive cancels a dispatched but unregistered gated launch before removing checkout
archive cancels a paused upload before acquiring the lock
archive commits a dirty worktree and removes it while retaining its branch
archive commits a worktree mid-merge as it stands
archive forgets sessions whose worktree was already removed
archive keeps and reports a worktree mid-rebase
archive ownership markers survive restart and reopening clears them
archive route refuses a session token
archive saves the in-progress marker before stopping and clears it on failure
archive stops the thread sessions and not another thread
aside starts are attributable to a thread, fenced, tracked while admitted and stopped by exact evidence
async trace logger bounds queue under stalled sink, drops on error, and never blocks hook delivery
background card delivery times out despite a streaming partial response
busy transcript copies reuse in-memory hashes and drop them when idle or stopped
card spool keeps order and retries until acknowledged
claim-commit and claim-push run under the old fence only with its exact identity and the next incarnation, after the reopen custody check
codex hook-post subprocess preserves origin and hook_timing on direct POST and raw spool
codex_mode does not change Claude
codex_mode: unrestricted by default for all roles, sandboxed isolates workers and keeps reviewers read-only, anything else is refused
compaction refuses an idle pane while legacy submit verification is held
composed prompts, provider pointers, and ledger
concurrent card drains send each spooled card exactly once
confirmed Archive drains a scoped handoff stop and refuses another cleanup after its fence
confirmed Archive drains an unscoped restart stop once and refuses every late retirement entry point
confirmed Archive fences a legacy restart input after its protected boundary
confirmed Archive orders managed tmux input without fencing the detached login pane
confirmed Archive orders successor initialization after Enter
confirmed Archive orders successor initialization before Enter
confirmed Archive orders successor initialization before paste
confirmed Archive orders successor initialization without Archive
confirmed Archive reads remote checkout plan status before the machine removes it
confirmed Archive refuses succession activation waiting on the session lock
confirmed Archive refuses succession activation while a prior stop drains
confirmed Archive retains Claude transcript custody while discovery is inaccessible
confirmed Archive retains the Codex session while transcript discovery is inaccessible
confirmed archive cancels admitted commands by ledger and process group and awaits their end
confirmed archive copies a fatally ended Kimi session's final record before the session is forgotten
confirmed archive drains an admitted legacy handler, refuses a later one, and inspects custody when the legacy call left no marker
confirmed archive fence and progress survive a kill mid-stop, replay and reply loss
confirmed archive holds preservation while an admitted writer could still write, around each destructive step
confirmed archive holds starts, uploads, keys, cards and commands at every boundary
confirmed archive keeps unconfirmed stops pending while independent steps progress, including fatal stops and aside errors
confirmed archive preserves uploads: matching kept copies, conflicts, failures and verified retry
confirmed archive reports Windows sync held then failed and keeps both sides
confirmed archive resumes a kill between the WIP commit and the removal without a second commit
confirmed archive retains an unbound fatal Kimi session while discovery is inaccessible
confirmed archive retains unsafe Git states with reasons and removes them once safe
confirmed archive: a legacy cleanup admitted before a restart stays unresolved until the process table is clear, then reconciles surviving custody
confirmed archive: preserve never creates an operation and releases only a durably confirmed, drained, exact stop
confirmed archive: status capability, stop observes only, preserve is a monotonic exact release
copier cuts a crash fragment before replaying a complete source row
default Claude start preserves complete command and settings
direct card admission isolates threads and refuses a synchronous card behind its own head
direct hook receipt is captured after authentication and before body buffering with authoritative allowlist
disposition is never spooled when the hub is unavailable or earlier cards are waiting
disposition is relayed synchronously and returns the hub's exact answer
done is never spooled when the hub is unavailable or earlier cards are waiting
done waits beyond five seconds for a hub refusal
down-service hook is rebound to its session and drained when service starts
effort adds --effort for Claude and is refused when unknown
exact stop pending with terminal still running and unsuccessful stop preserves pending submit state
failed first retire marker save keeps launch fenced, rejects overlapping/inspect confirmation, and succeeds on retry
failed worker launch removes its newly created orphan worktree and branch
file cards validate before copying and forward sanitized names and sizes
gallery relay is synchronous, lead-only and never spooled
git commit completes a resolved merge and refuses remaining conflicts
git commit refuses no paths
git refuses paths outside the calling worktree
handoff after the confirmed fence accepts only reads, stops and ref association for the exact fence
handoff claim commits even when git on the machine has no name or email set
handoff claim-state and export push report drained only once a previous run's pushes are gone
handoff claims use exact leases, state checks, and safe revocation
handoff export push tells a refused, landed and ambiguous push apart and handles verified absence
handoff export push: exact versioned reply, drain order and per-attempt verdicts
handoff fetch checks exact remote ref and updates a single-branch clone
handoff kills exact session names and cancels starts before tmux
handoff local branch operations guard divergence and report ownership
handoff normalizes GitHub origins
handoff reopen retires the exact confirmed fence only after the thread stopped, rejects replay of the old confirmation
handoff reopen-check preflights the exact fence read-only, names every overlapping custody, and reopen revalidates
handoff status, exact push, and inspect read committed state and ancestry
handoff validates input, authorization, and waits for the archive lock
hook ignores an idle prompt
hook posts a permission prompt
hook posts a turn-ended event
hook-post sends both status events individually to the service
hub route refuses a session token
idle and unfinished transcript copies avoid kept reads and registry writes; failed saves retry
idle hash timer sweeps without a copy and is cleared on close
idle usage probes isolate Claude and send only Codex rate-limit RPCs
idle usage timeout kills the child without blocking status
image cards are validated and copied before spooling, including archive ordering
imported worktree creates, advances, reuses, and rejects unsafe states
inspect accepts the thread checkout after archive and falls back to the local ref or supplied head
journal relay admits at most two threads, rotates fairly and gives a freed slot to the next thread at once
journal relay takes one report from each waiting thread before a long queue sends its second
journal worker retries isolate threads and retain order within each thread
kept transcript tail proofs read only appended bytes and reject revisions
launch replies before a same-thread ready callback can acquire the hub lock
legacy archive ownership is on disk before its first mutation and leaves nothing behind when it is refused or finished
legacy keys cannot bypass another view owning a lead or worker pane
legacy submit uses the Pi live composer seam after manual Typing
legacy verifier Stop exhaustion after a verifier stops relays one observation and retains exact lookup
legacy verifier Stop preserves its original delivery across competing hooks and restart
legacy, partial, mismatched, invalid-calendar, internal, and compact-ended hooks emit no fabricated timing
limit hooks remain deliverable for fenced and idle-start leads
live Codex turn end flushes every bounded chunk before the turn event
login sessions start, expose state, accept code and stay out of session recovery
machine service and hub fixture close disposes a held active HTTP request
machine startup raw replay records raw-spool receipt once and skips already-prepared entries
manual Typing transfers the exact legacy worker write while verification waits
manual Typing transfers the exact managed-turn write while verification waits
mock synchronization gate reports rejected and missing callbacks with operation diagnostics
one event spool pass reads each large payload once for scheduling and once for dispatch
one journal pass schedules a bounded number of heads and leaves the rest for the next wake
ordinary legacy claude submit held across the confirmed Archive fence
ordinary legacy claude submit sends and replays normally
ordinary legacy codex submit held across the confirmed Archive fence
ordinary legacy codex submit sends and replays normally
ordinary untagged start retry and cancellation stay compatible while restart-tagged incarnations enforce identity
overlapping managed Send Now IDs reconcile independently and Enter-to-ack retry checks consumption
overlapping transcript copies append each new line once
package_done is never spooled when the hub is unavailable or earlier cards are waiting
package_done is relayed synchronously and returns the hub's exact answer
pane history captures requested scrollback and rejects invalid values
permission_mode does not change Codex
permission_mode: bypass by default and when named, auto maps to auto, anything else is refused
permit is never spooled when the hub is unavailable or earlier cards are waiting
permit is relayed synchronously and returns the hub's answer
post_verify is never spooled when the hub is unavailable or earlier cards are waiting
post_verify is relayed synchronously and returns the hub's exact answer
preflight preserves its wire shape for success, refusal and spawn failure
project setup HTTP routes run git and handle collisions and failures
project setup routes require hub authorization
project setup routes require hub authorization and object bodies
prompt failures precede worktree creation and permit retry
protected submission boundary persists across restart and GET /submit/:id observes abort without hook
raw and spooled hooks carry origin stamps, prove legacy baseline, and pass model_evidence, quota fields, and pane_generation
raw keys add no Enter
raw offline receipt shares trace_id with lost live post under different delivery_ids
read-only inspect distinguishes preparation, running, and exit
real durable journal: B gets a bound receipt while A is stalled, and A replays its exact lost report once after a restart
researcher git and multi-repo Windows guards run before operations
resolve is never spooled when the hub is unavailable or earlier cards are waiting
resolve is relayed synchronously and returns the hub's exact answer
restart route refuses wrong thread, role, name, or attempt without kill
restart-context submit ignores connector-discarded events and locks duplicate receipt to matching forwarded boundary
retire fences launches immediately but awaits durable save across overlapping retire and inspect
retire while starting and delayed launch after retirement
service fixture close stops listener before draining held startup and restores env
session is stuck after 30 seconds then becomes ready
spool schedules other threads and legacy files while preserving a stalled thread order
spooled Codex turn end carries its limit reading on drain
spooled Codex turn end drains without blocking later Claude events
spooled receipt id becomes the drained hub card id
staged clear keeps its exact identity and generation, holds for an unrelated or missing open, and ends once after a lost reply and restart
staged tracked clear leaves event FIFO and survives a service restart until its original receipt
stale retire waking after gated save refuses different in-flight or started incarnation and keeps original durable fence
status keeps the version read when the service was constructed
status lists other tmux sessions read-only and typing into them is refused
status reports explicit login_observation, tool_observation and account_inventory without seeding
statusline posts a live reading and preflight accepts an account directory
step hooks reach the hub with session and thread unchanged
stopping a verifier removes its throwaway worktree even with untracked files
sub-lead plan commits publish build progress without a separate card post
submission and compaction HTTP routes preserve typing holds only
submit is bracketed paste followed by one Enter
submit route replays mid-turn sequence and preserves normal responses
succession decisions survive closing and reopening the machine service
succession fence and terminal abort survive repeated requests
succession fence counts an unacknowledged in-flight card and excludes another session
succession idle candidate gates input and emits attempt readiness
switching session still emits receipt for validated incoming eligible hook
the spool is retried on a timer until the hub acknowledges
transcript copies wait for a complete JSONL line before advancing their offset
transcript copy dedupes content after source shrinks
transcript stamps avoid all content reads on a match and detect replacement
turn hooks reserve sequences before asynchronous preparation and persist them
two starts of one name at once launch one tmux session
two worker starts in one thread overlapping in git get different branches
uploads sanitize, stream, serve, and enforce admission and size
usage and failures are forwarded with account and limit time
verifier prompt renders scratch, comparison clone and isolated server guidance
version observations require complete strict semver for each CLI format
worktree-remove: only a merged, finished worker of the same thread, called by a sub-lead
writer scanner names Git writers and recorded children from the process table and treats an unreadable table as unknown
```
