---
slug: root-cause-fixes
status: verifying   # planning | ready-for-review | approved | implementing | verifying | done
created: 2026-12-23
---

# Fixes that find the cause, and builds that are solid

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Mode thorough. | Collin picked it on the mode card. | user |
| D2 | Scope covers both root-cause fixes and solid new builds. | Collin chose "Include builds too" while the idea was still a draft. | user |
| D3 | The cause note scales with the fix: one line for an obvious fix (a typo, a wrong constant), a few lines naming what broke, where (file:line) and why the fix goes there for anything else. | IDEA.md: small fixes must not get noticeably slower. | defaulted |
| D4 | It applies to every fix path: lead small fix, after-done fix, PR repair, fixing someone else's PR, and build remediation after a failed check. | Band-aids come from all of them; MAP.md lists them. | defaulted |
| D5 | A worker that finds the cause outside its files reports it to the sub-lead (the existing ask, protocol/app/worker.md:44) and never patches around it inside its own files. | Patching inside the boundary is one source of band-aids. | defaulted |
| D6 | Reviewers and checkers get a named list of shortcuts: a rule duplicated in a second place, logic put in a caller instead of its owner, a special case for one input, and a retry, sleep, broad catch or fallback that hides a failure instead of fixing it. | Gives them something concrete to look for; Collin can see the list in the Spec. | defaulted |
| D7 | realism.md gains a sentence: the realism bar decides which cases we handle, never how well a handled case is built. | The scope rules can be misread as "build it the quick way". | defaulted |
| D8 | When the real cause is too big to fix in this change, the fixer stops and asks Collin: fix the cause properly (possibly as its own plan), or ship a clearly labelled stopgap with a follow-up thread offered. A stopgap is never shipped unlabelled. | Collin picked "Stop and ask me" (card 816f4480). | user |
| D9 | Band-aids and shortcuts are must-fix in every plan mode (never deferrable hardening). Full verification checks the cause note against the fix and audits for the named shortcuts; Quick verification confirms the cause note matches the fix and flags obvious shortcuts without hunting; Skip has no checker. | Collin picked "Always, lighter when quick" (card 75307acd). | user |
| D10 | The cause note lives in the fix commit message in full, and the Done card shows a one-to-three line "Why it broke" summary for each fix it reports. | Collin picked "Done card + commit" (card e2adaf3d). | user |
| D11 | Every plan's Spec has an "Owners" list: each new rule or piece of saved state, the one place that owns it, and the callers that use it, one line each. A design comparison happens only when the owner is genuinely unclear (the existing rule). | Collin picked "Owners list in every plan" (card db59352b). | user |
| D12 | A stopgap Collin chose ships labelled in three places: the commit message ("Stopgap:"), a one-line code comment at the stopgap naming the real cause, and the Done card, which lists the real cause under "left as is" so its existing "Start a thread about it" button opens the follow-up. | Reuses the existing Done-card follow-up path instead of inventing a new consent flow; the code comment stops a later agent mistaking the stopgap for the design. | defaulted |
| D13 | Shortcut and cause checks cover only what the change introduces (merge-base to checked commit), never older code. | IDEA.md Not doing: no revisiting past fixes. | defaulted |
| D14 | Resolving a merge conflict is not a fix and needs no cause note; repairing a failed pull-request check is a fix and does. | A conflict has no bug behind it; a failed check does. | defaulted |
| D15 | D12 superseded: an approved stopgap is recorded before it is written (PLAN.md Log in a build, the commit message elsewhere), labelled by commit line and code comment, and exempt from cause and shortcut gaps at every check. The Done-card row is a pointer for the follow-up, not check evidence. In a build or after-done fix the choice is "labelled stopgap" or "don't fix it here"; the proper fix is the Done row's follow-up thread. | Round 1: the stopgap could still be rejected, had no durable record, and "fix the cause" had no route inside an active build. | review-round-1 |
| D16 | Workers get the "Fixing the cause" text verbatim in every brief instead of reading realism.md. | Round 1: workers never read realism.md; briefs already carry what a worker needs, so the rule keeps one source. | review-round-1 |
| D17 | `Why it broke:` covers every lead-made fix since the previous Done card, including failed-check repairs; build remediation is not listed. | Round 1: the first Spec dropped repairs, narrowing D10. | review-round-1 |
| D18 | The shortcut audit on someone else's PR covers only this thread's own commits and conflict resolutions. | Round 1: the merge-base range would blame the author's commits. | review-round-1 |
| D19 | D15 refined: "too big" means fixing the cause needs its own plan; smaller causes outside a boundary go through existing routes. The non-stopgap option outside a small fix is "Open a follow-up", posting the stub at once; in a build the affected behaviour becomes an Accepted Risk `Left for follow-up` so the build finishes. The answered card is the pre-edit approval; commit or Log line is the audit record. The exemption also covers owner gaps. | Round 2: the old trigger turned ordinary cross-boundary fixes into user questions, and "Don't fix it here" left builds and after-done fixes with no way to finish or reach the follow-up. | review-round-2 |
| D20 | D19 refined: "Open a follow-up" ends this thread's work on that problem on every path (after-done: drop; repair or someone else's PR: push nothing more, no Done; build: stop the sub-lead, no PR). The Accepted Risks `Left for follow-up` row is removed. The follow-up stub never depends on this thread. | Round 3: leaving behaviour broken inside a build left open tasks and validation, and a dependent follow-up could wait on the PR it was meant to unblock. Cutting the in-build carve-out removes all three. | review-round-3 |
| D21 | Soft check-in after round 3 answered "Talk about it" (card 828d509d-b79f-0d2b-7213-756b96ef64f9). Pending follow-up: a `question` card on how too-big causes are handled in builds and failing pull requests, round 3. | Collin chose to discuss instead of running round 4. | user |
| D22 | Keep the current too-big design (D20): Collin is asked "Ship a labelled stopgap" or "Open a follow-up" everywhere except a small fix before edits; choosing the follow-up stops this thread's work on that problem, including ending a build without a pull request. Settles the D21 follow-up (card 19881315-37b5-7076-ccae-61c04ecca7f4). | Collin picked "Ask me: stopgap or stop". | user |
| D23 | "Open a follow-up" execution: after-done stubs depend on the parent; others do not. A build stop goes through the sub-lead (it stops its own children) and leaves a PLAN.md Log line; on restart the answered card takes precedence over build and readiness recovery. Progress is retracted. | Round 4: restart could resume a stopped build or readiness, children kept running, and after-done follow-ups lacked the parent's code. | review-round-4 |
| D24 | Round 5 tightening: sub-lead.md gets a "stop the build" rule (stop children without waiting, then a blocked result); if the sub-lead is gone the lead points Collin at Archive, which stops every session. Restart precedence also covers after-done fixes, reuses Split-style stub recovery, and ends once a later request about the same problem is approved. Someone else's-PR stubs stay independent. The thread's own fix commits are found by their `Cause:` / `Stopgap:` lines, so no list needs saving. | Round 5 findings; each fix reuses an existing mechanism instead of adding a new record. | review-round-5 |
| D25 | D24 refined: on someone else's PR the audit covers only what the push would add (`origin/<head branch>..<checked commit>`, merges for conflict hunks only), found from git, not commit messages. The sub-lead's stop covers inherited children and is a named exception to its stop-after-result rule. A stop answer also blocks live replacement of a dead sub-lead. | Round 6: message markers were unreliable proof of authorship; inherited children and live death notices could resume or outlive a stopped build. | review-round-6 |
| D26 | Soft check-in after round 6 answered "Talk about it" (card bb2e2b47-e396-f36d-54c4-ca3280d691eb). Pending follow-up: a `question` card on shrinking the "Open a follow-up" corner for builds and failing PRs, round 6. | Collin chose to discuss instead of running round 7. | user |
| D27 | "Open a follow-up" on a failed-check repair, someone else's PR or a build ends this thread's work and asks Collin to archive it; Archive stops every agent and keeps the work. The sub-lead stop rule, the inherited-children exception and the build Log line (D23–D25) are removed. After-done fixes keep the drop. Settles the D26 follow-up (card 51302c6d-31c2-e08f-7c28-9f8323f46924). | Collin picked "Follow-up, then archive". | user |
| D28 | Round 7: the "Afterwards" hold applies only to the three archive paths; an after-done thread resumes as a normal done thread after the drop. Recovery finishes every pending step (progress, sub-lead reply, Archive card). The Archive card is reposted only if withdrawn unanswered. The someone-else's-PR range also excludes default-branch commits. | Round 7 findings. | review-round-7 |
| D29 | Round 8: an after-done "Open a follow-up" answer settles the originating fix request (follow-through recorded done with the stub; restart treats the stub as its linked follow-up). The Archive card is never withdrawn during the hold and posted later only if never posted. | Round 8 findings. | review-round-8 |
| D30 | Capped review: eight rounds used. Final target Spec is the commit that adds this entry. Carried Check Once Built rows: 1. | Round 8 left one major, fixed by a focused edit with no design change; no blocking, major or mandatory defect remains unresolved. | review-round-8 |

