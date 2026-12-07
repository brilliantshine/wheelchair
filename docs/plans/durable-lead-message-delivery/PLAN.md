---
slug: durable-lead-message-delivery
status: verifying
created: 2026-12-06
---

# Durable lead message delivery

**Idea:** `IDEA.md`. See `MAP.md` for current code and the two parent proposals.

## Open Questions

## Watch List

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Use Thorough mode and the confirmed scope. | Both parent threads need the shared delivery guarantees. | user |
| 2 | Keep receipts tied to the original session and serialize a final unsent decision against dispatch. | A missing response or empty lookup can race a request that is still in flight. | defaulted |
| 3 | Reuse managed-turn and receipt code where it already records acceptance or completion. Enroll ordinary lead deliveries through an explicit protocol boundary. | Both services need to distinguish durable receipts from legacy submit responses during upgrades. | defaulted |
| 4 | Leave uncertain input at the front of delivery and keep checking receipts. | A timeout alone cannot authorize replay or let a successor receive later messages first. | defaulted |
| 5 | Finalize absent or definitely untouched operations automatically on reconciliation. | A crash before dispatch must recover without user action. | review-round-1 |
| 6 | Keep delivery held until an ended receipt's completion has been applied. | A delayed completion can carry a usage hold. | review-round-1 |
| 7 | Reserve buffered drafts for their original operation. | A second Enter must not submit a draft under another receipt ID. | review-round-1 |
| 8 | Hold Archive while an enrolled receipt or its finishing event is unresolved. | Archive removes machine evidence and ends hub queue retries. | review-round-1 |
| 9 | Gate thread Handoff at the same receipt settlement boundary. | Freeze and export cannot transfer the source machine's unresolved effects. | review-round-2 |
| 10 | Keep private project-lead consultations on the existing deadline-aware path. | These ephemeral turns have a separate contract and are excluded from sent history. | review-round-2 |
| 11 | Continue checking the revised plan. | Collin chose Keep going after the third review. | user |
| 12 | Continue checking the revised plan. | Collin chose Keep going after the sixth review. | user |
| 13 | Split Archive recovery and Pi enrollment into follow-ups. | Keep this release focused on the receipt and original-session recovery needed by both parent threads. | idea-change |
| 14 | Split interrupted account-switch recovery into its own follow-up. | Collin chose to retain strict receipt ownership and defer full recovery of the switch. | idea-change |
| 15 | Continue reviewing the Send now revision. | Collin chose Keep going after Round 15. | user |
| 16 | Continue reviewing the receipt revision. | Collin chose Keep going after Round 18. | user |
| 17 | Split browser-terminal draft submission recovery into a follow-up. | Collin chose to ship queued receipt recovery with a temporary terminal submission guard. | idea-change |
| 18 | Continue reviewing the composer and permission safeguards. | Collin chose Keep going after Round 24. | user |
| 19 | Keep provider coverage and accept the limits of screen-based prompt observation. | Collin chose to retain Antigravity and Kimi without adding provider instrumentation for unobservable prompt swaps. | user |
| 20 | Continue checking prompt ordering and startup recovery. | Collin chose Keep going after Round 30. | user |
| 21 | Split migration of permission holds already open at upgrade. | Collin chose to let existing prompts finish before those leads enroll. | idea-change |
| 22 | Continue checking the revised surrounding cases. | Collin chose Keep going after Round 36. | user |
| 23 | Keep compaction and private-consultation restart and lost-reply recovery out of this release. | Collin chose to keep provider coverage for queued delivery and leave the surrounding workflows on their existing behavior. | idea-change |
| 24 | Continue checking Claude receipt evidence. | Collin chose Keep going after Round 42. | user |
| 25 | Preserve existing Send now and interruption controls. | Collin chose to keep the controls in this release and recover their receipt outcomes. | idea-change |
| 26 | Continue checking interrupt focus and completion ordering. | Collin chose Keep going after Round 48. | user |
| 27 | Verify in build and proceed to build approval. | Collin approved the revised plan without another prose review. The fixed cases remain required checks. | user |
| 28 | Use confirmed replacement for an inherited permission hold whose current Needs card cannot be linked to its opening prompt. | The older Hub stored delivery IDs separately from Needs cards. A delayed clear can describe a different prompt even if the machine supports receipts. Keep the hold until positive settlement or confirmed stop and replacement, with the queue intact. | user, question `e6820f09-82bc-4e1c-917a-567ffacd61de` |

## Spec

```mermaid
flowchart TD
  reserve["Save the message and give it a receipt ID"] --> check{"Check what happened on the original session"}
  check -- "accepted, turn active" --> active["Record delivery and wait for the turn to end"]
  check -- "accepted, turn ended" --> ended["Record delivery and apply the turn's effects before sending again"]
  check -- "confirmed unsent" --> unsent["Close out the old request and keep the message in order"]
  check -- "still uncertain" --> unknown["Keep the message in place and check again"]
```

### 1. Reserve and dispatch input

- Use one durable input-receipt contract for lead queue dispatch, including ordinary messages, card answers, saved reviewer results, Send now, and queued restart context. Cover supported lead sessions across providers. Pi/OpenRouter stays explicitly on the legacy delivery path for this release so its startup and steering input never enter a partially supported receipt flow. Exclude it before reservation or dispatch, including browser Enter. Keep the new machine route from accepting an enrolled Pi input. Keep Codex-specific correlation in the connector and preserve provider-specific submit/turn behavior. Existing managed and protected submissions must use or interoperate with the same receipt record for an enrolled operation. Keep non-lead delivery unchanged. Private project-lead consultations keep their existing deadline, discard, submission and privacy behavior. For enrolled project leads, use the distinct authenticated consultation entry point with the original pane, request ID and deadline so generic legacy writes stay fenced. Before a fresh consultation paste, check the focused composer is empty and no enrolled operation or completion owns the pane. Preserve the existing same-process Enter retry for a still-live consultation only when the same request ID owns the verified draft, the deadline has not passed, and focus and pane identity still match. An unrelated buffered draft is ineligible. Use the same machine input admission lock. Do not include private text in receipt history. Non-enrolled consultations continue using the existing route. Compaction and private consultations do not get new restart or lost-reply recovery in this release.
- Under the hub thread lock, reserve an ID and save the original machine, session instance, expected pane generation, operation kind, immutable rendered text and writing-style version, and the entry's identity, order and dispatch intent (ordinary or Send now) before sending. For Send now, also pin the intended active turn or the observed idle boundary before the first POST. At click admission under the thread lock, save both the selected message’s priority after any required restart context and the intended boundary before lookup or any return. If the first POST is deferred, keep that saved priority for the next eligible ordinary turn. Any required restart context stays ahead, and ordinary automatic front insertions such as limit-expiry Continue follow the prioritized message. Do not write a possible-dispatch reservation until a request can leave. Require machine evidence for that same turn or the same idle boundary. A machine lookup that finds idle while the hub still expects a running turn is a disagreement. Hold for that turn’s completion and effects before ordinary delivery, without replacing the intended boundary with the newer one. The hub clock and a local busy flag cannot identify a startup or pre-upgrade turn. If a common boundary cannot be established, wait for ordinary delivery after the existing turn ends. Save the transition to possible dispatch before the request leaves. Reuse the ID and exact payload for same-operation retries. Keep pinned payloads and correlation state out of public thread, queue and session projections. Keep request transport independent of relay calls that need the same lock. If transport runs outside the lock, revalidate the reservation and ownership when its response comes back.
- Use a versioned, hub-authenticated machine input route outside the legacy submit/keys route patterns. Only positive evidence that the machine lacks support before enrolled input could have executed permits legacy dispatch. Persist the legacy protocol choice and possible dispatch before its POST. After restart or machine upgrade, resolve that operation only using evidence valid for its pinned legacy protocol. Missing enrolled state cannot finalize a legacy operation. Preserve uncertainty when legacy acceptance cannot be proved. For a lead otherwise eligible for enrollment, a machine without guarded mid-turn dispatch cannot receive a legacy Send now POST while the lead is busy. Leave the message queued for ordinary delivery. Leads explicitly left on the legacy path, including Pi, retain their current behavior. Timeout, transport failure and ambiguous responses preserve the reservation. An old hub can use the existing routes on a new machine for non-enrolled sessions. Once a pane enrolls, reject generic legacy submit writes on every entry point, including old managed submit, before any input effect. Check this at machine admission even if the request was dispatched before enrollment. Read-only legacy receipt reconciliation remains available. For work already queued or active at upgrade, preserve existing state and recover it using its original protocol where possible. Do not infer acceptance or a safe retry solely from a missing record. Document the guarantees for each version combination.

### 2. Keep recoverable machine receipts

- Serialize receipt lookup/finalization, physical input and hook ownership changes per machine session. Before the first queued paste, verify the focused composer is empty and unobscured by any modal under the same input lock used for browser keys, including for Send now. If it already contains a draft, is unreadable, or focus is unconfirmed, preserve it and record a retryable no-effect refusal. Persist the intent before any paste or keypress, and the acceptance and associated turn identity or generation before replying. Check the expected pane generation before any mutation, including the first POST for an unseen ID. A stale generation cannot target the new pane. For an enrolled pane, reject provider-local commands before reserving or mutating terminal input, including Claude slash commands and shell-mode prefixes. For a user message already queued or encountered after replacement, return a permanent no-effect refusal for that recipient and payload, preserve the text and let the user take it back. Save the disposition so automatic retries do not allocate new attempts for the same refusal. Re-evaluate only if the recipient or payload changes. Show that chat can send prompts and report results through this receipt path. For Antigravity, before pressing queued Enter persist the bound launch conversation, original transcript file identity and last complete byte boundary. Reconcile interrupted Enter only from a matching user input after that boundary in the same transcript, with no competing input attribution. Use the launch role-message and authenticated Stop evidence to establish an initially unbound transcript. Preserve conversation and transcript fields from failed and limit-hit Stops, and run the same launch ownership binding before their failure or limit effects. Binding is independent of a successful turn. If the Stop lacks a usable path, only use connector discovery that can positively link the transcript to the original launch role input and conversation. Never bind from a matching queued message alone. For a pre-upgrade failed Stop that lacks binding fields, recover only from verifiable launch evidence. Otherwise defer before paste, retain queue order, and surface the existing safe lead replacement path rather than suggesting another chat retry. If live restart is available, point to it. Otherwise keep recovery on the existing eligible stopped-lead path. For a live assistant or project lead, use its existing off control and wait for the original session to be confirmed stopped before re-enabling and invoking normal recovery. Use the stop confirmation shown in Agents for the disabled assistant or project lead with a retained queue or permission hold. The confirmation requires a stopped Hub session and an exact machine listing with `running: false`. A permission-only stop check applies to the current Off request and expires when re-enabled. Keep the disabled conversation out of the ordinary Agents tree. An Off acknowledgment alone does not confirm the stop. If it remains live, leave the queue untouched and follow the existing stop workflow. This delivery change does not change Settings On/Off behavior. Preserve eligible queued entries through the existing migration. A matching older row, replaced file or unverified new transcript is insufficient. For enrolled Claude and Kimi input, establish the original transcript boundary before first paste. For an existing log this means verified original binding, then capturing its complete-record watermark immediately before Enter. A fresh Claude launch with a pinned CLI session ID, account and workspace can use an explicit absent-log boundary when discovery confirms no log for that launch yet. Persist that boundary before Enter. Match only a newly appearing log for the pinned launch and bind its file identity at first observation. If there is no verified existing or valid absent-log boundary, defer without terminal effects. Claude acceptance requires a matching human prompt in the original CLI session log after the saved boundary. Compare provider-normalized text, including known `pasted_content` wrapping and surrounding whitespace, without changing the pinned payload or visible history. Exclude tool results, synthetic messages and task-notification attachments. For Claude Send now, validate the intended active turn immediately before Enter. An authorized Enter can put the message into Claude’s own queue. Recognize a matching post-boundary human `queued_command` prompt attachment or ordinary human input attributable to the original operation, and link it to the turn that actually reads it. It can be the intended turn or its next turn if Claude drains the queue on completion. Persist a queued-in-provider disposition if there is positive enqueue evidence but the receiving turn is not yet established. It prohibits replay and later queue release. A provider-queued receipt can terminally settle as discarded before consumption when the provider confirms removal or when confirmed shutdown and complete bound provider evidence prove no run received it. Finalize or fence that operation and restore its queue order without writing sent history. Pane loss, an empty view or missing logs alone leave consumption uncertain. From the first possibly effective Claude Send now Enter, refuse terminal recall keys including Up until the machine proves the input is no longer recallable. This includes the window before positive provider queue evidence arrives. Existing browser interruption remains available. Settle the prior turn’s completion and usage independently, even when the receiving turn is already active. Never infer delivery from an ambiguous later match. Kimi acceptance requires a matching main-agent user-origin `turn.prompt` in the original launch-bound wire log. Use the matching provider turn or its ordered completion evidence to track active and terminal state. A tmux success, permission modal, generic working label, or an uncorrelated later log record cannot prove provider acceptance. Preserve the unresolved or buffered outcome while those are the only observations. Bind the receipt to the machine session instance, pane generation, operation kind and payload fingerprint so reuse with a different input is refused. Reuse private state and keep diagnostics free of prompt text. Restore receipts and current/completed turn facts after machine restart, even when the original lead is gone. Retention must protect unresolved references and any terminal fence that a late request could reach. Never evict a receipt merely because a fixed count of newer operations arrived.
- Use explicit dispositions: accepted with active or ended turn identity, pending evidence or unknown, buffered draft, definite no-effect or finalized unsent. Use stable machine/session-scoped turn identity and preserve any newer turn's ownership when evidence for an older turn arrives. When provider evidence confirms Send now joins the same active Codex turn, retain its original recovery generation in both services and link the new receipt to it. Keep matching the original completion while accounting for input proven to belong to that turn. An accepted same-turn input must not invent a new turn or retire its recovery anchor.
- The read-only lookup must never paste or press a key. An absent operation is insufficient to release ownership. A separate authenticated finalize call on the original machine returns the recorded disposition or writes a terminal unsent fence before replying if it can establish no side effect. Dispatch checks that fence before taking any action. On receipt reconciliation, automatically finalize an absent or definite no-effect operation, even if an ordinary hold is active, the lead was replaced, or the entry is a card answer or report. A still-admissible request already running and finalization serialize against the same durable receipt; whichever wins determines the result. Keep checking if the original machine is unreachable. If finalization proves unsent and the entry remains queued, allocate a fresh ID for its next dispatch. If a request may have changed the terminal and available evidence cannot resolve that, keep it unknown. Process death at the boundary between tmux and receipt persistence is an unknown unless durable or provider evidence settles it.
- For a first paste and Enter in one input critical section, establish that the composer is focused and empty, paste the pinned payload once, then recheck the same focused composer before Enter. Successful tracked paste and positive connector evidence that the composer shows the new draft or its paste indicator suffice for this uninterrupted attempt. The receipt is the only writer during the sequence. A clipped view is neither a full readback nor a reason to block an otherwise verified first attempt. If a dialog takes focus or the transition cannot be confirmed, retain the possible buffered input and do not press Enter.
- Persist a confirmed buffered draft when paste succeeded and Enter definitely did not. On a later attempt, retry only Enter on the original recipient after confirming the exact pinned draft is still buffered and focused using full content evidence or provider evidence that identifies the complete draft. A matching visible prefix alone is insufficient. If evidence is unavailable, retain the draft and receipt without a second paste. Finalization can close a proven unsubmitted draft once its original pane is definitively gone, or after proving the draft can no longer be submitted there. Pane loss alone cannot settle input if Enter may already have submitted it. Persist evidence before each effect so restart between paste, Enter and the receipt write cannot cause repeat typing.

