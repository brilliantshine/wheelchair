# Map: engineering design guidance

Checked against `7dcea8804446fd83ff06e317b233f5013e7722f8` (origin/main). The relevant planning and review paths from `docs/maps/planning-delegation.md` and `docs/maps/realism-review-verification.md` changed since those maps were checked; the focused claims below were rechecked in current documents, not taken from their older line references.

```text
confirmed idea + plan -> bounded planning assignment -> lead checks and records design
                     -> independent plan review -> build -> verifier checks Spec
                     -> optional user-requested pilot: scratch follow-up -> completion findings
```

- A lead can delegate substantial option analysis after idea confirmation and plan creation, while planning or ready for review; quick decisions and small edits stay with the lead (`protocol/app/lead.md:414-421`). The assignment runs on a committed snapshot and returns text; the lead checks source, edits the Spec and Decision Log, and closes the draft as adopted or set aside (`protocol/app/lead.md:423-433`, `protocol/app/lead.md:449-470`). Its draft includes wording, trade-offs and evidence (`protocol/app/planning-sub-lead.md:37-45`). The existing Decision Log has decision, rationale and source; the Spec must give a fresh implementer behavior and boundaries (`protocol/templates/PLAN.md:36-44`, `protocol/app/lead.md:398-403`).
- Independent reviewers check the Spec against source through mechanics and intent lenses, including simpler designs (`protocol/app/reviewer.md:22-37`); the lead records and triages findings (`protocol/app/lead.md:613-623`). The verifier reads the idea, Spec and completion claims, then locates code and checks each Spec item and its intent (`protocol/app/verifier.md:5-9`, `protocol/app/verifier.md:38-47`). Quick verification narrows the check; skip starts no verifier (`docs/guide/review-and-verification.md:13-17`).
- The guide index routes to the pilot recipe, which tells readers to request a one-feature trial and find its result in completion and the thread (`docs/guide/README.md:211`, `docs/guide/recipes.md:59-63`). It does not link the two completed findings. The playbook is read only on request, requires a meaningful choice and follow-up, and saves an estimated baseline before its comparison (`protocol/app/engineering-pilot.md:3-18`). Its report-only scratch exercise scores finding, changing and checking the owner; results and limits go into completion (`protocol/app/engineering-pilot.md:34-54`, `protocol/app/engineering-pilot.md:60-74`).
- Both linked pilots passed all three checks (`docs/plans/thread-history-search/COMPLETION.md:133-141`, `docs/plans/confirm-agent-message-start/COMPLETION.md:124-132`). Search's direct compact implementation remained credible and only the built path was measured (`docs/plans/thread-history-search/COMPLETION.md:143-145`); message-start's initial estimate was neither independently built nor timed, and its evidence combined fixtures rather than an end-to-end timed run (`docs/plans/confirm-agent-message-start/COMPLETION.md:134-136`). Neither establishes time savings.

## Boundaries and tensions

The smallest existing homes are the lead's assignment and adoption guidance for the trigger and plan record, the existing reviewer/verifier Spec checks for assessment, and the guide recipe/index for user-facing discovery (`protocol/app/lead.md:414-421`, `protocol/app/lead.md:449-470`, `protocol/app/reviewer.md:31-37`, `protocol/app/verifier.md:43-47`, `docs/guide/recipes.md:59-63`). The pilot owns the opt-in exercise, not ordinary planning (`protocol/app/engineering-pilot.md:3-9`). General rules belong in protocol, while the guide describes behavior; avoid a second overlapping gate and keep each rule in one file (`CONTRIBUTING.md:14-19`, `protocol/AGENTS.md:22-25`, `protocol/app/AGENTS.md:27-29`). Any ordinary guidance must reconcile the pilot's explicit restriction that non-opted-in features never read that playbook and its statement that wider adoption is a separate decision (`protocol/app/engineering-pilot.md:3-8`, `protocol/app/engineering-pilot.md:72-74`).

## Not checked

Runtime implementation, other historical pilots, full map-covered runtime paths, and actual trial execution were not examined; no tests were run.