## Spec

Protocol-only change: role rules, the PLAN.md template, tests and the user guide. No app or
machine code changes. The verifier report keeps its `COMMIT:` / `VERDICT:` / `GAP:` shape; the
new gap kinds use new words only in the `<spec item>` slot, which no code parses
(`viewer/app/sessions.js:1405` reads only `VERDICT: BLOCKED`;
`machine/lib/comparison-report.js:112` reads only bracketed GAP ids).

```mermaid
flowchart TD
  A[Something behaves wrong] --> B[Write the cause note: what broke, where, why the fix goes there]
  B --> C{Cause needs its own plan?}
  C -- no --> D[Fix the cause; note in commit]
  C -- yes --> E{Collin picks}
  E -- labelled stopgap --> F[Stopgap: commit line + code comment]
  E -- planning / follow-up --> G[Stub or planning offer; this thread stops on it]
  D --> H[Checker: band-aid test, named shortcuts, Owners list]
  F --> H
  H -- gap --> B
  H -- pass --> I[Done card: Why it broke]
```

### Owners

Each new rule has exactly one owner; other files point to it and do not restate it.

| Rule | Owner | Callers that point to it |
|---|---|---|
| Cause note, band-aid test, named shortcuts, scope-is-not-quality | `protocol/app/realism.md`, new section "Fixing the cause" | `lead.md` fix paths, `sub-lead.md` worker briefs and worker review, `reviewer.md`, `verifier.md` |
| Too-big cause and the approved stopgap (trigger, choice, record, labels, exemption) | `protocol/app/lead.md`, new subsection "Too-big causes" in step 1 | `sub-lead.md`, `worker.md`, `verifier.md`, `realism.md` always-fixed bullet |
| How a checker judges cause and shortcuts, and the audit range | `protocol/app/verifier.md` | lead and sub-lead verifier briefs |
| The Owners list in a Spec | `protocol/templates/PLAN.md` (Spec section text) | `lead.md` step 4 item 6, `reviewer.md`, `verifier.md` |
| `Why it broke:` on the Done card | `protocol/app/lead.md`, opening paragraph of "Making the pull request mergeable" | small fix, step 9, someone else's PR |

### S1. Fixing the cause (`realism.md`)

Add a section **Fixing the cause** after the bullet list:

- **What counts as a fix:** any change made because something behaves wrong: a lead small fix,
  an after-done fix, a repair of a failed pull-request check, a fix to someone else's pull
  request, and a build remediation task. Resolving a merge conflict is not a fix.