- Browser-terminal draft submission is deferred. Classify submission-capable terminal keys, including Enter, C-m and Codex Tab, and prompt actions such as Escape to cancel and Tab to amend, under the machine input lock. Scope keys captured on a prompt to that displayed prompt and their intended action. Reject stale prompt keys if focus now belongs to another prompt or to the composer. Preserve browser interruption while a Claude turn is active or may already own a queued receipt. Treat a positively identified permission response separately. For a runtime interruption, capture the original pane and run or pending-input identity from the browser’s displayed frame when the user presses the key. Carry it with the request. Under the input lock verify it still names the focused original pane and the displayed run whenever a run was visible at capture. A pending input identity alone cannot authorize interruption after that input starts a different run. Only accept a pending-only key while it still names that unresolved boundary and no newer run has started. Refuse a mismatch before writing the key. Persist interruption intent and original turn evidence before sending one key. After that save, check fresh provider and pane evidence in the same input critical section immediately before the keypress. Reclassify the key as a runtime interruption against the current focus. If a dialog took focus or a successor started during persistence, save a definite no-effect refusal and send no key. Do not infer successful interruption from the key response alone or resend it after a lost reply. Reconcile using a matched provider interruption or completion in the bound log, or connector-confirmed transition from the original active run to a stable idle pane after the recorded interruption, with no intervening newer run. When Claude drains a known provider-queued input immediately after interruption, a positively identified successor run following the recorded interruption of its verified predecessor can prove the predecessor is terminal even if the pane never became idle. Require the successor to be distinct and attributed to the known queued input, rather than a tool step or same-turn prompt. Mark interruption only when evidence establishes it. Close only the predecessor, retain applicable usage effects, and keep the successor active. Continue resolving an unacknowledged submission independently. A successful interruption does not itself establish acceptance of an unresolved queued input. For submission-capable keys on an enrolled lead, allow only a positively identified permission response or an empty-composer no-op. Send the browser an opaque permission prompt identity with its pane snapshot. Update the identity and selected action used at key capture only when that frame is displayed. If the visible text is identical, associate new prompt metadata with the already-painted frame only after confirming those bytes are current. Require the selected action to be visible in the current terminal viewport, including after scrollback, resize or a pending render. Bind a response to the prompt instance and exact selected action displayed at key capture. Carry both through the hub and verify both under the machine lock immediately before sending the key. Same-prompt selection changes also cause refusal. Use a provider request ID when available. For recognized Antigravity and Kimi prompts without a structured ID, bind the displayed action to the observed prompt epoch, pane, turn and exact visible permission contents. Update the local epoch when a prompt appears, disappears, or is observably replaced. Commit the epoch and full replayable open event together for the first prompt and every observable replacement, even without an intervening ready frame. Replay any committed open after restart if relay did not finish. At the hub atomically supersede the old hold and its Needs card with the new epoch and reject replay of an older open or clear. If a clear arrives before its own open, save that clear durably and apply it when the matching open arrives in the same transition. A completed prompt must not be reopened by replay. A Boolean open flag alone cannot authorize a key. Refuse if the scope or action is unrecognized, missing, or changed. The Accepted Risks table covers indistinguishable replacements between captures. Do not add provider instrumentation solely to distinguish them. For Antigravity, when a permission response restores the focused composer and the connector verifies the exact receipt-owned draft is still present and the matched prompt is gone, the hidden idle footer does not prevent clearing that permission hold. Persist the affected prompt and receipt identity before a response can leave. If the service restarts before recording dismissal, reconcile the matching prompt and draft during startup and periodic polling using the same focus evidence, without pressing the key again. This proves prompt dismissal only. Resolve any outstanding turn separately using normal completion evidence. Persist the permission clear alongside its durable event identity before relay. A key response may acknowledge its persisted disposition without waiting for the hub to ingest the clear. Relay independently of the thread lock held by the key request. When preparing any permission clear, including an implicit clear from turn end or readiness, freeze the affected prompt ID together with pane and turn ownership. Match that full identity to the hub’s permission hold and Needs card before clearing either. An old completion must not resolve the newer prompt or its Needs card. Retry delivery after machine restart without sending the key again. Refusal, no-op and permission responses never change enrolled turn ownership at either service, including after a lost key reply.
- Allow normal terminal editing outside a queued operation’s input ownership. While an operation owns an intact or possibly buffered draft, refuse browser edits or other keys that can change or submit it, including Backspace and clear-line. Keep the composer intact. For a draft submission refusal, show guidance to copy the draft into chat, then clear the terminal composer so the queued message can be pasted into an empty composer. Keep that guidance visible through successful pane polls. If a queue operation owns the draft, show that its delivery must settle before editing. Do not start key receipts or automatically repeat a key. Keep compaction on its existing protocol and watcher. At machine admission, do not start compaction on a pane with unsettled receipt ownership, and do not paste a queued input into a pane while it is compacting. Immediately before each compaction write, including delayed watcher cleanup, revalidate the same live compaction and its pane ownership under the shared input lock. For synchronous failed-submit cleanup, keep the matching compaction marker through its existing authorized cleanup writes and release it afterward. A stale callback cannot write after its compaction has ended. Keep the existing compaction hold in the hub. Keep compaction settlement on its current path. Non-enrolled and mixed-version legacy sessions retain existing keyboard behavior. For sessions with a permission hold already open at upgrade, keep the existing prompt and terminal path until that hold settles or the session is replaced. Use the normal enrollment boundary only when both services agree the original pane is ready and free of any pre-upgrade prompt, unresolved input, or active compaction. Before requesting enrollment, persist a hub reservation bound to the original session and pane. Do not complete enrollment until the hub and machine have settled every legacy permission hold that arose before the transition. A legacy open during a pending attempt leaves it uncommitted until the matching legacy clear has been applied at the hub. The machine must observe a clean boundary and the prior legacy prompt delivery must be acknowledged before atomically persisting the enrollment ID and activating its key guard. While a machine enrollment is uncommitted, process old untagged permission events on the legacy path, including the clear that permits enrollment. For new legacy prompts observed by a machine that supports enrollment, persist dismissal together with its replayable clear using the old event format. This covers a prompt opened before the machine has received the hub’s enrollment reservation. The migration exclusion also covers an inherited permission opened by the older Hub whose current Needs card cannot be linked to its opening prompt, including a prompt tracked by a receipt-capable machine with a delayed clear. Keep an unproven hold until positive settlement or until the original pane is confirmed stopped and a replacement launch is confirmed. Keep the original card and queue through a refused, pending, or failed replacement launch. A generic delivery ID, missing machine prompt, or staged acknowledgment alone cannot settle that hold. Preserve verifiable applied and superseded acknowledgments without altering a newer or unrelated prompt. Use the existing confirmed replacement path and retain eligible queued entries in their original order. The machine must distinguish a positively applied legacy clear from a merely staged or retriable acknowledgment before treating the legacy hold as settled. Tagged events for committed or pending enrollment use only the guarded path. On an uncertain result or restart, query committed enrollment using that ID. An already committed enrollment can be confirmed even if a prompt has opened since, without requiring the pane to be idle again. Before acknowledging any permission event against a pending enrollment, confirm enrollment or save the full event durably against that reservation. Reconcile and apply it using the guarded protocol and the original event identity. A hub with a pending enrollment reconciles before forwarding a key or dispatching input, and the pane snapshot exposes the confirmed prompt identity once enrollment settles. Retry an uncommitted enrollment only at a clean boundary. Until the machine commits, keep legacy prompt handling. After enrollment, ignore untagged legacy permission events for the authenticated session regardless of missing pane fields. Unscoped permission notifications cannot gain an epoch just because they arrive after enrollment. This applies to both direct and raw-spooled input. Use them only to request a fresh machine observation. A currently recognized prompt can establish its own epoch. For enrolled Claude sessions, continue pane observation after the notification, including when the first capture predates the rendered prompt. Continue enrolled Claude pane discovery at startup and on the normal poll even if the notification was already acknowledged. Only a positively observed prompt can produce an open event.

### 3. Settle the queue and turn together

- Reconcile unresolved operations on startup and queue retries independently of idle, usage, permissions, restart and ordinary dispatch holds. Machine reconciliation checks retained receipts and turns at startup and periodically for definitive loss of their original pane, including when the private session record still says ready. Use confirmed pane/process evidence rather than a failed probe or hub-side absence alone. A spontaneous exit or crash after pane kill but before saving stop follows the same stop-evidence checks as explicit stop. Keep the same receipt and hook locks through both paths. Stop cleanup must not remove a lock or queue while in-flight writers can still use it. Revisit stopped sessions with pending completion evidence even without a successor or queued entry. Hub receipt and completion reconciliation likewise runs independently of queue length until settlement. For a live retained Codex turn with a valid managed generation, let the existing recovery scan run with an empty queue when normal evidence and hold checks allow. Use its existing evidence checks for inferring a live lead has become idle. For receipt settlement, also accept a matched Codex abort from the original bound rollout after the receipt boundary. Prepare it as an interrupted terminal outcome with any matching limit or usage evidence. It must not clear a newer turn or mark an ambiguous turn ended. Original-machine receipt queries also run after replacement. On acceptance, save the history entry and queue removal as one durable hub transition keyed by submission ID, carrying the actual rendered payload/version and original recipient. Advance only that recipient's delivered style version. Guard against duplicate history through retries and any history spill. Make the durable sent record available to normal thread chat after queue settlement, including records spilled to sent history and after restart when a transcript is unavailable. Use the original visible user message and its stable queue ID for the chat row, with current formatting and visibility rules for forwarded messages, card answers and internal results. Keep style trailers and private input out of the visible row. Merge with provider transcript items using the matched receipt and original transcript record identity or verified post-boundary record ordinal. When the matching row arrives, show a single visible message with stable identity. Do not merge unrelated messages only because their text matches. A terminal receipt consumes the entry without restoring busy. In the same durable transition that clears the input reservation, record any outstanding completion hold and its identity. This transition also records sent history and removes the queue entry. Clear it only after durable application of the matching completion, including usage and limits, or confirmed terminal stop with no completion due. Confirmed pane/session termination is a terminal outcome for a durably accepted operation even when the provider emitted no completion. Under the same machine ownership serialization, persist a stop disposition only after resolving already received and raw-spooled completion candidates for that session, including those written while the service was offline. Resolve polled completion effects through the normal connector pipeline before publishing a no-completion stop. Discover and bind the original log if it was not already bound. Keep completion reconciliation pending when the log or its ownership cannot be established. Return confirmed physical stop independently so Live Restart can start the replacement while delivery remains held. In both live polling and stop reconciliation, atomically persist the provider row identity, cursor and full prepared event before relay. Reuse that identity and event on replay. Preserve any matching completion and its effects, and release the hold once that completion is applied. Keep durable pending evidence if attribution is still uncertain. Serialize the decision with hook preparation and account for raw files awaiting admission before declaring no completion due. Stop alone must not convert an unknown acceptance into accepted or unsent. Link the receipt to a durable completion event or evidence that the hub already applied that event. Retry delivery or retrieval of the same full completion through that identity even if managed recovery would normally skip an idle lead or its earlier reply was lost. If recovery is needed after machine restart, the same sequence, event identity and usage reading must be available. An accepted current active turn keeps later ordinary sends waiting until completion. Keep its receipt-linked turn record after queue settlement and across replacement. Before a successor sends queued input, resolve the outgoing accepted turn by applying its completion effects or confirming terminal stop with no completion due. Before releasing the successor, recheck the effective limit for its own account using the newly applied reading. A successor on a different account follows its existing admission rules. Revalidate against any newer or already applied turn state.
- Protect enrolled delivery from the existing same-name account switch at admission. Before any switch side effects, refuse or defer the switch when that pane has an unresolved input, buffered draft, or accepted turn whose completion is unsettled. Use the same machine ownership boundary as input. If automatic switch admission was deferred locally or definitively refused for this receipt reason, persist that fact with the existing source account limit. Recheck deferred choices on startup and periodic reconciliation, including with an empty queue or after settlement was saved before the next switch request. Both the scan and switch dispatch skip frozen Handoff threads. When settlement clears the receipt gate, re-evaluate the existing automatic switch eligibility against the still-live source and current limit. Retry through the existing switch path if eligible. Clear the deferral if the limit expires or the source changes. An ambiguous switch attempt stays held and does not use this retry path. Once switch admission wins, reject input effects until the machine reports a ready pane and the hub can verify the same session, pane generation and account. Pin that tuple before dispatch and reject stale requests at the machine. Preserve prior receipt records and applied completion identities if the existing switch succeeds. If switch or account ownership remains ambiguous, hold queued sends and retain evidence. Full interrupted-switch recovery, transport recovery by switch ID, and outgoing provider hook attribution across respawn belong to the follow-up. Do not implement a new switch recovery workflow here.
- Preserve one saved reviewer report per ordinary turn. On replacement keep any unresolved old operation tied to the original session and establish a durable ordering barrier before later messages can dispatch, including Send now. Reject Send now before it can reorder the queue whenever an unresolved operation already owns the next dispatch, even on the same lead. Preserve guarded mid-turn Send now on Claude, Codex and Antigravity. Antigravity still uses its genuine Stop or existing positive idle completion evidence. Both completion sources must resolve to the same durable turn identity in the original bound conversation and transcript interval. Record the matching user-input row and transcript boundary with the accepted turn and keep completed mappings across restart and later submits. Before the bridge relays or spools an Antigravity Stop, attach a source-time boundary from the validated original transcript. Include file identity and the last complete byte offset plus the unique matched user-row coordinate when available. Keep that evidence unchanged on replay. Use the captured interval to attribute the Stop even if a newer turn used the same text. If the source snapshot cannot distinguish candidates, keep the Stop ambiguous. Conversation ID or message text alone cannot identify an occurrence. For Claude Stop and StopFailure, capture predecessor evidence at the hook source before direct delivery or staging. Keep the original CLI session and pane identity, the validated bound transcript file identity, and the last complete record boundary or provider turn coordinate. Preserve those fields and the terminal effects through raw replay, including when a newer run is already active. A Claude Stop is a completion candidate. Before it releases delivery, verify the original run is terminal using connector evidence such as stable idle with no continuation, verified interruption, or an independently confirmed successor. If another Stop hook continues the same run, retire that Stop candidate once source evidence shows continuation after its boundary. Persist that retirement so replay cannot promote it later. The terminal attempt supplies the completion effects. Resolve matching staged candidates in source order before releasing delivery, including a later StopFailure that terminates a continued run. For a rate-limit failure, capture the original observation time and the applicable usage snapshot for the original account and pane when staging. Derive the expiry from that captured evidence. If no applicable snapshot exists, anchor the existing fallback duration to the original observation time. Keep the resulting expiry through replay. A retry after expiry cannot generate a fresh hold. Apply account and session limits using original observation identity and time, never the relay clock. An older or expired event can settle its own turn but cannot overwrite or delete a newer account or session limit, clear the newer run, or schedule a Continue or switch for it. A session ID, an error string or the current pane alone cannot identify the predecessor. If a failure lacks a verified turn coordinate, keep it pending until attribution is possible. Before publishing a fallback completion, admit and resolve already-staged genuine completion candidates for that same turn through the shared preparation boundary. This includes Antigravity idle inference and Claude interruption settlement based on idle or a successor. Apply a staged predecessor Stop or StopFailure before releasing ordinary delivery without clearing an already-active successor. If both sources refer to that turn, retain the genuine failure, usage or limit effects before allowing later delivery. An ambiguous applicable candidate keeps completion held until reconciled. A delayed Stop for an already completed turn cannot clear a newer turn. Keep ambiguous Stop evidence pending or deduplicate it once ownership is resolved. If the old turn may have ended while a verified owned draft hides the idle footer, and Enter definitely had no effect, safely clear only that exact focused draft under its receipt before retrying the existing completion check. Once the completion and holds apply, finalize the old operation and resume that entry as ordinary input. Keep unresolved or clipped drafts held when exact ownership or a no-effect Enter cannot be proved. An intermediate planner or tool request alone cannot settle the old turn. For both the first mid-turn dispatch and retries on supporting connectors, the machine verifies the intended boundary before paste and again before Enter. Use current provider evidence, including already-written completion records not yet prepared by the poller. If active ownership cannot be confirmed, wait. If the intended active turn ended or ownership changed, return definite no effect if nothing pasted, or the recorded buffered draft if paste already succeeded. Wait if the evidence is uncertain. A retry of the original Send now preserves its mid-turn intent and entry priority, subject to current admission holds and the original turn ownership. If the intended turn ended before the input was sent, apply that completion and any holds first. For confirmed unsent input, resume as the next eligible ordinary input. If the original operation still owns a confirmed intact draft with no Enter effect, submit that draft as the next ordinary input with Enter only, using the original ID and payload and associating acceptance with the resulting turn. For a Codex Send now paste with no Enter effect, retain the prior generation and allow its existing managed recovery to treat a ready composer containing exactly this operation’s confirmed pinned draft as idle evidence. Recheck draft ownership and content at completion preparation. Use the same verified ownership check for prior-turn recovery, the recovered-turn submit guard and new-turn baseline capture. Keep the existing rollout match, idle grace and newer-turn checks. With the guard satisfied, capture and persist the new baseline immediately before the Enter-only retry. Keep the prior guard available until acceptance commits. A definite no-effect failure preserves the draft reservation and lets the same operation verify the guard and retry again. A possibly effective Enter uses the pinned new baseline to reconcile before any repeat. Other nonempty or unverified composers remain ineligible. Preserve the unresolved record and original entry before applying replacement queue filters, including filters that normally drop restart context and special-thread entries. If accepted, settle once against the original recipient and resume the replacement's normal ordering. If finalized unsent, put the entry back before its former successors, preserving existing restart context ordering once delivery resumes. For a finalized-unsent entry that existing replacement rules would discard, apply those rules only after settlement. On both replacement paths, refresh unsubmitted restart context from the settled entry and history before pinning its rendered text. Show existing delivery error/status UI while genuinely uncertain. No timeout may clear ownership or let a later entry skip the barrier. Take back follows existing user-message eligibility plus proven no effect. An outstanding operation requires machine finalization before removal, including when the initial lookup is empty. The UI and API use the same disposition rule and keep legacy behavior for legacy entries.

