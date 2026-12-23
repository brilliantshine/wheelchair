# Root-cause fixes: current flow

Checked against 31f98b107c3b37f06742578a3f7fb33310e91cc6.

```text
reported problem -> lead fix or planned worker task -> commit
                                      -> verifier -> PASS -> completion
                                                  -> GAP -> remediation task -> verifier
                                                  -> BLOCKED -> setup recovery
```

## Who fixes and what reaches the checker

- A lead makes a small fix directly, with no plan documents, commits it and briefs a verifier with the user's request; a surviving gap after two attempts goes to the user (protocol/app/lead.md:294; protocol/app/lead.md:302). The selected verification level also governs this path (protocol/app/lead.md:281; protocol/app/lead.md:245).
- After done, an open PR permits an approved in-place fix by the lead; merged or closed PRs use follow-up paths. The verifier receives the reported problem and the plan Spec; two failed attempts lead to a push-as-is or drop choice (protocol/app/lead.md:984; protocol/app/lead.md:995; protocol/app/lead.md:1000; protocol/app/lead.md:1010).
- PR readiness repair is also the lead's: merge and resolve conflicts, or inspect failed-check logs and fix the cause. The new verifier receives the request or Spec, what changed and applicable comparison bases; a failed check is repaired and rechecked (protocol/app/lead.md:1300). This is the one path explicitly saying “fix the cause”, but it does not require a recorded file:line explanation.
- For someone else's eligible PR, the lead obtains a permit, imports the branch, resolves conflicts and follows the small-fix path; the verifier receives PR title, description and user request (protocol/app/lead.md:1370; protocol/app/lead.md:1381; protocol/app/lead.md:1402).
- In planned work the sub-lead decomposes the Spec into bounded tasks with objective and validation, and workers implement within their briefs (protocol/app/sub-lead.md:102; protocol/app/worker.md:5; protocol/app/worker.md:47). On FAIL the sub-lead deduplicates gaps, writes them verbatim and assigns one remediation task per gap, tracks each task in PLAN.md, reruns validation and starts a fresh verifier; a gap surviving two attempts is escalated (protocol/app/sub-lead.md:446; protocol/app/sub-lead.md:461). Rare gaps are recorded as accepted risks rather than remediated (protocol/app/sub-lead.md:386). Required full-run failures are must-fix (protocol/app/sub-lead.md:409).
- The package coordinator never commits code (protocol/app/coordinator.md:94); the project lead cannot edit project files and routes coding to threads (protocol/app/project-lead.md:16).

## Verification and evidence

The full planned verifier brief names PLAN.md and COMPLETION.md, Accepted Risks, Check Once Built, applicable comparison and picker bases, and retry commands; a retry's picker base is normally the previously checked commit (protocol/app/sub-lead.md:358; protocol/app/sub-lead.md:372). Quick explicitly names the same plan evidence and uses one verifier; Skip starts none (protocol/app/sub-lead.md:307; protocol/app/sub-lead.md:315). The remediation file is specified as a gap list and worker briefs, not as a required verifier input; retries are briefed as above (protocol/app/sub-lead.md:450; protocol/app/sub-lead.md:358).

The verifier independently reads code, runs validation, checks intent as well as letter, and checks a small fix for the requested behavior and regressions (protocol/app/verifier.md:38; protocol/app/verifier.md:45; protocol/app/verifier.md:88). Quick instead checks main behavior, targeted commands and obvious wiring or law problems, without exhaustive regression or edge checks (protocol/app/verifier.md:127). Steps-only checking has a narrower remit (protocol/app/verifier.md:136). Current instructions do not explicitly require judging a named root cause or why its owner is the correct edit location.

Reports start with COMMIT and an exact PASS, FAIL with evidenced GAP lines, or BLOCKED with REASON; blocked is not remediation (protocol/app/verifier.md:181; protocol/app/verifier.md:220). A worker writes reports/<task>.md with changes, validation output and choices (protocol/app/worker.md:109). REMEDIATION-N.md has no separate template: its prescribed content is in the sub-lead rule (protocol/app/sub-lead.md:449). COMPLETION.md uses its template's Spec coverage, validation, risks and append-only remediation history (protocol/templates/COMPLETION.md:8; protocol/templates/COMPLETION.md:24; protocol/templates/COMPLETION.md:47; protocol/templates/COMPLETION.md:67).

## Format consumers and scope

A format change is not necessarily prose-only: viewer/app/sessions.js:1405 recognizes an exact VERDICT: BLOCKED line; machine/lib/comparison-report.js:112 extracts bracketed GAP IDs for structured comparison evidence, whose contract is described in protocol/app/verifier.md:102. The search of machine/ and viewer/app/ found no REMEDIATION-N.md content parser; viewer/app/succession.js:400 checks only whether COMPLETION.md exists. These findings are limited to the searched literal format and filenames.