- **The cause note**, written before the edit: what actually went wrong (a skipped step, a
  wrong value, a missing check, in plain words, not the symptom); where (`file:line` or the
  rule); and why the fix goes there rather than where the symptom showed. One line for an
  obvious fix (a typo, a wrong constant), a few lines otherwise. It goes in full in the fix
  commit's message body after a line `Cause:`.
- **Band-aid:** a fix whose note names a symptom rather than a cause, or whose change leaves
  the named cause in place (for example by catching or correcting its effect downstream).
- **Named shortcuts** a change must not introduce: (1) a rule or decision written in a second
  place instead of using its owner; (2) logic placed in a caller instead of the owner the Spec
  names or the code already has; (3) a special case for one input or state that exists to
  dodge a bug rather than express a Spec rule; (4) a retry, sleep, broad catch, default or
  fallback that hides a failure whose cause is in this project's code. Retrying a genuinely
  unreliable outside service, or a special case the Spec asks for, is not a shortcut.
- **Scope is not quality.** The realism bar decides which cases are handled; it never permits
  handling a case with a band-aid or shortcut.

Add to the **Always fixed, however rare** bullet: "a band-aid or named shortcut this change
introduces, except a stopgap the user approved (`lead.md`, Too-big causes)". So they are
must-fix in every plan mode and never deferrable hardening (D9).

### S2. Too-big causes (`lead.md`, step 1)

- **When:** fixing the cause properly would need its own plan (several areas, a design
  decision, or parallel work). A small cause outside one worker's files or outside the Spec's
  letter is not too big: on its own fix paths the lead just fixes it there; in a build the
  sub-lead routes it through its existing tools (another task, or a message to the lead when
  the Spec does not cover it). During a build a worker reports a cause outside its boundary
  to the sub-lead (the existing outside-change ask); only the sub-lead decides it is too big
  and then sends it to the lead as a `message` with `asks: true`. Nobody patches around it
  meanwhile.
- **The choice:** a `question` card explaining the cause in plain words, with two options:
  - On a small fix before any edit: **Take it into planning** (the lead then posts the
    planning `offer` card) or **Ship a labelled stopgap**.
  - Everywhere else (after-done fix, failed-check repair, someone else's PR, build): **Ship a
    labelled stopgap** or **Open a follow-up**. The second is bound with
    `review_stub: {type: "proposal", option, stub}` describing the proper fix. Its
    `depends_on_parent` is true for an after-done fix on this thread's own PR (the cause is
    usually in that open PR) and false otherwise, including every stub from a thread fixing
    someone else's PR (that section's existing Stubs rule); a false stub starts from the
    default branch and its summary names this thread's branch and plan for reference. On that answer the lead
    posts the `stub` with `review_approval` at once, retracts any open `progress` card for the
    stopped work, and this thread stops working on the problem:
    - after-done fix: any fix commits already made are dropped (the existing `wc.js git revert`
      drop); with none, nothing is reverted. The earlier Done card stands.
    - failed-check repair, someone else's PR, or build: this thread does no more work. The
      lead pushes nothing more, answers a waiting sub-lead with "the build ends here: start
      nothing new and wait", and posts a `needs` card asking Collin to archive the thread,
      saying what state the work and any PR are in (a PR stays open for Collin to merge or
      close). Archive stops every agent and keeps the work, so the rules stop nothing by hand.
  - **Afterwards**, including after a restart, a too-big question answered "Open a follow-up"
    takes precedence: the lead finds or posts its stub the same way a "Split it off" stub is
    recovered (a stub already created for that question is reused, never reposted) and
    finishes whichever steps above are not yet done (progress retraction, the after-done
    drop, the reply to a waiting sub-lead, the Archive `needs` card).
    - After-done fix: the "Open a follow-up" answer settles the fix request it came from (a
      "Fix it now" press or an approved chat request): the lead records that request's
      follow-through as `done` with the stub card, and restart recovery treats the stub as
      that request's linked follow-up, so it never replays the press or resumes the dropped
      fix. Once the drop is done the thread carries on as an ordinary done thread and takes
      new requests normally.
    - Failed-check repair, someone else's PR or build: on any later notice (a dead or failed
      session, a pending readiness wait) the lead resumes nothing and starts or replaces no
      session. The lead never withdraws the Archive `needs` card while the hold lasts, and posts
      it on a later notice only if none was ever posted. This lasts until Collin
      archives the thread or a later request about that problem is approved under "Following
      through".
- **Record:** the answered card is the approval and exists before any stopgap edit. The audit
  record follows: in a build the sub-lead commits a PLAN.md Log line
  `Stopgap approved: <cause> (card <id>)`; on other paths the stopgap commit message carries
  `Stopgap: <cause> (approved on card <id>)`. Every later worker, verifier, retry or replacement
  brief from that starter names each approved stopgap and its card, read from these records.
- **Labels:** the commit message line above and a one-line code comment at the stopgap naming
  the real cause. The Done card also lists the real cause under `left_as_is`.
- **Exemption:** a change covered by a recorded approval and carrying both labels is not a
  cause, shortcut or owner gap at worker review, Full or Quick verification.

### S3. Lead fix paths and the Done card (`lead.md`)

- Step 1 small fix, step 9 after-done fix, "Making the pull request mergeable" step 7 (failed
  check only) and "Fixing someone else's pull request": write the cause note before editing
  (`realism.md`), put it in the fix commit, and include it in the verifier brief.
- **Push it as it is:** the existing surviving-gap choice is unchanged. When a surviving gap is
  a band-aid, shortcut or owner gap and the user pushes it as it is, the Done card also lists
  that gap under `left_as_is`.
