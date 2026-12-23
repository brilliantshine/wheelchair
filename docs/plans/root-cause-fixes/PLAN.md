---
slug: root-cause-fixes
status: ready-for-review   # planning | ready-for-review | approved | implementing | verifying | done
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

## Spec

Protocol-only change: role rules, the PLAN.md template, one test file and the user guide. No
app or machine code changes. The verifier report keeps its `COMMIT:` / `VERDICT:` / `GAP:`
shape; the new gap kinds below only use new words in the `<spec item>` slot, which no code
parses (`viewer/app/sessions.js:1405` reads only `VERDICT: BLOCKED`;
`machine/lib/comparison-report.js:112` reads only bracketed GAP ids).

### Owners

Every new rule in this change has exactly one owner file; other files point to it rather than
repeat it.

| Rule | Owner | Callers that point to it |
|---|---|---|
| The cause note (what it says, when it is needed, how it scales) | `protocol/app/realism.md`, new section "Fixing the cause" | `lead.md` fix paths, `sub-lead.md` remediation briefs, `worker.md` remediation |
| The named shortcut list | `protocol/app/realism.md`, same section | `reviewer.md`, `verifier.md`, `sub-lead.md` worker review |
| Too-big cause: stop and ask, labelled stopgap | `protocol/app/lead.md`, one new paragraph under step 1 | `sub-lead.md` and `worker.md` route to it |
| How a checker judges cause and shortcuts (Full and Quick) | `protocol/app/verifier.md` | lead and sub-lead verifier briefs |
| The Owners list in a Spec | `protocol/templates/PLAN.md` (Spec section text) and `lead.md` step 4 item 6 | `reviewer.md` mechanics lens, `verifier.md` |

### S1. The cause note and shortcut list (`realism.md`)

Add a section **Fixing the cause** to `protocol/app/realism.md`, after the bullet list:

- **A fix finds the cause before editing.** "Fix" means any change made because something
  behaves wrong: a lead small fix, an after-done fix, a repair of a failed pull-request check,
  a fix to someone else's pull request, and a build remediation task after a failed check.
  Resolving a merge conflict is not a fix.
- **The cause note** is written before the edit and answers three things: what actually
  went wrong (a skipped step, a wrong value, a missing check, named in plain words, not the
  symptom); where (`file:line` or the rule); and why the fix goes there rather than where
  the symptom showed. It scales: one line for an obvious fix (a typo, a wrong constant),
  a few lines otherwise. It goes in full in the fix commit's message body under a line
  `Cause:`.
- **A fix changes what the note blames.** A fix whose change does not touch the cause it
  names, or that hides the symptom downstream of it, is a band-aid.
- **Named shortcuts** a change must not introduce: (1) the same rule or decision written in
  a second place instead of calling its owner; (2) logic placed in a caller instead of the
  owner the Spec names or the code already has; (3) a special case for one input or state
  that exists to dodge a bug rather than to express a Spec rule; (4) a retry, sleep, broad
  catch, default or fallback that hides a failure whose cause is in this project's code.
  Retrying a genuinely unreliable outside service, or a special case the Spec asks for, is
  not a shortcut.
- **Scope is not quality.** The realism bar decides which cases are handled. It never
  permits handling a case with a band-aid or shortcut.

Add to the **Always fixed, however rare** bullet: "a band-aid or a named shortcut this change
introduces (except a stopgap the user chose, `lead.md`)". This makes them must-fix in every
plan mode and never deferrable hardening (D9).

### S2. Lead fix paths (`lead.md`)

- Step 1 small fix, step 9 after-done fix, "Making the pull request mergeable" step 7 (failed
  check only), and "Fixing someone else's pull request": before editing, write the cause note
  (`realism.md`, Fixing the cause). Put it in the fix commit and in the verifier brief.