- Before invoking any Archive action with side effects, refuse it if an enrolled input, pinned legacy fallback, or associated turn completion is unsettled, including a live accepted turn whose queue entry was already removed. Keep the session and worktree intact and show that Archive can be retried after delivery settles. Reconciliation continues independently. Apply the receipt check supported by the machine at its Archive admission before setting the closing flag or canceling uploads. The hub guard also applies when the machine is too old to provide its own receipt check. Use an admission boundary independent of the cleanup lock held by an open upload stream. Serialize enrolled dispatch admission against that boundary. If input owns the receipt first, refuse Archive. If Archive wins, its existing durable marker prevents new input effects during cleanup on capable machines. On a machine without that protection for all applicable input routes, save a hub input hold before the Archive request, under the same admission boundary as dispatch. Keep the hold across a lost reply or restart and block legacy and enrolled dispatch, all browser terminal keys, and replacement input until Archive has a definitive outcome. A normal completed result archives the thread. A proven refusal before cleanup releases the hold. For a definitive partial result, including an explicit pending-session reply that ends this Archive request, apply the existing stopped-session, kept-checkout and upload-failure handling, then release the hold in the same save that keeps the thread open for the existing retry and replacement paths. Reuse existing Archive status or result evidence where available and leave ambiguous outcomes held for the Archive recovery follow-up. Outside that guard, use the existing Archive path. Handoff retains its quiet requirement and rejects pending input, retained turns and pending completion effects before freeze or export, including with an empty queue and a retained turn.
- Defer genuine completions while a queued submission is unresolved and could change which turn is current. Preserve original completion identity and event data, including usage and limit information, in the existing durable machine spool/state if the machine cannot yet attribute it and in hub state if the hub cannot yet apply it. Use one crash-safe preparation boundary for genuine hooks, raw-spool replay, and polled or inferred completions. Persist event identity, turn sequence, full prepared event including the usage reading, and cursor advancement together before event relay or raw-file cleanup. Give a genuine hook a stable source ID before the bridge first posts it. Scope that identity to the original session and carry it into raw fallback. For completion events, stage the raw record durably before the bridge makes a request that can stall or before a hook child can time out. Use durable handoff or definitive rejection to clean up that record. A direct POST and spool drain can race safely under the same source ID. If preparation already committed, replay that exact event without allocating a new sequence or reading the cursor again. Preserve handling for older postings that lack an ID. Durable deferral must precede acknowledgment or deletion of the source event. Revisit after either restart and receipt settlement, including finalized-unsent queued input. Apply a completion once to its matching turn. It may settle an older operation without releasing a newer active turn or consuming its usage. Save the resulting state before trying the next delivery. Keep relay off the machine lock used by the next submit. Preserve the managed Codex completion path and existing holds.

### 4. Integration boundaries

- Document how future lead succession can ask whether a reservation is settled and whether its original turn is active or ended. Only a settled receipt clears this delivery boundary. Account selection, machine preparation, succession fencing, and Agents display are outside scope.
- Keep Codex completion inference in its existing owner. This change supplies durable input ownership and completion application around the managed-turn path and preserves one-report-per-turn delivery. Keep any provider-specific parsing and evidence in its connector. Update the connector contract and router if interfaces move. Document durable input, the Pi exception, the temporary Archive and terminal submission guards, and mixed-version behavior in the machine and viewer APIs. Update the Threads, Settings, Agents and models, Handoffs, and Assistant and project lead guide entries, guide index and shifted source references. The Handoffs entry explains that receipt-linked completion can keep export waiting with a stopped lead and an empty queue. The assistant and project-lead queue entries explain when unresolved delivery delays Take back or sending to a replacement. Update affected ownership routers.

### Validation

- `node --test machine/test/service.test.js machine/test/codex-missed-turn-end.test.js machine/test/codex-lead-recovery.test.js machine/test/agy-submit-recovery.test.js machine/test/name-guard.test.js machine/test/kimi-turns.test.js machine/test/pi-turns.test.js machine/test/switch-http.test.js machine/test/session-compaction.test.js machine/test/char-hook.test.js`. Use fake tmux and temporary state. Exercise accepted/active and accepted/ended receipts, ordinary non-Codex acceptance across restart, absent lookup and late dispatch after finalization, duplicate and mismatched IDs, ambiguous interruption around paste and Enter, confirmed draft with Enter-only retry after restart, and confirmed same-turn Codex Send now. Verify a stopped pane releases a proven unsubmitted draft. Verify browser Enter and C-m cannot submit a draft on enrolled leads, including when it is owned by a receipt. Verify Codex Tab cannot submit a draft, and Backspace and clear-line after paste cannot mutate a receipt-owned draft. Delay Escape and Tab from an original prompt until a replacement or refocused composer is visible and verify neither key leaves. Verify a confirmed permission response remains available, rejects an observable prompt replacement or changed selection, including when the displayed text is identical but the structured ID or observed epoch changed, and does not alter turn ownership. Verify an empty composer visible under a modal cannot receive a paste. Send a multiline report larger than the visible composer through the tracked initial paste and check it sends once even when the provider shows only a paste indicator. Lose continuity after paste and show that a visible matching prefix cannot authorize an Enter retry. Show a permission dialog between a successful queue paste and the first Enter while the same turn still owns the pane. Verify the queue receipt stays buffered or unresolved and the dialog never receives the queued Enter. Exercise active Antigravity Send now on the same turn. Also test a definite Enter failure with an owned draft hiding the footer, a missed Stop, and eventual safe clear and ordinary retry. An intermediate planner tool-call response cannot prove completion. For ordinary Antigravity delivery, show the approval after paste and return to an intact draft without its idle footer. Verify prompt dismissal clears only that permission hold before Enter-only retry. Reconcile after a crash between permission keypress and saving the clear. Test instrumented service loss after recording Enter intent but before the keypress with the modal still present. Verify receipt and history remain unsettled. Then add a matching post-boundary Antigravity row in the bound file and verify recovery. A matching earlier row, replaced file or unverified unbound transcript cannot settle it. Verify compaction admission waits for an unsettled receipt, queued admission waits for existing compaction, and a watcher resumed after its compaction clears cannot write over a queued draft. Verify synchronous failed-submit cleanup clears its own draft before releasing the marker and ordinary delivery resumes through the existing path. Separately exercise Claude and Kimi with successful tmux effects but no matching provider acceptance. Each remains queued without writing history until a matching post-boundary record arrives. Cover a missing binding before paste, then bind it and submit a report larger than the visible composer. Exercise first chat on an empty-brief Claude launch with no initial file. Create its launch-bound transcript only after the input, restart after a lost acknowledgment, and verify settlement once. Test active Claude Send now being received in the same turn and in its next turn after it leaves the provider’s queue. Verify the old completion’s limit applies without clearing the newer active turn. Reconcile a lost reply while Claude has queued the input and verify there is no second paste. Verify a task-notification attachment cannot settle a receipt. Use a wrapped and padded long Claude report in the transcript and verify the original pinned text remains in history. Verify provider-local commands are refused before input, are not retried on restart, and can still be taken back. Exercise Claude browser interruption both for a retained active turn and while evidence of an already-issued Enter is delayed. Verify one keypress, typed intent across a lost reply, and settlement without a normal Stop hook when the original run is confirmed interrupted. A newer or ambiguous run remains protected from an old interruption record. Delay a browser interruption request until the displayed run has been replaced and verify no key is sent. Separately start the successor or show a permission dialog during interruption intent persistence. Verify the pre-key recheck records no effect and refuses both cases. Interrupt a run with a provider-queued receipt and no idle gap before the receiving turn. Verify only the predecessor is closed. Try recalling keys immediately after possible Enter and again after provider queue acceptance. Neither can remove the owned input. Exercise stop or replacement from the queued-in-provider state with proof of discard and with an ambiguous outcome. The first restores queue order without history, the second retains the hold. In acceptance fixtures, feed an earlier identical message, Claude tool-result and synthetic user rows, and Kimi child and system-origin prompts before the valid record. Assert none settles history or releases the queue. Exercise an Antigravity startup failure and a startup limit before initial transcript binding. Verify role-bound failure evidence enables ordinary delivery once the failure or limit clears. Exercise a pre-upgrade failed Stop with the old event shape, including the safe restart path when binding cannot be established. Exercise the existing assistant and project-lead stop and recovery path and verify eligible messages remain queued. Through Settings, verify a project-lead Off reply with stop pending leaves the original session live and the queue intact. Confirm stop in the existing session state before re-enabling and verify the queue survives replacement. Restart after saving the guarded permission clear but before relay and verify the same event clears its hub hold without a second keypress. Verify genuine completion and usage survive deferral, startup and replay. Cover Kimi stop before log binding and Kimi crash after relay before the next poll. Verify first paste preserves a browser draft, the enrolled endpoint refuses Pi before terminal effects, and the existing Pi path still works. Stall a completion hook request and verify the event is already recoverable on disk. Crash around genuine Codex hook preparation and verify raw replay preserves its original usage reading and event identity. Lose the direct hook reply after preparation commits and verify fallback has the original source ID. Assert no terminal effects from lookup or unsupported endpoints. Race Archive against enrolled submit and browser key requests in both orders, including a lost Archive response. Keep an in-flight upload open until Archive refusal returns and then verify the upload completes. Exercise switch admission with a confirmed buffered draft or unsettled turn and verify the original pane stays intact. For explicit stop and discovered pane loss, pause an in-flight writer, start stop cleanup, and admit a second writer. Verify both remain serialized through terminal disposition. Admit a switch before an input request and prove input waits. Delay a first POST until the new generation is ready and verify it cannot type. Reject admission when the hub and machine disagree on pane or account.
- `node --test viewer/test/app-hub.test.js viewer/test/app-codex-missed-turn-end.test.js viewer/test/app-live-restart.test.js viewer/test/project-lead.test.js`. Use isolated hub and machine instances and count actual terminal writes and sent history. Lose the acknowledgment for the input that starts a turn with two saved reviewer results waiting. Restart the hub and machine before receipt settlement. Cover both a completion before the acknowledgment and a turn still running. Exercise lost acknowledgment for a released report, late replay of the prior completion, one report per ordinary turn, receipt lookup under a hold, both mixed-version directions, a lost legacy fallback reply followed by machine upgrade, replacement with an unavailable original machine followed by accepted and finalized-unsent outcomes, and user Take back using a late request race. Change the writing style between paste and retry and assert history and the delivered version match the pinned payload. Restart the hub after acceptance while the original machine is unreachable. Open a fresh chat and assert the sent user message is present once. Exercise the same offline chat after enough confirmed messages to spill receipt rows from the thread file. Restore the provider transcript containing identical earlier messages and the matching record, and verify only the corresponding record merges. Cover a genuine completion deferred across each restart and applied once after the queued receipt resolves, plus a newer turn that the old end cannot release. Ensure refusal, empty no-op and permission response leave the same hub generation recoverable, including a lost machine key reply. Exercise a hub crash before the POST and automatic finalization for queued card answers and reports. Deliver an ended receipt before a delayed limit event and verify the next report waits, including after a lost managed completion reply. Delay the first Send now POST until its intended turn ended with a limit not yet applied at the hub, including a completion the provider wrote but the machine poller has not read. Assert zero pastes or Enter presses until ordinary delivery becomes eligible. Separately test a machine that reports idle on the first lookup while the hub still targets the active turn. Select a message behind another one, defer before the POST, and restart the hub. Expire a limit that queues Continue and verify the selected entry retains priority behind only required restart context once ordinary delivery becomes eligible. Test a missing shared startup or pre-upgrade boundary and an older machine that lacks guarded input. Both wait for ordinary dispatch. Verify it cannot press Enter or start a new turn. Verify Send now cannot reorder unresolved input, its safe retry retains the intended priority, replacement context reflects settlement, and Archive and Handoff leave evidence available until settlement. Cover a confirmed stop with no provider completion, a confirmed stop with an already recorded completion, and hub restart after history and completion hold are saved together. Cover Send now retry of an intact draft after its intended turn ended. Exercise existing managed recovery of a finished prior Codex turn with a verified Send now draft still in the composer and no live hook, then exercise the guarded Enter-only retry after an additional definite failure and verify the new baseline. Cover confirmed stop before the Kimi poller reads a stored limit, and replacement after an active receipt has settled history but before the original turn completes, including a successor placed on the same account before a limit arrives. Verify that confirmed physical stop permits replacement startup while final completion evidence is still pending. Verify Archive refuses before side effects with an unresolved input, a lost legacy fallback acknowledgment on an older machine, or an accepted turn whose input has already left the queue, then allows the existing Archive flow once settlement is durable. Lose an older machine’s Archive reply before dispatch and restart the hub. Verify its durable hold prevents both Enter and a non-Enter browser key while cleanup is pending. Verify a definitive pending-session, rebase or upload-removal result clears the hold and preserves ordinary retry or replacement. With an empty queue and a retained managed Codex turn, recover a matching missed completion and verify the hold can clear. Repeat after confirmed same-turn Send now and verify the original managed generation still matches. Test a matched Codex abort without a completion hook, and verify old or ambiguous abort evidence never clears a newer turn. Verify Pi queue delivery does not enroll and both browser Enter and C-m use the legacy keys route without reserving a receipt. For a physically stopped original lead with an empty queue and only the retained turn unsettled, verify Handoff eligibility and export both wait and both clear after settlement. Restart both services while stopped-session completion evidence is pending and provide it later without adding a queued entry. Cover spontaneous pane exit and service loss between pane kill and stop persistence, proving a retained accepted turn settles when the original pane is confirmed gone. Save receipt settlement after an automatic switch was deferred, restart the hub before reevaluation with an empty queue, and verify an eligible switch retries before the source limit expires. Freeze an otherwise exportable thread after selecting a retry and before the POST, and verify no switch leaves. Assert that a raw-spooled completion with a limit survives confirmed stop before replay, and that replacement filtering preserves an unresolved context or otherwise dropped entry. Deliver a late old-turn completion and a late clear for a different prompt on the same pane and turn. Verify the newer hold and its Needs card remain open in both cases. Restart the machine after saving the first prompt but before relay. Then replace a prompt without an intervening ready frame, restart before replacement relay, and replay the predecessor’s open. Deliver the replacement’s clear before its own open and restart the hub after acknowledgment but before sending and replaying that open. Verify neither the hold nor its Needs card reopens. Verify a still-open legacy prompt stays on its old path through service restart. After it clears, lose the enrollment reply and open a new prompt before the hub records enrollment. Restart each service and verify the existing enrollment is recovered and the new prompt can be answered. Deliver a guarded open before the enrollment lookup and verify the exact prompt identity survives acknowledgment and restart. Replay an old hub event, a raw pre-enrollment spool record and a delayed unscoped direct Claude notification after enrollment when no prompt is visible, and verify none can create or change a hold. Race a delayed legacy submit against enrollment and prove it cannot type. Exercise enrollment with a legacy prompt that opens while its request is pending and whose clear is delayed across the attempted commit. Delay enrollment POST until a fresh legacy prompt opens and clears. Restart after the machine saves dismissal but before relaying the legacy clear. Verify enrollment waits for the hub to apply the replayed clear and a staged response cannot advance the transition. For Claude, let the initial observation miss the prompt, restart the machine, reveal it on the next observation and verify the guarded hold appears. Verify the enrolled consultation entry point preserves an unrelated draft, the deadline and hidden history, and refuses while an enrolled operation owns the pane. A definite Enter failure can still retry the same verified live request without repasting. Clear the new prompt and verify no hold is stranded. Stall clear ingestion while the permission-key route is holding the hub lock. Verify the key request returns after the clear is durable, then let relay complete. Assert private consultations retain their deadline and stay out of public history.
- `npm --prefix viewer run test:browser -- test/app-take-back.spec.js test/app-send-now.spec.js test/app-agents-decks.spec.js`. In the terminal fixture, verify a delayed key keeps both the prompt ID and selection from the displayed frame, including when a newer fetch has arrived but xterm has not displayed it, refuses confirmation when the selected action is offscreen in scrollback, binds an observable same-text prompt replacement to its current ID, owned drafts cannot be edited, and the copy-to-chat and clear-composer guidance survives a fresh pane poll. Queue Escape or Ctrl-C while the old run is displayed and a newer pane response waits to paint. Assert the request carries the displayed old run identity and the machine rejects it if ownership changed. Cover the visible eligibility and status of a confirmed-unsent versus an unresolved message and preserve ordinary Send now behavior.
- In the machine fixtures above, use the actual hook bridge to stage the first Antigravity Stop of two identical prompts. Advance to the second turn, restart, replay and assert the first coordinate survives and only that turn settles. Make the first staged event a failure with a limit and verify the hold applies before further dispatch. Separately stage a Claude predecessor StopFailure at the source, interrupt its run with queued input, begin the successor before replay, and verify the predecessor’s applicable limit applies without clearing the successor. First deliver a delayed failure after its original reset while a newer account and session limit is active. Verify neither hold changes and no fresh hold is created. Exercise a Claude Stop whose parallel hook continues the same run, then stage a later StopFailure with a limit. Replay the continued Stop first and verify only the terminal failure settles the turn, including its limit.
- `node connectors/export.js --check` if a manifest changes.
- Exercise an older Hub’s persisted unscoped permission card with a receipt-capable machine’s delayed clear across both restarts. Verify the current card and queue survive replay and failed stop. After confirmed replacement, count one submit, paste, Enter and sent row per eligible queued entry in order across another restart. Keep the verifiable old-Hub applied and superseded controls passing.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| Compaction keeps its existing restart, timeout and lost-reply behavior, including its watcher and completion delivery. | Collin explicitly kept that workflow outside this release. Shared admission keeps compaction and enrolled queued input from taking the pane at the same time. | review-round-39 |
| Private consultations keep their existing restart, expiration and lost-reply behavior, including cases where private input was buffered or already accepted. | Collin explicitly kept that workflow outside this release. The separate entry point retains deadline and privacy rules and cannot bypass unsettled enrolled input. | review-round-39 |
| A pane-only provider can replace a permission prompt between consecutive observations with one whose request and selection render identically. | Collin accepted this unobservable timing case. Validate the current pane, turn, observed prompt epoch, complete visible permission scope and selected action. Reject every observable mismatch. | review-round-27 |
| Antigravity or Kimi can display a recognized permission dialog without a structured provider instance ID. | Collin chose to keep these providers. Use the locally observed prompt epoch and exact visible action. An unclear permission scope or focus still requires refusal before sending a key. | review-round-27 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| 1 | Continue a Claude run after its first Stop, then finish it with a rate-limited StopFailure. Replay the continued Stop first after machine restart and verify only the terminal failure releases the turn or changes the limit. | 51 |
| 2 | First deliver an older failure after its original reset while newer session and account holds are active. Verify the original turn can settle without removing, replacing, or extending either newer hold. | 51 |
| 3 | Use the actual provider hook bridge and persisted state to verify the source-time evidence survives relay or restart. When a successor is active, only the predecessor completion effects may apply. | 49–51 |