- **`Why it broke:`** (owned by a new paragraph at the top of "Making the pull request
  mergeable" that applies to every `done` the lead posts, single-repo, multi-repo or after a
  merge): the `done.note` starts with `Why it broke:` and one to three plain lines per fix made since the previous
  Done card (or the thread start): small fix, after-done fix, fix to someone else's PR, and
  each failed-check repair. Build remediation is not listed.
- Step 4 item 6: the Spec includes the Owners list required by `protocol/templates/PLAN.md`.

### S4. Build (`sub-lead.md`, `worker.md`)

- Every worker brief carries the text of `realism.md` "Fixing the cause" verbatim (workers do
  not read `realism.md`), plus the Spec's Owners list and any approved stopgaps.
- Remediation briefs (step 5) tell the worker to write the cause note first, put it in the
  commit and in a **Cause** section of its report, and change what the note blames.
- Worker review ("A finished worker is a claim", step 1 list): add (4) any band-aid or named
  shortcut the diff introduces and any new rule outside its Owners-list owner, unless covered
  by an approved stopgap. Either is sent back.
- A worker's report of a cause outside its boundary is triaged by the sub-lead: route a small
  one through its existing tools; send only a too-big one (`lead.md`, Too-big causes) to the
  lead.
- `worker.md`: follow the cause and shortcut rules in your brief and put each new rule in its
  named owner. When the cause of a problem or the right home for a rule is outside your
  ownership boundary, ask (the existing outside-change ask) naming it; never patch around it
  inside your files. A remediation report has a **Cause** section.

### S5. Review and checking (`reviewer.md`, `verifier.md`)

- `reviewer.md` mechanics lens: a Spec missing the Owners list, naming two owners for one rule,
  or prescribing a named shortcut is a finding (usual severity ladder).
- `verifier.md`, **audit range**: judge only changes this thread made. On the thread's own
  branch, the diff from the merge-base with the default branch to the checked commit. On someone
  else's PR, only what this push would add that came from this thread: the non-merge commits
  in `<checked commit> ^origin/<head branch> ^origin/<default branch>`, plus the
  conflict-resolution hunks of merge commits in that range (the rest of a merge, and any
  default-branch commit the import brought in, is author or default-branch code). Earlier thread pushes were audited before they went out,
  so author commits are never audited, and the range is found from git alone, not from
  commit messages.
- `verifier.md`, **Full** (every check except steps-only): for a fix, read its cause note (brief
  or commit message). A missing note, or one failing the band-aid test in `realism.md`, is
  `GAP: cause — <what is wrong> — <evidence>`. For every change, report each named shortcut
  as `GAP: shortcut <n> — <what> — <file:line>` and each new rule outside its Owners-list owner
  as `GAP: owner — <rule> — <file:line>`. Apply the stopgap exemption (`lead.md`).
- `verifier.md`, **Quick**: the full cause judgment as above; shortcuts and owners only where
  visible in the diff, without searching callers.
- Skip has no checker; the cause note is still written.

### S6. Template and guide

- `protocol/templates/PLAN.md` Spec section text requires an **Owners** list: each new rule or
  piece of saved state, its one owning file or module, and its callers, one line each; "Owners:
  none" when there are none. The design-comparison rule in `lead.md` is unchanged and applies
  when an owner is genuinely unclear.
- Update `docs/guide/review-and-verification.md` (what checks look for),
  `docs/guide/threads.md` small-fix answer and `docs/guide/pull-requests.md` after-done answer
  (`Why it broke:`, the too-big choice), the planned-build answer in `docs/guide/threads.md` and
  the readiness answer in `docs/guide/pull-requests.md` (a build or failing PR can now stop for
  a follow-up), `docs/guide/README.md` where an entry's question or
  summary changes, and every `Source:` line anywhere in `docs/guide/` that cites a line of an
  edited protocol file and now points at the wrong line (CONTRIBUTING.md:47).

### Non-goals

- No change to old code or past fixes; no new role, card kind or card field.
- No change to the realism bar's rare-path rules beyond S1.
- The engineering pilot is unchanged.

### Validation

- Extend `viewer/test/protocol-rules.test.js`: `realism.md` has "Fixing the cause" with the four
  named shortcuts, and its Always-fixed paragraph names band-aids and shortcuts; `verifier.md`
  contains `GAP: cause`, `GAP: shortcut` and `GAP: owner`; `lead.md` contains `Why it broke:`,
  `Stopgap:` and "Too-big causes"; `sub-lead.md` says worker briefs carry "Fixing the cause";
  `templates/PLAN.md` names the Owners list. Existing assertions keep passing (workers still
  do not read `realism.md`).
