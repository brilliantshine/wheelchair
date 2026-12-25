---
slug: thread-rounds
status: planning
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

## Spec

Working draft. Q3 (the mockups) still adds to it; the final pass follows once it is settled.

### Terms

- **Round:** one piece of work in a thread, from request to merged pull request. A thread with no `round` record is in round 1. Rounds are sequential.
- **Boundary:** the `round` card the app posts when a later round starts. It is the first card of that round and the divider in the chat. The boundary is its position in `thread.cards`, not its time.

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
| Status, list, board, agents | Shows this round's stage from its first moment, never Merged from an earlier one. With no plan or progress yet, the label is Idea for planned work and Building for a fix |
| Offers, idea and deferred pins, approvals, Start building, build handoff, succession, project delegation and follow (`cards.js`, `chat.js`, `planning.js`, `succession.js`, `succession-policy.js`, `project-delegation.js`, `project-follow.js`) | Only this round's cards and helpers are evidence |
| Check and post-verification | Matched within the round |
| Auto-merge | Only this round's Done cards can hold it. The hold for an imported thread applies to round 1 only |
| Mockups | The current set starts empty. Earlier versions and agreements stay viewable. An earlier unanswered mockup question never blocks a new one |
| Comparison builds | A new `local_run_id`, and earlier builders do not affect the mode |
| Plan review | Eight rounds of review per round of work; Agents groups passes within the round |
| Restart and succession context | Current slug and this round's cards, `round`, and a short `earlier_rounds` list (number, title, slug, pull requests) |

### S3. Starting a round

**Allowed** only for a thread whose current round has a Done and every pull request in it is merged on GitHub (live state, as `refuseInPlaceFix` reads it, not the Done head). Checked when offered and again at start.

**Refused**, changing nothing and saying why, when: a helper is live, waiting to start or has an unanswered start; a planning assignment is unsettled; post-verification is running; a command or root command is waiting or running; a lead restart, replacement or branch naming is pending; the thread is archived, handed off, a package or a package member; another round start is pending; or the machine lacks the operation ("needs updating").

**Order.** The lead runs `wc.js round start` (native tool `wheelchair_round` for leads without a shell) with the decision's record and proof.

1. Hub, under the thread lock: check, save `_round_start = {id: <decision record id>, n, from, to}`.
2. Hub calls the machine, `POST /v1/thread-round`, without holding the lock.
3. Hub, under the lock, in one save: freeze the finished round, clear current fields, withdraw leftover open questions, approvals, offers and deferred lists ("A new round started"), post the `round` card, set the new branch, remove `_round_start`.
4. The command prints the new branch, its base, and any work left on the old branch. The lead tells the user about left-over work in plain words.

`viewer/app/round-start.js` owns this. The record id is also the machine operation id, and a decision used by any round is refused, so no replay starts a round twice. Hub startup and a repeated command both finish a pending start.