## Review Rounds

### Round 1 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since previous round:** First review of the full Spec.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | Absence may follow a crash before dispatch. | upheld | Automatically finalize absent or definite no-effect operations during reconciliation. |
| Mechanics | Major | An ended receipt can precede the limit event. | upheld | Link the durable completion and hold delivery until its effects apply. |
| Mechanics | Major | Browser Enter could submit another operation's buffered draft. | upheld | Block independent Enter while a queued operation owns the composer. |
| Mechanics | Major | A stopped pane can strand a known unsubmitted draft. | upheld | Finalize once proof of no submission and loss of the original draft are both established. |
| Mechanics | Major | Send now can reorder an unresolved submit or lose its intent. | upheld | Guard before mutation and persist dispatch intent. |
| Mechanics | Major | Archive can destroy evidence and stop retries. | upheld | Gate Archive on receipt and required completion settlement. |
| Mechanics | Minor | Unsent restart context can show stale receipt state. | upheld | Render from settled history before pinning the context. |
| Mechanics | Minor | Validation omits the machine name guard selected by the picker. | upheld | Add the targeted command. |

### Round 2 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 1:** Automatic unsent finalization, completion and usage before queue release, ownership of buffered drafts, Send now ordering and retry intent, Archive gating, refreshed restart context, and an added targeted test command.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | A confirmed stop may never emit a provider completion. | upheld | Persist terminal stop evidence after preserving any recorded completion. |
| Mechanics | Major | A crash between queue removal and saving a completion hold could release delivery. | upheld | Persist the hold in the same transition. |
| Mechanics | Major | Send now may leave a draft after the intended turn ends. | upheld | After applying the earlier completion and holds, retry only Enter as ordinary input under the original receipt. |
| Mechanics | Major | Handoff with an empty queue may miss a pending Enter. | upheld | Check the same boundary as Archive before Handoff freezes the source. |
| Mechanics | Major | Broad enrollment includes private, deadline-bound consultations. | upheld | Preserve the existing consultation path and privacy rules. |

### Round 3 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 2:** Confirmed stop without a completion, atomic completion holds, Send now draft retry after turn end, Handoff gating, and the private consultation exception.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | Prior Codex recovery requires an empty composer even when Send now owns a draft. | upheld | Allow the exact verified draft for the prior generation's existing recovery. |
| Mechanics | Major | A raw-spooled completion may predate confirmed stop. | upheld | Resolve raw backlog under the completion ownership boundary. |
| Mechanics | Major | Enter settlement also needs an atomic completion hold. | upheld | Save the hold in the same transition that clears any input reservation. |
| Mechanics | Major | Replacement filters can discard entries with unresolved receipts. | upheld | Preserve unresolved entries and resolve before applying filters. |
| Mechanics | Minor | Handoff coverage can pass without testing idle Enter. | upheld | Exercise both eligibility and export with an otherwise quiet thread. |

### Round 4 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 3:** Allow exact owned draft evidence for prior Codex recovery, account for raw-spooled completions during stop, save Enter completion holds atomically, preserve unresolved entries through replacement filters, and test Handoff with only Enter pending.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | The guarded retry cannot start with an owned Codex draft. | upheld | Share verified draft evidence through recovery, the guard and baseline capture. |
| Mechanics | Major | A stopped Kimi session may have an unread limit record. | upheld | Resolve connector-polled records with the normal cursor before publishing terminal stop. |
| Mechanics | Major | An accepted active turn can outlive queue settlement and affect replacement. | upheld | Persist the turn record and gate replacement dispatch until it settles. |

### Round 5 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 4:** Draft-aware guard and baseline capture, unread polled completions during stop, and accepted active turns retained through replacement.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | A definite failure can strand the prior managed guard on repeated Enter retry. | upheld | Preserve the prior guard and reconcile any possible Enter using the new baseline. |
| Mechanics | Major | Kimi can stop before binding the log. | upheld | Bind or keep stop pending. |
| Mechanics | Major | Kimi replay can assign a new event identity after a crash. | upheld | Persist row identity, cursor and event together before relay. |
| Mechanics | Major | Successor admission can miss a newly applied limit on its account. | upheld | Recheck the account after the outgoing completion applies. |
| Mechanics | Major | Pi can report acceptance before startup Enter is resolved. | upheld | Make delayed Enter receipt-owned and restartable. |

### Round 6 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 5:** Preserve guards on repeat draft retry, use durable provider row identity for Kimi stop and polling, recheck successor limits, and enroll Pi startup Enter under its receipt.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | A genuine hook crash can advance its cursor before saving usage in the event. | upheld | Prepare all completion sources atomically with cursor and sequence. |
| Mechanics | Major | Pending Kimi completion evidence can block physical stop. | upheld | Return physical stop independently and retain the delivery barrier. |
| Mechanics | Major | A fast offline Pi turn can be missed by the startup timer. | upheld | Correlate pinned user input and completion against the original log boundary. |
| Mechanics | Major | Archive or Handoff can discard evidence after acceptance but before turn settlement. | upheld | Include retained accepted turns in the gate. |

### Round 7 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 6:** Atomic preparation for all completion sources, physical stop independent of completion reconciliation, Pi offline correlation, and cleanup gating for retained turns.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | Blocking | Gating every live accepted turn makes Archive unusable as a stop action. | upheld | Let Archive stop the pane, then settle evidence before cleanup. |
| Mechanics | Major | Pi may accept the first submission before it creates a file. | upheld | Use an explicit absent-file boundary scoped to the pinned launch. |
| Mechanics | Major | Pi trims its submitted and restored editor text. | upheld | Match Pi evidence using provider normalization and preserve exact rendered history. |
| Mechanics | Major | Direct hook and fallback can have different source IDs. | upheld | Give both the same source ID and replay the prepared event. |
| Mechanics | Major | A stopped session may skip later reconciliation. | upheld | Reconcile stopped pending evidence independently of queue and successor. |
| Mechanics | Minor | Handoff coverage can pass because the lead is busy. | upheld | Use a stopped lead and an otherwise exportable thread. |

### Round 8 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 7:** Preserve Archive as a stop action, handle Pi’s first log and normalization, share direct and fallback hook identity, and retry stopped-session completion without queued entries.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | Archive stop can run before package admission checks. | upheld | Check eligibility before any stop and recheck before cleanup. |
| Mechanics | Major | Archive intent can lose the outgoing session across restart. | upheld | Persist intent and gate replacement until completion, definitive refusal, or safe cancellation. |
| Mechanics | Major | A Pi provider turn end can occur while the agent is still running. | upheld | Require the matched agent-settled event for completion. |
| Mechanics | Major | First paste may append to an existing terminal draft. | upheld | Require a known-empty composer before first paste. |

### Round 9 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 8:** Preserve Archive admission and intent across restart, require whole-run settle evidence for Pi, and check the composer before first paste.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | Cleanup can succeed before the hub receives its reply. | upheld | Persist the machine outcome by Archive intent and reconcile before fresh admission. |
| Mechanics | Major | A Pi settled run can include more than its last user entry. | upheld | Correlate every enrolled user entry to its shared run. |
| Mechanics | Major | Pi can kill the bridge before raw fallback is written. | upheld | Stage completion evidence before network admission or timeout. |
| Mechanics | Major | A legacy Pi startup timer can press Enter on an enrolled draft. | upheld | Own or fence the initial input and verify ownership before all delayed keys. |

### Round 10 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 9:** Collin moved Archive stop and cleanup recovery and Pi/OpenRouter enrollment into two follow-ups. This release uses a pre-Archive refusal while receipt or turn evidence is pending and keeps Pi on its established input path.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | A lost Archive reply can allow new input while the machine is cleaning up. | upheld | Serialize input with the existing machine Archive admission marker. |
| Mechanics | Major | A same-name account switch can destroy the pane that owns a receipt. | upheld | Preserve the original generation and resolve it across confirmed respawn. |
| Mechanics | Minor | Pi keyboard fallback is missing targeted coverage. | upheld | Exercise both Enter forms on the existing route without reservation. |

### Round 11 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 10:** Serialize Archive at existing machine admission, preserve receipt evidence across current same-name pane respawn, and cover Pi legacy keys.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | A delayed first POST can target a new pane with the same session name. | upheld | Pin and enforce generation and serialize terminal writes with respawn. |
| Mechanics | Major | An interrupted ordinary switch may lose pane identity. | upheld | Save the transition before respawn and recover the generation from pane evidence. |
| Mechanics | Major | Upgrade can misclassify an ambiguous legacy send. | upheld | Persist the protocol choice before dispatch and reconcile within that protocol. |
| Mechanics | Minor | A refused Archive can still cancel uploads. | upheld | Perform the machine guard before upload cancellation. |

### Round 12 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 11:** Enforce pane identity on first dispatch and respawn, pin the legacy fallback protocol, and check Archive before upload cancellation.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | A switch interrupted during preparation can strand the source pane. | user-decision | Collin split full preparation recovery into a follow-up. |
| Mechanics | Major | A lost switch reply can pair the wrong account and pane at the hub. | user-decision | Collin split switch-ID reconciliation into a follow-up. |
| Mechanics | Major | Delayed Claude terminal hooks need attribution across respawn. | user-decision | Collin split full outgoing hook attribution into a follow-up. |
| Mechanics | Minor | A refused Archive can mark a live upload closing before the guard. | upheld | Check at admission before touching the closing flag and test with an open stream. |

### Round 13 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 12:** Collin split interrupted same-name account-switch recovery into a follow-up. Keep only admission protection, exact pane identity and a conservative delivery hold. Move Archive refusal ahead of closing the upload stream.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | An automatic switch can be lost after a definite receipt refusal. | upheld | Re-evaluate existing switch eligibility when the receipt settles. |
| Mechanics | Major | A pane can disappear before a stop record is saved. | upheld | Check retained pane identity at startup and periodically, then reuse stop reconciliation. |

### Round 14 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 13:** Retry ordinary automatic switch eligibility after a definite receipt refusal and discover confirmed loss of the original pane even without a saved stop record.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | A hub restart can miss switch reevaluation after settlement. | upheld | Persist deferral and scan eligible records on startup and retry regardless of queue length. |
| Mechanics | Major | Stop cleanup can replace a lock held by an in-flight writer. | downgraded to minor | The Spec already requires the same ownership serialization for input, hooks and stop. Make the lock lifetime explicit for the existing cleanup path. |
| Mechanics | Minor | Machine fixtures cannot prove hub switch retry. | upheld | Cover the restart window in the hub integration suite. |

### Round 15 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 14:** Persist deferred switch reevaluation across hub restart, preserve lock lifetime through stop cleanup, and test both at the relevant layer.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | A delayed first Send now can start a new turn after the intended one ended. | upheld | Pin the intended boundary before dispatch and verify it before paste and Enter. |
| Mechanics | Minor | Deferred switch retry can act after Handoff freezes the source. | upheld | Apply the existing freeze gate to scan and dispatch. |
| Mechanics | Minor | Stop fixture can miss a newly arriving writer using a replacement lock. | upheld | Test an in-flight and a later writer for explicit stop and discovered loss. |

### Round 16 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 15:** Pin the intended turn before the first Send now POST, honor Handoff freeze on deferred switches, and test stop with a late concurrent writer.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | Legacy fallback can send without a mid-turn guard. | upheld | Wait for ordinary delivery if an otherwise enrolled lead lacks guarded mid-turn input. |
| Mechanics | Major | Startup and pre-upgrade busy turns can lack a shared boundary. | upheld | Require a shared machine-confirmed boundary or wait for ordinary delivery. |
| Mechanics | Minor | The stale Send now test can skip unread provider evidence. | upheld | Exercise the delayed poll case before paste. |
| Mechanics | Minor | Deferred switch freeze recheck lacks a targeted race test. | upheld | Freeze between selection and dispatch and assert no request leaves. |

### Round 17 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 16:** Wait for ordinary delivery if guarded Send now or a shared turn boundary is unavailable, and test unread completion evidence and a Handoff freeze before dispatch.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | An idle lookup can replace the active turn the hub intended. | upheld | Preserve the hub’s intended boundary and defer on disagreement. |
| Mechanics | Major | Legacy fallback evidence is omitted from Archive guard. | upheld | Gate pinned legacy fallback at the hub even on older machines. |
| Mechanics | Minor | Unread-completion fixture can miss an early paste. | upheld | Assert zero terminal writes before completion applies. |

### Round 18 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 17:** Freeze the intended Send now boundary at click admission, reject Archive with unresolved legacy fallback, and assert the stale dispatch never pastes.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | A lost Archive reply can permit new legacy input during old-machine cleanup. | upheld | Save a hub input hold before Archive on machines without the input guard. |
| Mechanics | Major | Send now deferral can lose priority before the first POST. | upheld | Save admitted entry priority and intended boundary before lookup. |
| Mechanics | Major | An empty queue can prevent existing Codex inference for a retained turn. | upheld | Allow the existing recovery path for retained active turns even without a queue. |

### Round 19 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 18:** Preserve Send now priority on pre-dispatch deferral, let retained Codex turns use existing recovery with an empty queue, and hold input through uncertain Archive on older machines.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | Definitive partial Archive results can strand the hub hold. | upheld | Apply existing partial-result handling and clear the hold together. |
| Mechanics | Major | Non-Enter terminal input can bypass the Archive hold. | upheld | Gate the full browser keys route. |
| Mechanics | Major | Limit-expiry Continue can overtake an admitted deferred Send now. | upheld | Keep saved user priority behind required context and ahead of automatic front insertions. |
| Mechanics | Major | Same-turn input can invalidate Codex’s live recovery generation. | upheld | Retain the original generation on proven same-turn input and exercise empty-queue completion. |

### Round 20 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 19:** Settle the Archive hold on definite partial results, gate all terminal keys, preserve deferred Send now priority through automatic Continue, and keep Codex recovery across proven same-turn input.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | An explicit pending-session Archive reply may be mistaken for unresolved transport. | downgraded to minor | A parsed partial reply completes the request and existing hub handling reopens the thread. Name this branch explicitly and test it. |
| Mechanics | Major | A newer Codex start can supersede recovery of an already-ended turn. | upheld | Check and settle retained terminal evidence before Enter can begin a newer turn. |
| Mechanics | Major | A matched Codex interruption can strand a retained receipt. | upheld | Settle a matched provider abort as an interrupted terminal outcome without clearing newer ownership. |

### Round 21 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 20:** Settle retained Codex evidence before a potentially newer Enter, accept matched abort as receipt evidence, and cover the explicit pending Archive reply.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | A verified browser draft can keep the prior Codex recovery from settling. | upheld | Allow exact draft evidence while preserving the remaining recovery checks. |
| Mechanics | Major | Approval can be confused with a potentially new turn. | upheld | Match and recheck the permission prompt without changing turn ownership. |
| Mechanics | Major | A deferred Enter can submit a changed draft. | upheld | Recheck draft identity before a physical keypress and require a fresh Enter on mismatch. |

### Round 22 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 21:** Collin moved terminal draft submission recovery to a follow-up. Enrolled leads temporarily guard against terminal submissions while keeping confirmed permission responses and normal editing.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | Legacy Enter outcomes can clear ownership or mark the lead busy. | upheld | Preserve enrolled hub and machine turn state for guarded terminal outcomes and lost replies. |
| Mechanics | Major | A delayed input may approve a different prompt. | upheld | Bind key capture to the displayed permission prompt identity. |
| Mechanics | Major | Editing can destroy an operation’s owned draft. | upheld | Block draft-changing terminal keys until settlement. |
| Mechanics | Minor | Codex Tab can submit the current draft. | upheld | Guard and test its submission path. |
| Mechanics | Minor | A pane poll can erase refusal guidance. | upheld | Cover persistent, actionable browser guidance. |