- `npm --prefix viewer test -- test/protocol-rules.test.js`
- `bash machine/test/run.sh machine/test/service.test.js`
- `git diff --check origin/main...HEAD`

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| 1 | After-done fix, Collin picks "Open a follow-up", then the lead restarts (before or after the drop's revert): the new lead posts no second stub, does not replay the "Fix it now" press, does not resume or push the dropped fix, and still accepts a new fix request afterwards. | review-round-8 |

## Review Rounds

### Round 1 — 2026-12-23

**Lanes:** intent: claude / claude-opus-5-5; mechanics: gpt / gpt-6.2-sol; cross-family: yes.

**Input:** `a55c69fc46ce5d1272082f1a7f206df6b125fec8`. **Outcome:** unclean.

**Changed since Round 0:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Workers never read realism.md, so they can't see the rules | upheld | S4: briefs carry the text (D16) |
| intent | minor | Band-aid test written in both realism.md and verifier.md | upheld | verifier points to realism.md |
| intent | minor | Guide Source: references not refreshed | upheld | S6 |
| intent | minor | Done card drops failed-check repairs | upheld (dup of mechanics major) | S3, D17 |
| intent | minor | Too-big cause in a build had no meaning for "fix the cause" | upheld (dup of mechanics blocking) | S2, D15 |
| mechanics | blocking | Approved stopgap still rejected as shortcut / needs post-push evidence | upheld | S2 exemption at every check, evidence before push |
| mechanics | blocking | "Fix the cause" has no continuation inside a build | upheld | S2 options per path (D15) |
| mechanics | blocking | Merge-base range blames author commits on someone else's PR | upheld | S5 audit range (D18) |
| mechanics | major | Stopgap approval has no durable record | upheld | S2 Record |
| mechanics | blocking | Push-as-is bypasses stopgap labels | downgraded major | push-as-is stays the user's explicit choice; S3 lists the gap under left_as_is |
| mechanics | blocking | Quick could pass a symptom-only fix | upheld | S5 Quick keeps full cause judgment |
| mechanics | major | Done card drops repair summaries | upheld | S3, D17 |
| mechanics | minor | Owners-list rule owned twice | upheld | template is the owner |
| mechanics | minor | machine/test/service.test.js missing from validation | upheld | added |
| mechanics | minor | Guide index and Source: refresh | upheld (dup) | S6 |


### Round 2 — 2026-12-23

**Lanes:** intent: claude / claude-opus-5-5; mechanics: gpt / gpt-6.2-sol; cross-family: yes.

**Input:** `0e894dc5c3924431113707939c9f83785b4f0caa`. **Outcome:** unclean.

**Changed since Round 1:** diff `a55c69fc4..HEAD -- docs/plans/root-cause-fixes/PLAN.md`. Owners table reworked (Owners-list rule now owned by the template; new rows for Too-big causes and `Why it broke:`). S1 adds an explicit band-aid definition. S2 is new: Too-big causes (trigger, per-path options, durable record, labels, exemption). S3 adds push-as-is listing and widens `Why it broke:` to failed-check repairs. S4 workers get "Fixing the cause" verbatim in briefs. S5 adds the audit range for someone else's PR and keeps full cause judgment in Quick. S6 adds the guide Source: refresh. Validation adds `bash machine/test/run.sh machine/test/service.test.js`. Decisions D15–D18.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Trigger too wide: any outside-boundary cause became a user question | upheld | S2 When (D19) |
| intent | major | "Don't fix it here" left a build unable to finish | upheld | S2: Accepted Risks row, stub at once (D19) |
| intent | minor | Sub-lead didn't triage before asking the lead | upheld | S2 When, S4 triage bullet |
| mechanics | blocking | Pre-edit record impossible on small-fix path | upheld | S2 Record: card is the approval |
| mechanics | blocking | Stopgap still failed as an owner gap | upheld | S2 exemption covers owner gaps |
| mechanics | blocking | Missing cause note no longer a gap | upheld | S5 Full |
| mechanics | major | "Don't fix it here" follow-up depended on a Done card that may never come | upheld | S2 Open a follow-up posts the stub at once |
| mechanics | major | Someone-else's-PR audit kept rejecting fixed commits | upheld | S5 judged at the checked commit |
| mechanics | major | `Why it broke:` skipped multi-repo and merged Done | upheld | S3 owner moved to section opening |


### Round 3 — 2026-12-23

**Lanes:** intent: claude / claude-opus-5-5; mechanics: gpt / gpt-6.2-sol; cross-family: yes.

**Input:** `a9af5a6d1d5e08d992437c467e3c8ce9df47925b`. **Outcome:** unclean.

**Changed since Round 2:** diff `0e894dc5c..HEAD -- docs/plans/root-cause-fixes/PLAN.md`. S2 rewritten: "too big" now means needs its own plan; sub-lead triages first; outside a small fix the options are "Ship a labelled stopgap" or "Open a follow-up" (stub posted at once via review_stub proposal; in a build an Accepted Risks row `Left for follow-up` lets the build finish); the answered card is the pre-edit approval; the exemption covers owner gaps. S3 `Why it broke:` owner moved to the opening of "Making the pull request mergeable" (every done). S4 adds sub-lead triage of outside-boundary causes. S5: missing note is a cause gap; someone-else's-PR audit judges surviving lines at the checked commit. D19.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Accepted Risks used for a normal-use deferral | upheld | row removed (D20) |
| intent | minor | Follow-up on a failed-check repair left the thread stuck | upheld | S2: readiness wait ends, Collin told (D20) |
| intent | minor | Revert assumed a fix commit exists | upheld | S2 "with none, nothing is reverted" |
| mechanics | blocking | Build tasks stayed open after "Open a follow-up" | upheld | S2 build: sub-lead stopped, no PR (D20) |
| mechanics | blocking | Spec validation for the moved behaviour unsettled | upheld | moot: no in-build carve-out (D20) |
| mechanics | major | Dependent follow-up could wait on the PR it unblocks | upheld | S2 `depends_on_parent: false` |
| mechanics | major | Deletion-only fix escaped the someone-else's-PR audit | upheld | S5 audit includes removals and code they rely on |


### Round 4 — 2026-12-23

**Lanes:** intent: claude / claude-opus-5-5; mechanics: gpt / gpt-6.2-sol; cross-family: yes.

**Input:** `c58b22b6b05b003706f8faf206ec28ca3c991df4`. **Outcome:** unclean.

**Changed since Round 3:** diff `a9af5a6d1..HEAD -- docs/plans/root-cause-fixes/PLAN.md`. S2 "Open a follow-up" now ends this thread's work on the problem on every path (after-done: drop, reverting only existing fix commits; failed-check repair or someone else's PR: push nothing more, no Done, readiness wait ends; build: stop the sub-lead, no PR); the stub has `depends_on_parent: false`; the Accepted Risks `Left for follow-up` row is gone. S5 someone-else's-PR audit includes removals and existing code they rely on. D20–D22.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| mechanics | blocking | Restart could resume a build or readiness after "Open a follow-up" | upheld | S2 After a restart (D23) |
| mechanics | blocking | Stopping the sub-lead left its workers and verifiers running | upheld | S2 build: sub-lead stops its children first |
| mechanics | major | Author push after a thread push hid thread deletions from the audit | upheld | S5: brief lists the thread's own commit ids |
| mechanics | minor | Follow-up reply assumed a failing check | upheld | S2: reply states the actual PR and check state |
| mechanics | minor | Guide list missed planned-build and readiness answers | upheld | S6 |
| intent | major | After-done follow-up should depend on the parent | upheld | S2 `depends_on_parent` per path (D23) |
| intent | major | Build stop not recorded durably | upheld (dup of mechanics blocking) | S2 Log line and restart rule |
| intent | minor | Unpushed repair commits and re-asking after restart | upheld | S2: commits stay local; restart precedence |
| intent | minor | Progress card not retracted | upheld | S2 |
| intent | minor | No route back to readiness later | upheld | S2: a later request under Following through |