- **Too-big cause** (new paragraph under step 1, referenced from the other paths): when the
  cause is a design problem clearly bigger than the fix asked for (it would turn a small fix
  into a planned feature, or reach an area the thread does not own), do not patch around it.
  Post a `question` card explaining the cause in plain words with two options: "Fix the
  cause" (for a small fix this means taking it into planning or, after done, the existing
  follow-up path) and "Ship a labelled stopgap". A stopgap is labelled with `Stopgap:` in its
  commit message, a one-line code comment at the stopgap naming the real cause, and a
  `left_as_is` row on the Done card naming the real cause (whose existing "Start a thread
  about it" button opens the follow-up). The verifier brief states that Collin chose a
  stopgap, so the checker does not fail it as a band-aid.
- **Done card:** for a small fix, after-done fix, or fix to someone else's pull request,
  `done.note` starts with `Why it broke:` and one to three plain lines from the cause note.
  Planned builds and readiness repairs add nothing to the Done card.
- Step 4 item 6 (final Spec pass): the Spec includes an **Owners** list: each new rule or
  piece of saved state, the one file or module that owns it, and the callers that use it,
  one line each. The existing design-comparison paragraph is unchanged; it applies only
  when an owner is genuinely unclear. A Spec with no new rules or state says "Owners: none".

### S3. Build (`sub-lead.md`, `worker.md`)

- Remediation briefs (`sub-lead.md` step 5) tell the worker to find and write the cause note
  first, put it in the commit message and in a **Cause** section of its report, and change
  what the note blames.
- Worker review (`sub-lead.md`, "A finished worker is a claim", step 1 list): add (4) any
  named shortcut (`realism.md`) the diff introduces, and any new rule placed outside the
  owner the Spec's Owners list names. Either is sent back.
- `worker.md`: put each new rule in the owner the brief or Spec names. If the cause of a
  problem, or the right home for a rule, is outside your ownership boundary, ask (the
  existing outside-change ask) and name it; never patch around it inside your files. A worker
  remediation report includes a **Cause** section.
- When a worker or the sub-lead finds a too-big cause, the sub-lead messages the lead with
  `asks: true`; the lead handles it as in S2 and passes the answer back. A stopgap is
  labelled the same way, and the sub-lead records the Done-card row for the lead in its
  `result` summary.

### S4. Review and checking (`reviewer.md`, `verifier.md`)

- `reviewer.md` mechanics lens: a Spec missing its Owners list, naming two owners for one
  rule, or prescribing a named shortcut is a finding (usual severity ladder).
- `verifier.md` How to check, for every Full check except steps-only, looking only at what the
  change introduces (merge-base to checked commit, D13):
  - For a fix: read the cause note (brief or fix commit message). Gap when it is missing,
    names the symptom rather than a cause, or the change does not alter what it blames:
    `GAP: cause — <what is wrong> — <evidence>`. A stopgap the brief says Collin chose is
    not a gap if it is labelled as S2 says.
  - For every change: report each named shortcut as `GAP: shortcut <n> — <what> — <file:line>`
    (n is the list number in `realism.md`), and each new rule outside its Owners-list owner as
    `GAP: owner — <rule> — <file:line>`.
- `verifier.md` Quick verification: confirm a fix's cause note exists and the change touches
  what it blames, and flag shortcuts visible in the diff, without searching callers for them.
- Skip has no checker; the cause note is still written.

### S5. Template and guide

- `protocol/templates/PLAN.md` Spec section text names the Owners list as required.
- Update `docs/guide/review-and-verification.md` (what checks now look for),
  `docs/guide/threads.md` small-fix paragraph and `docs/guide/pull-requests.md` after-done
  paragraph (the `Why it broke:` note and the stop-and-ask choice), and
  `docs/guide/README.md` if an entry's wording changes (CONTRIBUTING.md editing conventions).

### Non-goals

- No change to old code or past fixes; no new role, card kind or card field.
- No change to the realism bar's rare-path rules beyond S1.
- The engineering pilot is unchanged.

### Validation

- Extend `viewer/test/protocol-rules.test.js` with assertions that: `realism.md` has the
  Fixing the cause section with the four named shortcuts and its Always-fixed bullet names
  band-aids and shortcuts; `verifier.md` contains `GAP: cause`, `GAP: shortcut` and
  `GAP: owner`; `lead.md` contains `Why it broke:` and `Stopgap:`; `templates/PLAN.md`
  mentions the Owners list. Keep the existing assertions passing.
- `npm --prefix viewer test -- test/protocol-rules.test.js`
- `git diff --check origin/main...HEAD`

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-23

**Lanes:** intent (pending); mechanics (pending); cross-family: pending.

**Input:** Spec as committed in the commit that adds this entry. **State:** reserved.

**Changed since Round 0:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log