### Round 23 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 22:** Preserve turn ownership for guarded terminal outcomes, bind permission replies to the displayed prompt, stop edits to receipt-owned drafts, and cover Tab and durable guidance.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | A delayed confirmation can select a different action in the same prompt. | upheld | Bind to both prompt instance and selected action at key capture. |
| Mechanics | Major | A permission dialog can take focus between queue paste and Enter. | upheld | Require verified focused draft immediately before the first Enter and retries. |

### Round 24 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 23:** Bind permission confirmations to the displayed selection and recheck the focused composer after queue paste.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | A modal can cover an otherwise empty composer before paste. | upheld | Require confirmed focus before paste as well as Enter. |
| Mechanics | Major | Clipped panes cannot prove the whole long draft. | upheld | Require full draft evidence and test a larger-than-visible report. |
| Mechanics | Major | Antigravity can strand a permission hold over an owned draft. | upheld | Recognize prompt dismissal and use verified draft evidence in the existing completion path. |
| Mechanics | Minor | Fetched selection can get ahead of displayed selection. | upheld | Capture from the rendered xterm frame and test the display gap. |

### Round 25 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 24:** Require focused composer before paste, full draft verification, Antigravity permission and completion handling with an owned draft, and displayed-frame selection binding.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | Blocking | Requiring full composer readback before first paste excludes normal long reports. | upheld | Use tracked uninterrupted paste and focused composer evidence for first Enter. Require complete draft evidence only for later retries. |
| Mechanics | Major | A planner tool-call response cannot prove Antigravity ended without its idle footer. | upheld | Defer active Antigravity Send now before paste and use ordinary delivery after its existing completion evidence. |
| Mechanics | Major | Permission clear can be lost between state save and relay. | upheld | Persist the prompt clear and event together and replay without another keypress. |
| Mechanics | Major | Scrollback can hide the selected permission action. | upheld | Require the action to be visible at key capture. |
| Mechanics | Major | Pre-paste full readback would strand long reviewer reports. | upheld | Covered by the first-paste change recorded above. Validate an actual oversized report with a clipped view or paste indicator. |

### Round 26 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 25:** Use tracked first paste for long reports, defer Antigravity mid-turn dispatch when its evidence cannot support it, make permission clear durable, and require selected actions to be visible.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | An ordinary Antigravity paste can still hide the idle footer after approval. | upheld | Confirm the matching prompt is gone and focused owned draft restored. Keep completion evidence separate. |
| Mechanics | Major | An old implicit clear can remove a newer permission hold. | upheld | Check prompt ownership for both explicit and implicit clears. |
| Mechanics | Minor | Identical pane text can hide a new prompt ID from the browser. | upheld | Update metadata when identical text is already painted and verify in the browser. |

### Round 27 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 26:** Clear Antigravity permission after a confirmed ordinary buffered draft is restored, make every permission clear ownership-aware, and bind same-text prompt replacements.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | Identical prompt text can conceal an instance change at the machine. | accepted-risk | Check observable identity and action. Collin accepted the indistinguishable replacement and missing structured ID cases. |
| Mechanics | Major | A crash after approval but before clear persistence can strand a hold. | upheld | Recover dismissal from saved prompt and draft state without repeating the key. |
| Mechanics | Major | Multiple prompts can share a turn and pane. | upheld | Freeze and match prompt identity for every clear. |
| Mechanics | Major | Antigravity can treat a modal as evidence of acceptance. | upheld | Require receipt-specific provider evidence across an interrupted Enter. |

### Round 28 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 27:** Keep Antigravity and Kimi enrollment and record accepted limits of screen-based prompt identity. Preserve restart reconciliation for prompt dismissal and require receipt-specific acceptance evidence after interrupted Antigravity input.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | An observable prompt replacement can strand the old hub hold. | upheld | Publish a replacement open, supersede the prior card, and reject older replays. |
| Mechanics | Major | Escape or Tab can act after its prompt or focus changed. | upheld | Bind all provider prompt actions to the displayed prompt and check focus. |
| Mechanics | Major | Interrupted Antigravity input needs a durable transcript boundary. | upheld | Pin file and complete byte boundary before Enter and use the independent launch binding. |
| Mechanics | Minor | Relaying the permission clear within the key call can block on the hub lock. | upheld | Acknowledge durable state first and relay independently. |

### Round 29 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 28:** Propagate observable prompt replacement to the hub, guard non-submit prompt actions, pin Antigravity’s transcript boundary, and relay prompt clears independently.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | A failed startup turn can leave Antigravity unbound. | upheld | Verify and persist launch binding from failed or limited Stop evidence before applying its effects. |
| Mechanics | Major | A crash can save a prompt epoch without its open event. | upheld | Persist the replacement epoch and its replayable open together. |
| Mechanics | Minor | Replay does not exercise a live key call waiting for relay. | upheld | Stall ingestion while the key route holds the hub lock and assert independent response. |

### Round 30 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 29:** Establish Antigravity binding on failed startup, persist prompt replacement with its open event, and exercise independent permission-key acknowledgment.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | A crash can lose the event for a first open. | upheld | Commit prompt epoch and open event together for first opens and replacements. |
| Mechanics | Major | A clear can reach the hub before its matching open. | upheld | Save early clears and apply matching open and clear atomically. |
| Mechanics | Major | A pre-upgrade failed Stop can leave Antigravity without binding evidence. | upheld | Recover from verifiable launch evidence or surface the existing replacement path. |

### Round 31 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 30:** Persist the first prompt open with its event, reconcile a clear arriving ahead of its open, and preserve the queue when pre-upgrade Antigravity launch binding cannot be verified.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | A pre-epoch permission hold can be stranded during upgrade. | upheld | Adopt the observed original prompt or retire only the legacy hold on confirmed dismissal. |
| Mechanics | Minor | Live special leads need an existing path to a safe restart. | upheld | Name their stop controls and verify eligible queued input survives. |
| Mechanics | Minor | The early-clear fixture can pass with volatile state. | upheld | Restart the hub between clear acknowledgment and open replay. |

### Round 32 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 31:** Reconcile pre-epoch permission holds during upgrade, document stop and recovery for special leads, and test durable early-clear ordering.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | An untagged replay can reopen a retired legacy hold. | upheld | Persist the replay fence with retirement and exercise restart. |
| Mechanics | Minor | Project Lead Off can be acknowledged before stop. | upheld | Wait for confirmed stop and exercise the settings path with pending stop. |

### Round 33 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 32:** Fence stale untagged prompt replay after legacy retirement and require confirmed project-lead stop before recovery.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | Legacy prompt events can omit the pane and instance used by the retirement fence. | upheld | Ignore unscoped prompt events by authenticated session routing once migrated or retired. Replay the actual old payload. |
| Mechanics | Major | Settings Off itself can be interrupted before a stop starts. | declined | The receipt plan checks existing session state before replacement and preserves the queue while it is live. Repairing the independent Settings lifecycle at routes.js:802 and project-lead.js:386 is outside this delivery contract. |
| Mechanics | Minor | Pending-stop guidance can be read as requiring new Settings UI. | downgraded to minor | Direct users to the existing session state and validate the Settings response and later replacement without adding an independent control. |
| Mechanics | Minor | Settings recovery guidance belongs in the matching guide. | upheld | Include the Settings guide along with Threads and the guide index. |

### Round 34 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 33:** Move migration of already-open permission holds into a follow-up. Keep legacy handling for those holds until they settle or the lead is replaced, then require a clean enrollment boundary.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | The pre-upgrade legacy clear can be lost before relay. | declined | Collin split migration of already-open prompts. They keep existing behavior, including its existing restart limitation, and the original queued input remains available for replacement. |
| Mechanics | Major | The hub can miss committed enrollment while a new prompt opens. | upheld | Reserve enrollment durably and reconcile the machine’s committed mode without requiring a new idle pane. |
| Mechanics | Major | A raw legacy hook can be relabeled as a current enrolled prompt. | upheld | Ignore pre-enrollment prompt records as enrollment evidence and require fresh observation. |

### Round 35 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 34:** Recover a lost enrollment acknowledgment against the original pane and prevent raw pre-enrollment prompt replay from acquiring a new epoch.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | Permission relay can outrun enrollment confirmation at the hub. | upheld | Confirm enrollment or durably defer the full event before acknowledgment. |
| Mechanics | Major | A delayed legacy submit can cross enrollment. | upheld | Fence generic writes on the machine and scope the private consultation route. |
| Mechanics | Major | A delayed direct notification can be mislabeled as a current prompt. | upheld | Require fresh machine observation for all unscoped notifications. |
| Mechanics | Minor | The browser terminal guidance also belongs in Agents and models. | upheld | Include the guide where users are directed to open terminals. |

### Round 36 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 35:** Reconcile permission events during pending enrollment, fence delayed legacy writes, preserve private consultation through its own authenticated path, and require fresh evidence for both direct and spooled notifications.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | A legacy prompt can open while enrollment is pending. | upheld | Wait for its legacy clear to apply before committing enrollment. |
| Mechanics | Major | Claude notification can precede its visible prompt. | upheld | Continue fresh observations before creating an enrolled hold. |
| Mechanics | Major | Expiry can leave a private consultation draft unowned. | upheld | Retain private machine ownership, check deadline before Enter, and retire only verified contents. |

### Round 37 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 36:** Wait for legacy prompt clearance before enrollment, repeat Claude permission observation after notification, and retain expired consultation drafts under private machine ownership until safe disposal.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | A legacy clear can be staged under the wrong protocol while enrollment waits for it. | upheld | Apply untagged events on the uncommitted legacy path and require a confirmed application acknowledgment. |
| Mechanics | Major | Restart can lose Claude’s discovery trigger after the first empty capture. | upheld | Scan enrolled Claude panes on startup and periodically. |
| Mechanics | Major | A private expiry can leave a machine reservation for a draft that is already absent. | upheld | Reconcile independently and release on proven empty composer plus no submission evidence. |
| Mechanics | Major | Compaction and its watcher can write into a permission dialog. | upheld | Use the same pane input and focus checks for compaction writes. |

### Round 38 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 37:** Preserve legacy event application during enrollment, resume Claude prompt observation after restart, release expired private ownership on proven no-effect, and guard compaction writes.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | A crash can lose the clear for a prompt opened during pending enrollment. | upheld | Save that dismissal with its replayable legacy clear. |
| Mechanics | Major | Compaction can hide the prompt it is waiting on. | upheld | Publish guarded prompts and allow matching permission responses while paused. |
| Mechanics | Major | Skipped compaction cleanup can leave its draft buffered. | upheld | Persist cleanup and retry only on verified original draft and focus. |
| Mechanics | Major | A private consultation can expire after an unacknowledged successful Enter. | upheld | Settle private acceptance against its completion and release without public history or replay. |

### Round 39 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 38:** Persist the legacy clear created during pending enrollment, keep permission controls available during paused compaction, resume verified compaction cleanup, and settle accepted private input after expiry.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | Legacy dismissal can be lost before the machine learns enrollment is pending. | upheld | Persist clear events for new legacy prompts observed on capable machines. |
| Mechanics | Major | A paused compaction has no durable settlement for its hub hold. | upheld | Persist matching completion or status, and keep the hold through ambiguous replies. |
| Mechanics | Major | An unexpired consultation can retry after its accepted turn ended. | upheld | Retain and replay the private accepted result through the deadline. |

### Round 40 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 39:** Collin removed compaction and private-consultation restart and lost-reply recovery from this release. Keep their existing behavior and check shared pane admission. Core queued delivery retains the agreed provider coverage.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | A stale compaction watcher can write after releasing pane ownership. | upheld | Recheck ownership under the shared input lock before each write. |
| Mechanics | Major | A fresh-paste guard can block a live consultation’s same-process Enter retry. | upheld | Preserve the retry only for its verified, still-live request draft. |
| Mechanics | Major | Claude and Kimi can report tmux success without provider acceptance. | upheld | Require matching post-boundary provider records for enrolled receipts. |

### Round 41 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 40:** Fence stale compaction writes, preserve the existing verified consultation retry, and name authoritative Claude and Kimi acceptance evidence.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | Synchronous failed compaction can clear ownership before its own cleanup. | upheld | Retain ownership through the existing safe cleanup under the input lock. |
| Mechanics | Major | A missing log binding can strand a long paste before Enter. | upheld | Verify binding before first paste and capture the watermark immediately before Enter. |
| Mechanics | Minor | Acceptance fixtures need stale and synthetic records. | upheld | Add negative cases for both provider readers. |

### Round 42 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 41:** Keep ownership through existing synchronous compaction cleanup, verify transcripts before paste, and cover stale and unrelated acceptance evidence.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Blocking | A fresh Claude lead may not create a log before its first message. | upheld | Permit an absent-log boundary scoped to the fresh launch and verify the first created log. |
| Mechanics | Major | Claude records a human Send now as a queued attachment. | upheld | Recognize correlated human prompt attachments for the pinned turn. |

### Round 43 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 42:** Support a fresh Claude launch without a transcript and match human queued prompt attachments to the original active turn.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | Claude can take Send now input in a later provider turn. | upheld | Defer active Claude Send now before paste, preserving its priority for ordinary dispatch. |
| Mechanics | Major | Claude can wrap and pad long pasted input in its log. | upheld | Normalize for comparison and retain the original payload in history. |
| Mechanics | Major | Local commands may never produce ordinary prompt receipt evidence. | upheld | Refuse them before input and preserve existing queued text. |
| Mechanics | Major | Claude can interrupt a run without a normal Stop event. | upheld | Guard browser interruption keys while a receipt-linked turn is active. |

### Round 44 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 43:** Keep active Claude Send now for ordinary dispatch, normalize long transcript input, refuse local commands before paste, and guard interrupting browser keys while Claude owns a receipt-linked turn.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | Browser interruption can arrive while Claude acceptance is still unproved. | upheld | Guard interruption from possible Enter through turn settlement. |
| Mechanics | Major | Sent history does not automatically appear in a fresh offline chat. | upheld | Render durable visible sent rows and merge matching transcript rows by receipt linkage. |
| Mechanics | Minor | A permanent command refusal can be retried indefinitely. | upheld | Persist the refusal and preserve Take back until eligibility changes. |
| Intent | Major | Claude and Antigravity Send now would wait for the next ordinary turn. | user-decision | Collin chose to preserve mid-turn steering for both providers. |
| Intent | Major | Browser interruption would be disabled while a Claude receipt owns the turn. | user-decision | Collin chose to preserve browser interruption. |

### Round 45 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 44:** Keep the existing steering and interruption controls. Reconcile input Claude queues into a later turn, preserve Antigravity mid-turn delivery, and settle confirmed Claude interruption. Retain durable chat while the original transcript is offline.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | Minor | The submission guard could be read as disabling browser interruption. | upheld | Limit that rule explicitly to submission-capable keys. |
| Mechanics | Major | A delayed interrupt key can stop a newer Claude run. | upheld | Bind it at browser capture and recheck against live pane ownership. |
| Mechanics | Major | Recall can remove receipt-owned input from Claude’s provider queue. | upheld | Guard recall keys while the provider queue owns the input. |
| Mechanics | Major | Claude interruption can start the queued successor without an idle gap. | upheld | Use positively attributed successor identity to close only the predecessor. |
| Mechanics | Major | Late Antigravity Stop can settle a newer turn after an inferred end. | upheld | Bind both evidence sources to the same durable original turn. |
| Mechanics | Minor | Offline chat can omit sent history that spilled from the thread file. | upheld | Read spilled receipt rows and test a fresh offline chat. |

### Round 46 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 45:** Bind interrupts at key capture, protect Claude’s provider-queued input, reconcile a successor that starts without an idle gap, correlate Antigravity Stop across restart, and cover spilled offline history.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | Identical Antigravity prompts leave a delayed Stop without an occurrence identity. | upheld | Capture and retain a source-time transcript boundary before delivery. |
| Mechanics | Major | Recall can reach Claude before provider queue acceptance is proved. | upheld | Fence recall from the first possibly effective Enter. |
| Mechanics | Major | A pending receipt can outlive the displayed run targeted by interruption. | upheld | Require the observed run and never let pending-only identity target its successor. |
| Mechanics | Major | Known provider-queued input can be discarded before consumption. | upheld | Finalize only on positive no-consumption evidence and preserve original order. |
| Mechanics | Minor | The browser fixture does not prove the old rendered run is captured. | upheld | Test interrupt capture while a newer frame is waiting to paint. |

### Round 47 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 46:** Capture Antigravity Stop evidence before relay, guard Claude recall from possible Enter, fence interruption against a successor run, and settle proven provider-queue discard.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | Idle inference can release delivery ahead of an already-staged genuine Stop. | upheld | Resolve matching raw evidence and retain the genuine turn effects. |
| Mechanics | Major | A Claude successor can start while interruption intent is being saved. | upheld | Recheck fresh ownership immediately after persistence and before the key. |
| Mechanics | Minor | The replay fixture can miss actual Stop source capture. | upheld | Exercise the bridge with identical prompts and a machine restart. |
| Mechanics | Minor | The Handoffs guide omits receipt eligibility. | upheld | Update the matching guide entry and references. |