### Round 5 — 2026-12-23

**Lanes:** intent: claude / claude-opus-5-5; mechanics: gpt / gpt-6.2-sol; cross-family: yes.

**Input:** `e25d6cd3da5403c5c349421b2a7ea5b51e9dc6d5`. **Outcome:** unclean.

**Changed since Round 4:** diff `c58b22b6b..HEAD -- docs/plans/root-cause-fixes/PLAN.md`. S2 "Open a follow-up": `depends_on_parent` true for after-done, false otherwise; progress retracted; repair/someone-else's PR reply states actual PR and check state, unpushed commits stay local, later pick-up is a new request; build stop goes through the sub-lead stopping its own children, then a PLAN.md Log line; new "After a restart" precedence rule. S5 audit uses the brief's list of the thread's own commit ids. S6 adds the planned-build and readiness guide answers. D23.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | sub-lead.md had no rule to stop children before their results | upheld | S4 new sub-lead rule |
| intent | minor | depends_on_parent clashed with the someone-else's-PR Stubs rule | upheld | S2 |
| intent | minor | Merge commits would pull default-branch code into the audit | upheld | S5 conflict hunks only |
| intent | minor | Pronouns assumed | upheld | S2 wording |
| mechanics | blocking | Restart stub check used a field the hub strips | upheld | S2: Split-style recovery |
| mechanics | blocking | Sub-lead dying before the stop left children running | upheld | S2: lead stops sub-lead, points Collin at Archive |
| mechanics | blocking | Restart precedence missed after-done fix recovery | upheld | S2 |
| mechanics | blocking | Someone-else's-PR after-done dependency conflict | upheld (dup of intent minor) | S2 |
| mechanics | major | Old stop answer could block a later approved pick-up | upheld | S2: answer ends at a later approved request |
| mechanics | major | Thread commit list had no durable source | upheld | S5: found by `Cause:` / `Stopgap:` lines |


### Round 6 — 2026-12-23

**Lanes:** intent: claude / claude-opus-5-5; mechanics: gpt / gpt-6.2-sol; cross-family: yes.

**Input:** `8b4bcefd3d9c615700655c0ad155ff200390205c`. **Outcome:** unclean.

**Changed since Round 5:** diff `e25d6cd3d..HEAD -- docs/plans/root-cause-fixes/PLAN.md`. S2: `depends_on_parent` true only for an after-done fix on this thread's own PR; pronoun wording; build stop goes through a new sub-lead rule, with Archive as the fallback when the sub-lead is gone; restart precedence covers after-done fixes, reuses Split-style stub recovery, and lapses once a later request is approved. S4: new sub-lead "Stopping a build for a follow-up" rule. S5: the thread's own fix commits are identified by `Cause:` / `Stopgap:` lines; merge commits count only for conflict hunks. D24.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | `Cause:` markers also match author commits from other wheelchair threads | upheld | S5: range is `origin/<head>..checked` (D25) |
| intent | minor | A thread commit without a marker escaped the audit | upheld | same fix |
| intent | minor | Thread merges not identifiable | upheld | same fix: merges in range, conflict hunks only |
| intent | minor | Stop-without-result contradicted an existing sub-lead sentence | upheld | S4 names and amends it |
| mechanics | blocking | Markers as authorship proof | upheld (dup) | S5 (D25) |
| mechanics | blocking | Replacement sub-lead left inherited children running | upheld | S4 covers inherited children |
| mechanics | blocking | Live death notice could restart a stopped build | upheld | S2 live rule |


### Round 7 — 2026-12-23

**Lanes:** intent: claude / claude-opus-5-5; mechanics: gpt / gpt-6.2-sol; cross-family: yes.

**Input:** `fb8c71fc10f050d50078833399067ecba647ef31`. **Outcome:** unclean.

**Changed since Round 6:** diff `8b4bcefd3..HEAD -- docs/plans/root-cause-fixes/PLAN.md`. S2: for a failed-check repair, someone else's PR or a build, "Open a follow-up" now ends the thread's work and posts a `needs` card asking Collin to archive (Archive stops every agent); the "Afterwards" rule replaces the restart and live-notice rules (no session started or replaced, nothing resumed). S4: the sub-lead "Stopping a build for a follow-up" rule is removed. S5 (round 6 fix): someone-else's-PR audit range is `origin/<head branch>..<checked commit>`, merges for conflict hunks only. D25–D27.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| mechanics | blocking | Audit range included default-branch commits brought in by the import | upheld | S5 excludes `origin/<default branch>` |
| mechanics | major | Recovery could skip the sub-lead reply and progress retraction | upheld | S2 Afterwards lists every pending step |
| mechanics | minor | Archive reminder reached after-done threads | upheld (dup of intent major) | S2 |
| intent | major | "Afterwards" hold broke D27 for after-done fixes | upheld | S2: after-done resumes as a normal done thread (D28) |
| intent | minor | Archive card reposted after Collin closed it | upheld | S2: repost only if withdrawn unanswered |