The realism bar fixes normal-use problems and certain always-fixed categories; rare paths are accepted risks, and pulled-back items cannot be treated as rare (protocol/app/realism.md:5; protocol/app/realism.md:13). Reviewers test mechanics and intent, including simplicity and non-goals; later rounds are change-scoped with a standing duty for directly encountered always-fixed issues (protocol/app/reviewer.md:30; protocol/app/reviewer.md:43). These scope rules matter when applying a cause requirement across repairs.

The guide describes small fixes and their selected verification level (docs/guide/threads.md:136; docs/guide/recipes.md:5), Full/Quick/Skip and remediation escalation (docs/guide/review-and-verification.md:13; docs/guide/review-and-verification.md:31), and after-done fixes (docs/guide/pull-requests.md:48). It lists completion and remediation documents (docs/guide/threads.md:204).

Not checked: external repositories, historical plan documents or runtime behavior beyond the cited format searches; no existing area maps were refreshed.

## New builds: ownership and shortcuts

```text
idea -> Spec and ownership choices -> plan review -> bounded worker tasks
     -> task review and integration -> planned verification -> completion
```

- The lead confirms the idea, creates PLAN.md, records answers and folds consequences into the Spec; its final pass gives a fresh agent behavior, boundaries, edge cases, non-goals and concrete validation (protocol/app/lead.md:384; protocol/app/lead.md:393; protocol/app/lead.md:406; protocol/templates/PLAN.md:44). These general requirements do not explicitly name an owner for every new rule.
- For a consequential credible ownership choice, the lead uses a planning assignment to compare owners, caller duties, trade-offs and alternatives; an established clear owner is used directly. The lead records the choice and names its owner, callers and preservation constraints in the Spec (protocol/app/lead.md:435; protocol/app/lead.md:442; protocol/app/lead.md:488). The planning sub-lead drafts against saved inputs and provides evidence and trade-offs; the lead owns the actual Spec and decisions (protocol/app/planning-sub-lead.md:9; protocol/app/planning-sub-lead.md:19; protocol/app/planning-sub-lead.md:36).
- The optional user-requested engineering pilot adds an initial estimate and fixed follow-up, compares boundaries, and puts promised boundaries in the Spec. A fresh worker later tries the follow-up without design hints, and the sub-lead assesses finding, changing and checking the owner; this trial is not an ordinary gate (protocol/app/engineering-pilot.md:3; protocol/app/engineering-pilot.md:13; protocol/app/engineering-pilot.md:28; protocol/app/engineering-pilot.md:36; protocol/app/engineering-pilot.md:42; protocol/app/engineering-pilot.md:50).
- Mechanics reviewers attack ambiguity, missing cases, contradictions and untestable criteria; intent reviewers ask whether the design is simplest and serves the idea, and flag redundant test layers (protocol/app/reviewer.md:31). Severity is based on worker consequences: wrong or unimplementable is blocking, serious normal-use loss or inability to proceed is major, and optional improvements and other issues are minor (protocol/app/reviewer.md:58). Neither lens explicitly names duplicated production rules or bolted-on special cases as such.
- The build sub-lead decomposes the Spec into objectives, file boundaries and validation, and gives workers a brief; parallel tasks must have disjoint boundaries (protocol/app/sub-lead.md:102; protocol/app/sub-lead.md:115; protocol/app/sub-lead.md:126). A worker must stay in its named files and ask for an outside change rather than make it (protocol/app/worker.md:44). The sub-lead reruns validation and compares the brief, Spec, report and diff for deviations, risky changes and undirected choices before accepting or sending back (protocol/app/sub-lead.md:216; protocol/app/sub-lead.md:225).
- Full planned verification reads the code for each Spec item, checks letter and intent, and, when ownership is promised, requires source evidence for the owner and all covered callers; tests alone cannot establish placement. It also checks the idea's non-goals and what good looks like (protocol/app/verifier.md:38; protocol/app/verifier.md:43; protocol/app/verifier.md:88). Quick checks main behavior and obvious wiring rather than exhaustive edge and regression checks; Skip has no verifier (protocol/app/verifier.md:127; protocol/app/sub-lead.md:308). The placement check is conditional on a Spec promise, not an explicit general shortcut audit.
- The realism bar fixes normal-use problems and sends genuinely rare paths to Accepted Risks; minor includes optional improvements and small consequences (protocol/app/realism.md:5; protocol/app/realism.md:9; protocol/app/realism.md:27; protocol/app/reviewer.md:68). This scope and severity wording could discourage structural improvements whose immediate user consequence is hard to demonstrate; it does not explicitly say to build quickly.
- CONTRIBUTING.md places canonical workflow rules in protocol, requires rules in one place and routers to track ownership, and directs tests to reuse fixtures and avoid duplicate layers; these are specific repository conventions, not a general production-logic placement rule (CONTRIBUTING.md:14; CONTRIBUTING.md:43; CONTRIBUTING.md:105). User-facing planning and review descriptions are in docs/guide/threads.md:202, docs/guide/review-and-verification.md:7 and docs/guide/recipes.md:61; the latter also describes the optional pilot (docs/guide/recipes.md:63).

Not checked for this section: other repositories, historical plans, or production implementation outside the cited protocol and guide.
