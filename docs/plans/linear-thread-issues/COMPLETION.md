---
slug: linear-thread-issues
date: 2026-12-31
implemented-by: standard (gpt-6.1-terra; gemini-helium for T9), light (gpt-6-luna for T11, T12)
verified-by: []
---

# Completion Report — Give new threads a Linear issue and keep it current

Written for a hostile reviewer: every claim checkable, no claim without evidence. Line numbers are at `896f3ff2e`; merge-base with `main` is `ea3b574c6564e08e034620d3e3d8f0d72fe3431c`.

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| §3: Update records live in `linear/boards.json` under `entry.updates`, not thread records. | this run | viewer/app/linear-board/store.js:16-36, viewer/app/linear-updates/card.js:34-64 | viewer/test/linear-updates.test.js: "real card route saves public text and rejects credentials and non-coordinator parts" |
| §3: Inside a store change: no Linear read, thread lock or `writes.add`. | this run | viewer/app/linear-updates/index.js:184-233, viewer/app/linear-updates/outbox.js:57-73 | no automated test; each `store.change` callback read in review |
| §4: "Give new threads an issue" shows only with board on, off by default, with hint. | this run | viewer/pages/project-linear-board.js:168-176, viewer/app/linear-board/store.js:16-18 | viewer/test/project-linear.spec.js: "new issue settings are saved with the board and choose a team" |
| §4: Team choice appears with several teams; defaults to the first, and falls back if unfollowed. | this run | viewer/pages/project-linear-board.js:177-183, viewer/app/linear-board/index.js:268-271 | viewer/test/linear-board.test.js: "new issue settings keep their start time and choose a followed team" |
| §4: Saved through the settings route with revision check; `since` set on turn-on, kept while on. | this run | viewer/app/linear-board/routes.js:9-14, viewer/app/linear-board/index.js:305-314 | viewer/test/linear-board.test.js: "new issue settings keep their start time and choose a followed team" |
| §4: Switch or board off stops new sends; queued writes finish; records stay. | this run | viewer/app/linear-updates/index.js:92-100, viewer/app/linear-updates/outbox.js:53 | viewer/test/linear-updates.test.js: "switching off stops creation and switching on resumes an existing run" |
| §4: Turning on again brings recorded runs up to date: one status, latest unsent key moment. | this run | viewer/app/linear-updates/runs.js:16, viewer/app/linear-updates/outbox.js:16-22 | viewer/test/linear-updates.test.js: "switching off stops creation and switching on resumes an existing run" |
| §4: Turning on creates and posts nothing for runs begun earlier. | this run | viewer/app/linear-updates/runs.js:12-15 | viewer/test/linear-updates.test.js: "only threads started after the switch receive a new issue" |
| §4: Full read and clean-up keep tracked issues' records and changes, reading them by id. | this run | viewer/app/linear-board/sync.js:30,54,173, viewer/app/linear-board/store.js:64-78 | viewer/test/linear-board-sync.test.js: "full read retains earlier runs and parts without placing their issues" |
| §4: Tracked issues that no thread links get no board placement. | this run | viewer/app/linear-board/sync.js:31,75-76 | viewer/test/linear-board-sync.test.js: "full read retains earlier runs and parts without placing their issues" |
| §5: `issue` card limits: one-line title 120, description 4000, summary 500, blocked 500/null, parts. | this run | viewer/app/card.js:141-151 | viewer/test/card-receipt.test.js: "issue validates its shape and role" |
| §5: At least one field required; omitted fields keep their value. | this run | viewer/app/card.js:398, viewer/app/linear-updates/card.js:41-45 | viewer/test/card-receipt.test.js: "issue validates its shape and role" |
| §5: Lead-only; never shown to the user. | this run | viewer/app/card.js:68, viewer/app/cards.js:302, viewer/app/cards.js:844 | viewer/test/linear-updates.test.js: "real card route saves public text and rejects credentials and non-coordinator parts" |
| §5: Assistant and project leads are refused. | this run | viewer/app/card-admission.js:5-11 | viewer/test/linear-updates.test.js: "assistant and project lead issue cards are refused by the card route" |
| §5: Relayed synchronously, like `resolve`. | this run | machine/lib/service/routes-agent.js:131, viewer/app/cards.js:844 | machine/test/native-tools.test.js: "native lead card profiles retain Linear only for issue-capable modes" |
| §5: Receipt is `saved/off/unlinked/out-of-scope`; only `saved` stores anything. | this run | viewer/app/linear-updates/card.js:35-38,66, viewer/app/card.js:692-693 | viewer/test/linear-updates.test.js: "off and out-of-scope receipts do not create a run" |
| §5: 422 for credentials, non-coordinator parts and unknown items. | this run | viewer/app/linear-updates/card.js:9-17 | viewer/test/linear-updates.test.js: "real card route saves public text and rejects credentials and non-coordinator parts" |
| §5: Accepting never reads or waits for Linear and works signed out. | this run | viewer/app/linear-updates/card.js:19-66 | viewer/test/linear-updates.test.js: "a signed-out lead can still save issue text" |
| §5: Create when in scope, titled, summarised, unlinked to any issue, unrefused, unarchived, not waiting. | this run | viewer/app/linear-updates/index.js:157-161,166-174 | viewer/test/linear-updates.test.js: "the hub reserves one issue from the lead text" |
| §5: One shared create step for thread or part, reserving link or part id. | this run | viewer/app/linear-board/actions.js:244,264-292 | viewer/test/linear-board-create.test.js: "automatic part reservation saves its request and settled text" |
| §5: A finally failed create clears whichever record holds that id. | this run | viewer/app/linear-board/changes.js:163-173,245-247 | viewer/test/linear-board-create.test.js: "refused create clears all holders after a part moves to its thread" |
| §5: Automatic create: no `by_user`, optional parent, run saved in same change. | this run | viewer/app/linear-updates/index.js:203-213, viewer/app/linear-board/actions.js:282,290 | viewer/test/linear-updates.test.js: "the hub reserves one issue from the lead text" |
| §5: Empty description uses the summary, so the agent line is always present. | this run | viewer/app/linear-updates/steps.js:71-73 | viewer/test/linear-updates.test.js: "the hub reserves one issue from the lead text" |
| §5: Assignee, lane state, category label and followed project match a hand-made create. | this run | viewer/app/linear-board/actions.js:274-281 | viewer/test/linear-board-create.test.js: "automatic part reservation saves its request and settled text" |
| §5: An existing issue is used; none is created. | this run | viewer/app/linear-updates/runs.js:29-36, viewer/app/linear-updates/index.js:158 | viewer/test/linear-updates.test.js: "starting from a Linear issue uses its existing link" |
| §5: An existing issue's title and description are never changed. | this run | viewer/app/linear-updates/index.js:359-362 | viewer/test/linear-updates-sending.test.js: "a linked issue is never reworded" |
| §5: Rewording sends one field per request, expecting Linear's last returned value. | this run | viewer/app/linear-updates/index.js:364-371, viewer/app/linear/writes.js:26-28, viewer/app/linear-board/changes.js:250-253 | viewer/test/linear-updates-sending.test.js: "two rewordings during an outage settle in order without conflicting with each other" |
| §5: A conflicted field joins `hands_off` and is never sent again. | this run | viewer/app/linear-updates/index.js:368,399 | viewer/test/linear-updates-sending.test.js: "a teammate title edit during an outage is kept while the description follows the lead" |
| §5: One outbox row per issue field; each lead value is tried once. | this run | viewer/app/linear-updates/outbox.js:13-18, viewer/app/linear-updates/index.js:368,397 | viewer/test/linear-updates-sending.test.js: "two rewordings during an outage settle in order without conflicting with each other" |
| §5: One description builder keeps the saved Follows/Part of `suffix`. | this run | viewer/app/linear-updates/steps.js:71-76, viewer/app/linear-updates/index.js:209,367 | viewer/test/linear-updates-sending.test.js: "reworded descriptions preserve the suffix and one agent line" |
| §5: One reserved id and link before sending; same write key after restart. | this run | viewer/app/linear-board/actions.js:272-291 | viewer/test/linear-updates.test.js: "restart recovers a reserved automatic create before handover" |
| §5: A refused create is not retried, even after Dismiss; new text clears it. | this run | viewer/app/linear-board/changes.js:167,170, viewer/app/linear-updates/index.js:158, viewer/app/linear-updates/card.js:42 | viewer/test/linear-updates.test.js: "a failed create stays refused until the lead changes the title" |
| §5: A refused part shows no board note. | this run | viewer/app/linear-board/changes.js:168-171 | viewer/test/linear-board-create.test.js: "a refused unstarted part has no board failure note" |
| §5: Unlinking marks the run: no new issue, nothing more posted. | this run | viewer/app/linear-board/actions.js:80-87, viewer/app/linear-updates/index.js:158,258 | viewer/test/linear-updates.test.js: "linking and unlinking use the existing issue and preserve lead text" |
| §5: Linking another issue clears the mark and gets its own status comment. | this run | viewer/app/linear-board/actions.js:50-51, viewer/app/linear-updates/runs.js:29-36 | viewer/test/linear-updates-sending.test.js: "unlink removes waiting rows and a new link gets its own status comment" |
| §5: An import's arriving run gets no automatic issue; hand linking starts updates. | this run | viewer/app/linear-updates/index.js:159 | viewer/test/linear-updates.test.js: "an import skips its arriving run and creates an issue for the next run" |
| §5: Live lead gets one `[wc:from app]` reminder per run when text is needed. | this run | viewer/app/linear-updates/index.js:277-301 | viewer/test/linear-updates.test.js: "one issue reminder per run survives a hub restart" |
| §5: Coordinator gets one parts reminder per confirmed roadmap revision. | this run | viewer/app/linear-updates/index.js:282-283,303-310 | viewer/test/linear-updates-parts.test.js: "missing and refused parts are listed with one reminder per confirmed revision" |
| §5: A later run releases the earlier link with the new record; unmarked links mean round one. | this run | viewer/app/linear-updates/runs.js:25-27, viewer/app/linear-board/actions.js:11-13 | viewer/test/linear-updates.test.js: "later runs release old links and create an issue following the earlier issue" |
| §5: Earlier run still reaches Merged and Done, read from `thread.rounds`. | this run | viewer/app/linear-updates/steps.js:6-9, viewer/app/linear-updates/index.js:222-225 | viewer/test/linear-updates-sending.test.js: "a frozen earlier run is brought to Done after the next round starts" |
| §5: New description ends "Follows <earlier address>" when known. | this run | viewer/app/linear-updates/runs.js:25-26 | viewer/test/linear-updates.test.js: "a later run releases the earlier link and follows its issue" |
| §5: A hand-linked issue in the new run is used. | this run | viewer/app/linear-updates/runs.js:28-36 | viewer/test/linear-updates.test.js: "a later run uses an issue linked by hand" |
| §6: Step from stage key (member stage for members), never `merged` flag; first match wins. | this run | viewer/app/linear-updates/steps.js:18-22,26-34 | viewer/test/linear-updates-steps.test.js: "thread steps cover the table and first match wins" |
| §6: The pass finds and records a local plan with no browser open. | this run | viewer/app/views.js:68-75, viewer/app/linear-updates/index.js:175-177 | viewer/test/linear-updates.test.js: "the pass notices and records a local plan without an open page" |
| §6: Accepting `done` clears `blocked`. | this run | viewer/app/cards.js:850, viewer/app/linear-updates/index.js:315-325 | viewer/test/linear-updates.test.js: "accepting done clears the saved blocked reason" |
| §6: A handed-off thread posts nothing. | this run | viewer/app/linear-updates/runs.js:10 | viewer/test/linear-updates-sending.test.js: "a handed-off thread sends no further updates" and "handoff drops comments that were never handed to the write queue" |
| §6: Status: bold step, reason or summary, PR addresses, then agent line. | this run | viewer/app/linear-updates/steps.js:48-53 | viewer/test/linear-updates-sending.test.js: "planning through merge leaves one status and ready and merged comments" |
| §6: One status comment per run and issue, rewritten only when body differs. | this run | viewer/app/linear-updates/index.js:264-268 | viewer/test/linear-updates-sending.test.js: "status is created once and rewritten as the run changes" |
| §6: `not-found` or `not-allowed` forgets the comment id; next different body creates anew. | this run | viewer/app/linear-updates/index.js:403-405 | viewer/test/linear-updates-sending.test.js: "an inaccessible status comment is replaced only after the body changes" |
| §6: Ready comment has addresses and summary, once per pull request. | this run | viewer/app/linear-updates/index.js:377-390, viewer/app/linear-updates/outbox.js:58-62, viewer/app/linear-updates/steps.js:55-59 | viewer/test/linear-updates-moments.test.js: "key moments follow the current step through reachable lifecycle changes" |
| §6: Blocked comment once per transition, not per rewording. | this run | viewer/app/linear-updates/index.js:376-390, viewer/app/linear-updates/outbox.js:58-62 | viewer/test/linear-updates-moments.test.js: "key moments follow the current step through reachable lifecycle changes" |
| §6: Merged comment with addresses, once per run. | this run | viewer/app/linear-updates/index.js:378,387-390, viewer/app/linear-updates/outbox.js:58-62, viewer/app/linear-updates/steps.js:65-69 | viewer/test/linear-updates-sending.test.js: "planning through merge leaves one status and ready and merged comments" |
| §6: A key moment is posted only while it is the current step, worked out again just before sending; told is marked when it enters the write queue, and undone if the queue refuses. | this run | viewer/app/linear-updates/index.js:102-119,374-392, viewer/app/linear-updates/outbox.js:51-62,74-84 | viewer/test/linear-updates-moments.test.js: "key moments follow the current step through reachable lifecycle changes", "a handed moment goes out once after its step changes", "a refused handover undoes told and rechecks whether the moment remains true" |
| §6: Merged moves issue to first completed state, unless finished or no such state. | this run | viewer/app/linear-updates/index.js:335-344, viewer/app/linear-board/match.js:132-135 | viewer/test/linear-updates-sending.test.js: "already done and missing completed state do not send a finish" |
| §6: Reopened work returns to started only from recorded finished state; `finished` cleared. | this run | viewer/app/linear-updates/index.js:348-355 | viewer/test/linear-updates-sending.test.js: "a finished issue reopens only from its recorded finished state" |
| §6: Pass every 30 seconds and soon after relevant changes; restarts neither lose nor repeat. | this run | viewer/app/hub.js:71,214, viewer/app/linear-updates/index.js:52-66, viewer/app/linear-updates/card.js:63 | viewer/test/linear-updates-sending.test.js: "a settled send survives restart before the outbox records its result" |
| §6: Finished or posted-Stopped runs are skipped until their thread changes. | this run | viewer/app/linear-updates/index.js:128,135-145 | viewer/test/linear-updates-sending.test.js: "full passes skip settled runs but a thread change visits them again" |
| §6: One thread's failure never stops the pass. | this run | viewer/app/linear-updates/index.js:122-132,147-150 | viewer/test/linear-updates-sending.test.js: "a bad outbox row does not stop later rows or thread visits" |
| §6: Nothing enters outbox until the issue is known to exist. | this run | viewer/app/linear-updates/outbox.js:11 | viewer/test/linear-updates-sending.test.js: "a refused issue create queues no comments" |
| §6: Row saved with `updates:` key before `writes.add`; one handler records on owner. | this run | viewer/app/linear-updates/outbox.js:22-24,57-73,88-106, viewer/app/linear-updates/index.js:34 | viewer/test/linear-updates-sending.test.js: "the outbox hands a saved row to the durable write queue once" |
| §6: Part start moves queued rows to the member. | this run | viewer/app/linear-updates/parts.js:69-71 | viewer/test/linear-updates-parts.test.js: "a part edit already in the queue settles on the opened member" |
| §6: Unlink or issue change removes the old issue's rows. | this run | viewer/app/linear-board/actions.js:87, viewer/app/linear-updates/runs.js:35 | viewer/test/linear-updates-sending.test.js: "unlink removes waiting rows and a new link gets its own status comment" |
| §6: Restart or ended sign-in resends the same row under the same key. | this run | viewer/app/linear-updates/outbox.js:74-84, viewer/app/linear-updates/index.js:102-106 | viewer/test/linear-updates-sending.test.js: "a saved outbox row survives restart before handover" |
| §6: One status row per run; an outage ends with the newest status. | this run | viewer/app/linear-updates/outbox.js:13-21 | viewer/test/linear-updates-sending.test.js: "outage sends the first handed-over and newest status and blocked moment" |
| §6: Rows for a changed workspace or person are dropped. | this run | viewer/app/linear-board/sync.js:124, viewer/app/linear-updates/outbox.js:69-73 | viewer/test/linear-board-sync.test.js: "a different person sees no saved issues before a fresh read" |
| §6: A refused comment body is not retried; a different one is. | this run | viewer/app/linear-updates/index.js:403 | viewer/test/linear-updates-sending.test.js: "a refused status body waits for a different body" |
| §7: `finish` picks first state of type; started prefers Active; skips if already there. | this run | viewer/app/linear-board/changes.js:94-108, viewer/app/linear-board/match.js:132-135 | viewer/test/linear-board-changes.test.js: "finish chooses its own guarded update and preserves other waiting wishes" |
| §7: Closing expects last-read state; reopen expects recorded state, else dropped, also on retry. | this run | viewer/app/linear-board/changes.js:104-111,361-364 | viewer/test/linear-board-take-on.test.js: "retrying reopen leaves a teammate’s later state alone" |
| §7: Closing conflicts recalculate without a note; reopening conflicts drop. | this run | viewer/app/linear-board/changes.js:277-282 | viewer/test/linear-board-changes.test.js: "finish conflicts recalculate closing wishes and drop reopening wishes" |
| §7: Finish replaces waiting lane change; later lane moves drop; card never moves. | this run | viewer/app/linear-board/changes.js:48,81,295-296, viewer/app/linear-board/sync.js:12 | viewer/test/linear-board-take-on.test.js: "a Linear event during a finish does not move the thread" |
| §7: Finish is its own update, never combined with owner or category. | this run | viewer/app/linear-board/changes.js:94-113 | viewer/test/linear-board-changes.test.js: "finish sends separately from waiting owner and category changes" |
| §7: Refusal shows the board note; Try again and Dismiss accept `finish`. | this run | viewer/app/linear-board/changes.js:287-294,361-364, viewer/app/linear-board/routes.js:50 | viewer/test/linear-board-changes.test.js: "finish refusal can be retried or dismissed without moving the card" |
| §7: Refusal for an issue with no card is dropped quietly. | this run | viewer/app/linear-board/changes.js:288-289 | viewer/test/linear-board-changes.test.js: "finish refusal for a part without a card is quiet" |
| §8: The package thread keeps its issue as the package's issue. | this run | viewer/app/linear-updates/runs.js:21-37, viewer/app/linear-updates/index.js:423-431 | viewer/test/linear-updates.test.js: "an existing issue and status comment survive conversion to a package" |
| §8: Step order Finished, Stopped, Blocked, Planning, Building, using the accepted `package_done`. | this run | viewer/app/linear-updates/steps.js:11-17,36-42 | viewer/test/linear-updates-steps.test.js: "package steps follow precedence including finished then archived and abandoned" |
| §8: Status lists how many parts are merged. | this run | viewer/app/linear-updates/steps.js:13-16,50 | viewer/test/linear-updates-parts.test.js: "package status counts merged parts and Finished precedes archive" |
| §8: Finished rewrites status and moves issue to Done, adding no comment. | this run | viewer/app/linear-updates/steps.js:16, viewer/app/linear-updates/index.js:335,377-385 | viewer/test/linear-updates-parts.test.js: "finished package and merged part reopen their own issues" |
| §8: Only coordinator-written part text is sent, never roadmap title or scope. | this run | viewer/app/linear-updates/parts.js:21,26-28, protocol/app/coordinator.md:16-19 | viewer/test/linear-updates-parts.test.js: "confirmed roadmap reserves all available sub-issues only after the parent exists" |
| §8: Confirmed roadmap with existing parent: reserve all eligible children in one pass. | this run | viewer/app/linear-updates/parts.js:10-31 | viewer/test/linear-updates-parts.test.js: "confirmed roadmap reserves all available sub-issues only after the parent exists" |
| §8: Nothing reserved for parts while the parent is still being created. | this run | viewer/app/linear-updates/parts.js:13-14 | viewer/test/linear-updates.test.js: "parts wait for the package issue create to settle" |
| §8: New item gets a child; removed item cancelled, or record dropped; restored item replaced. | this run | viewer/app/linear-updates/parts.js:22-24,33-48 | viewer/test/linear-updates-parts.test.js: "a removed part is cancelled and gets a new issue when restored" |
| §8: Coordinator can reword parts at any time, including started ones. | this run | viewer/app/linear-updates/index.js:218-220, viewer/app/linear-updates/card.js:46-59 | viewer/test/linear-updates-parts.test.js: "a coordinator rewords a part after it has started" |
| §8: `partStarted` moves all part fields to the member before opening, also on retry. | this run | viewer/app/packages.js:679-680, viewer/app/linear-updates/parts.js:50-73 | viewer/test/linear-updates-parts.test.js: "retrying package Open keeps its one issue and retries the handoff" |
| §8: A pass repairs a member found without the handover. | this run | viewer/app/linear-updates/index.js:170-171,199-202 | viewer/test/linear-updates-parts.test.js: "the pass repairs a member saved before partStarted" |
| §8: Unstarted part issues are not board cards. | this run | viewer/app/linear-board/sync.js:30-31,75-76 | viewer/test/app-board-linear.spec.js: "an issue held by an unstarted part stays off the board" |
| §8: Link and Start refuse an unstarted part with the coordinator message. | this run | viewer/app/linear-board/actions.js:41,316 | viewer/test/linear-updates-parts.test.js: "board Link and Start refuse an unstarted package part" |
| §8: Member waits for a parent on its way, then is created as child. | this run | viewer/app/linear-updates/index.js:423-434 | viewer/test/linear-updates-parts.test.js: "a member visited before its eligible package waits for the parent" |
| §8: With no package issue linked or coming, member is created without parent. | this run | viewer/app/linear-updates/index.js:428-433 | viewer/test/linear-updates-parts.test.js: "a member gets no parent after its package issue is unlinked" |
| §8: Refused parent: same id, new key, no parent, "Part of" line, take-on kept. | this run | viewer/app/linear-board/changes.js:233-243 | viewer/test/linear-board-create.test.js: "a refused parent retries a moved part without losing its link or take-on" |
| §8: Follow-ups of members are ordinary threads with ordinary issues. | this run | viewer/app/linear-updates/index.js:424 | no automated test; `packageParent` reads only `package_of`, which a follow-up does not have |
| §9: Lead's session list gains `linear` only with the switch on. | this run | viewer/app/sessions/agent-requests.js:82-83, viewer/app/linear-updates/index.js:37-49, viewer/app/wc.js:555 | viewer/test/linear-updates.test.js: "session list reports missing text and a reserved issue to the lead only" |
| §9: `needs` lists wanted fields; empty when out of scope, unlinked or arriving import. | this run | viewer/app/linear-updates/index.js:9-17 | viewer/test/linear-updates.test.js: "session list reports missing text and a reserved issue to the lead only" |
| §9: `parts_missing` lists unthreaded items lacking text or refused. | this run | viewer/app/linear-updates/parts.js:79-83 | viewer/test/linear-updates-parts.test.js: "missing and refused parts are listed with one reminder per confirmed revision" |
| §9: `parts_missing` is empty when out of scope, unlinked, imported or stopped. | this run | viewer/app/linear-updates/parts.js:77, viewer/app/linear-updates/index.js:272-274 | viewer/test/linear-updates.test.js: "session list omits missing parts when a package is unlinked or stopped" (out of scope and imported: by reading) |
| §9: `lead.md` gains the "Keeping the Linear issue current" rules. | this run | protocol/app/lead.md:211-224 | read against the code (T3, T9, T12 reviews) |
| §9: `coordinator.md` gains parts rules, including one retry for refused parts. | this run | protocol/app/coordinator.md:16-21 | read against the code (T3, T9, T12 reviews) |
| §9: `cards.md` and `cards-lead.md` list the kind and fields. | this run | protocol/app/cards.md:32,76, protocol/app/cards-lead.md:679-689 | viewer/test/protocol-rules.test.js (card kinds list) |
| §9: Guide and index say what the switch does. | this run | docs/guide/linear.md:109-119, docs/guide/README.md:265-266 | read against the code (T3, T9, T12 reviews) |
| §10: `createIssue` sends `parent_id` as `parentId`; issue records gain `parent_id`. | this run | viewer/app/linear/writes.js:14, viewer/app/linear/reads.js:6,24,93 | viewer/test/linear-writes.test.js: "issue parents are sent, read, and refused through the existing queue" |
| §10: `updateIssue` expect accepts `title` and `description` as string or null. | this run | viewer/app/linear/writes.js:26-28 | viewer/test/linear-guarded-writes.test.js: "guarded text edits preserve concurrent changes and compare admitted descriptions" |
| §10: Write queue ordering unchanged; a child follows its parent. | pre-existing | viewer/app/linear/writes.js:245 | viewer/test/linear-writes.test.js: "a child issue follows a queued parent and fails when the parent is refused" |
| §10: `checkOpen` treats every non-`not-found` read failure as unreachable. | this run | viewer/app/linear-board/actions.js:410-418 | viewer/test/linear-board-take-on.test.js: "an unexpected issue read failure lets a linked idea open" |
| §11: Nothing listed as not included was built. | this run | none | the diff has no comment reading, handoff, or label, state or team creation |
| §12: Files over the size limit did not grow; `cards.js` moved code to `card-admission.js` and `done-rows.js`. | this run | viewer/app/card-admission.js, viewer/app/done-rows.js | `node test-support/code-checks.js` |
| §12: Routers and test map cover the new files. | this run | viewer/AGENTS.md, machine/AGENTS.md, test-support/test-map.json:2 | test-support suite; `pick-tests.js` output below |