### Round 8 — 2026-12-23

**Lanes:** intent: claude / claude-opus-5-5; mechanics: gpt / gpt-6.2-sol; cross-family: yes.

**Input:** `5c6e1f71a72a41ca1d0ad788ea740dd1cc44817e`. **Outcome:** unclean.

**Changed since Round 7:** diff `fb8c71fc1..HEAD -- docs/plans/root-cause-fixes/PLAN.md`. S2 "Afterwards" split: recovery finishes every pending step; after-done threads resume normally after the drop; the archive hold applies only to repair, someone else's PR and build, and the Archive card is reposted only if withdrawn unanswered. S5 someone-else's-PR range is `<checked> ^origin/<head branch> ^origin/<default branch>` non-merge commits plus conflict hunks. D28.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Archive repost rule described a case that never happens | upheld | S2: never withdrawn, posted only if never posted |
| mechanics | major | After-done "Fix it now" press could be replayed or the dropped fix resumed after restart | upheld | S2 after-done bullet (D29); Check Once Built #1 |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | tricky: lead.md S2 Too-big causes, S3 cause-note pointers, push-as-is `left_as_is`, `Why it broke:` paragraph, step 4 Owners list; Check Once Built #1 holds | `protocol/app/lead.md` | standard / gpt-6.1-terra | wc-b206865f28a7-worker-2 | grep anchors; `npm --prefix viewer test -- test/protocol-rules.test.js`; `git diff --check` | done |
| T2 | realism.md S1 Fixing the cause + always-fixed; sub-lead.md and worker.md S4; reviewer.md and verifier.md S5; template Owners list (S6) | `protocol/app/{realism,sub-lead,worker,reviewer,verifier}.md`, `protocol/templates/PLAN.md` | standard / gpt-6.1-terra | wc-b206865f28a7-worker | grep anchors; `npm --prefix viewer test -- test/protocol-rules.test.js`; `git diff --check` | done |
| T3 | Move the push-as-is `left_as_is` sentence into the `Why it broke:` paragraph; extend protocol-rules.test.js (Spec Validation) | `viewer/test/protocol-rules.test.js`, one sentence move in `protocol/app/lead.md` | standard / gpt-6.1-terra | wc-b206865f28a7-worker-3 | `npm --prefix viewer test -- test/protocol-rules.test.js` | done |
| T4 | Update guide answers and README (S6), script-driven remap of every displaced guide `Source:` line | `docs/guide/` | standard / gpt-6.1-terra | wc-b206865f28a7-worker-8 | Spec Validation commands; Source: remap check | done |
| T5 | Put each guide `Source:` line back under its own paragraph in the four places T4 inserted text | `docs/guide/pull-requests.md`, `docs/guide/threads.md` | light / gpt-6-luna | wc-b206865f28a7-worker-10 | back-to-back Source: awk check; moves-only diff; `git diff --check` | done |
| R1 | Remediation 1 gap 1: put review-and-verification.md's cause paragraph and its Source after the Full/Quick Source line | `docs/guide/review-and-verification.md` | sub-lead (workers refused) | — | layout sed; moves-only diff; `git diff --check` | done |
| R2 | Remediation 1 gap 2: move step 1's package and "Not sure which" paragraphs above `#### Too-big causes`; renumber guide citations | `protocol/app/lead.md`, lead.md `Source:` citations in `docs/guide/` | sub-lead (workers refused) | — | heading order grep; cited-line checks; protocol-rules test; `git diff --check` | done |

## Log

