# Verification gap details map

Checked against: `4b3f7d550abd3921784100aac327867d7b399315` (checkout HEAD; fetch unavailable because the session has no CLI token). Existing `docs/maps/app-review-progress.md` describes an older implementation and is stale: it says tasks are absent, but `viewer/app/card.js:202` accepts them.

```text
verifier reports -> merge and classify gaps -> risks / deferred / remediation
                                      -> progress counts -> machine spool -> hub pin and history -> viewer
reviewer findings -> lead triage -> Review Rounds and decisions -> progress counts
PLAN task commit -> machine parses committed table -> build progress card
```

A verifier returns COMMIT, VERDICT and GAP lines with evidence; a rare path is still a FAIL in the verifier report (`protocol/app/verifier.md:208`, `:226`). The sub-lead posts checking for each attempt, merges duplicate GAP lines, and records rare paths in Accepted Risks; lighter-mode deferred gaps go to Deferred. Only remaining remediation gaps are counted on fixing cards and written verbatim to REMEDIATION-N.md, with a task per gap; accepted tasks raise fixed and a fresh verifier checks the next attempt (`protocol/app/sub-lead.md:386`, `:397`, `:427`, `:457`). A surviving gap after two fixes goes to the lead and user (`protocol/app/sub-lead.md:477`). The lead owns small-fix and after-done progress; those verifiers do not publish it (`protocol/app/lead.md:201`, `:1056`). Review findings are triaged individually into Review Rounds with verdicts, risks or checks; review progress counts exclude declined findings, check-once-built and rare risks (`protocol/app/lead.md:692`, `:697`, `:732`, `:741`; `protocol/app/reviewer.md:78`).

Progress is a singleton pin with stage-specific fields; build tasks are forbidden on review and verify, and counts are validated (`protocol/app/cards.md:91`, `:103`, `:110`; `viewer/app/card.js:193`, `:399`). Machine spools cards durably for delivery (`machine/service.js:6257`, `:8656`); hub validates again, replaces the prior singleton and stores the pin (`viewer/app/cards.js:17`, `:81`, `:343`). The viewer renders a build task toggle separately for the pin and chat with unique list IDs; staged progress uses words and the peer summary has a separate formatter (`viewer/pages/thread.js:5447`, `:5462`, `:5470`, `:6050`; `viewer/app/peers.js:37`). Replacing the pin therefore does not itself provide an accumulated per-pass record.

A sub-lead commit triggers reading the committed PLAN.md and spooling a build card (`machine/service.js:7300`); the parser derives counts and optionally task rows from Implementation Tasks, capped at 100 displayed tasks (`machine/lib/build-progress.js:29`, `:50`). This path is specific to build progress and a plan; small fixes have no plan (`protocol/app/lead.md:297`).

The Documents list and app document page each allow only MAP.md, IDEA.md and PLAN.md, so REMEDIATION-N.md cannot be exposed merely by linking it there (`viewer/app/documents.js:10`, `:77`, `:123`; `viewer/pages/doc.js:6`, `:75`). Review details in PLAN.md can already be viewed through that route.

Tests cover stage and task validation, card persistence and chat (`viewer/test/app-hub.test.js:58`, `:88`, `:104`); pinned and in-thread expansion and replacement are covered in browser tests, including Firefox (`viewer/test/app-threads.spec.js:597`); machine parser tests cover task limits (`machine/test/comparison-runtime.test.js:135`, `:181`); document-page behavior has browser coverage (`viewer/test/app-doc.spec.js:71`).

## What I did not look at

I did not trace every machine delivery retry, archived or remote document path, every small-fix triage branch, or run tests. Origin freshness could not be checked because `wc.js git fetch` requires the absent session token; the old area map was not refreshed.