**Machine** (`machine/lib/thread-round.js`, modelled on `branch-rename.js`: thread lock, then members' repository queues in sorted order, with a journal written before each change):

1. Same id, finished: return the saved receipt. Another unfinished id: 409.
2. For every member first: on `from`; no merge, rebase, cherry-pick or revert in progress; no push that may still land; only the lead live.
3. Fetch every member, record each default tip as its base, and confirm `to` exists neither locally nor remotely.
4. Commit modified and untracked files to the old branch as "Saved before round N". Never push it. Record commits not on the default branch.
5. Switch each member with `git checkout --no-overwrite-ignore --no-track -b <to> <base>`; an ignored file is never overwritten.
6. Release the plan assignment, update the lead session's branch, save, finish the journal.

A retry skips members already on `to` with the recorded base in their history. If a member fails, the others are moved back and `to` is deleted only while it equals its base. If that fails too, the pending record stays, helpers and pushes are refused, and a retry continues.

The old local branch is always kept. The new name is `wc/<name>-r<N>/<thread id>`, from the round's title, shortened to fit `matches`; `thread-branch.js` owns it. `branch_unnamed` and `branch_wanted` are cleared.

### S4. Plan assignment

`machine/lib/native/documents.js` gains a release step that renames the thread's assignment file to a per-round file. The lead's first new `IDEA.md` then assigns the new slug as today. A running lead's `native_plan` and saved owner binding are not rewritten; the checks that compare a lead's `native_plan` (`:113`, `:143`, `:144`) also accept a slug this thread has released. `resumeAssignment` gets no slug while the round has none.

### S5. How the user's choice authorizes it

- A new consent action `round`, beside `plan`, `fix`, `follow-up` and `none`, in the card and native tool validators. The question carries `round: {option, title, work, summary}`, frozen and bound by digest as follow-up scope is.
- `work: fix`: that one press covers the round and the described fix. `work: plan`: it covers the round and planning only; the idea, plan and Start building approvals follow as usual. A fix that turns out to need a plan gets a new question.
- **The merged card** gains **Keep going here**, which opens a box on the card for what the user wants next. Sending it arrives as `[card <id>] keep going: <text>` and is itself an affirmative `round` choice for that text. The lead starts the round directly, unless the request is clearly unrelated or too unclear to scope, when it posts the choice question first.
- **Asked in ordinary chat after a merge**, the lead posts the choice question: **Keep going here**, **Open a new thread**, **Leave it**.
- Evidence: `thread.round.decision` shows the start; a linked Done (`fix`) or question, offer or approval (`plan`) in this round completes it. The request stays open in between, so a replacement lead continues the work.
- A merged Check's **Fix it now** leads to the choice question, leaning to a round.

### S5b. Saving the next round before the merge

- When the user asks for more work while this round is still being planned, built, checked or waiting to merge, the lead posts the choice question with **Save it as the next round**, **Open a new thread** and **Leave it**. Work that belongs in the current plan still changes that plan while planning is open, and a small fix still joins an open pull request.
- The first option is the consent action `round` with the same frozen scope; because the round cannot start yet, it is saved as `thread.next_round = {card, decision, title, work, summary}` and shown as a pinned `next_round` card, "Next round: <title>", with Remove. The user's press authorizes the start after the merge; nothing asks again.
- One saved next round per thread. A further request adds to it through a fresh question that shows the combined scope and replaces the card once accepted. Remove drops it and closes its request.
- When every pull request of the round is merged, the hub tells the live lead once, and the lead runs the round start with the saved decision. The merged card then reads "Next round: <title> is starting" in place of **Keep going here**. With no live lead the message waits for the next one, and the restart context carries `next_round`.
- If the pull request is closed without merging, the saved round stays and the lead asks what to do with it.
- `viewer/app/round-start.js` owns `next_round`. The start checks in S3 still apply; a temporary refusal, such as a helper still finishing, is retried by the lead and never drops the saved round.

### S5c. A two-part plan's saved list

- When a two-part Done is accepted with Deferred rows, no follow-up thread is posted. The hub saves `thread.saved_lists[] = {round, slug, items: [{id, text}], state: 'open'}` from the locked `deferred` card in the same save. `round-start.js` owns it.
- The merged card shows "Saved for later: N things", foldable, with **Start this next**, **Move to a new thread** and **Leave it**, beside **Keep going here**.
  - **Start this next** is an affirmative `round` choice (`work: plan`) whose scope is the exact list. The new round's lead reads the notes from the earlier plan's Deferred rows, and may treat it as a small fix when it is one. State: `started`.
  - **Move to a new thread** authorizes exactly one stub with today's two-part summary. State: `moved`.
  - **Leave it** stops offering the list. State: `left`. It stays readable in the plan and chat.
- If a saved next round (S5b) starts first, or the user keeps going with something else, an open list is offered again on the next merged card.
- Package members keep today's follow-up thread. Two-part stubs that already exist are untouched.

### S6. What the lead recommends

Keep going here when the work builds on, corrects or extends what this thread shipped. Open a new thread when it has nothing to do with it, or when the user wants both at once. The question's `why` gives the reason. The user can pick either.

### S7. Reading earlier rounds

- Chat keeps everything. Each later round starts with its divider and a folded line about the finished round (title, what shipped, pull request).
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
| Handoff | Exports the current round in the existing file format. Earlier rounds travel as chat history; their merged plans are in the repository |

### Owners

- What the current round is, its cards, helpers and frozen facts: `viewer/app/rounds.js`; callers are every reader in S2, S7 and S8.
- Whether a round may start, `_round_start`, `next_round`, `saved_lists`, the finishing save: `viewer/app/round-start.js`; callers are the hub route and startup recovery.
- Moving checkouts, saving work, journal and receipt: `machine/lib/thread-round.js`; caller is the machine route.
- Round branch name: `machine/lib/thread-branch.js`; callers are both of the above.
- Plan assignment and release: `machine/lib/native/documents.js`; caller is `thread-round.js`.
- Consent, scope, evidence and replay: `viewer/app/follow-through-consent.js`; callers are card admission and presses.
- Reading any round's documents: `viewer/app/documents.js`.
- When to recommend each choice, and the review cap: `protocol/app/lead.md`; card fields in `cards-lead.md`.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| A crash inside git's own file update can leave half-switched files that a retry commits to the old branch | Rare and untidy, but nothing is lost | planning |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

