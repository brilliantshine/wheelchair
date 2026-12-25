---
slug: thread-rounds
status: verifying
created: 2026-12-24
---

# Keep going in the same thread after its work is done

**Idea:** `IDEA.md` is the north star. `MAP.md` holds the source evidence.

## Open Questions

Ordered by leverage; discussed one at a time.

None.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | Auto-merge holds any thread with an unverified earlier Done (`viewer/app/auto-merge.js:40`) | Scope to the current round | no | Settled: D5, S2 |
| W2 | A dependent follow-up waits on the parent's current branch name (`viewer/app/threads.js:1606`) | Bind it to the round or pull request it was created from | no | Settled: S8 |
| W3 | Handoff files carry one plan, branch and pull request, and refuse a thread with a merged card | Export during a later round | no | Settled: D9, S9 |
| W4 | Packages, package members, multi-repo threads and threads fixing someone else's pull request | Whether each can start a round, and how | no | Settled: D8, S9 |
| W5 | No existing operation moves a live checkout to a fresh branch | Safe with dirty or unpushed work, and repeatable after a crash | no | Settled: S3 |

## Decision Log

Append-only.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Follow-up work after a merge can continue in the same thread as a new round, for work of any size | Collin picked it over small-only and over a new thread with copied context | user |
| D2 | The lead recommends a new thread for unrelated work and keeping going for close work; the user can pick either | Collin's request | user |
| D3 | Plan mode is thorough | Collin's choice | user |
| D4 | Each round gets a new branch name ending in the thread id, cut from the latest default branch | Reusing the old name drags old commits along after squash merges and confuses which pull request is meant (MAP.md, Branches) | defaulted |
| D5 | One thread record; top-level fields mean the current round, and `viewer/app/rounds.js` owns the boundary every history reader uses. Alternatives: a hidden thread record per round, or marking old cards replaced | A hidden record per round would change the identity of a live lead, whose thread id is in its session name, plan assignment and checkout, or need a fresh lead, which D1 rejects. Replacing old cards would hide earlier rounds. Trade-off: every history scan must be visited; one shared fixture with a finished round 1 guards against misses | defaulted |
| D6 | One press on Keep going here also covers a small fix it describes | The card states the fix; a second approval for a one-line change adds nothing | defaulted |
| D7 | Uncommitted files at a round start are saved as a local commit on the old branch and mentioned in chat | Nothing is lost and the user is not blocked | defaulted |
| D8 | Package members offer a new thread instead of a round | Reopening a merged part can un-finish its package | defaulted |
| D9 | A handoff exports the current round in the existing format | Earlier rounds are in the chat history and the repository; no request needs more | defaulted |
| D10 | A released slug is accepted for a running lead instead of rewriting its saved owner binding | The binding is written to `owner.json` at launch (`machine/lib/native/runner.js:87`) and reread after a service restart, so rewriting it would need two files changed together | defaulted |
| D11 | Keep going here on the merged card takes the request in a box on the card | Pressing a button, typing, and then being asked the same choice again would be one step too many | defaulted |
| D12 | Bigger work asked for before the pull request merges is saved in the thread as the next round and starts once it merges. Small fixes still join the open pull request | Finished work ships without waiting, and each pull request stays about one thing | user |
| D13 | A thread holds one saved next round; more related requests are added to it | One pinned line the user can see and remove; several queued rounds would need ordering and nobody asked for that | defaulted |
| D14 | A two-part plan's hardening list stays in the thread and is offered on the merged card with a start button; the user can move it to a new thread or leave it | They will want to try the first part before deciding the hardening is worth it | user |
| D15 | A two-part package member still posts its follow-up thread as today | Package members cannot start rounds (D8) | defaulted |
| D16 | Agreed mockups (question b5e00936-9410-55d5-477c-5798734b15c1, version gv-36ce61a9-4374-489f-84ca-f9707cc66d6d), in order: `artifacts/mockup-merged-v5.html`, `artifacts/mockup-merged-open-v5.html`, `artifacts/mockup-next-round-saved.html`, `artifacts/mockup-next-round-starting.html`, `artifacts/mockup-saved-for-later-v2.html`, `artifacts/mockup-round-start-v4.html`, `artifacts/mockup-close-v3.html`, `artifacts/mockup-unrelated-v3.html`, `artifacts/mockup-building-v4.html`, `artifacts/mockup-documents-v4.html`, `artifacts/mockup-list-v3.html`, `artifacts/mockup-desktop-v3.html` | Collin approved the whole set; the Spec's Mockups table lists sizes and states | user |
| D17 | A saved next round completes its question at once; the hub creates a fresh decision record when the round can start | An open request kept across the wait can spend its one continuation and loses its proof when the lead is replaced (`follow-through.js`) | review-round-1 |
| D18 | The locked deferred card is itself the saved list, shown inside the merged card or on its own | One identity for claims and buttons, and it cannot be stranded by closing the merged card | review-round-1 |
| D19 | No separate "needs you" rule for round choices pressed by the assistant or a project lead | They relay the user's instruction on every other choice; the extra rule only covered some paths | review-round-1 |
| D20 | Start this next always means planning; a small fix takes a new question | Nothing is edited without a yes for that edit | review-round-1 |
| D21 | The newest round choice wins. Round buttons and typed answers keep working until a round really begins, and a new choice replaces one that has not begun. Supersedes T28's rule of one round choice at a time | Collin picked it (card 3f2a3c24-9a54-1491-c7be-df3cdf9fd206) after the old rule failed three checks: it had to guess whether a lead was still acting on a choice | user |

## Spec

Paths are under `viewer/app/` unless a directory is given. A thread that never starts a second round behaves as before, apart from the merged card, the saved two-part list and the header label below.

### Terms

- **Round:** one piece of work in a thread, from request to merged pull request. A thread with no `round` record is in round 1. Rounds are sequential.
- **Boundary:** the `round` card the app posts when a later round starts. It is the first card of that round and the divider in the chat. The boundary is its position in `thread.cards`, not its time.

### Flow

```mermaid
flowchart TD
  A[Round's pull request] -->|you ask for more before it merges| B{Choice question}
  B -->|Save it as the next round| C[Pinned next round]
  B -->|Open a new thread| T[Separate thread]
  A -->|merges| M[Merged card]
  C -->|hub sees the merge| S
  M -->|Keep going here| S[Lead runs round start]
  M -->|Start this next| S
  M -->|Move to a new thread| T
  M -->|you ask in chat| Q{Choice question}
  Q -->|Keep going here| S
  Q -->|Open a new thread| T
  S -->|refused: nothing changed| R[Lead says why, then retries]
  R --> S
  S -->|machine saves work and switches branch| N[Next round: small fix, or idea, plan and Start building]
  N --> A
```

### S1. State: one thread record

`thread.slug`, `branch`, `target_pr`, `last_status`, `local_run_id` and `pinned` always mean the current round. Additive fields:

```
thread.round  = { n, card, started_at, decision, work: 'fix'|'plan', title }   // absent = round 1
thread.rounds = [{ n, title, started_at, ended_at, first_card, slug, branch, tips: {alias: sha},
                   done_card, prs: [{repo?, pr_url, head}], target_pr?, last_status,
                   local_run_id, gallery_current }]                             // finished rounds
```

No migration: saved threads load unchanged. Nothing may reorder or remove entries in `thread.cards`.

`viewer/app/rounds.js` is the only place that finds the boundary. It gives callers the current round's cards, its non-lead sessions, import facts (round 1 only), the round for a slug, and the round at a time. Whole-history readers (chat, search, history, exported history) keep reading `thread.cards`.

### S2. Readers that become round-scoped

Each reads through `rounds.js`; none computes a boundary itself.