### Round 48 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 47:** Give matching genuine Stop effects priority over idle inference and recheck the Claude interruption target after persistence. Add bridge coverage and the Handoffs guide entry.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | A permission dialog can take focus while Claude interrupt intent is saved. | upheld | Reclassify the key immediately before effect and refuse changed focus. |
| Mechanics | Major | A staged predecessor Stop can be missed by Claude interruption fallback. | upheld | Apply shared genuine-event ordering to all fallback settlement. |
| Mechanics | Minor | Antigravity validation can omit real bridge capture and the pending limit. | upheld | Require both source capture and withheld delivery before a matching limit applies. |

### Round 49 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 48:** Reclassify the interrupt key after the intent save, prioritize already-staged genuine predecessor effects, and exercise the actual Antigravity hook bridge.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | Claude StopFailure can lose its predecessor attribution before replay. | upheld | Capture verified source-time run evidence and preserve it through replay. |
| Mechanics | Minor | The Antigravity fixture may bypass actual source capture. | upheld | Stage through the bridge and verify the original coordinate and limit after restart. |
| Mechanics | Minor | The Claude fixture does not combine a staged predecessor failure with an active successor. | upheld | Exercise both in the same replay case. |
| Mechanics | Minor | Project-lead queue guidance needs the new eligibility boundary. | upheld | Update the corresponding guide entries. |

### Round 50 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 49:** Preserve source-time Claude failure attribution, require bridge replay cases for both providers, and update the project-lead queue guide.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | A Claude Stop hook can precede continuation of the same run. | upheld | Require terminal evidence before releasing ordinary delivery. |
| Mechanics | Major | Failure replay can recompute the original rate limit using the new clock. | upheld | Capture original usage and observation time and preserve the expiry. |
| Mechanics | Minor | The Antigravity bridge fixture allows an event without a limit. | upheld | Require the limit in the fixture and assert dispatch waits for it. |

### Round 51 — 2026-12-06

**Lanes:** Gemini / gemini-4-neon (intent), GPT / gpt-6.2-sol (mechanics). Cross-family: yes.

**Changed since Round 50:** Confirm terminal Claude state despite parallel Stop hooks and keep the original failure observation and limit expiry on replay.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | Major | A Stop followed by continuation can settle later as false success. | upheld | Persist candidate retirement and take terminal effects from the final attempt. |
| Mechanics | Major | An expired older failure can overwrite or clear a newer hold. | upheld | Compare original observations and test first delayed delivery after expiry. |

## Prior Work

| Spec item | State | Evidence | Confidence |
|-----------|-------|----------|------------|
| Receipt and turn correlation | partial | `machine/lib/managed-turns.js`, `viewer/app/lead-recovery.js`, and parent proposals linked in MAP.md | high |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

| T1 | tricky — Machine receipts and completion preparation | machine/service.js; machine/lib/lead-input.js; machine/lib/managed-turns.js; machine/API.md; machine/AGENTS.md; machine/test/service.test.js, switch-http.test.js, name-guard.test.js, session-compaction.test.js and new core receipt test | Standard / gemini-4-hydrogen | wc-270b86cb6061-worker-2 | `node --test machine/test/service.test.js machine/test/codex-missed-turn-end.test.js machine/test/codex-lead-recovery.test.js machine/test/name-guard.test.js machine/test/switch-http.test.js machine/test/session-compaction.test.js` | done |
| T2 | tricky — Hub queue reservations and durable settlement | viewer/app/sessions.js, lead-recovery.js, lead-input.js, state.js, hub.js, chat.js, live-restart.js; viewer/test/app-hub.test.js, app-codex-missed-turn-end.test.js and app-live-restart.test.js | Standard / gemini-4-hydrogen, high effort after the repeated legacy arbitration gate failure | wc-270b86cb6061-worker-16 | `node --test viewer/test/app-hub.test.js viewer/test/app-codex-missed-turn-end.test.js viewer/test/app-live-restart.test.js` | done |
| T3 | tricky — Claude, Antigravity and hook source evidence | connectors/claude/, connectors/agy/, machine/lib/hook-in.js, machine/lib/hook-post.js, machine/test/agy-submit-recovery.test.js, machine/test/char-hook.test.js and machine/test/source-bridge.test.js | Standard / gemini-4-hydrogen | wc-270b86cb6061-worker-11 | `node --test machine/test/agy-submit-recovery.test.js machine/test/char-hook.test.js` | done |
| T4 | tricky — Codex and Kimi receipt evidence | connectors/codex/, connectors/kimi/, machine/test/codex-missed-turn-end.test.js, machine/test/codex-lead-recovery.test.js, machine/test/kimi-turns.test.js, machine/test/pi-turns.test.js | Standard / gemini-4-hydrogen | wc-270b86cb6061-worker-4 | `node --test machine/test/codex-missed-turn-end.test.js machine/test/codex-lead-recovery.test.js machine/test/kimi-turns.test.js machine/test/pi-turns.test.js` | done |
| T5 | tricky — Machine terminal and permission guards | new machine/lib/lead-terminal.js; machine/test/lead-terminal.test.js | Standard / gemini-4-hydrogen | wc-270b86cb6061-worker-8 | `node --test machine/test/service.test.js machine/test/agy-submit-recovery.test.js machine/test/char-hook.test.js machine/test/codex-missed-turn-end.test.js` | done |
| T6 | tricky — Hub admission and displayed terminal controls | viewer/app/routes.js, threads.js, handoff-ops.js, handoff.js, consultation.js, viewer/pages/term-view.js, terminal.js and terminal.html, browser targeted specs and viewer/test/firefox-specs.js, viewer/test/project-lead.test.js; separate targeted hub tests | Standard / gpt-6.1-terra, high effort | wc-270b86cb6061-worker-18 | `node --test viewer/test/project-lead.test.js && npm --prefix viewer run test:browser -- test/app-take-back.spec.js test/app-send-now.spec.js test/app-agents-decks.spec.js` | done |
| T7 | tricky — Delivery documentation | docs/guide/; viewer/app/API.md; connectors/README.md; viewer/AGENTS.md | Standard / gemini-4-hydrogen | wc-270b86cb6061-worker-7 | `node test-support/pick-tests.js --base 43ff7dd6a && node connectors/export.js --check` | done |
| T8 | tricky — Wire guarded terminal into machine receipt admission | machine/service.js, machine/lib/lead-input.js and machine test integration fixtures after T1 and T5 merge | Standard / gemini-4-hydrogen | wc-270b86cb6061-worker-10 | `node --test machine/test/service.test.js machine/test/lead-terminal.test.js` | done |
| T9 | tricky — Finish provider terminal evidence and Kimi atomic poll integration | connectors/codex/, connectors/kimi/, connectors/contract.js and corresponding machine tests | Standard / gemini-4-hydrogen | wc-270b86cb6061-worker-9 | `node --test machine/test/kimi-turns.test.js machine/test/codex-lead-recovery.test.js machine/test/agy-submit-recovery.test.js machine/test/char-hook.test.js` | done |
| T10 | Final source and API references | docs/guide/, connectors/README.md, viewer/app/API.md, viewer/AGENTS.md after code merges | sub-lead | wc-270b86cb6061-sub-lead | `git diff --check`; diff-derived source remap and source checks | done |
| T11 | Check first application of an expired predecessor limit | viewer/test/app-lead-receipt-limits.test.js | sub-lead | wc-270b86cb6061-sub-lead | `node --test viewer/test/app-lead-receipt-limits.test.js` | done |
| T12 | Check terminal effects and sent history through both service restarts | viewer/test/app-codex-missed-turn-end.test.js after hub lane merges | sub-lead | wc-270b86cb6061-sub-lead | real isolated hub and machine with fake tmux and rollout records | done |
| T14 | tricky — Provider transcript coordinates for visible receipt history | connectors/hub-common.js, Claude, Codex, Antigravity and Kimi connector hub halves and their chat parser tests | Standard / gemini-4-hydrogen | wc-270b86cb6061-worker-14 | connector chat parser tests | done |
| T15 | tricky — Preserve original provider run in Send now acceptance | Claude, Antigravity and Codex connector machine halves and machine/test/lead-send-now-evidence.test.js | Standard / gemini-4-hydrogen, high effort | wc-270b86cb6061-worker-17 | provider evidence and source bridge tests | done |

| T16 | Verify browser Send now on enrolled and older machines | viewer/test/app-send-now.spec.js and viewer/test/helpers/app-machine.js | sub-lead | wc-270b86cb6061-sub-lead | Chromium Send now suite | done |

| T17 | tricky — Make legacy permission clear durable before enrollment | machine/service.js legacy prompt handling and relay, machine/lib/lead-input.js legacy prompt markers, machine/test/lead-delivery-integration.test.js | Standard / gemini-4-hydrogen, high effort | wc-270b86cb6061-worker-21 | machine legacy permission restart, service and source bridge tests | done |
| T18 | tricky — Require staged genuine evidence before idle and interrupt inference | machine/service.js idle and interrupt reconciliation, machine/lib/lead-input.js completion candidates, Claude/Antigravity machine adapters and source bridge tests | Standard / gpt-6.1-terra | wc-270b86cb6061-worker-20 | machine source bridge, real Send now, and interruption/idle fixtures | done |

| R1-A | tricky — Defer completion while its enrolled input remains unresolved | viewer/app/sessions.js and deferral regression | Standard / gemini-4-hydrogen | wc-270b86cb6061-worker-22 | hub receipt deferral and predecessor limit checks | done |
| R1-B | tricky — Retain the newer identified legacy permission hold | viewer/app/lead-input.js, app-durable-lead-delivery.test.js | Standard / gemini-4-hydrogen | wc-270b86cb6061-worker-23 | durable hub and legacy browser admission tests | done |
| R1-C | tricky — Keep refused tracked clears replayable | machine/service.js legacy relay, machine/lib/lead-input.js legacy markers, machine/test/lead-delivery-integration.test.js | Standard / gemini-4-hydrogen | wc-270b86cb6061-worker-24 | machine prompt restart, relay and service checks | done |
| R1-D | tricky — Preserve the required compaction callback test | viewer/app/sessions.js limit and reading lookup | Standard / gemini-4-hydrogen | wc-270b86cb6061-worker-22 | machine/test/session-compaction.test.js | done |
| R1-E | tricky — Verify switch continuation by physical effects | machine/test/switch-http.test.js | Standard / gemini-4-hydrogen | wc-270b86cb6061-worker-25 | machine/test/switch-http.test.js | done |

| R2-A | tricky — Persist older-machine package Archive hold before dispatch | viewer/app/threads.js and package Archive fixture | Standard / gpt-6.1-terra | wc-270b86cb6061-worker-26 | package and durable admission checks | done |
| R2-B | tricky — Reconcile original legacy receipt before existing switch continuation | viewer/app/lead-recovery.js and regression fixture | Standard / gemini-4-hydrogen | wc-270b86cb6061-worker-27 | legacy original-session receipt and switch ordering | done |
| R2-C | tricky — Preserve account-wide usage for worker placement | viewer/app/sessions.js usage recording | Standard / gemini-4-hydrogen | wc-270b86cb6061-worker-28 | app-balancer and predecessor limit checks | done |
| R2-D | tricky — Give compaction fixtures a genuine older-machine reply | viewer/test/app-compaction.test.js | Standard / gemini-4-hydrogen | wc-270b86cb6061-worker-29 | existing app-compaction suite | done |
| R2-E | tricky — Check legacy switch fixtures against guarded delivery | viewer/test/app-switch.test.js | Standard / gemini-4-hydrogen | wc-270b86cb6061-worker-29 | existing app-switch suite and R2-B integration | done |
| R2-F | tricky — Preserve the legacy step flush arguments | machine/service.js step flush call | Standard / gemini-4-hydrogen | wc-270b86cb6061-worker-28 | machine/test/steps-turn-end.test.js | done |
| R2-G | tricky — Explain Antigravity Send now under terminal guards | docs/guide/threads.md | Standard / gpt-6.1-terra | wc-270b86cb6061-worker-26 | guide source check | done |
| R3-A | tricky — Keep unpinned private notice replay compatible | viewer/app/lead-recovery.js | Standard / gemini-4-hydrogen | wc-270b86cb6061-worker-30 | private notice, legacy switch and recovery gates | done |
| R3-B | tricky — Stop Send now from skipping an unresolved legacy input | viewer/app/sessions.js Send now admission and Hub fixture | Standard / gemini-4-hydrogen | wc-270b86cb6061-worker-31 | exact POST and queue order plus enrolled Send now browser cases | done |
| R3-C | tricky — Preserve legacy rendered payload and delivered style | viewer/app/sessions.js legacy reservation and Hub restart fixture | Standard / gemini-4-hydrogen | wc-270b86cb6061-worker-32 | exact original payload and stable sent row after lost acknowledgment | done |
| R3-D | tricky — Hold Archive until an acknowledged legacy turn settles | viewer/app/sessions.js, viewer/app/lead-input.js and Archive fixture | Standard / gpt-6.1-terra | wc-270b86cb6061-worker-33 | Archive is refused before effects until matching completion | done |
| R4-A | tricky — Fence the unknown pinned legacy retry after upgrade | viewer/app/sessions.js legacy reserve/retry and Hub effect fixture | Standard / gemini-4-hydrogen | wc-270b86cb6061-worker-34 | lost acknowledgment, Hub restart, machine upgrade, terminal counts and one sent row | done |
| R4-B | tricky — Preserve legacy completion through a foreign enrolled receipt event | viewer/app/sessions.js matcher and Archive fixture | Standard / gpt-6.1-terra | wc-270b86cb6061-worker-35 | zero Archive cleanup from foreign completion, one from the applicable legacy completion | done |
| R4-C | tricky — Release accepted legacy completion on confirmed original stop | Hub stop and reconciliation helpers, project-lead and live restart | Standard / gpt-6.1-terra, high effort after fixture gate | wc-270b86cb6061-worker-38 | original stopped confirmation and both project lead replacement regressions | done |
| R4-D | tricky — Verify Codex step flush and completion while relay is blocked | viewer/test/app-codex-missed-turn-end.test.js and exact production evidence if required | Standard / gemini-4-hydrogen | wc-270b86cb6061-worker-37 | repeat isolated case 3, full real-service suite and bridge if needed | done |
| R5-A | tricky — Confirm the original pane actually stopped | Hub legacy receipt stop admission, machine stop if needed | Standard / gpt-6.1-terra | wc-270b86cb6061-worker-39 | real failed kill, exact live listing, no Archive effects | done |
| R5-B | tricky — Preserve ambiguity after an old Antigravity buffer error | legacy classifier and compatibility fixtures | Standard / gemini-4-hydrogen | wc-270b86cb6061-worker-40 | real comparison machine reports late buffer error and one paste/Enter | done |
| R5-C | tricky — Release proven unsent legacy input after a confirmed stop | legacy stop helper and replacement tests | Standard / gpt-6.1-terra | wc-270b86cb6061-worker-41 | original identity migrates after definite pre-effect refusal and confirmed stop | done |
| R5-D | Preserve Claude offline StopFailure fixture coverage | machine/test/accounts.test.js | sub-lead | wc-270b86cb6061-sub-lead | baseline comparison and offline failure evidence | done |
| R5-E | Preserve Kimi fatal-stop Archive fixture coverage | viewer/test/app-kimi-archive.test.js | sub-lead | wc-270b86cb6061-sub-lead | baseline comparison and two Archive outcomes | done |
| R6-A | tricky — Require confirmed physical absence before enrolled stop settlement | machine/service.js and enrolled stop fixture | Standard / gemini-4-hydrogen | wc-270b86cb6061-worker-42 | exact failed kill and unknown tmux preserve original receipt | done |
| R6-B | tricky — Return the durable no-completion-due receipt marker | machine/lib/lead-input.js and Hub stop integration fixture | Standard / gemini-4-hydrogen | wc-270b86cb6061-worker-43 | both restarts and one Archive after confirmed original stop | done |
| R7-A | tricky — Require exact pane evidence in receipt lookup and finalization | machine/lib/lead-input.js and receipt routes | Standard / gemini-4-hydrogen | wc-270b86cb6061-worker-44 | stored stopped label cannot finalize active or buffered receipt | done |
| R7-B | tricky — Settle spontaneous pane loss with the proper stored terminal outcome | machine receipt and confirmed pane loss reconciliation fixtures | Standard / gemini-4-hydrogen | wc-270b86cb6061-worker-44 | lookup first, pane-loss sweep, both restarts and one Archive | done |
| R7-C | tricky — Acknowledge the exact legacy clear already applied by an older Hub | Hub permission duplicate acknowledgment and mixed-version fixture | Standard / gemini-4-hydrogen | wc-270b86cb6061-worker-45 | old Hub applied clear, replay under new Hub, one enrollment with scoped hold guards | done |
| R8-A | tricky — Preserve unscoped old-Hub permission until settlement or confirmed replacement | Hub permission admission, stop/restart recovery, and real-service integration fixture | sub-lead / GPT gpt-6.2-sol | wc-270b86cb6061-sub-lead-2 | ambiguous delayed replay preserves current hold, confirmed replacement keeps ordered one-time delivery across restart, applied and superseded controls | done |
| R9-A | Show the exact stop status for a disabled lead with a waiting queue or permission card | Agents projection and display, Settings Off fixture and Agents browser checks | sub-lead / GPT gpt-6.2-sol | wc-270b86cb6061-sub-lead-2 | pending, absent and confirmed machine listings, browser phone and desktop | done |
| R9-B | Document inherited permission behavior and visible recovery | Machine and Hub APIs, guide and Spec | sub-lead / GPT gpt-6.2-sol | wc-270b86cb6061-sub-lead-2 | check scope, controls and source links | done |
| R10-A | Preserve inherited queue during live restart of its recorded successor | Hub restart queue migration and integration fixture | sub-lead / GPT gpt-6.2-sol | wc-270b86cb6061-sub-lead-2 | original retains queue and zero submits until exact stop, then moves in order | done |
| R10-B | Correct missed-turn source references | Threads guide | sub-lead / GPT gpt-6.2-sol | wc-270b86cb6061-sub-lead-2 | both cited lines show recovery and delivery | done |
| R11-A | Protect inherited queues when a project-lead restart fails | Project-lead queue consolidation and recovery test | sub-lead / GPT gpt-6.2-sol | wc-270b86cb6061-sub-lead-2 | failed restart preserves the original held queue and card | done |
| R11-B | Restrict stop status to current recovery | Agents status filter and Settings Off fixture | sub-lead / GPT gpt-6.2-sol | wc-270b86cb6061-sub-lead-2 | omit old answered permissions without waiting messages | done |
| R11-C | Correct Agents guide source positions | Published guide sources | sub-lead / GPT gpt-6.2-sol | wc-270b86cb6061-sub-lead-2 | correct restart, confirmation and error display source lines | done |
| R12-A | Keep inherited card and queue through a failed launch after positive stop | Hub restart and reconciliation, project-lead recovery regression | sub-lead / GPT gpt-6.2-sol | wc-270b86cb6061-sub-lead-2 | hold through refused launch, then deliver in order after real replacement | done |
| R12-B | Scope permission-only status to one Off request | Assistant, project-lead and Agents stop status, Settings test | sub-lead / GPT gpt-6.2-sol | wc-270b86cb6061-sub-lead-2 | confirm first stop, suppress old status after re-enable and second Off | done |
| R13-A | Preserve chat snapshots when no history shard exists | Hub state reader and durable chat fixture | sub-lead / GPT gpt-6.2-sol | wc-270b86cb6061-sub-lead-2 | snapshot and markerless durable history cases | done |
| R13-B | Exercise enrolled Send now and visible receipt history | Threads, assistant and Send now browser fixtures | sub-lead / GPT gpt-6.2-sol | wc-270b86cb6061-sub-lead-2 | one accepted row before and after transcript refresh | done |
| R13-C | Complete restart context before Archive | Threads browser fixture | sub-lead / GPT gpt-6.2-sol | wc-270b86cb6061-sub-lead-2 | authenticated completion, Archive succeeds | done |
| R13-D | Establish a busy lead in composer queue tests | Threads and background browser fixtures | sub-lead / GPT gpt-6.2-sol | wc-270b86cb6061-sub-lead-2 | visible queued state in both browsers | done |
| R13-E | Check the visible attachment instead of requiring a text bubble | Upload browser fixture | sub-lead / GPT gpt-6.2-sol | wc-270b86cb6061-sub-lead-2 | bytes, image preview, hidden raw marker | done |
| R13-F | Target the visible terminal typing notice | Background browser fixture | sub-lead / GPT gpt-6.2-sol | wc-270b86cb6061-sub-lead-2 | notice and surface tests across both layouts and browsers | done |
| R14-A | Wait for Windows status before the Firefox rename interaction | Project tools browser fixture | sub-lead / GPT gpt-6.2-sol | wc-270b86cb6061-sub-lead-2 | existing rename and saved marks assertions pass after the status settles | done |