- 2026-12-23 — Verification attempt 2 (verifier-2, claude-opus-5-5, round e953d6fc) on 47ac4b247: PASS; 0 rare paths. The sub-lead confirmed the items the verifier's shallow sandbox could not: `git diff --check origin/main...HEAD` clean, docs/guide/cards.md not touched by this branch, all five remediation commits carry `Cause:`. Full run 1 on 47ac4b247 failed (viewer-node: app-planning-remote-single, project-lead; machine: screen); all three files pass alone on the same commit; full run 2 on 47ac4b247 passed every suite (COMPLETION.md).
- 2026-12-23 — Remediation 1: worker starts for R1/R2 refused by the machine ("repair task refused", comparison-runtime.js:268; "machine service does not support guarded build launches"; 6 tries, ~5 minutes). Lead chose option (a): the sub-lead applied the tested scripts itself. R1 fixed in 42c0f8029; R2 in 828964c48 + guide renumbering b075c74b4, 2c91533a9, bf8845c07. Each commit has a `Cause:` note (wc.js keeps only the last -m, so 42c0f8029's message is the Cause text). protocol-rules 86/86, no back-to-back Source lines, diff --check clean.
- 2026-12-23 — Verification attempt 1 (verifier, claude-opus-5-5, round f22f3d11): FAIL with 2 normal-use placement gaps, no rare paths; REMEDIATION-1.md, tasks R1 then R2. The verifier's sandbox had no git history (could not run `git diff --check origin/main...HEAD` or the picker); attempt 2's brief says so and names the commands to run in its own checkout. Verifier stopped; round checkpointed.
- 2026-12-23 — T5 accepted: worker-10 ran the tested script and its validations but could not commit (`WHEELCHAIR_SESSION_TOKEN is required`, twice, with both wc.js paths); the sub-lead ran the same script in the build worktree, confirmed its diff is byte-identical to the worker's, and committed 4cf0521a1 and 815b9f7aa. No back-to-back Source lines remain. worker-10 stopped; its worktree (w6) holds only that uncommitted copy and is left in place.
- 2026-12-23 — Integrated checks on 815b9f7aa: protocol-rules 86/86, machine service.test.js 165/165, diff --check clean; Check Once Built #1 holds (COMPLETION.md). Status verifying.
- 2026-12-23 — T5 attempt 1 (worker-9, light) went quiet twice with no result or commit; its uncommitted edit swapped the wrong Source lines. Stopped. Attempt 2 (worker-10, light, rewritten brief: run the sub-lead's tested script /tmp/rcf/fix5.py, which asserts the layout and moves the lines). The worker-9 worktree (wc-b206865f28a7-w5) holds only that uncommitted wrong edit and an unmerged-nothing branch; `worktree-remove` refuses it because of the dirty files, so it is left in place.
- 2026-12-23 — T4 accepted (band: scout, read by the sub-lead; the worker's result submission was refused with "invalid checked revision", so it was merged from its committed branch 792cf7661): guide answers in review-and-verification.md, threads.md and pull-requests.md match the built protocol text; README unchanged. Independent citation check (sub-lead script pairing every merge-base guide citation into an edited protocol file with its HEAD citation by line content): 130 citations checked; the only differences are the intended lead.md:314 -> 315 (line itself changed), sub-lead.md:441-459 -> 452-472 (range grew by the inserted remediation sentence) and the four rewritten paragraphs. One defect: in four places the new paragraph and its Source line sit between an existing paragraph and that paragraph's own Source line (pull-requests.md:11/13, :63/65; threads.md:142/144, :152/154); sent to T5 as a light transcription task.
- 2026-12-23 — Choice: T4, docs/guide/README.md: index text left unchanged. Choice: T4, recipes.md: second occurrence of lead.md:314 corrected by hand to 315.
- 2026-12-23 — T3 came back partial (lead.md move in 6206bc247, six tests in f1eed2b39; guide work, remap and report not done). Replacement in the same worktree (`--replaces`) was refused by the machine four times ("required native launch unavailable"), so the sub-lead accepted the finished part (band: scout, read by the sub-lead: tests 86/86; removing a shortcut name from realism.md makes test 81 fail; the lead test passes on any `Too-big causes` mention, which the Spec asks for) and merged it, and split the guide work into T4 on a rewritten brief.
- 2026-12-23 — T1 accepted (band: self, tricky): validation re-run on the merged tip (80/80 pass, diff --check clean); diff matches S2, S3 and step 4 item 6. Check Once Built #1 read by the sub-lead: step 10 **Restart** and **Restarting what died** both apply Too-big causes Afterwards first; Afterwards reuses the stub as in Split it off recovery (no second stub), records the press's follow-through as `done` with the stub so the step 10 restart clause "unless ... a linked follow-up already accepted" skips replaying the press, never resumes or pushes the dropped fix, and returns the thread to an ordinary done thread taking new requests. Holds.
- 2026-12-23 — Choice: T1, report said none; sub-lead listed 4 from the diff: Too-big causes is a `####` subsection after the small-fix and bigger-ask bullets; the push-as-is `left_as_is` sentence went into the full-run paragraph of Verification levels (lead.md:235), which reads as full-only, so T3 moves it into the `Why it broke:` opening paragraph of Making the pull request mergeable, the one place every Done follows; the restart precedence pointer is in both step 10 Restart and Restarting what died; `Why it broke:` pointers sit in the small fix, step 9 and someone else's PR.
- 2026-12-23 — T2 accepted (band: scout; no scout model tool available, read by the sub-lead): validation re-run (80/80 pass, diff --check clean), diff matches S1, S4, S5 and the template part of S6; no shortcut or owner issues.
- 2026-12-23 — Choice: T2, report said none; sub-lead listed 3 from the diff: verifier.md audit range adds "judge changes at the checked commit, including removals and the existing code they rely on" (from the round 3 resolution); verifier.md places the audit range and cause/shortcut paragraphs before the per-spec-item list in How to check; sub-lead.md triage and stopgap Log line sit as a paragraph at the top of While workers run.
- 2026-12-23 — Decomposed into T1 (lead.md), T2 (other role files and template) in parallel, then T3 (tests and guide, after both merge, since guide Source: lines depend on final protocol line numbers). Check Once Built #1 is task-owned by T1 and re-read by the sub-lead on the integrated build.
- Build accepted: approval 3de93685-dfe6-7df7-3047-cc194e29010a

- Cap path: candidate revision = the commit adding D30 (scope: Spec S1–S6 as of that commit; expected results: IDEA.md What good looks like; carried checks: Check Once Built #1). Candidate commit ae79036d85ba480ffa433cb5534b0ab46a7fe027. Move-to-build question receipt: 12c563da-a27a-4ba4-11c7-693fffadcbc3, answered Move to build. Approval candidate: this commit (Spec unchanged from ae79036d8 except the Mermaid diagram). Approval card receipt: 3de93685-dfe6-7df7-3047-cc194e29010a (candidate bec31f5dfd517d3a6df3ca64f7d1853c8d0f86f3). Ready check: hub and machine answered, claude and codex installed, Codex preflight passed.

- Pending review decision: soft check-in `needs` card after round 6 (rounds 4–6 unclean since D22). Card receipt: bb2e2b47-e396-f36d-54c4-ca3280d691eb. Answered "Talk about it" (D26); follow-up question receipt: 51302c6d-31c2-e08f-7c28-9f8323f46924; settled (D27).

- Pending review decision: soft check-in `needs` card after round 3 (three unclean rounds since the last user decision). Card receipt: 828d509d-b79f-0d2b-7213-756b96ef64f9. Answered "Talk about it" (D21); follow-up question receipt: 19881315-37b5-7076-ccae-61c04ecca7f4; settled (D22).