## Check Once Built

| # | Owner | Result |
|---|-------|--------|
| 1 | T8 | Passed. `viewer/test/linear-updates-parts.test.js`: "Check Once Built 1: package pass and Open overlap in both orders" runs the real pass and the real package Open at the same time, holding each in turn at a real wait, and checks that both complete, the member holds exactly one issue and no part record still claims it. It passed in T8's own run (`reports/T8.md`, Check Once Built 1) and in the merged run below |

## Deviations from plan

- The outbox lives in `viewer/app/linear-updates/outbox.js`, and run records in `runs.js`, not in `index.js` (Spec 3): one file would have passed the size guidance.
- Two fields were added to the saved records: `finish_refused` on runs and `handed` on outbox rows. Both are in the plan's record shape.
- "New issues go to" shows once the new switch is on and more than one team is followed.
- An `issue` card that would store nothing (switch off, out of scope, unlinked) gets its receipt before its text is checked; the 422 checks cover text that would be saved.
- After an outage there may be two status writes and two key-moment comments: the one already handed over, then the latest (lead's clarification in the Log).
- `main` was merged before verification attempt 4, at the lead's word (see "Merging main" below). The create step in `linear-board/actions.js` now also serves main's Linear setup page.
- Other rulings are the Log lines that start "Clarification", and every worker choice is a Log line that starts "Choice".

## Routers

- `viewer/AGENTS.md`: rows for `app/linear-updates/`, its tests and helpers, `card-admission.js` and `done-rows.js`; the `linear-board/` rows say what they now own.
- `machine/AGENTS.md`: a row for `lib/native/card-result.js`.

## Validation evidence

On the merged code at `f8c9be369`:

```text
$ cd viewer && npm test -- $(ls test/*linear*.test.js) test/app-packages.test.js test/app-rounds.test.js test/protocol-rules.test.js test/card-receipt.test.js test/app-cards.test.js
# tests 813
# pass 813
# fail 0
$ node test-support/code-checks.js
code checks: passed
$ node test-support/pick-tests.js --base de6559520~1 --head bed8038af
node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node test-support/cached-run.js --suite viewer-node -- viewer/test/app-packages.test.js viewer/test/linear-updates-parts.test.js viewer/test/linear-updates-sending.test.js viewer/test/linear-updates-steps.test.js viewer/test/linear-updates.test.js
node test-support/supervised-run.js --timeout-ms 1200000 --label machine --setup test-support/machine-hooks-setup.sh --finalize test-support/machine-hooks-finalize.sh -- node test-support/cached-run.js --suite machine -- machine/test/name-guard.test.js
node test-support/supervised-run.js --timeout-ms 300000 --label code-checks -- node test-support/code-checks.js
```

On the merged code at `ec00a465e`; later commits change only `linear-updates/index.js`, its tests and the guide:

```text
$ npm --prefix viewer run test:browser -- project-linear.spec.js app-board-linear.spec.js
  84 passed (1.6m)
$ bash machine/test/run.sh
# tests 2728
# pass 2725
# fail 0
# skipped 3
```

Screens: the Linear settings section with the new switch and team choice, on desktop and phone, is attached to T5's and T9's results.

### Full run and later checks

The full run of record tested `caf19cae8d70e59f5ffc032bbeabbd8ca4432c26`, from cold (`WHEELCHAIR_NO_CACHE=1`), with each Node test file's whole output saved:

```text
commit caf19cae8d70e59f5ffc032bbeabbd8ca4432c26
suite viewer-browser exit 1 seconds 990
suite viewer-node exit 0 seconds 522
suite machine exit 0 seconds 535
suite test-support exit 1 seconds 70
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 18
suite install exit 0 seconds 43
suite sudo-helper exit 0 seconds 2
suite secret-helper exit 0 seconds 11
suite code-checks exit 0 seconds 32
```

Both failures were confirmed on `ea3b574c6`, same test and same error:

| Failure | On `ea3b574c6` |
|---------|----------------|
| `viewer/test/app-mockup-split.spec.js:588` "legacy image card pictures open the pair and its actions stay separate": `browserContext.waitForEvent: Test timeout of 30000ms exceeded` at line 612 | 8 of 40 runs fail, 4 with this error at this line and 4 waiting for the new tab's address one line later |
| `test-support/test/test-cache.test.js:423` "cached-run supports external repos via --repo …": `0 !== 1` at line 478 | Fails the same way whenever `WHEELCHAIR_NO_CACHE=1` is set, which is how this run was made cold. Without it the test passes on both commits, and the whole suite passed in the earlier run below |

An earlier full run of the same commit, with the cache, came first:

```text
commit caf19cae8d70e59f5ffc032bbeabbd8ca4432c26
suite viewer-browser exit 1 seconds 1079
suite viewer-node exit 1 seconds 568
suite machine exit 1 seconds 600
suite test-support exit 0 seconds 73
suite sensitivity exit 0 seconds 0
suite codex exit 0 seconds 1
suite install exit 0 seconds 0
suite sudo-helper exit 0 seconds 0
suite secret-helper exit 0 seconds 0
suite code-checks exit 0 seconds 33
```

It had six failing tests. Three were browser tests, all confirmed on `ea3b574c6` with the same error at the same line: the one above, `app-mockup-split.spec.js:573` "modified and middle comparison picture presses reach their picture pages" and `app-mockups.spec.js:1605` "comparison treats a missing Mockup as terminal". The other three were one test each in `viewer/test/app-hub.test.js`, `machine/test/screen.test.js` and `machine/test/service.test.js`. The runner's log keeps only the last 40 lines of a failed file, so **their names are not known and they are not claimed to be main's**. What is known:

- All three files passed in the run of record.
- `screen.test.js` under load: "focus failure after a new window opens still returns a successful run" fails 1 of 16 here and 2 of 16 on `ea3b574c6` with the same error.
- `service.test.js` under load: 1 of 8 here and 2 of 8 on `ea3b574c6`, in different tests. Two of the three were a port already in use; the third, on `ea3b574c6`, was the known "an unconfirmed first message never sends what someone typed while it was pending".
- `app-hub.test.js` under load: 0 of 32 on either commit.

Focused checks on later commits: None.

## Known gaps / residual risks

- The plan's Accepted Risks: four rare cases were added during the build, four after verification attempt 2, one after attempt 3 and three after attempt 4.
- No automated test checks that a store change never reads Linear, takes a thread lock or calls `writes.add`, or that an ordinary follow-up of a package member gets an ordinary issue. Both were checked by reading.
- Tests that fail now and then under load on `main` too, with the same errors: `app-agy-succession.test.js` ("same-commit status gates the replay of a lost pooled POST") and `app-quiet.test.js` ("replayed result delivery leaves a later stall untouched"). Rates for both branches are in the Log. Also failing on `main` under load: `linear-writes.test.js` ("1 all operations add the agent line once and preserve omitted description", 5 of 96 loaded runs on `ea3b574c6`), `linear-board-changes.test.js` ("an applied move with a lost reply settles without sending twice") and `linear-guarded-writes.test.js` ("guarded refusal settles after a second answered send"), together 9 of 72 loaded runs on `ea3b574c6`. Each is a race inside the test. Seen failing on `main` only: "a successful read clears trouble once without another check". The `linear-privacy.test.js` failure is fixed (Remediation 1).
- `pyflakes` is not installed here, so that part of the code checks is skipped.

## Remediation rounds

### Remediation 1

Verification attempt 1 checked `1d0c5928f`: the GPT verifier reported seven gaps, the Gemini verifier none. `REMEDIATION-1.md` has the gaps as reported and the cause of each.

| Gap | Fix | Test |
|-----|-----|------|
| 1. An unlink before the first pass did not stick | `viewer/app/linear-board/actions.js:69` | `linear-updates.test.js`: "unlink before the first pass prevents creation until another issue is linked" |
| 2. A handed-off thread could still post | `viewer/app/linear-updates/outbox.js`, `handOver` | `linear-updates-sending.test.js`: "handoff drops comments that were never handed to the write queue" |
| 3. An out-of-date status went out after an outage | `outbox.js`, `discardUnsentStatus` | `linear-updates-sending.test.js`: "clearing a blocker while signed out removes its unsent status edit" |
| 4. Work reopened during an outage stayed in Done | `linear-updates/index.js`, `finishRun`; `linear-board/changes.js`, `settle` | `linear-updates-sending.test.js`: "reopening cancels a waiting finish or reverses one already sending" |
| 5. Ordinary threads used the package member's stage | `linear-updates/index.js`, `runStep` | `linear-updates-sending.test.js`: "ordinary completed post-verification keeps the done stage" |
| 6. The closing-card rule was written twice | `viewer/app/packages.js`, `closingCard` | existing package tests |
| 7. A commit message lacked its cause | recorded in commit `da4755678` | none needed |

Also fixed: a waiting comment whose thread no longer exists is dropped, and two unsteady tests now wait for the event they depend on (causes and proof in `REMEDIATION-1.md`).

```text
$ cd viewer && npm test -- $(ls test/*linear*.test.js) test/app-packages.test.js test/app-rounds.test.js     # three runs on ee1d75b7b
# pass 718   # fail 0
# pass 718   # fail 0
# pass 718   # fail 0
```

### Remediation 2

Verification attempt 2 checked `6b4aa9b66`: the GPT verifier reported eleven gaps, the Claude verifier three. Seven were fixed, four went to Accepted Risks and two were not gaps. `REMEDIATION-2.md` has the gaps as reported and the reasons.

| Gap | Fix | Test |
|-----|-----|------|
| 1. A blocker cleared during an outage still posted its comment | `viewer/app/linear-updates/index.js`, `keyMoments`; `outbox.js`, `discardUnsent` | `linear-updates.test.js`: "unsent blocked moments disappear on clearing or archiving, but a replacement ready moment survives" (now rows of the table in `linear-updates-moments.test.js`, Remediation 3) |
| 2. Reopened work could stay Merged and Done | `index.js`, `settled` | `linear-updates.test.js`: "full passes recover reopened work after the switch was off or a visit failed" |
| 3. An earlier round merged while the switch was off was never brought up to date | `index.js`, `visitEarlier` and `earlierPending` | `linear-updates.test.js`: "an out-of-scope current round does not strand a recorded earlier run" |
| 4. `made_here` was the previous issue's right after relinking | `index.js:67` | `linear-updates.test.js`: "session list associates made_here with the issue shown immediately after relinking" |
| 5. A Duplicate issue was not treated as finished | `index.js`, `finishRun`, now using `linear-board/match.js` | `linear-updates.test.js`: "a Duplicate issue records a finish without sending a state change" |
| 6. A package part wrote its link's round itself | `viewer/app/linear-board/actions.js`, `writeLink` | `linear-updates.test.js`: "link and automatic creation save the current round on their links" |
| 7. The updates pass removed a waiting finish itself | `viewer/app/linear-board/changes.js`, `cancelWaitingFinish` | `linear-updates-sending.test.js`: "reopening cancels a waiting finish or reverses one already sending" |

Also fixed: an archived later round no longer leaves an earlier round's status and comment unsent.

```text
$ cd viewer && npm test -- $(ls test/*linear*.test.js) test/app-packages.test.js test/app-rounds.test.js     # three runs on d5a559ac8
# pass 731   # fail 0
# pass 731   # fail 0
# pass 731   # fail 0
24 runs of the three linear-updates test files, 8 at a time: 0 fail
```

### Remediation 3

Verification attempt 3 checked `ff7ad567b`. Both verifiers found that a key-moment comment could be sent when it was no longer true. Attempts 1 and 2 had each fixed one kind of it, so the user decided the rule (card 6d9810b0-2981-1f2a-0a27-e13ceb05f4c0) and Spec 6 now states it. `REMEDIATION-3.md` has all the gaps as reported.

| Gap | Fix | Test |
|-----|-----|------|
| 1. A key-moment comment could be untrue when sent | `viewer/app/linear-updates/index.js:102-119,374-392`, `outbox.js:51-62,74-84`: one rule, worked out again on the thread's own visit; told is marked at the hand-over | `linear-updates-moments.test.js`: 21 step changes under four conditions, and tests for a comment already queued, a refused hand-over, a restart, the switch, another thread's pass and the status |
| 2. Unlinking left an earlier round updating the issue | `viewer/app/linear-board/actions.js:71-78` | `linear-updates.test.js` |
| 3. A missed look at a thread was forgotten | `index.js`, `soon` and `pass` | `linear-updates.test.js` |
| 4. The step was partly chosen outside `steps.js` | `steps.js:5-23` | `linear-updates-steps.test.js` |
| 5. The guide disagreed with itself about linking | `docs/guide/linear.md` | read against the code |
| 6. The overflow check ran at desktop width | `viewer/test/project-linear.spec.js` | itself, at 390 x 844 |

```text
$ cd viewer && npm test -- $(ls test/*linear*.test.js) test/app-packages.test.js test/app-rounds.test.js     # three runs on 55b1187c0
# pass 753   # fail 0
# pass 753   # fail 0
# pass 753   # fail 0
24 runs of the four linear-updates test files, 8 at a time: 0 fail
```

### Merging main (T18)

`origin/main` at `ea3b574c6` was merged as `c7a50ee95`, a merge commit with both parents. It brought the Linear setup page, which also creates and links issues. No test from `main` was changed.

| What | Where | Test |
|------|-------|------|
| One create step for the board, the automatic issues and the setup page: the setup's chosen id, write key and approved owner, a thread or part target, the round always saved | `viewer/app/linear-board/actions.js:264-292` (`reserveCreate`); `reserveIssue`, `:237-247`, only opens the store change around it | `linear-board-create.test.js`, from both sides |
| A thread whose issue came from the setup page gets no second issue, and its title and description are never changed | nothing new needed: the link is the one record of it | `linear-setup-thread-issues.test.js`: setup first, automatic first, both at once, refused, restarted, rounds 2 and 3 |
| A create given up because the workspace changed left the thread holding an issue that was never made | `viewer/app/linear-board/changes.js:163-173` (`releaseCreate`), used by `handOver` and `settle` | the same file: "workspace change releases …", three tests |
| The setup page did not see an issue held by an unstarted package part | `viewer/app/linear-setup/items.js:53-60` | the same file: "setup sees an issue held by an unstarted package part", "setup excludes unstarted parts and counts the opened member as linked" |

On the merged code, `3c007ab59`:

```text
$ node --test test/*linear*.test.js test/app-packages.test.js test/app-rounds.test.js test/protocol-rules.test.js test/wc-cli.test.js     # three runs
# pass 1114   # fail 0
# pass 1114   # fail 0
# pass 1114   # fail 0
24 runs of linear-setup-thread-issues.test.js, 8 at a time: 0 fail
$ node test-support/code-checks.js
code checks: passed
```

On `896f3ff2e`:

```text
$ npx playwright test app-packages.spec.js app-board-linear.spec.js app-new-thread-linear.spec.js project-linear.spec.js linear-setup.spec.js linear-create-card.spec.js linear-settings.spec.js
  184 passed (3.0m)
```

### Verification attempt 4

Checked `df90925b1`. The Claude verifier passed it with no gaps. The GPT verifier reported four gaps, and the lead ruled on each, so the attempt counts as passed. No code changed.

| Gap as reported (GPT) | Ruling |
|-----------------------|--------|
| Spec 6: a saved "ready for review" comment can enter the write queue after the thread returns to Building. `linear-updates/index.js:221-231`, `outbox.js:36-67` | Accepted Risk. The step must change inside a few local file writes, with no wait on Linear |
| Spec 6, restart: `handed` and `told` are saved before the write queue saves the comment; a crash between them, then a step change, sends the old comment. `outbox.js:51-67`, `index.js:102-106` | Accepted Risk. Needs a crash and a step change before the restart |
| Spec 4, marked rare: turning the switch off during the hand-over can still send a waiting comment. `outbox.js:33-67` | Accepted Risk. Same short window |
| Shortcut 1: the automatic caller repeats the board-row requirement of `reserveCreate`. `index.js:203-210`, `actions.js:264-290` | Dropped. The caller decides whether there is anything to do; `reserveCreate` refuses a bad request |

Both verifiers ran every Spec section 12 command. The only failure was `linear-writes.test.js` "1 all operations…", once, which the GPT verifier also reproduced on `ea3b574c6` at the same assertion.