## Log

- Collin chose **Verify in build** on card `be2e1af7-7727-4549-97c1-1827041e67eb`. This accepts the committed revised plan for build approval without another prose review. It retains all acceptance criteria, including the replay checks above, and leaves the previous review record intact.
- Ready check on 2026-12-06. The hub and machine answered the session list, their services started together from the canonical checkout at `43ff7dd6a`, and Codex preflight passed with a fresh token. The app rechecks readiness before accepting Start building.
- 2026-12-06 — T5 first attempt rejected. A permission response could send a stale key after persisting dismissal, the interruption intent could be overwritten and sent again, and a paused compaction refused verified approvals. Rebriefed T5 with the observed defects, required targeted fixtures and a fresh worker.
- 2026-12-06 — T4 accepted (band: self): reran 73 Codex, Kimi, and Pi tests with zero failures. Kimi atomic preparation and final prompt evidence are integration work in T8/T9.
- 2026-12-06 — Choice: T4, Codex managed options: allow a verified owned draft via an optional argument while preserving existing empty-composer behavior.
- 2026-12-06 — Choice: T4, correlation: leave non-unique or unbound matches pending.
- 2026-12-06 — Choice: T4, Kimi wire: use main-agent prompt ordinals when turn IDs are absent.
- 2026-12-06 — T7 accepted (band: self): checked documentation changes, reran picker and connector export check successfully. T10 covers post-integration source links, exact API fields and routers.
- 2026-12-06 — Choice: T7, API: gather the protocol and successor boundary in one section with route table cross-references.
- 2026-12-06 — T11 fixture failed on the approved base at original turn settlement and passed against the T2 candidate. With the candidate's predecessor-limit ordering check disabled in memory, the same case failed on the newer session hold. The integrated commit still needs its own run.
- 2026-12-06 — T5 accepted (band: self): all 19 standalone fixtures passed. Verified guarded pre-key recapture, non-repeating interruption intent, matching same-turn prompt epochs and non-reentrant integration seams. T8 supplies real machine routes and inputs.
- 2026-12-06 — Choice: T5, owned drafts: allow only explicit navigation keys while the draft remains owned.
- 2026-12-06 — Choice: T5, prompt evidence: prefer connector key/action mapping and relay stable scoped open and clear events.
- 2026-12-06 — Choice: T5, pane visibility: expose draft ownership to terminal metadata with no draft content; T8 keeps correlation private in ordinary session projections.
- 2026-12-06 — T1 accepted (band: self) for the machine receipt primitives. Re-ran 236 tests on first implementation and 8 focused tests after wire and input intent fixes. The route fixture uses controlled provider adapter evidence. T8 and T12 exercise real provider integration and completion application.
- 2026-12-06 — Choice: T1, machine receipt privacy: use a keyed fingerprint for identity and retain the pinned text only while provider correlation needs it. Hide it from projections and diagnostics.
- 2026-12-06 — Choice: T1, machine route: return protocol-specific unsupported for ineligible providers or non-leads and preserve legacy reads.
- 2026-12-06 — Choice: T1, finalization: save a terminal fence under the input lock once original admission proves no effect.
- 2026-12-06 — T3 first attempt rejected. Treating a Stop with stop_hook_active false as terminal can resolve a run before its parallel hooks continue it. Both providers ignored the captured transcript interval when naming a terminal run. Rebriefed against source coordinates, original limit evidence and continued-run replay.
- 2026-12-06 — T9 accepted (band: self): reran 77 connector, runtime and name-guard checks. T8 supplies the production service call and cursor commit boundary.
- 2026-12-06 — Choice: T9, terminal prompts: return exact action key mapping and a pane line index only for positively recognized scope and selection.
- 2026-12-06 — Choice: T9, Kimi completion: carry bound cursor metadata in the existing hook call and discover stopped evidence through exact session filter.
- 2026-12-06 — Choice: T9, connector contract: validate the receipt evidence group together when present and leave other connector halves eligible for legacy loading.
- 2026-12-06 — T2 first attempt rejected. The live machine found enrollment request-field mismatch. The hub treated terminal unsent fences as permanent payload refusals, retained no scoped permission event lifecycle, and needed to protect account-level ordering on first delayed application.
- 2026-12-06 — T6 first attempt rejected. Its browser forwarded both prompt and interrupt metadata on every key, the viewport comparison could use the wrong wrapped row, and the production loading fallback bypassed receipt guards if the module was missing. The tested scroll behavior also needs Firefox coverage.
- 2026-12-06 — T12 active and ended scenarios passed in an isolated integration snapshot using the live hub and machine services with fake tmux and real Codex rollout evidence. The snapshot aligned enrollment_id before the hub lane update. On a live replacement the predecessor receipt was preserved and could settle, but the successor did not yet start its restart-context turn.
- 2026-12-06 — T14 dispatched after checking the actual human rows returned by provider parsers. The receipt includes a provider record coordinate, but the old parser output had no matching coordinate to merge with it.
- 2026-12-06 — T3 accepted (band: self): re-ran 43 connector and real bridge tests. A fresh machine loaded and retired the continued Stop, a second instance reloaded the retirement, and only the terminal failure applied the original reset. The predecessor failure test also verified the successor receipt stayed active. T8 covers the machine-wide active flag and combined preparation path.
- 2026-12-06 — Choice: T3, Claude Stop attribution: use the original transcript interval and require a terminal run marker, independently confirmed successor, or a candidate-specific stable idle signal.
- 2026-12-06 — Choice: T3, queued Claude evidence: persist the original input boundary and separately carry the queued-command coordinate.
- 2026-12-06 — Choice: T3, hook bridge: authorize transcript snapshot paths against the recorded launch, and retain an observation-linked reading when it applies to that account and pane.
- 2026-12-06 — T14 accepted (band: self): reran 135 related viewer tests and the final coordinate fixture. Scope checks reject turn-only matches and conflicting UUIDs. The hub still has to use the matcher on the exact original session and remove parser metadata before publishing chat.
- 2026-12-06 — Choice: T14, transcript coordinates: retain parser-private record offsets and map Codex input evidence to the rendered human row only when the occurrence is unique in its bound turn.
- 2026-12-06 — T15 dispatched after finding that Claude and Codex checked the accepted turn field while the operation only had its intended turn field before acceptance. The worker is testing same-run, queued successor, and ambiguous-input evidence on the existing provider paths.
- 2026-12-06 — T2 second attempt stopped after the legacy arbitration fixture timed out twice. The approved baseline and a later integrated machine snapshot pass it in isolation with the original concurrency assertions. A fresh high-effort attempt owns the remaining restored-history and replacement-context defects and must verify the legacy gate again.
- 2026-12-06 — T15 first attempt passed its fixture suite, but the Claude turn check compared transcript row indexes to the index of the human row in a separate list, and the Antigravity check could return the requested active turn for an unattributed newer input. Rebriefed at high effort with direct ownership regression cases.
- 2026-12-06 — Updated a consultation fixture to restore the simulated live pane with an empty composer after discovered loss. The placeholder text in the old synthetic frame was treated as a draft by the real Claude adapter.
- 2026-12-06 — T8 accepted (band: self) at `affa25015`. Reran 191 required service/terminal tests and 96 focused integrated tests, including source-spooled Claude Stop/StopFailure, active successor, Kimi, and ownership guards. The fixture models a live empty composer on consultation re-readiness.
- 2026-12-06 — Choice: T8, displayed terminal metadata: compute it from the same captured frame and omit unmapped action rows.
- 2026-12-06 — Choice: T8, machine completion: prefer the connector's stopped reconciliation capability and otherwise poll its exact session before taking the terminal hook lock.
- 2026-12-06 — Choice: T8, prompt and recall guards: dispatch through connector capabilities.
- 2026-12-06 — Choice: T8, implicit interruption: recheck and apply source-spooled evidence, then render a source-bound candidate and settle the key intent only after durable completion preparation.
- 2026-12-06 — T6 second attempt passed its isolated checks but would refuse every key while an enrollment request waits for the old permission to clear. Rebriefed the legacy permission branch and its identity checks, keeping deferred and ambiguous key admission covered.
- 2026-12-06 — T16 passed the seven Send now browser cases on the integrated snapshot. An enrolled fake machine returns receipt coordinates for the restored transcript, and the older-machine case proves no legacy submit while a supporting lead is busy.
- 2026-12-06 — The real Antigravity bridge fixture now drains the original limit into a restarted MachineService and checks the stored successor remains active. Both Claude replay fixtures also assert the machine-wide active turn flag where applicable. All seven source-bridge fixtures passed.
- 2026-12-06 — T15 accepted (band: self). Reran 66 provider, source-bridge, and machine tests in the integrated snapshot. The follow-up directly exercises Antigravity steering with a conflicting target and requires an evidence adapter for machine enrollment.
- 2026-12-06 — Choice: T15, Claude turn lookup: compare indexes in the full transcript and use the original non-steering anchor when resolving the active run from a steer.
- 2026-12-06 — Choice: T15, Claude discard handling: leave ambiguous removals pending unless the queued ID or unique prompt matches.
- 2026-12-06 — Choice: T15, Antigravity ownership: keep uncorrelated newer input and an idle footer without terminal evidence pending. A matching body with an explicit conflicting steering target remains pending.
- 2026-12-06 — T11 passed both hub restart cases on the integrated snapshot. First delivery after expiry settled the predecessor without changing either newer hold or the successor turn or queue. A still-applicable predecessor also left the newer account reading and limit unchanged.
- 2026-12-06 — A version probe used to create receipt state before enrollment, changing legacy turn and limit hooks. Machine hook dispatch now follows committed enrollment. The real service fixture verifies the legacy turn sequence and limit after a probe returned unenrolled.
- 2026-12-06 — T17 covers a crash between recording a newly observed legacy permission's dismissal and staging its clear. It also checks that a staged or rejected clear cannot advance enrollment.
- 2026-12-06 — T18 covers raw-spooled genuine completions before Antigravity idle inference and Claude interruption. The original machine must keep an ambiguous candidate held and preserve an independently verified successor.
- 2026-12-06 — T6 accepted (band: self) at `d021128bb`. Reran the real pending legacy permission HTTP fixture and confirmed the scoped-key route can return before the paused relay. All 10 terminal display cases passed in Chromium and Firefox. The restart context integration exports the existing rendering and filtering helpers and leaves internal receipt coordinates out of the new lead's context.
- 2026-12-06 — Choice: T6, pending permission keys: require the exact confirmed unenrolled reservation and an untagged held legacy prompt, with Archive and receipt ownership still enforced.
- 2026-12-06 — Choice: T6, browser evidence: retain displayed action-specific metadata and use xterm's wrapped buffer rows to identify whether the action is visible.
- 2026-12-06 — Choice: T6, pre-cleanup refusal: clear the older-machine hold only on the classified definitive refusal, and retain it for ambiguous responses.
- 2026-12-06 — T17's initial targeted restart fixture passed, but old fixtures assumed a manual acknowledgment bypass and synchronous relay. Updated them to use an applied HTTP response and restarted the worker on a brief that keeps staged clears from blocking unrelated and newer events. The hub and machine agree on durable applied and superseded outcomes for the exact clear identity.
- 2026-12-06 — T18 accepted (band: self) at `ad969d91e` with integrated follow-up. All 46 source-bridge, provider, interruption and machine fixtures passed together. The idle path rechecks the same turn and pane after resolving staged events. Unresolved raw completions keep their original delivery identity during startup and replay.
- 2026-12-06 — Choice: T18, fallback admission: keep unattributed genuine evidence applicable until its turn can be independently distinguished.
- 2026-12-06 — Choice: T18, interrupt successor: request the exact Claude successor offset from the adapter only at the implicit completion boundary, preserving other adapter callers.
- 2026-12-06 — T17 accepted (band: self) at `3e67df62c`. Independently reran 198 machine tests and eight post-merge targeted legacy tests. A staged clear survives restart without blocking later events. Each terminal response retires the exact envelope, and timeout and rate-limit HTTP replies keep it eligible for replay.
- 2026-12-06 — Choice: T17, source order: persist the clear in the session registry and spool it under the same admission locks so a newer open cannot overtake it during normal delivery.
- 2026-12-06 — Choice: T17, acknowledgment: retire only a matching applied or superseded clear. Retain the enrollment fence after definitive rejection and keep retryable responses staged.
- 2026-12-06 — T2 accepted (band: self) at `2feea6df3`. The worker's 197 required and 101 supporting tests passed. The integrated admission, live restart, and predecessor limit run passed 56 tests. The legacy arbitration case passed again on the combined branch with the original lock assertions. Follow-up checks cover a same-session machine upgrade, held pre-upgrade input, restart context's original turn floor, and guarded Send now.
- 2026-12-06 — Choice: T2, transcript rendering: merge by provider record within the original bound session and track the matched row by reference when inserting offline history.
- 2026-12-06 — Choice: T2, legacy settlement: use positive lookup on the original session and hold unknown evidence. A later entry can recheck eligibility after the machine upgrades.
- 2026-12-06 — Choice: T2, delivery acknowledgments: distinguish durable application, supersession and staging. A clear delivered before its matching open remains replayable across hub restart.
- 2026-12-06 — Choice: T2, stopped lead queue: retain unresolved dispatches with the original lead and migrate a private notice only when it has no evidence of dispatch.
- 2026-12-06 — T10 completed. Checked 926 source references across 13 guide files and reconciled the machine, hub, connector and guide documentation with their integrated entry points.
- 2026-12-06 — T12 passed the three integrated real hub and machine restart scenarios. Each expected input had one load, one pane paste, one Enter and one durable history row. After replacement, the original input stayed with the original lead and refreshed context was submitted before either report. Restored transcript records used the same visible queue ID as offline history.
- 2026-12-06 — The final combined viewer run passed 347 cases and found two legacy test doubles that assumed capability probes would be cached forever. Updated them to model the real unsupported response and the distinction between a capability read and a submit. Both focused reruns passed. The stopped T2 checkout retains an uncommitted alternate upgrade fixture preserved in scratch. The version-probe guard and its integrated replacement tests are committed on the feature branch.
- 2026-12-06 — Both independent verifiers checked `3191d3df7`. The real restart, continued Claude Stop/StopFailure replay and expired predecessor limit checks passed. The merged five failing paths and their ownership are recorded in REMEDIATION-1.md.
- 2026-12-06 — R1-B accepted (band: self) at `b307be076`. Reran all 30 hub delivery and admission checks. An unidentified open and clear leave the newer tracked hold and its Needs card intact through restart. The matching clear remains applicable.
- 2026-12-06 — Choice: R1-B, stale legacy open: record its delivery as superseded while an identified hold is active so delayed duplicate opens cannot restore it after that newer hold clears.
- 2026-12-06 — R1-E accepted (band: self) at `42333851a`. All 14 switch HTTP tests passed. The focused fixture passed again with the readable fake composer script. It verifies exactly one physical respawn, continuation paste and Enter, and one sent row on the resumed pane, while the next message stays queued.
- 2026-12-06 — Choice: R1-E, terminal accounting: count switch recovery writes after the baseline startup log so startup input is not counted as the continuation.
- 2026-12-06 — R1-A and R1-D accepted (band: self) at `fc2abae3e`. Independently reran all 194 hub, predecessor-limit and compaction cases. The deferral fixture proves a limit without submit IDs has no early effects across a hub restart. The unchanged compaction callback test releases the lock before the callback.
- 2026-12-06 — Choice: R1-A, deferral evidence: put the missing-identities case beside the existing predecessor limit fixture so it can share the persisted hub setup.
- 2026-12-06 — R1-C accepted (band: self) at `1e0187e58`. All 198 machine tests passed independently. The fixture observes a 422 refusal, restarts the service, and then checks both the same persisted clear identity and successful matching acknowledgment before enrollment advances.
- 2026-12-06 — Choice: R1-C, replay: retain the tracked clear in the existing spool and registry across all HTTP refusals while allowing other events to relay. A matching applied or superseded acknowledgment is the retirement boundary.
- 2026-12-06 — Both verifiers checked `f76431976` and passed all five first-remediation checks as well as the approved Check Once Built and counted restart cases. Wider verification found seven further regressions. REMEDIATION-2.md tracks the distinct findings and their proofs.
- 2026-12-06 — R2-A and R2-G accepted (band: self) at `df16a8d1f`. The 21 admission and Internal agent cases passed. An older-machine package Archive committed its input hold before one POST and returned 200. The guide points enrolled Antigravity users to queued Send now after clearing the terminal draft.
- 2026-12-06 — Choice: R2-A, lock order: persist the legacy hold before the package settings lock, check fresh package state within that lock, and clear the hold after a confirmed pre-dispatch failure outside that lock.
- 2026-12-06 — R2-D accepted (band: self) at `f5b694c5b` with `d01324479` and the integrated compaction fixture follow-up. All nine hub compaction cases passed. The older-machine probe now returns unsupported explicitly.
- 2026-12-06 — Choice: R2-D, legacy admission: capture whether the submit identity was already present before pinning its protocol. Persist a new identity and pin together before dispatch. A definitive first compaction refusal clears both; a prior possibly accepted reservation stays intact. The fixture compares the saved identity and wire identity before testing refusal.
- 2026-12-06 — R2-B and R2-E accepted (band: self) at `077a63031` and `f5b694c5b`. All 89 integrated compaction, switch, durable Hub delivery and live-restart cases passed. The original legacy receipt lookup and one sent row precede switch and continuation. The enrolled Send now fixture keeps the newer turn active across a delayed older downgrade report.
- 2026-12-06 — Choice: R2-B, reconciliation: keep a pinned legacy receipt unresolved on unknown and settle running, done or aborted through the existing exact-session query. An enrolled pending receipt blocks switch dispatch through its own receipt barrier.
- 2026-12-06 — R2-C and R2-F accepted (band: self) at `914482610` with integration follow-ups `b13ff0605` and `54b32ef63`. The 168 integrated tests passed, including worker placement, all four predecessor limit and deferral checks, legacy step flush, package Archive and switch.
- 2026-12-06 — Choice: R2-C, account provenance: allow usage to update its own account when reported by another session. Apply the original observation ordering against that account independently of the unrelated pane. Retain the existing account, pane and time checks for the reporting session hold.
- 2026-12-06 — Choice: R2-F, step flush: use the original legacy argument shape and add deferred persistence only for enrolled completion.
- 2026-12-06 — Both verifiers checked `ea9564ff7`. All seven second-remediation checks and the required counted restart and replay checks passed. REMEDIATION-3.md records the distinct private notice compatibility, mixed-version Send now, history style, and legacy completion admission findings.
- 2026-12-06 — R3-A accepted (band: self) at `239a86d90`. All 91 private notice, durable Hub delivery, switch and live restart checks passed independently.
- 2026-12-06 — Choice: R3-A, old preassigned notice: on an explicit unknown original receipt, leave its ID intact and allow existing protected-recovery progress. Scope the exception to that caller so periodic lookup and pinned or ambiguous receipts remain conservative.
- 2026-12-06 — R3-B accepted (band: self) at `ce0c637cd`. Focused legacy queue cases and all seven browser Send now cases passed. A first insertion stays after the pinned lost-ack entry, and an idle legacy Send now uses ordinary dispatch.
- 2026-12-06 — Choice: R3-B, same-lead order: treat existing pinned enrolled and legacy entries as the dispatch barrier. Keep the reserved legacy head on its existing intent and preserve guarded enrolled Send now.
- 2026-12-06 — R3-C accepted (band: self) at `b40dbc939`. Real Hub restart retained one original legacy POST and one exact sent row, with its original rendered text, stable queue ID and delivered style.
- 2026-12-06 — Choice: R3-C, payload evidence: persist private legacy text and version before writing. Use matching managed retry evidence when available, and await positive original lookup when a legacy pin lacks a saved rendered payload.
- 2026-12-06 — R3-D accepted (band: self) at `01d734a89` with integration fixture and compaction follow-ups. The 122-case integrated gate, eight focused legacy and restart cases, 74-case compaction/order gate and three existing hub checks passed.
- 2026-12-06 — Choice: R3-D, accepted legacy completion: retain a private per-lead hold for the positively acknowledged turn. Check available original submit, pane and sequence evidence, hold across Hub restart, and settle before allowing Archive or checking existing runtime compaction. Two private notice fixtures and the old submit-ID fixture now advance via a real completion event.
- 2026-12-06 — Both verifiers checked `cefc0882b`. The core terminal counts and mandatory replay cases passed, and REMEDIATION-4.md records the distinct duplicate legacy retry, foreign legacy completion, confirmed stop and blocked-relay findings.
- 2026-12-06 — R4-B accepted (band: self) at `f05991604`. Both focused Archive and terminal-evidence tests passed. Foreign receipt tags without the original legacy submit identity do not change the saved hold or allow cleanup.
- 2026-12-06 — Choice: R4-B, legacy evidence: an event claiming a receipt-bound turn requires the exact original legacy submit ID. Authentic old untagged completion still uses the original pane, sequence and session checks.
- 2026-12-06 — R4-C partial `6cc33e3ad` merged and its worker stopped after the synchronous auto-group check failed twice on synthetic ended state. The high-effort retry uses the real hub stop entry point and keeps every replacement and transcript assertion.
- 2026-12-06 — R4-A accepted (band: self) at `c31d3e973` and integrated in `effc790a2`. A real Hub linked to two actual MachineService versions observed one POST, one paste, one Enter and zero sent rows after the unknown lookup, then one original sent row after positive evidence. The combined regression gate passed 230 cases.
- 2026-12-06 — Choice: R4-A, legacy retry: persist possible dispatch before each POST. A definitive pre-effect refusal can leave a stable-ID retry eligible. Generic transport errors, 5xx, post-paste refusal and missing original lookup keep possible dispatch held. Existing managed-Codex replay stays on its managed path.
- 2026-12-06 — R4-C accepted (band: self) at `1eef5b9ab` with `6cc33e3ad`. All 130 project-lead and live-restart tests passed independently. The auto-group fixture uses actual machine stop and persisted confirmation. The existing poll-dead path proves replacement posts context and user messages.
- 2026-12-06 — Choice: R4-C, confirmed stop: retire only the accepted legacy hold after positive stop or fresh machine listing with durable ended state. Keep unresolved queued reservations and enrolled evidence.
- 2026-12-06 — R4-D accepted (band: self) at `fc9b365dc`. An early fixture lock blocked its own reviewer relay until the Hub recovery call timed out. Reordering the fixture keeps positive step and completion preparation under the intended still-held lock, with five worker isolated runs, three independent repeats, and the worker full 14-case file passing.
- 2026-12-06 — GPT and Gemini checked `16f36d854`. Gemini passed. GPT found the three distinct legacy proof gaps recorded in REMEDIATION-5.md. An apparent rare path that repeats a physical delivery is must-fix.
- 2026-12-06 — R5-D and R5-E accepted. An expanded stop validation found the offline Claude fixture omitted original failure evidence and the old Kimi fixture used one reply for both status and Archive. Both failed on the feature candidate and passed on the true merge-base. The corrected comparison and candidate both pass all 14 cases.
- 2026-12-06 — R5-A accepted (band: self) at `7490aa8dc`. The real failed kill left `running:true` while the legacy reply said stopped. Exact listing proof refused the Hub stop, preserved the hold, and Archive returned 409 with zero cleanup calls.
- 2026-12-06 — Choice: R5-A, positive stop: require the original session to appear exactly once with `running:false` when a legacy receipt depends on shutdown. A malformed, absent, unknown or running entry stays held. The versioned live-restart endpoint independently checks exact tmux state.
- 2026-12-06 — R5-B accepted (band: self) at `f62f48a5a`. The actual old Antigravity implementation returned a buffer failure after its first Enter. One POST, one paste and one Enter remained after Hub retry. The previous lost-reply Claude comparison retained the original history row once positive evidence arrived.
- 2026-12-06 — Choice: R5-B, older errors: match exact documented pre-input conflicts and preserve ambiguity for buffer failure because the legacy runner can report it after an earlier successful Enter.
- 2026-12-06 — R5-C accepted (band: self) at `af08b84a6` and integrated with startup evidence at `53c8c7a63` and `075d88be3`. Proven unsent entries clear only their private attempt after the exact original stop and deliver with the stable queue identity behind context. A persisted stopped label with a running machine record held through Hub restart.
- 2026-12-06 — Both verifiers checked `d2d19fd1a`. Gemini passed; GPT confirmed the prior legacy fixes and found two enrolled stop issues, recorded in REMEDIATION-6.md.
- 2026-12-06 — R6-A accepted (band: self) at `6d671a1fc` with `ee19cc87c`. The real failed-kill reproducer kept the pane ready and active receipt intact. Unknown and live-fatal responses stayed pending. The lost-pane poll gives exact tmux liveness precedence over a stored stopped label.
- 2026-12-06 — Choice: R6-A, enrolled physical stop: use exact-name kill and require positive absence under the session lock before applying prepared replay or declaring stopped. Keep the current versioned pending lifecycle.
- 2026-12-06 — R6-B accepted (band: self) at `e39bc9d05`. The durable terminal marker was returned after both service restarts. The Hub hold cleared and Archive issued exactly one cleanup call. The integrated provider, bridge, machine and Hub gate passed all 265 tests.
- 2026-12-06 — Choice: R6-B, wire compatibility: expose `no_completion_due: true` additively only on a stored accepted ended receipt with no prepared completion. Use the existing Hub reconciliation path.
- 2026-12-06 — Both verifiers checked `00880d8e`. Gemini passed. GPT passed the previous explicit enrolled stop checks and found separate lookup/finalize, pane-loss order and older Hub acknowledgment issues. REMEDIATION-7.md records the exact evidence.
- 2026-12-06 — R7-A and R7-B accepted (band: self) at `d27c76562`. The real receipt probe preserved the live accepted turn and buffered draft despite a stored stopped label. The spontaneous loss diagnostic queried first, restarted both services, returned the durable terminal marker and admitted one Archive. Reran 34 receipt, bridge, integration and limit tests.
- 2026-12-06 — Choice: R7-A and R7-B, single stop settlement: the receipt lookup and finalize use exact tmux evidence. Leave accepted stop-only settlement to the existing confirmed-loss sweep so genuine prepared events or the durable no-completion marker always accompany settlement. The direct restart diagnostic seeds the accepted registry durably before querying.
- 2026-12-06 — R7-C accepted (band: self) at `9d667f99d` with test teardown follow-up `bae862264`. The actual old and new Hub reproduction acknowledged the original duplicate clear, drained it from the MachineService registry, and enrolled once. The integrated receipt, permission, admission and limit gate passed all 82 tests.
- 2026-12-06 — Choice: R7-C, old Hub receipt proof: require the original delivered ID, the exact answered Permission needed card plus explicit closed state, or an observed newer scoped hold. Record the former applied and the latter superseded without changing an active hold. Missing evidence, mismatched generation or untagged old prompts cannot authorize the retirement.
- 2026-12-06 — GPT checked `338a6ba7`, passed prior fixes, and found the distinct original open processed before Hub upgrade but dismissed after it. REMEDIATION-8.md records it. Gemini was unavailable for independent round 8 and another GPT session was stopped.
- 2026-12-06 — First R8-A dispatch on Gemini waited for account room through December 12. Stopped the waiting lane and routed the work to GPT, which built the original admission and Hub compatibility guards.
- 2026-12-06 — R8-A first GPT lane found that the inherited Hub remembered only an open delivery ID and generic acceptance, so an upgraded Hub untracked open without an ID could replace the original card without distinguishable evidence. Merged its evidence-only report at `becfe9ca4`. The rewritten high-effort brief asks for a current-Hub marker distinguishing newer untracked opens plus exact latest original machine provenance.
- 2026-12-06 — R8-A retry blocked at `403f6812c`. A prospective source marker passed the positive fixture but failed the identity argument for real stored older-Hub histories. The older Hub retained generic delivery IDs and unscoped Needs cards without linking them. Two histories with a later no-ID open are indistinguishable, and the machine event route does not currently pass authenticated machine identity to the event processor. Retained the conservative hold and escalated the policy choice to the lead.