| Area | Rule in a later round |
|---|---|
| Done and merged (`cards.js` `currentDone`, `completion-merges.js`, `status.js` `doneBoundary`) | Only this round's Done counts. `imported.stage` and `imported.pr_url` stand in for a Done in round 1 only. Queued earlier snapshots are still polled |
| Status, list, board, agents (`status.js`, including `activeProgress`'s search for the newest progress, and `polling.js` facts) | Shows this round's stage from its first moment, never Merged from an earlier one. With no plan or progress yet, the label is Idea for planned work and Building for a fix |
| Offers, idea and deferred pins, approvals, Start building, build handoff, succession, project delegation and follow (`cards.js`, `chat.js`, `planning.js`, `succession.js`, `succession-policy.js`, `project-delegation.js`, `project-follow.js`) | Only this round's cards and helpers are evidence |
| Singleton cards (`cards.js:82`) | A new idea, deferred or progress card neither inherits from nor replaces an earlier round's |
| Handoff readers (`handoff.js` `exportReason`, `stageFor`, `donePr`, `donePrs`) and their callers in `peers.js` | Only this round's merged cards, approvals and Done count; the exported history is unchanged |
| Check and post-verification | Matched within the Check's own round. An unanswered broken Check from a finished round is judged, for display and for its press, against that round's own Done; the press only opens the choice question |
| Auto-merge | Only this round's Done cards can hold it. The hold for an imported thread applies to round 1 only |
| Mockups | The current set starts empty. Earlier versions and agreements stay viewable. An earlier unanswered mockup question never blocks a new one |
| Comparison builds | A new `local_run_id`, and earlier builders do not affect the mode |
| Plan review | Eight rounds of review per round of work; Agents groups passes within the round |
| Restart and succession context | Current slug and this round's cards, `round`, and a short `earlier_rounds` list (number, title, slug, pull requests) |

### S3. Starting a round

**Allowed** only when the current round has a completion with at least one pull request (its Done, or in round 1 the imported stand-in) and every one of them is `MERGED` on GitHub now. The merged commit need not equal the Done's. This is checked when a start is offered and again at the start. Saving a next round (S5b) has no such gate.

**Refused**, changing nothing and saying why, when: a helper is live, waiting to start or has an unanswered start; a planning assignment is unsettled; post-verification is running; a command or root command is waiting or running; a lead restart, replacement or branch naming is pending; the thread is archived, handed off, a package or a package member; another round start is pending; the lead's documents are limited to one fixed plan; or the machine lacks the operation ("needs updating").

**Order.** The lead runs `wc.js round start` (native tool `wheelchair_round` for leads without a shell) with the decision's record, proof, the round's `title` and its `work`. Title and work must match a frozen scope when the choice had one; for a typed merged-card request the lead supplies them.

1. Hub, under the thread lock: check, save `_round_start = {id: <decision record id>, n, from, to, title, work}`.
2. Hub calls the machine, `POST /v1/thread-round`, without holding the lock.
3. Hub, under the lock, only for the same operation id and a finished receipt, in one save:
   - freeze the finished round and clear the current-round fields;
   - withdraw its open lead cards that wait on the user, offers, and unlocked deferred lists ("A new round started"), close its merged card, and clear pins except open saved lists. A Check with an unanswered broken step stays open, and its **Fix it now** leads to the choice question;
   - post the `round` card and set `thread.round` with the decision;
   - set `thread.branch`, and the branch on the live lead's session and its member bindings, as `branch-name.js:45` does; ended sessions keep theirs;
   - mark a started saved list or next round as used, and remove `_round_start`.
4. The command prints the new round, branch and base, that a new plan needs a new slug, and any work left on the old branch. The lead tells the user about left-over work in plain words.

**While `_round_start` is pending** the hub refuses, with "a new round is starting", helper starts, command and root runs, Start building, handoff, and another round start. Archive first settles the pending start. The machine refuses helper starts and `wc.js git` writes for that thread while its journal is unfinished. Messages still queue, and the lead may be restarted.

**Outcomes.** The machine returns exactly one of these, saved in its journal under the operation id:

| Outcome | Hub |
|---|---|
| `refused`: nothing changed, or every member was moved back | Clears `_round_start`, returns the reason. The decision stays usable, so the same command can be run again |
| `finished`: every member is on the new branch | Runs step 3. A repeated command after that returns the saved success |
| `incomplete`, or no answer | Keeps `_round_start`. Hub startup, the merge sweep and a repeated command ask again with the same id until one of the other two is known, even if the lead that asked has died |

`round-start.js` owns this. A decision used by any round is refused for another, so no replay starts a round twice.

**Machine** (`machine/lib/thread-round.js`, modelled on `branch-rename.js`: thread lock, then members' repository queues in sorted order, with a journal written before each change):

1. Same id, `finished`: return the saved receipt. Same id, `refused`: check afresh. Another id while one is unfinished: 409.
2. For every member first: on `from`; no merge, rebase, cherry-pick or revert in progress; no push that may still land; only the lead live.
3. Fetch every member, record each default tip as its base, and confirm `to` exists neither locally nor remotely.
4. Commit modified and untracked files to the old branch as "Saved before round N". Never push it. Record this commit and any commits after the merged pull request's head as left-over work; commits that were in the pull request are not left over, however it was merged.
5. Switch each member with `git checkout --no-overwrite-ignore --no-track -b <to> <base>`; an ignored file is never overwritten.
6. Release the plan assignment, update the lead session's branch, save, finish the journal. Each part is safe to repeat for the same operation id.

A retry skips members already on `to` with the recorded base in their history. If a member fails, the others are moved back, `to` is deleted only while it equals its base, and the outcome is `refused`. If moving back fails too, it is `incomplete` and a retry continues forward.

The old local branch is always kept. The new name is `wc/<name>-r<N>/<thread id>`, from the round's title, shortened to fit `matches`; `thread-branch.js` owns it. `branch_unnamed` and `branch_wanted` are cleared.

### S4. Plan assignment

- `machine/lib/native/documents.js` gains a release that renames the thread's assignment file to one named for the finished round, for that exact slug and operation id. The lead's first new `IDEA.md` then assigns the new slug as today.
- A running lead's `native_plan` and saved owner binding are not rewritten. The machine checks that compare a lead's `native_plan` (`:113`, `:143`, `:144`) also accept a slug this thread has released.
- The lead's own tool process checks the path against its launch slug first (`machine/lib/native/tools.js:346`). A lead launched under thread-wide assignment is told so in its launch configuration, whatever slug it resumed; its tool then passes the slug from the path and the machine decides. A fixed-plan scope keeps today's check. Helpers keep their exact slug.
- `resumeAssignment` gets no slug while the round has none.
- A lead launched before this feature lacks these parts. The app detects that from the launch record and the card asks the user to restart the lead first.

### S5. How the user's choice authorizes it

- A new consent action `round`, beside `plan`, `fix`, `follow-up` and `none`, in the card and native tool validators. The question carries `round: {option, when: 'now'|'after-merge', title, work, summary, list?}` (`list` is a saved list's card id, S5c), frozen and bound by digest as follow-up scope is.
- `work: fix`: that one press covers the round and the described fix. `work: plan`: it covers the round and planning only; the idea, plan and Start building approvals follow as usual. Moving from one to the other always takes a new question, asked in the round if it has started.
- **The merged card** gains **Keep going here**, which opens a box on the card (placeholder "What do you want next?"). Sending it is press action `next-round`, arrives as `[card <id>] next round: <text>`, closes the card, and creates a decision record the way a Check's fix press does (`threads.js`, `followThrough`). It is itself an affirmative `round` choice for that text. The lead starts the round directly, unless the request is clearly unrelated or too unclear to scope, when it posts the choice question first.
- **Asked in ordinary chat after a merge**, the lead posts the choice question: **Keep going here**, **Open a new thread**, **Leave it**. This also covers a pull request that merged at another commit, where the app posts no merged card.
- **Keep going here** appears only on the current round's merged card, only while **Allowed** holds, and never on a package member. **Keep it** closes the card. With no live lead the card keeps the typed text and asks the user to restart the lead. Presses by the assistant or a project lead are handled as on any other choice.
- The record delivered to the lead includes how to start the round, so a long-running lead does not depend on its launch instructions.
- Evidence: `thread.round.decision` shows the start; a linked Done (`fix`) or question, offer or approval (`plan`) in this round completes it. The request stays open in between, so a replacement lead continues the work.
- A merged Check's **Fix it now** leads to the choice question, leaning to a round.
- **The newest choice wins (D21).** Round buttons and typed answers keep working until a round really begins (`_round_start` is saved). A new choice replaces an earlier one that has not begun. A start that uses the replaced choice is refused, and the refusal says it was replaced. A choice counts from when the user made it: an answer in words the lead accepts later does not replace something the user chose after sending it. When a round starts, unfinished round choices and unanswered round questions from the round before stop counting: a late answer to one is refused and changes nothing, including the saved next round. `thread._round_choice` in `round-start.js` is the one place that says which choice counts.

### S5b. Saving the next round before the merge

- When the user asks for more work while this round is still being planned, built, checked or waiting to merge, the lead posts the choice question with **Save it as the next round** (`when: after-merge`), **Open a new thread** and **Leave it**. Work that belongs in the current plan still changes that plan while planning is open, and a small fix still joins an open pull request.
- Accepting it posts a pinned `next_round` card and saves `thread.next_round = {card, title, work, summary, list?}` in one save. That completes the question's request, so nothing waits on it. The card reads "Next round: <title>", "Starts when the pull request merges", with Remove (press action `removed`, arriving as `[card <id>] removed: next round`).
- **Starting it.** `round-start.js` has one check, `activate(thread)`: a next round is saved, **Allowed** holds, and nothing in S3's refusal list applies. It runs when a next round is saved, when a lead becomes ready, at hub startup, and on every merge sweep: a thread with a saved next round or a pending start stays on the sweep's work list (`thread-work.js`) whatever its completion state. When it passes, the hub creates one decision record for the `next_round` card, choice `round`, as if pressed then, and delivers it to the live lead. From there it has the ordinary life of a decision, including a restart. It is created once per saved round, and only when a lead is live.
- The `next_round` card always says where it stands: waiting for the merge, "Restart the lead to begin", starting, or why the last try was refused. The merged card shows "Next round: <title> is starting" in place of **Keep going here** only once the record is delivered, and the same status text before that.
- One saved next round per thread. A further request adds to it through a fresh question that shows the combined scope and replaces the card once accepted. Remove and replacing the scope work until the start is pending; an answer that arrives later is told the round has started and changes nothing. Remove drops the saved round. Removing or replacing it stops its decision record in the same save, and a start for a `next_round` card that is no longer the saved one is refused.
- **It gives way (D21).** A saved next round that was stopped or passed over goes back to waiting for the next merge: it does not start on the merge it was stopped or passed over at. It never replaces a choice the user made. It waits, and its card says why. Until the lead has the saved round's decision, the merged card shows its status text and **Keep going here** together. If the lead that has it dies, the app gives it to the next one.
- If the pull request is closed without merging, the saved round stays and the lead asks what to do with it.

### S5c. A two-part plan's saved list

- Outside packages, a two-part Done with Deferred rows posts no follow-up thread. Its locked `deferred` card becomes the saved list: in the same save it gains `saved: 'open'`. That card's id identifies the list, its bullets are frozen, and a later Done in the same round changes nothing.
- The list shows inside the open merged card, as the mockup has it, and as its own pinned card, "Saved for later: N things", whenever no merged card is open. Its buttons work in either place until it is started, moved or left. Several lists each show separately with their round's name.
- **Start this next** (`start-saved`) is an affirmative `round` choice, `work: plan`, for exactly those items. It shows only while **Allowed** holds and no saved next round is about to start; otherwise the card says the list can be started after that. The new round's lead reads the notes from the earlier plan's Deferred rows. A choice question or typed request that covers the list names its card in `list` (or passes it to `round start` for a typed request), with the same effect. A list named by a saved next round reads "In the next round", has no buttons, and returns to `open` if that round is removed. The list reads "Starting" while its decision is open and keeps its buttons until the round begins (D21), becomes `started` in the round's finishing save, and returns to `open` if the decision is stopped.
- **Move to a new thread** (`move-saved`): the hub creates the follow-up thread itself, with today's two-part summary, and marks the list `moved` with that thread's id in one recoverable operation keyed by the list. A repeat returns the same thread. The new thread waits on the round the list came from (S8), not the current one.
- **Leave it** (`leave-saved`) marks it `left`. It stays readable in the plan and chat.
- Each press claims the card under the thread lock, one at a time. The newest choice counts (D21); `moved` and `left` are final.
- Until Done, the deferred card and gap labels say "Saved for later" instead of naming a follow-up thread. Package members keep today's wording and follow-up thread. Two-part threads that already exist are untouched.

**Archive** names an open saved list or saved next round in its confirmation and says it will not start while archived.

### S6. What the lead recommends

Keep going here when the work builds on, corrects or extends what this thread shipped. Open a new thread when it has nothing to do with it, or when the user wants both at once. The question's `why` gives the reason. The user can pick either.

### S7. Reading earlier rounds

- Chat keeps everything. Each later round starts with its divider and a folded line about the finished round (title, what shipped, pull request).
- The thread header shows "Round N" from the round's first Done, and through all of a later round. Lists show "Round N: <title>" beside the status from round 2 on. The pinned area names the round from round 2 on.
- Files lists the current round's documents, then earlier rounds folded. Links to any round's documents open the right one; earlier files are read from that round's frozen commit.

### S8. Follow-ups waiting on this thread

A follow-up stores `parent_round`. For a finished round it becomes ready from the frozen entry; for the current round, as today. Follow-ups saved before this feature use the round at their creation time.

### S9. Special threads

| Thread | Rule |
|---|---|
| Multi-repo | Can start a round; every member moves together |
| Fixing someone else's pull request | Can start one after that pull request merges. The target and its permission stay with the finished round |
| Imported | Can start one |
| Package member | Not in this feature: the lead offers a new thread. Reopening a merged part can un-finish its package |
| Package coordinator | Not applicable |
| Handoff | Exports the current round in the existing file format. Earlier rounds travel as chat history; their merged plans are in the repository. Export is refused while a saved list is open or a next round is saved, naming it, so the user starts, moves, leaves or removes it first |

### S10. Rules and guide

- `protocol/app/lead.md`: one thread carries rounds; the choice question and its recommendation (S6), saving a next round, the saved list, no follow-up thread for a two-part plan outside packages, running `round start` with no other command alongside, and what a new round resets (new plan, eight review rounds, a new title only if the subject changes). Step 9's `MERGED` branch and a merged Check's fix lead to the choice question. Missed-merge, closed pull request, package-member and too-big-cause rules keep their follow-up threads.
- `protocol/app/cards.md`, `cards-lead.md`: the `round` and `next_round` cards, the new press forms, the `round` consent action and scope.
- `protocol/app/sub-lead.md`, `project-lead.md`, `coordinator.md`, `machine/lib/native/lead.js:372` and `machine/lib/native/tools.js`: wording that ties one plan or branch to a thread for good.
- `docs/guide/`: the pages listed in MAP.md (Protocol and guide surfaces) and the index. The `viewer/` and `machine/` routers list the new modules.

### Non-goals

Two rounds at once in one thread; rounds in packages; more than one saved next round; carrying separate rounds through a handoff; renaming or deleting earlier rounds; changing how small fixes join an open pull request.

### Mockups

| Path (`docs/plans/thread-rounds/artifacts/`) | Screen and state | Size |
|---|---|---|
| `mockup-merged-v5.html` | Merged card | 390x844 |
| `mockup-merged-open-v5.html` | Merged card with the box open | 390x844 |
| `mockup-next-round-saved.html` | Done, with a next round saved | 390x844 |
| `mockup-next-round-starting.html` | Merged, saved round starting | 390x844 |
| `mockup-saved-for-later-v2.html` | Merged, with a two-part list | 390x844 |
| `mockup-round-start-v4.html` | Start of round 2 | 390x844 |
| `mockup-close-v3.html` | Choice question, close work | 390x844 |
| `mockup-unrelated-v3.html` | Choice question, unrelated work | 390x844 |
| `mockup-building-v4.html` | Round 2 building | 390x844 |
| `mockup-documents-v4.html` | Files by round | 390x844 |
| `mockup-list-v3.html` | Thread list | 390x844 |
| `mockup-desktop-v3.html` | Thread in round 2 | 1280x800 |

### Validation

Extend the named files; new files only for the new modules. One shared fixture in `viewer/test/helpers/` builds a thread with a complete merged round 1 (approval, builders, Done, check, merged card, mockups, deferred) and an empty round 2, and every S2 reader's test uses it.

| Items | Command |
|---|---|
| S1, S2, S8 | `npm --prefix viewer test -- test/app-rounds.test.js test/app-status.test.js test/app-thread-list.test.js test/app-merged.test.js test/app-hub.test.js test/app-auto-merge.test.js test/app-done-gate.test.js test/app-agents.test.js` |
| S2 approvals, planning, mockups, restart | `npm --prefix viewer test -- test/app-planning-approval.test.js test/app-lead-succession.test.js test/app-handoff-restart.test.js test/app-project-delegation.test.js test/app-project-follow.test.js test/app-agreed-mockups.test.js test/app-comparison-rounds.test.js test/app-remote-plan.test.js` |
| S3 hub side, S5, S5b, S5c | `npm --prefix viewer test -- test/app-round-start.test.js test/app-follow-through-consent.test.js test/app-follow-through-restart.test.js test/app-follow-through-http.test.js test/wc-cli.test.js` |
| S3 machine side, S4 | `bash machine/test/run.sh machine/test/thread-round.test.js machine/test/thread-branch.test.js machine/test/native-runner.test.js` |
| S7, S9 | `npm --prefix viewer test -- test/app-documents.test.js test/multi-repo-projects.test.js test/app-packages.test.js test/app-handoff.test.js test/app-handoff-import.test.js` |
| Screens | `npm --prefix viewer run test:browser -- app-merged.spec.js app-threads.spec.js` |
| S10 | `npm --prefix viewer test -- test/protocol-rules.test.js` |

`machine/test/thread-round.test.js` uses real temporary repositories and covers: a squash-merged old branch; modified, untracked, ignored and unpushed work; a stop after each journal step; a lost reply; and a second member failing. `machine/test/native-runner.test.js` launches a lead with an assigned slug, releases it, writes a new IDEA.md through the same tool process, launches a helper on it, and reloads the owner from disk.

### Owners


- What the current round is, its cards, helpers and frozen facts: `viewer/app/rounds.js`; callers are every reader in S2, S7 and S8.
- Whether a round may start, `_round_start`, `next_round`, saved lists, `activate`, the finishing save: `viewer/app/round-start.js`; callers are the hub routes, card presses, the merge sweep, lead start and hub startup.
- Moving checkouts, saving work, journal and receipt: `machine/lib/thread-round.js`; caller is the machine route.
- Round branch name: `machine/lib/thread-branch.js`; callers are both of the above.
- Plan assignment and release: `machine/lib/native/documents.js`; callers are `thread-round.js` and the native document tool.
- Consent, scope, evidence and replay: `viewer/app/follow-through-consent.js`; callers are card admission and presses.
- Reading any round's documents: `viewer/app/documents.js`.
- When to recommend each choice, and the review cap: `protocol/app/lead.md`; card fields in `cards-lead.md`.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| A crash inside git's own file update can leave half-switched files that a retry commits to the old branch | Rare and untidy, but nothing is lost | planning |
| If a finished round's old branch was deleted and its commit is gone from another machine, its files show as absent, not unavailable | Needs a deleted branch and a cleaned-up commit; the files stay in the default branch | build |
| A saved next round can be sent to the lead on the previous round's merge result, if another round starts and finishes while GitHub is being asked | Needs a whole round start inside one GitHub lookup | verification-3 |
| Repeating a round's start command after yet another round has started returns "already started round N" instead of the saved success | A command is repeated right after a lost reply, not a whole round later; nothing is started twice or lost | verification-3 |
| A saved next round that names a saved list cannot start once another accepted choice has used that list | Needs two choices naming the same list; the list's card says it was started, though the next round's card may only say the lead stopped; Remove clears it | verification-4 |
| An answer typed in a question's box while a round is starting still reaches the lead and closes the question | Needs an answer in the moments a start is pending; refusing it could lose the user's words, and the app refuses it as a round choice | verification-5 |
| A saved next round never starts if its thread then becomes a package, and its card does not say why | Needs a next round saved before Start building and then a conversion to a package in the same thread; the card stays visible and Remove clears it | verification-11 |
| A lead restarted right after a round start whose reply was lost keeps the old branch name in the machine's session record, so it cannot write plan files | Needs the machine's reply to be lost and the lead to be restarted before the app asks again, which it does about once a minute; no work is lost, and restarting the lead once more gives it the new branch | verification-16 |
| If the app stops between making a saved list's new thread and marking the list moved, the list can still be started or left, and the extra thread stays | Needs a crash in a sub-second window and then a different choice for the same list; nothing is lost, and pressing Move to a new thread again returns the same thread | verification-19 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| C1 | One accepted choice goes through the real hub and machine routes with a temporary checkout; the first successful reply is lost and the command repeated. The same live lead sees the new branch, exactly one `round` card exists, and the lead can commit and push on the new branch | review-round-1 |
| C3 | A pull request merges while a helper is live and a next round is saved. Once the helper ends, the round starts exactly once with no press or restart | review-round-2 |
| C4 | Moving an earlier round's saved list during a later round creates a thread that is ready while the later pull request is still open | review-round-2 |
| C2 | A lead already running starts a round through its own tool and writes the new round's IDEA.md without a restart | review-round-1 |

## Review Rounds

### Round 1 — 2026-12-24

**Lanes:** claude / opus (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `811e9c1bcd630b1e0f3277598608cd2082ed2d4b`. **Outcome:** unclean

**Changed since Round 0:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Saved list stranded when the merged card closes | upheld | S5c: the list has its own card (D18) |
| intent | major | Archive hides an open list or next round | upheld | S5c, Archive |
| intent | major | Start this next collides with a saved next round | upheld | S5c: hidden meanwhile; started only in the finishing save |
| intent | major | A saved round can silently never start | upheld | S5b: activate, card always states where it stands |
| intent | major | The saved yes is unusable after a lead restart | upheld | S5b: fresh record at activation (D17) |
| intent | major | Start this next could edit without approval | upheld | D20 |
| intent | major | needs-you rule misses the choice question | upheld | Rule removed (D19) |
| intent | major | No merged card when merged at another commit | upheld | S3, S5, S5b use live state |
| intent | minor | Several lists at once | upheld | S5c |
| intent | minor | A second Done duplicates the list | upheld | S5c |
| intent | minor | The old merged card stays active | upheld | S3 step 3 |
| intent | minor | Who names a typed round | upheld | S3 order |
| intent | minor | Labels still promise a follow-up thread | upheld | S5c |
| mechanics | blocking | Saving a next round needs its own gate; imported completion | upheld | S3 Allowed, S5 `when` |
| mechanics | blocking | A resumed lead's tool process rejects the new slug | upheld | S4 |
| mechanics | major | What `_round_start` fences | upheld | S3 |
| mechanics | major | Refusal, rollback and unknown outcomes | upheld | S3 Outcomes |
| mechanics | major | Live lead's branch copy and instructions | upheld | S3 step 3, S4, S5 |
| mechanics | major | Decision life while waiting | upheld | D17 |
| mechanics | major | No durable merge trigger | upheld | S5b activate |
| mechanics | major | needs-you rule misses generic picks | upheld | D19 |
| mechanics | major | Progress fallback and singleton inheritance | upheld | S2 |
| mechanics | major | Handoff readers missing | upheld | S2 |
| mechanics | major | Auto-merge keyed by a bare head | declined | A new round's pull request always has a commit of its own on a new branch, so its head cannot equal an earlier round's; within a round today's rule is unchanged |
| mechanics | major | No atomic claim on a saved list | upheld | S5c |
| mechanics | minor | Prove the hub and machine contract together | check-once-built | C1 |
| mechanics | minor | S4 command misses the native write | upheld | Validation |
| mechanics | minor | Prove a running lead can use it | check-once-built | C2 |

### Round 2 — 2026-12-24

**Lanes:** claude / opus (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `c6c8d1b051ced3315ce48e92f9a29be7332f1d61`. **Outcome:** unclean

**Changed since Round 1:** S2 gained progress, singleton and handoff rows. S3 gained the live-state gate, fences while a start is pending, the three machine outcomes, the finishing save's contents and what counts as left-over work. S4 covers the lead's own tool process. S5 uses `when`, drops the user-only rule and covers merges at another commit. S5b completes the question at once and starts through `activate`. S5c makes the locked deferred card the saved list. Archive wording, D17 to D20, C1, C2 and the S4 command are new.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Handoff loses an open list or saved round | upheld | S9: export refused, naming it |
| intent | minor | A list built by words stays offered | upheld | S5c |
| intent | minor | Where an earlier list shows in a later round | upheld | S5c, S3 step 3: pinned |
| intent | minor | Automatic start withdraws an unanswered broken Check | upheld | S3 step 3 |
| mechanics | blocking | A lead with a fixed plan scope cannot write the new plan | downgraded | Minor: a fixed scope is an operator's pilot setting (`nativePilotDocuments`), not how threads run. S3 now refuses it |
| mechanics | major | The sweep can stop visiting a saved or pending round | upheld | S5b, C3 |
| mechanics | major | Replacing the scope during a pending start loses it | upheld | S5b |
| mechanics | major | A moved list waits on the wrong round | upheld | S5c, C4 |

### Round 3 — 2026-12-24

**Lanes:** claude / opus (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `26fa2ad980b5f53b0b06bc7629e12e1dcd267a3b`. **Outcome:** clean

**Changed since Round 2:** S3 refuses a fixed plan scope, keeps open saved lists pinned and keeps an unanswered broken Check. S5b's `activate` waits for S3's refusals to clear and stays on the sweep's work list; scope changes stop once a start is pending. S5c: pinned list, requests in words name the list, a moved list waits on its own round. S9 refuses export with an open list or saved round. C3 and C4 are new.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Replacing a saved round leaves its old record usable | upheld | S5b |
| intent | minor | No field names the saved list | upheld | S5, S5b, S5c `list` |
| intent | minor | A kept broken Check fails today's current-Done test | upheld | S2 |
| mechanics | major | Replacing a saved round leaves the old approval usable | downgraded | Minor, same as the intent lane's rating: it needs an answer to a scope question in the short gap between the merge notice and the lead's start command. Fixed anyway in S5b |
| mechanics | minor | A kept broken Check stays unusable | upheld | S2 |
| mechanics | minor | Check a fixed document scope on a real lead | declined | A fixed scope is a pilot setting no normal thread uses; S3 refuses it before anything changes |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Round boundary module and shared fixture | viewer/app/rounds.js; test/app-rounds.test.js; test/helpers/finished-round.js | Standard (gpt-6.1-terra), effort high | wc-d33b7dd4b4fe-worker-6 | `app-rounds.test.js` | done |
| T2 | Round branch names and plan assignment release | machine/lib/thread-branch.js, machine/lib/native/documents.js | Standard (gpt-6.1-terra), effort high | wc-d33b7dd4b4fe-worker-5 | thread-branch tests | done |
| T3 | Round-scoped status, merges, lists, agents, auto-merge, restart context and waiting follow-ups | status, completion-merges, polling, agents, boards, auto-merge, package-completion, threads.js and their tests | Standard (gpt-6.1-terra), effort high | wc-d33b7dd4b4fe-worker-27 | S1, S2, S8 command | done |
| T4 | Round-scoped planning, succession, delegation, project follow and chat pins | planning, succession, succession-policy, project-delegation, project-follow, chat, compact and their tests | Standard (gpt-6.1-terra) | wc-d33b7dd4b4fe-worker-9 | S2 approvals command | done |
| T5 | Round-scoped handoff, documents and remote plans | handoff*, peers, documents, remote-plan and their tests | Standard (gpt-6.1-terra), effort high | wc-d33b7dd4b4fe-worker-14 | S7, S9 command | done |
| T6 | Round-scoped card admission | viewer/app/cards.js, pr-gate, signin-requests, private-secrets, delivery-checks and their tests | Standard (gpt-6.1-terra), effort high | wc-d33b7dd4b4fe-worker-12 | `app-hub.test.js app-done-gate.test.js` | done |
| T7 | From a saved start to the new round being open: pending start, outcomes, finishing save (tricky) | viewer/app/round-start.js, rounds.js `freeze`, test/app-round-start.test.js | Standard (gpt-6.1-terra), effort high | wc-d33b7dd4b4fe-worker-28 | `app-round-start.test.js app-rounds.test.js app-merged.test.js` | done |
| T8 | Saved next round: save, activate, sweep, remove, archive wording (C3 hub half) (tricky) | round-start.js, threads.js, cards.js, thread-work.js, hub.js, compact.js, handoff.js kinds and their tests | Sub-lead (claude) | sub-lead | S5 command | done |
| T9 | Pages: round divider, header, pinned label and list labels | viewer/pages/thread.js, threads.js, projects.js, app-threads.spec.js | Standard (gpt-6.1-terra), effort xhigh | wc-d33b7dd4b4fe-worker-40 | `app-threads.spec.js app-thread-header-menu.spec.js` | done |
| T10 | Pages: merged card box, next round card, saved list and archive wording | viewer/pages/, browser specs | Sub-lead (claude) | sub-lead | `app-merged.spec.js app-threads.spec.js` | done |
| T11 | Rules, card documents, guide and viewer router | protocol/, docs/guide/, viewer/AGENTS.md | Standard (gpt-6.1-terra) | wc-d33b7dd4b4fe-worker-3 | `protocol-rules.test.js` | done |
| T12 | End-to-end checks on the real hub and machine (C1, C2, C3) | viewer/test/app-round-start.test.js, test helpers | Sub-lead (claude) | sub-lead | S3 and S5 command | done |
| T13 | Remap guide source lines after all code lands | docs/guide/ | Sub-lead (claude) | sub-lead | guide source check | done |
| T14 | A running native lead starts a round and writes its new plan (S4, C2 machine half) (tricky) | machine/lib/native/ and native tests | Standard (gpt-6.1-terra), effort high | wc-d33b7dd4b4fe-worker-30 | native-runner and thread-round tests | done |
| T15 | Move checkouts to a new round, with journal, recovery and outcomes (tricky) | machine/lib/thread-round.js, machine/test/thread-round.test.js, machine/AGENTS.md | Standard (gpt-6.1-terra), effort xhigh | wc-d33b7dd4b4fe-worker-7 | thread-round tests | done |
| T16 | Card fields for rounds: new kinds, choice action and scope | viewer/app/card.js and its test | Standard | wc-d33b7dd4b4fe-worker-13 | card validation test | done |
| T17 | Two-part list becomes the saved list at Done | viewer/app/cards.js, chat.js pins and their tests | Standard (gpt-6.1-terra) | wc-d33b7dd4b4fe-worker-17 | `app-hub.test.js app-done-gate.test.js` | done |
| T18 | Round-scoped mockups and comparison builds | gallery*, agreed-mockups, mockup-files, chat-mockups, chat-comparisons, comparison-* and their tests | Standard | wc-d33b7dd4b4fe-worker-15 | mockup and comparison tests | done |
| T19 | Serve every round's documents and the round labels (S7) | viewer/app/routes.js (documents routes, listThreads), views.js, viewer/app/chat.js (publicThread), viewer/app/API.md and their tests | Standard (gpt-6.1-terra), effort high | wc-d33b7dd4b4fe-worker-29 | `app-documents.test.js app-thread-list.test.js` | done |
| T20 | Machine route, fences, running git operations and two outcome fixes (tricky) | machine/service.js, machine/lib/thread-round.js and their tests | Standard (gpt-6.1-terra), effort xhigh | wc-d33b7dd4b4fe-worker-18 | thread-round, thread-branch and char-service-branches tests | done |
| T21 | Round start command and its relay route, safe to repeat (tricky) | routes.js, wc.js, round-start.js `start`, API.md and their tests | Standard (gpt-6.1-terra), effort high | wc-d33b7dd4b4fe-worker-39 | `app-round-start.test.js wc-cli.test.js` | done |
| T22 | The choice that authorizes a round: frozen scope and the start check (tricky) | follow-through-consent.js, follow-through.js and their tests | Standard (gpt-6.1-terra), effort high | wc-d33b7dd4b4fe-worker-26 | S5 consent command | done |
| T23 | Merged-card request and saved-list presses: start, move, leave (C4) (tricky) | threads.js, round-start.js, cards.js and their tests | Sub-lead (claude) | sub-lead | S5 command | done |
| T24 | How a round decision completes, what the lead is told, and a finished round's broken Check (tricky) | follow-through-consent.js, follow-through.js and their tests | Standard (gpt-6.1-terra), effort xhigh | wc-d33b7dd4b4fe-worker-35 | S5 consent command | done |
| T25 | May a round start: the merge gate and every refusal (tricky) | viewer/app/round-start.js, test/app-round-start.test.js | Standard (gpt-6.1-terra), effort high | wc-d33b7dd4b4fe-worker-32 | `app-round-start.test.js app-merged.test.js` | done |
| T26 | Fences while a round start is pending, Archive, startup and sweep recovery, leftover readers (tricky) | sessions.js, threads.js, handoff.js, archive-confirmed.js, thread-work.js, hub.js, cards.js and their tests | Standard (gpt-6.1-terra), effort high | sub-lead | S1, S2, S8 command and S2 command | done |
| T27 | Pages: Files by round and earlier rounds' documents | the Files functions of viewer/pages/thread.js, doc.js, app-doc.spec.js | Standard (gpt-6.1-terra), effort xhigh | wc-d33b7dd4b4fe-worker-41 | `app-doc.spec.js` | done |
| T28 | Remediation 1: the eleven real gaps from verification attempt 1 (tricky) | machine/lib/thread-round.js; viewer/app hub.js, round-start.js, completion-merges.js, follow-through-consent.js, documents.js; viewer/pages/thread.js; cards-lead.md, docs/guide; their tests | sub-lead | sub-lead | every Spec command | done |
| T29 | Remediation 2: the five real gaps from verification attempt 2 (tricky) | machine/lib/thread-round.js; viewer/app round-start.js, follow-through-consent.js, follow-through.js; their tests | sub-lead | sub-lead | every Spec command | done |
| T30 | Remediation 3: the newest round choice wins (D21), which closes the three real gaps from verification attempt 3 (tricky) | viewer/app round-start.js, follow-through-consent.js, follow-through.js, chat.js, routes.js; viewer/pages/thread.js; lead.md, cards-lead.md, docs/guide; their tests | sub-lead | sub-lead | every Spec command | done |
| T31 | Remediation 4: the eight real gaps from verification attempt 4 (tricky) | viewer/app round-start.js, follow-through-consent.js, thread-work.js, chat.js; viewer/pages/thread.js; their tests | sub-lead | sub-lead | every Spec command | done |
| T32 | Remediation 5: the three real gaps from verification attempt 5 (tricky) | viewer/app round-start.js, follow-through.js, chat.js, routes.js; their tests | sub-lead | sub-lead | every Spec command | done |
| T33 | Remediation 6: the three real gaps from verification attempt 6 (tricky) | machine/lib/thread-round.js; viewer/app round-start.js, follow-through-consent.js, cards.js; lead.md; their tests | sub-lead | sub-lead | every Spec command | done |
| T34 | Remediation 7: the three gaps from verification attempt 7 (tricky) | viewer/app round-start.js, follow-through-consent.js, chat.js, archive-confirmed.js; viewer/pages thread.js, thread.css; their tests | sub-lead | sub-lead | every Spec command | done |
| T35 | Remediation 8: the two real gaps from verification attempt 8 | viewer/app follow-through-consent.js; app-round-start.test.js, app-threads.spec.js | sub-lead | sub-lead | every Spec command | done |
| T36 | Remediation 9: the five real gaps from verification attempt 9 | viewer/app follow-through.js, follow-through-consent.js, round-start.js, packages.js, rounds.js, threads.js, chat.js, chat-cache.js, project-lead-actions.js; app-round-start.test.js, app-packages.test.js, project-lead.test.js | sub-lead | sub-lead | every Spec command | done |
| T37 | Remediation 10: the five real gaps from verification attempt 10 | viewer/app round-start.js, private-secrets.js, packages.js; viewer/pages/thread.js; app-round-start.test.js, app-private-secret-card.test.js, app-packages.test.js, app-merged.spec.js, helpers/finished-round.js | sub-lead | sub-lead | every Spec command | done |
| T38 | Remediation 11: the two real gaps from verification attempt 11 | viewer/pages/thread.js; protocol/app lead.md, cards-lead.md; app-merged.spec.js | sub-lead | sub-lead | every Spec command | done |
| T39 | Remediation 12: the three gaps from verification attempt 12 | viewer/app rounds.js, chat.js, documents.js, cards.js, follow-through-consent.js, threads.js, API.md; viewer/pages thread.js, assistant-popup.js; protocol/app lead.md, assistant.md, project-lead.md; docs/guide/pull-requests.md; their tests | sub-lead | sub-lead | every Spec command | done |
| T40 | Remediation 13: the three gaps from verification attempt 13 | viewer/app rounds.js, round-start.js, follow-through-consent.js, cards.js; their tests | sub-lead | sub-lead | every Spec command | done |
| T41 | Remediation 14: the two gaps from verification attempt 14 | viewer/app rounds.js, planning.js, views.js, remote-plan.js; viewer/test/app-slug.test.js; protocol/app/lead.md; README.md | sub-lead | sub-lead | every Spec command | done |
| T42 | Remediation 15: the two gaps from verification attempt 15 | machine/service.js, machine/API.md, machine/test/plan-files.test.js; viewer/app remote-plan.js, planning.js; viewer/test app-planning-remote-single, app-slug, branch-name; protocol/app/lead.md | sub-lead | sub-lead | every Spec command | done |
| T43 | Remediation 16: the gap from verification attempt 16 | docs/guide/pull-requests.md; viewer/pages/settings.js | sub-lead | sub-lead | protocol rules and Settings tests | done |
| T44 | Remediation 17: the two gaps from verification attempt 17 | viewer/app/handoff.js; viewer/test/app-handoff.test.js; docs/guide/threads.md | sub-lead | sub-lead | every Spec command | done |
| T45 | Remediation 18: the three gaps from verification attempt 18 | viewer/pages/thread.js; viewer/test/app-merged.spec.js; protocol/app/lead.md; docs/guide/handoffs.md | sub-lead | sub-lead | every Spec command | done |

## Log

- 2026-12-24: plan review clean at round 3. Diagram added and approved for the approval card.
- 2026-12-24: build started. Decomposed into T1 to T13. Order: T1, T2, T11; then T3 to T6 on the fixture; T7; T8 with T9; T10; T12; T13. C1 and C3 go to T12, C2 to T2 (machine half) and T12, C4 to T8.
- 2026-12-24: T2 first attempt (worker-2) came back blocked with no changes and no named error. Brief rewritten and split: the native lead part is now T14, after T2. Effort raised one level, medium to high. worker-4 was started at xhigh by mistake and stopped before it changed anything; worker-5 replaced it.
- 2026-12-24: Lead settled for T1: `forSlug` and `at` return a round record (current round has `ended_at` null), null when unknown or invalid; `at` is only for follow-ups saved without `parent_round`.
- 2026-12-24: T1 first attempt sent back: module good, fixture kept round 1 values in round 2 and lacked real card shapes. Fresh attempt restores its files, effort medium to high. The reader inventory is now split among T3 to T7, each for its own files.
- 2026-12-24: T2 accepted for steps 1 and 2 only (band: self, tricky): branch names and plan release. It stopped before the checkout move, which is now T15; the route and fences moved to T14. `release` has no direct test yet: T15 adds it. T15 starts at effort xhigh, after stops at medium and high.
- 2026-12-24 — Choice: T2, thread-branch.js: a round number that is not a positive integer is rejected.
- 2026-12-24 — Choice: T2, documents.js: a release is rejected when that round's record has another operation or slug.
- 2026-12-24 — T11 accepted (band: scout; no scout available, read by the sub-lead): 94 protocol tests pass on rerun. Its report said "none" for choices; I listed 2.
- 2026-12-24 — Choice: T11, protocol/templates/PLAN.md: the review cap line now says per round of work.
- 2026-12-24 — Choice: T11, project-lead.md: the branch lookup wording covers a thread's earlier round branches.
- 2026-12-24 — T1 accepted (band: scout; no scout available, read by the sub-lead): 4 tests pass on rerun. The sub-lead corrected the fixture after the merge: no target pull request by default (option `targetPr`), build result from the sub-lead, helpers created after the approval, real session states, check after Done.
- 2026-12-24 — Choice: T1, finished-round.js: synthetic times, names and content for values the brief left open.
- 2026-12-24: T6 first attempt (worker-11) stopped with no changes and no named error. Split into T6 (admission, effort raised medium to high), T16 (card fields, in parallel) and T17 (saved list at Done, after both).
- 2026-12-24: T5 first attempt (worker-10) stopped on a question about remote plan discovery. Settled from the source: a round's branch is cut from the default branch that already holds the merged plan, so discovery finds only the new directory; the hub also ignores a finished round's slug. No machine change. Its uncommitted edits go into the next brief as a patch; effort medium to high. Mockups and comparison builds are now T18.
- 2026-12-24: Lead settled for T15: the assigned slug is journaled before any change and an invalid one refuses there; a mismatch after the switch is `incomplete`, never moved back. Release and a read-only `currentAssignment` work without enrollment, and no assignment file is a successful no-op; document reads and writes keep the enrollment check. T15 now owns machine/lib/native/documents.js until it is merged.
- 2026-12-24: Lead settled for T14: document writes are refused while a round start is unfinished.
- 2026-12-24: The documents routes in routes.js list only the current round and read only thread.slug. New task T19, after T5 and before T7 and T9: return earlier rounds' groups (`n`, `title`, `slug`, `documents`) beside the current files, pass a requested slug to the reader, check it with `rounds.forSlug`, and answer 404 for an unknown slug. T9 builds Files on that response.
- 2026-12-24: Round labels have one owner, `rounds.labels(thread)`: `round {n, title}` from round 2 on, `round_number` once the current round has a Done and through any later round. T3 adds it and uses it in views.js and agents.js; T19 uses it in listThreads and publicThread, after T3, T4 and T5; T9 and T10 read those fields.
- 2026-12-24: One T4 delegation test needs the round-scoped readers from T3 and T6. T4 reports it as pending, unchanged; merge order is T3, T6, then T4, and T4 is accepted only once that test passes on the integrated branch.
- 2026-12-24: Round-scoped `currentDone` landed on the thread branch ahead of the rest of T6 (steps A to D: current Done, singletons and approvals, offers and permits, build handoff). 96 card and round tests pass there. T6 carries on with E and F.
- 2026-12-24: The lead ruled that T3's two failed gate runs came from the missing `currentDone`, so they do not count toward its retry limit and it is not stepped up. T3 resumes from its partial commits on a base that has the change.
- 2026-12-24: Documents routes for T19 and T9: a `slug` selects an earlier round and links carry it; a link without one means the current round; "Download all" stays the current round's documents.
- 2026-12-24: worker-8's partial T3 commits merged on top of the round-scoped `currentDone`: 280 tests across the T3, card and round files pass, the previously failing one included. T3 is not accepted yet; a fresh worker finishes it at the same tier and effort.
- 2026-12-25: For T8: `currentCheckDone` in follow-through-consent.js, with its callers in chat.js and threads.js, judges a finished round's unanswered broken Check against that round's own Done, for display and press; the press opens the choice question and grants no in-place fix. T6 covers only Check admission in cards.js; the approval lookup at planning.js:150 is T4's.
- 2026-12-25: T4's commits merged. With T3's and T6's merged parts, 411 of 412 tests in the T4, card, status and merge files pass. The other, the build hold test, had a wrong setup (an approved plan is refused before the rule it checks); the sub-lead fixed the setup, kept the assertion, and saw it fail when `currentDone` reads all cards. T4 is marked done together with T3 and T6, after all three commands pass on the final combined branch.
- 2026-12-25: T6's remaining steps merged: 141 card, status, planning and merge tests pass. Its result text said partial, but its last commits finish every step. It is marked done with T3 and T4.
- 2026-12-25 — Choice: T6, cards.js: `buildHandoff` is exported so its evidence rule can be tested directly.
- 2026-12-25 — T16 accepted (band: scout; no scout available, read by the sub-lead).
- 2026-12-25 — Choice: T16, card.js: a `round` card needs `n` of 2 or more, since round 1 has no divider.
- 2026-12-25 — Choice: T16, card.js: round titles and summaries have the same non-empty check as follow-up scope and no extra length limit.
- 2026-12-25: T16 found card-kind lists that need the new kinds: compact.js and handoff.js go to T8, the pages to T9.
- 2026-12-25 — T15 accepted (band: self, tricky) for the checkout move, journal, recovery and release; thread-round, thread-branch and native-runner tests pass on the merged branch. Moved to T20: refusing while a git operation runs, which needs a counter in service.js, and two problems found in review: ordinary failures before any switch return `incomplete` and would lock the thread, and a project's commit hook could block the save.
- 2026-12-25 — Choice: T15, documents.js: `currentAssignment` returns `{project, slug}`, so the release uses the same project even if enrollment changes.
- 2026-12-25 — Choice: T15, thread-round.js: a merged head that is not known locally is fetched; if still missing, only the saved commit is reported, with `unknown_head`.
- 2026-12-25: T14 now covers only machine/lib/native/; T20 owns service.js, so the two run side by side. T20 continues T15's work at its effort.
- 2026-12-25 — T5 accepted (band: scout; no scout available, read by the sub-lead): 327 document, handoff, import, remote plan, round, card, status and merge tests pass on the merged branch.
- 2026-12-25 — Choice: T5, handoff-ops.js: an import records the round it landed in; the sub-lead made `rounds.imported` compare it (absent means round 1).
- 2026-12-25 — Choice: T5, documents.js: a finished round's file list is cached by its frozen commit, and an outage is never cached. (Its report said "none" for choices; I listed 2.)
- 2026-12-25: For T19: views.js `recordSlug` must be guarded by round and branch and refuse an earlier round's slug. For T8: follow-through-consent.js `prUrls` must use `rounds.imported`.
- 2026-12-25: T7 and T8 were too broad for one worker each, as earlier tasks were. Split: T7 the hub's start record and finishing save, T22 the consent rules, T21 the command, fences and recovery, T8 the saved next round, T23 the presses and saved lists. T7 and T22 start now; T21 follows them and T20, then T8 and T23. T23 now owns C4.
- 2026-12-25: T18 found that sessions.js:1100-1103 and threads.js:1318 choose the build mode from every round's builders. Both go to T21, read through `rounds.currentSessions`, with a test: standalone round 1, then round 2's Start building is a comparison build.
- 2026-12-25: Lead clarified S1, S2 and S9: import facts belong to the round the import landed in, not always round 1. The import saves `thread.imported.round` (absent means 1) and `rounds.imported(thread)` returns the facts only while that is the current round; the auto-merge hold for imported threads follows it. Verifiers judge against this. Already on the thread branch (4d0276f73, a4127d221) with a test.
- 2026-12-25: T3's third worker (worker-16) ran the baseline and stopped with no changes and no named error. The brief now lists the remaining items as named tests; effort medium to high. views.js moves to T19, which can start now because the labels it needed are merged.
- 2026-12-25 — T4 accepted (band: scout; no scout available, read by the sub-lead): its command passes on the thread branch, 160 of 160, the delegation test included.
- 2026-12-25 — T6 accepted (band: scout; no scout available, read by the sub-lead): its command passes on the thread branch, 95 of 95. Neither T4 nor T6 waits for what is left of T3.
- 2026-12-25 — T18 accepted (band: self, no scout available): 173 mockup and comparison tests pass on the thread branch. The sub-lead added a test, on a real repository, that a round 1 mockup opens from its frozen commit when the new checkout lacks the file.
- 2026-12-25 — Choice: T18, comparison-media.js: from round 2 on, a comparison may only use a mockup of the current plan.
- 2026-12-25 — Choice: T18, comparison-*.js: an earlier round's helpers cannot publish, recover or replace comparison evidence once a new round has started. (Its report said "none" for choices; I listed 2.)
- 2026-12-25: T12 also covers a round 1 mockup question left open when round 2 starts: a press, a typed answer and agree-mockups are each refused.
- 2026-12-25: Two undelivered lead messages to worker-7 leave work for the sub-lead once T14 and T20 merge: `service.gitBusy(threadId)`, called by thread-round.js without a fallback; and the assignment file found by the project in the round request, refused if the lead's record names another project, with tests for older leads that record none.
- 2026-12-25: T14's first worker (worker-19) stopped with no changes and no named error. The brief now names each edit and its test; effort medium to high. It also refuses writing a finished round's plan again, since a new round needs a new slug.
- 2026-12-25 — T17 accepted (band: scout; no scout available, read by the sub-lead): 268 card, planning, package and rules tests pass on the thread branch. The sub-lead changed two things after the merge: a two-part Done from before lists were saved may still post its follow-up thread, and a list being started stays pinned.
- 2026-12-25 — Choice: T17, cards.js: a saved list cannot be retracted. (Its report said "none" for choices; I listed 1.)
- 2026-12-25: T22's first worker (worker-21) stopped with no changes and no named error; the brief was too broad. Split in two: T22 freezes the scope and checks a start, T24 (after it) covers evidence, the delivered instructions and a finished round's broken Check. T21 needs only T22. Effort medium to high, each edit named.
- 2026-12-25 — T20 accepted (band: self, tricky): 42 round, branch and service fence tests pass on the thread branch. The sub-lead added `service.gitBusy`, called by thread-round.js with no fallback, and tests that a failed operation clears it and a refused round then starts.
- 2026-12-25 — Choice: T20, service.js: a free thread lock runs its work at once instead of a moment later, which keeps the order helper starts relied on.
- 2026-12-25 — Choice: T20, thread-round.js: if either branch was changed by something else between a crash and the retry, the start stays `incomplete`.
- 2026-12-25: The whole viewer Node suite passes on the thread branch at fac6c8184. T22's worker-25 was stopped by one consent test that still expected the old follow-up thread, a leftover of T17 that the sub-lead has fixed. That was not its failure, so worker-26 carries on from its merged step 1 at the same effort.
- 2026-12-25: T3's worker-22 finished the needs, queued merge and auto-merge items, then stopped on a rule outside its files: a finished round's broken Check was compared with the current round's Done. The sub-lead fixed that in follow-through-consent.js (323 tests pass) and merged its work. worker-27 does the remaining items at the same effort, since the stop was not its failure.
- 2026-12-25: T7's first worker (worker-20) changed nothing: the brief left it the whole design. Split: T7 is the pending start, the outcomes and the finishing save, with its functions and order settled in the brief; T25, after it, adds the gate and refusals. Effort medium to high. The finishing save also clears `checkout_sha`, or restarting an imported thread's lead in round 2 would compare the new checkout with round 1's commit.
- 2026-12-25: T19's first worker (worker-23) changed nothing and named no error. The brief now names each edit; effort medium to high. A task split from one that failed keeps the raised effort (T24, T25); every other new task still starts at the tier's own effort.
- 2026-12-25: T14's worker-24 finished writing the next plan after a release, its helpers and the tool's plan check; merged. It ended before the round tool, the wording and the joined test, with no failure named. worker-30 does those at the same effort, on a brief holding only them. The sub-lead takes the documents.js project change now.
- 2026-12-25: The machine's round start now looks up the plan assignment by the project in the round request. It first checks that the lead's checkout belongs to that same repository, and refuses a lead whose record names another project. 124 machine tests pass.
- 2026-12-25 — T3 accepted (band: scout; no scout available, read by the sub-lead): 358 status, list, merge, consent and document tests pass on the thread branch, T5's among them.
- 2026-12-25 — Choice: T3, app-thread-list.test.js: a fake gh answers with no merged pull requests, to stand for the open one.
- 2026-12-25 — T22 accepted (band: self, tricky): its tests pass in the same 358. Both sides of one test file were kept in the merge.
- 2026-12-25 — Choice: T22, follow-through-consent.js: an answer that could accept either of two saved scopes is delivered with a `scopes` list; one scope keeps today's shape.
- 2026-12-25 — Choice: T22, follow-through-consent.js: a scope that came from a question has the source `question`.
- 2026-12-25 — T7 accepted (band: self, tricky): its command passes on the thread branch. T24 and T25 start now.
- 2026-12-25 — Choice: T7, round-start.js: a missing or wrong receipt, or a start that changed while the machine worked, keeps the start pending as `incomplete`.
- 2026-12-25 — T19 accepted (band: scout; no scout available, read by the sub-lead): 192 document, list, chat and round tests pass on the thread branch.
- 2026-12-25 — Choice: T19, chat.js and routes.js: raw round records are removed from what the browser gets; only the labels and earlier rounds' document lists are published. (Its report said "none" for choices; I listed 1.)
- 2026-12-25 — T14 accepted (band: self, tricky): 126 machine tests pass on the thread branch. Its report leaves one test undone, joining a launched lead, its tool process, the release, the new plan and a helper. That is C2's proof, so it moves to T12 and C2 stays open until then. The sub-lead added `round` to the native disposition tool's consent values, which had been missed.
- 2026-12-25 — Choice: T14, tools.js: a native lead that has a shell gets no round tool and uses `wc.js round start`. (Its report said "none" for choices; I listed 1.)
- 2026-12-25: T21 split. The fences, Archive, recovery and leftover readers need only the merged `pending` and `settle`, so they are T26 and start now. T21 keeps the command and its route, after T24 and T25.
- 2026-12-25 — T25 accepted (band: self, tricky): worker-32 built the merge gate and most refusals, then stopped because the rest lay outside its files. The sub-lead finished it: `begin` checks everything itself, and the pages have `publicState`. The machine refuses a lead limited to one fixed plan. `round_capable` is saved with the launch, so a lead started before rounds never claims it, and `lead-input.js` `adoptNativeLaunch` carries it through starts, restarts and replacements. 48 round and 299 machine tests pass, and 202 restart and replacement tests.
- 2026-12-25 — Choice: T25, round-start.js: with no Done card to name (an import, or an old completion with no card id), `done_card` is null.
- 2026-12-25: T24's first worker (worker-31) finished the evidence step and ended with no failure named; merged. worker-35 does the rest, on a brief that names each text and test. Effort high to xhigh.
- 2026-12-25: T21 starts now: it needs T25 and the merged consent check, not the rest of T24.
- 2026-12-25: T20 sent two results for one attempt, so, like T18, the service refuses to publish its evidence. It has no screens. Its work is merged and its worktree stays.
- 2026-12-25 — Choice: T3, agents.js and the Agents page (made by the sub-lead after worker-27 asked): helpers of a finished round get their own stacks, titled "Round 1 · ...", with their own pass counts and results. 62 server and 76 browser tests pass.
- 2026-12-25: T9, T26 and T21's first workers (33, 34, 36) ended with nothing changed at medium effort, and none had given a reason when they were stopped. Each restarts at high effort on a brief that has it edit from the first step.
- 2026-12-25 — T24 accepted (band: self, tricky): 284 consent, scope, planning and rules tests pass on the thread branch. The sub-lead made a round's title one line when the card is posted, since the command must match it exactly, put the command in the lead's standing policy for typed answers, and brought one scope test up to T22's saved shape.
- 2026-12-25 — Choice: T24, follow-through.js: whether a Check's pull request is merged is read from the saved merge evidence, a merge at another commit included; GitHub is not asked while a message is being sent.
- 2026-12-25: T9's second worker (worker-37) also changed nothing, at high effort. Split: T9 keeps the divider, header, pinned label and lists; T27 is Files and the document page. Both at xhigh, on briefs with fewer edits. T26's worker-38 finished the fences (merged) and ended there; the sub-lead does its other three steps.
- 2026-12-25 — T21 accepted (band: self, tricky): the command, its route and its replay are merged, and 85 round-start and consent tests pass on the thread branch. Choice: T21, wc.js: the round command has one help line, and its notes repeat the hub's own wording.
- 2026-12-25 — T26 accepted (written by worker-38 and the sub-lead): 64 tests pass. Archive settles a pending start before it goes ahead, and startup and each merge sweep pick up a start that a restart cut off.
- 2026-12-25: worker-40 (T9) and worker-41 (T27) came back partial at xhigh, each with one failing test. Both are merged, and the sub-lead finished them together with T10, because all three edit thread.js.
- 2026-12-25 — Choice: T9, thread.js: the finished round's line is a folded block that opens to what shipped and its pull requests.
- 2026-12-25 — Choice: T27, app-doc.spec.js: earlier documents are tested from a real repository commit, not a faked reply.
- 2026-12-25 — T8 and T23 accepted (written by the sub-lead): 195 round-start, merged, consent, Done and Archive tests pass.
- 2026-12-25 — Choice: T8, round-start.js: Keep going here stays visible while a helper is still working or the lead needs a restart. Only the start itself waits, and the card says why.
- 2026-12-25 — T9, T10 and T27 accepted (written by the sub-lead): the browser tests pass at phone and desktop sizes, and screenshots were compared with the agreed mockups.
- 2026-12-25 — Choice: T9, thread.js: the header names the round first, not last as in the mockup. The real line is longer than the mockup's and its end is cut off on a phone.
- 2026-12-25 — Choice: T10, thread.js: in the chat, the next round card reads only "Saved". Its pin carries the current state and Remove, so the two never disagree.
- 2026-12-25 — Choice: T10, thread.js: Keep going here is the highlighted button, except when an open saved list is on the card; then Start this next is, as each mockup has it.
- 2026-12-25 — Choice: T27, thread.js: mockups and diagrams are listed under the round they were posted in. Side-chat pictures stay with the current round.
- 2026-12-25 — T12 accepted (written by the sub-lead): C1, C2 and C3 pass on real repositories, with C4 already covered. C2 showed that a native lead was not told why a round start was refused; fixed in `machine/lib/native/tools.js` with a test.
- 2026-12-25 — Choice: T12, app-round-start.test.js: C3 runs the hub inside the test so its minute timer can be fired; the machine and repository are real.
- 2026-12-25 — T13 accepted (written by the sub-lead): 539 guide references moved by script, and the 20 whose cited line had itself changed were checked by hand.
- 2026-12-25: merged origin/main (df1e1a894) before verification.
- 2026-12-25: Verification attempt 1 failed with 13 gaps; none is a rare path. One is disproved and one is kept on purpose (REMEDIATION-1.md); the other eleven are T28. The sub-lead does them: it wrote that code after several workers changed nothing.
- 2026-12-25 — Choice: T28, thread.js: the build line keeps its own words ("Building", the meter, "3 of 4 tasks done"), which cards.md sets, instead of the mockup's "Building 3 of 4 · Search filters". The bar above it already names the round.
- 2026-12-25 — T28 accepted (written by the sub-lead): every Spec command, the changed tests and 272 browser tests pass.
- 2026-12-25 — Choice: T28, thread-round.js: a staged version that differs from its file is saved in a commit of its own, "Saved before round N (staged)", before the usual one.
- 2026-12-25 — Choice: T28, round-start.js: while one round choice is on its way, the other buttons and round answers are refused until it starts or the lead stops it.
- 2026-12-25 — Choice: T28, round-start.js: a question that offers a round now is refused while the pull request is open; the reason tells the lead to offer it for after the merge.
- 2026-12-25: Verification attempt 2 failed with 6 gaps; none is a rare path. One led to no change; the other five are T29 (REMEDIATION-2.md).
- 2026-12-25 — T29 accepted (written by the sub-lead): every Spec command, the follow-through tests and 272 browser tests pass.
- 2026-12-25 — Choice: T29, thread.js: the pinned next round card stays while the round is starting, though the mockup shows no pin then. S5b says it always says where the round stands, and Remove stays reachable.
- 2026-12-25 — Choice: T29, round-start.js: a round choice that was stopped, cut off by a limit or never finished holds nothing back. The lead can still act on it until the user makes another round choice, which replaces it.
- 2026-12-25 — Choice: T29, round-start.js: when a round starts, every other unfinished choice to start one now is closed. A saved next round stays saved, for after the new round's merge.
- 2026-12-25 — Choice: T29, thread-round.js: every try at a round start saves the old branch again first, so a retried start can leave more than one save commit there.
- 2026-12-25: Verification attempt 3 failed with 5 gaps. Two are rare paths, now in Accepted Risks. The other three are the one-round-choice rule failing for the third time (a choice held by a crashed lead, a saved round whose stopped delivery is kept across a round start, an earlier round's answer accepted late). After two fix attempts this is a plan question: sent to the lead, no third fix.
- 2026-12-25: Collin picked "The newest choice wins" (card 3f2a3c24-9a54-1491-c7be-df3cdf9fd206), now D21. It supersedes the T28 and T29 choices about one round choice at a time. S5, S5b and S5c are amended to match, as the lead authorized.
- 2026-12-25 — T30 accepted (written by the sub-lead): every Spec command, the follow-through tests and 273 browser tests pass (REMEDIATION-3.md).
- 2026-12-25 — Choice: T30, thread.js: a list that reads "Starting" keeps its three buttons until its round begins, so it can be chosen again, moved or left.
- 2026-12-25 — Choice: T30, thread.js: while a saved next round is about to start, the merged card still shows its line in place of Keep going here, as the mockup has it. Remove brings the button back, and so does a stopped or passed-over saved round.
- 2026-12-25 — Choice: T30, round-start.js: a replaced choice still waiting in the lead's queue is delivered, with a note that it was replaced, so the user's words are never dropped.
- 2026-12-25 — Choice: T30, round-start.js: a stopped choice can still be used by the lead until another one replaces it; only a request the lead itself closed is refused as "already stopped".
- 2026-12-25: Verification attempt 4 failed with 11 gaps. One is a rare path, now in Accepted Risks, two led to no change, and the other eight are T31 (REMEDIATION-4.md).
- 2026-12-25 — T31 accepted (written by the sub-lead): every Spec command, the follow-through tests and 274 browser tests pass.
- 2026-12-25 — Choice: T31, round-start.js: a choice counts from when the user made it, so an answer in words accepted late never replaces something chosen after it was sent.
- 2026-12-25 — Choice: T31, round-start.js: a user's stop sends a saved round to the next merge and its old decision starts nothing. A usage limit does not: the lead may go on with it. This replaces the T30 choice for the saved round only.
- 2026-12-25 — Choice: T31, thread.js: the merged card shows the saved round's status and Keep going here together until the lead has that round; from then on the line stands in its place, as in the mockup. This replaces the T30 choice about it.
- 2026-12-25 — Choice: T31, thread.js: the message box stays under a question on the phone, though the two question mockups hide it. Every question card in the app leaves it there, and hiding it would stop the user from writing to the lead.
- 2026-12-25: Verification attempt 5: one verifier passed, the other reported four gaps. One is a rare path, now in Accepted Risks; the other three are T32 (REMEDIATION-5.md).
- 2026-12-25 — T32 accepted (written by the sub-lead): every Spec command, the follow-through tests and 274 browser tests pass.
- 2026-12-25 — Choice: T32, round-start.js: a saved round's decision handed to a new lead is made again by the app instead of waiting for the ordinary follow-up, unless that follow-up is already queued. The old decision then starts nothing.
- 2026-12-25 — Choice: T32, round-start.js: removing or stopping a choice does not bring back an older answer it had replaced. The user can choose again.
- 2026-12-25 — Choice: T32, round-start.js: between the merge and the delivery the saved round's card reads "The lead gets it next".
- 2026-12-25: Verification attempt 6 failed with four gaps after merging. One led to no change; the other three are T33 (REMEDIATION-6.md).
- 2026-12-25 — T33 accepted (written by the sub-lead): every Spec command, the follow-through tests and 274 browser tests pass.
- 2026-12-25 — Choice: T33, round-start.js: when the pull request closes without merging, the app tells the lead once, and again only if it is reopened and closed. The saved round's card says so until then.
- 2026-12-25 — Choice: T33, thread.js: the build's progress stays in the chat as well as in the pinned strip, as in every thread, though the building mockups show only the strip.
- 2026-12-25: Verification attempt 7 failed with three gaps after merging, all fixed in T34 (REMEDIATION-7.md).
- 2026-12-25 — T34 accepted (written by the sub-lead): every Spec command, the follow-through tests and 276 browser tests pass.
- 2026-12-25 — Choice: T34, round-start.js: with several pull requests, one closed without merging is told to the lead even while another is still open.
- 2026-12-25: Verification attempt 8: one verifier passed, the other reported three gaps. One led to no change; the other two are T35 (REMEDIATION-8.md).
- 2026-12-25 — T35 accepted (written by the sub-lead): every Spec command, the follow-through tests and 278 browser tests pass.
- 2026-12-25 — Choice: T35, round-start.js: an older answer that saves a next round is kept beside a newer choice to start a round now. The newer one starts and the saved round waits for the next merge, the same as with the buttons.
- 2026-12-25: Verification attempt 9: both verifiers reported gaps, six after merging. One led to no change; the other five are T36 (REMEDIATION-9.md).
- 2026-12-25 — T36 accepted (written by the sub-lead): every Spec command, the package and project lead tests and 278 browser tests pass.
- 2026-12-25 — Choice: T36, chat.js: a follow-up shows and waits on the pull request of the round it came from, also after the parent's next round has its own.
- 2026-12-25 — Choice: T36, archive and export notes: a saved next round's thread shows the usual note under the header that it can't be exported, as every such thread does. It is not on the mockup.
- 2026-12-25: Verification attempt 10: both verifiers reported gaps, five after merging, all fixed in T37 (REMEDIATION-10.md).
- 2026-12-25 — T37 accepted (written by the sub-lead): every Spec command, the private credential, package and handoff tests and 280 browser tests pass.
- 2026-12-25 — Choice: T37, round-start.js: an open private credential request holds a round start back, as an open command or root command does, instead of being withdrawn. The user can answer or decline it, and it expires within the hour.
- 2026-12-25 — Choice: T37, thread.js: the chat keeps a saved list as a plain record. Its buttons are in the open merged card, or on its pin when no merged card is open.
- 2026-12-25: Verification attempt 11: both verifiers reported gaps, three after merging. One is a rare path, now in Accepted Risks; the other two are fixed in T38 (REMEDIATION-11.md).
- 2026-12-25 — T38 accepted (written by the sub-lead): every Spec command and 282 browser tests pass.
- 2026-12-25 — Choice: T38, thread.js: a pinned saved list has the same heading as inside the merged card, "Saved for later: N things", and names its round only when that round is an earlier one.
- 2026-12-25: Verification attempt 12: both verifiers reported gaps, three after merging, all fixed in T39 (REMEDIATION-12.md).
- 2026-12-25 — T39 accepted (written by the sub-lead): every Spec command and 283 browser tests pass.
- 2026-12-25 — Choice: T39, thread.js, documents.js: every plan document link the app builds names its plan, also for the current round, so a link opened or kept in one round still opens that plan later. A link without a plan name keeps opening the current round's.
- 2026-12-25 — Choice: T39, cards.js: a follow-up opened from a chat request, with no card behind it, builds on the round it was asked in.
- 2026-12-25: Verification attempt 13: both verifiers reported gaps, three after merging, all fixed in T40 (REMEDIATION-13.md). Two of them came from Remediation 12's own fixes.
- 2026-12-25 — T40 accepted (written by the sub-lead): every Spec command and 283 browser tests pass.
- 2026-12-25 — Choice: T40, follow-through-consent.js: the choice that began a round counts as part of the round it began, so a thread opened under it builds on that round.
- 2026-12-25: Verification attempt 14: both verifiers reported gaps, two after merging, both fixed in T41 (REMEDIATION-14.md). A third report, a Files button missing from the desktop header, led to no change.
- 2026-12-25 — T41 accepted (written by the sub-lead): every Spec command and 283 browser tests pass.
- 2026-12-25 — Choice: T41, rounds.js: when a checkout holds a finished round's plan beside the current round's new one, the current round takes the new one. Before, it took neither.
- 2026-12-25: Verification attempt 15: both verifiers reported gaps, two after merging, both fixed in T42 (REMEDIATION-15.md). Both were left by Remediation 14's fixes. A third report, the round's place in the header, led to no change: it is T9's recorded choice.
- 2026-12-25 — T42 accepted (written by the sub-lead): every Spec command and 283 browser tests pass.
- 2026-12-25 — Choice: T42, machine/service.js: `discover` also returns every new plan directory (`slugs`), so the hub alone decides which is the current round's. This replaces the earlier "no machine change" for plan discovery. An older machine still answers with `slug` only, and then a restored plan beside the new one leaves the round without a plan, as before.
- 2026-12-25: Verification attempt 16: the Claude verifier reported PASS and the GPT verifier two gaps. One is fixed in T43 (REMEDIATION-16.md); the other, marked `Rare path:`, is in Accepted Risks.
- 2026-12-25 — T43 accepted (written by the sub-lead): the protocol rules and Settings tests pass, 147 in Node and 166 in the browser.
- 2026-12-25: Verification attempt 17: the Claude verifier reported PASS and the GPT verifier three gaps. Two are fixed in T44 (REMEDIATION-17.md); the third, earlier cards leaving the chat after an import, led to no change.
- 2026-12-25 — T44 accepted (written by the sub-lead): every Spec command and 283 browser tests pass.
- 2026-12-25 — Choice: T44, handoff.js: a round's divider travels in a handoff as a message from the app. A new entry kind would make an app without rounds refuse the whole file, and D9 keeps the existing format. The `round` and `next_round` kinds T8 had allowed in the file are removed: nothing writes them.
- 2026-12-25: Verification attempt 18: the Claude verifier reported PASS and the GPT verifier four gaps. Three are fixed in T45 (REMEDIATION-18.md); the fourth, the pinned strip's Hide link, led to no change.
- 2026-12-25 — T45 accepted (written by the sub-lead): every Spec command and 284 browser tests pass.
- 2026-12-25 — Choice: T45, thread.js: once the lead has the saved round, its line still takes the place of the Keep going here button (S5b), but a box the user already opened, or text the card kept, stays and can be sent until the round begins (D21).
- 2026-12-25: Verification attempt 19 on `c9ca28042` passed: the Claude verifier reported PASS and the GPT verifier one gap, a rare path now in Accepted Risks.
- 2026-12-25: Full run on `c9ca28042`: the first run failed in three machine test files, which each pass alone twice; the repeat passed every suite. Details are in COMPLETION.md.