- 2026-12-07 — Collin chose Use confirmed replacement on question `e6820f09-82bc-4e1c-917a-567ffacd61de`. Resumed full verification, retaining the earlier remediation and passing terminal-effect and Check Once Built evidence. Reopened R8-A against the approved migration boundary.
- 2026-12-07 — Dispatched the amended R8-A brief. The Hub placed worker-49 in the account queue before launch.
- 2026-12-07 — Both worker launches were queued for account capacity until 20:00 UTC. Canceled the unstarted reservations and integrated the amended R8-A directly. The Hub now distinguishes an untracked permission card created by the current Hub from an inherited unlinked card. Exact confirmed stop continues to authorize queue migration.
- 2026-12-07 — Extended the same confirmation rule to startup with an already recorded successor and a stale stopped label. Before the amendment, that startup moved the original entry while the original pane was live. The new regression verifies both queues remain held until exact machine confirmation, then delivers the original entry first.
- 2026-12-07 — Verifiers for attempts 9 and 10 passed the counted terminal effects and all Check Once Built cases. Their remaining gaps and corrections are recorded in REMEDIATION-9.md and REMEDIATION-10.md. Agents now shows a read-only stop status for affected disabled leads, without exposing the conversation. The common live-restart migration excludes inherited queues until exact stop evidence.
- 2026-12-07 — Attempt 11 confirmed the required replay, stop and replacement cases. Fixed the project-lead failure consolidation, excluded previously resolved historical cards from the stop status, and refreshed shifted guide citations. See REMEDIATION-11.md.
- 2026-12-07 — Attempt 12 confirmed earlier behavior and found two remaining stop/replacement boundary cases. Confirmation now records stop separately from launch, keeps the original card and queue through a failed start, and limits permission-only status to the relevant Off cycle. See REMEDIATION-12.md.
- 2026-12-07 — Attempt 13 independently passed on `3ef383a5b`. The full run found a chat snapshot read regression and browser fixture differences. Snapshot and browser tests passed on the comparison. The corrected targeted gates passed 49 Node and 25 browser cases. Retry details and full-run results are in REMEDIATION-13.md.
- 2026-12-07 — Attempt 14 independently passed on `95d455eeb`. The second full run passed eight suites. The lone Firefox Project tools failure remained unconfirmed on the comparison. Its fixture now waits for the initial Windows status. All 12 focused repeats passed. See REMEDIATION-14.md.
