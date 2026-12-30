# Review and verification

Plan review examines the design before building. Verification checks the built work against the request and plan.

### How is a plan reviewed?

Fresh reviewers, agents who examine a plan for problems, examine the plan before building for whether it serves the request and whether its design will work. These agents read it without the conversation. Under Settings → **Reviewers and checkers**, **Mix families** uses two reviewers from different AI makers, such as Claude and GPT, when available; if both land on the same maker, each still takes one perspective. A single maker uses one reviewer for both. Before any round completes, reviewers examine the whole plan; once a round completes, later rounds examine what changed since the last completed review and how those changes interact with the rest of the plan, without re-reviewing unrelated settled parts.

The lead, the agent running the thread and talking to you, assesses findings. A round passes when the lead agrees with no finding serious enough to block the plan or require major changes, and no user decision remains open. Each round of work has a hard total of at most eight numbered review rounds (1 through 8). While rounds remain, after three triaged rounds without a clean result since your last decision, the soft check-in still lets you continue or discuss the objections. If the eighth round finishes clean and the candidate still preserves the reviewed scope and expected results, it goes straight to normal approval. **Move to build** is used at the eight-round limit only if another review round would otherwise be needed: no ninth round starts, the lead resolves any remaining design defects or forks with you (or offers a split, replacement thread, or pause), and once the design is safe to build offers **Move to build** or pause. Choosing **Move to build** carries any open implementation timing or behavior checks into **Check Once Built** for the build to validate, then still runs the **Ready** check and posts a separate **Start building** approval card before anything builds. A card is a box in the thread with buttons you press.

Source: `viewer/pages/settings.js:1338`, `protocol/app/lead.md:679`, `protocol/app/lead.md:712-741`, `protocol/app/lead.md:794-801`, `protocol/app/lead.md:858-864`, `protocol/app/lead.md:883-910`, `protocol/app/lead.md:924-954`, `protocol/app/reviewer.md:41-53`

Plan reviewers also check that the plan has an Owners list for new rules and saved state and does not prescribe shortcuts.

Source: `protocol/app/reviewer.md:35-36`, `protocol/templates/PLAN.md:46-47`

### What do full quick and skip verification mean?

**Full** checks the work against the plan or request and runs the project’s full test suite where required. A project full run is the project’s prescribed whole-suite test run. **Quick** uses a verifier, an agent that checks the work, for the main behavior and targeted checks, without the full run or exhaustive edge and regression checks. **Skip** starts no verifier or full run; planned-build task checks and assigned or integrated **Check Once Built** build checks still run.

For quick to be recorded as passed, a passing result must name the checked commit, the done version, the commit reported as finished, may differ only in plan documents, and no surviving gap may have been pushed as it is. Otherwise the done card, the box reporting finished work, explains the limitation. Quick and skip normally omit Check it yourself and are left for you to merge.

Source: `protocol/app/lead.md:316-330`, `protocol/app/lead.md:332-338`, `protocol/app/verifier.md:6`, `protocol/app/verifier.md:140-148`, `protocol/app/verifier.md:197-203`, `protocol/app/sub-lead.md:92-98`, `protocol/app/sub-lead.md:301-329`, `protocol/app/lead.md:94-96`, `viewer/app/auto-merge.js:39`

For a fix, the checker reads the cause note and checks that it names the cause and the fix removes it. For changes it checks for four shortcuts: duplicate rules, logic in the wrong owner, bug-dodging special cases, and retries or fallbacks that hide project failures. It also checks new rules against the Owners list. Quick applies the same cause check but looks for shortcuts and owners only in the diff; Skip has no checker. Approved labelled stopgaps are exempt.

Source: `protocol/app/realism.md:49-61`, `protocol/app/verifier.md:50-54`, `protocol/app/verifier.md:141-146`, `protocol/app/lead.md:446-449`

### Does a docs or prompt fix run the full test suite again?

On **Full**, a project that offers a reuse check, as wheelchair does, can carry an earlier passing full run forward when only eligible documentation or prompt text has changed. Examples include a README, the guide, plan notes, contributor instructions and agent prompts. The comparison starts at the commit the full run tested and ends at the exact commit about to be pushed. The verifier runs the focused tests that read the changed files. If the lead makes another edit that selects a focused test, a verifier runs the focused checks again on the final commit. An identical test failure on the thread's starting branch is recorded and counts toward coverage. The test summary says which commit had the full run and which checks ran later.

Changes to code, tests, test data, settings the program reads, or documents that tests run or load as data take the normal path: verification, then a full run where required. So does a missing, incomplete or failed record of the earlier run. Projects without a reuse check keep the earlier rule, and Quick and Skip are unchanged.

For a planned feature, the lead checks this again after marking the plan done and before pushing, meaning uploading the commits for the pull request. With several repositories, every changed one passes before any is first pushed. A failed check holds the push. After two fix attempts you choose whether to push as it is or leave it unpublished. A restarted lead reuses a run only if it can still find its saved results.

Source: `AGENTS.md:86`, `AGENTS.md:92`, `AGENTS.md:95`, `test-support/pick-tests.js:35-49`, `protocol/app/repo-law.md:112-117`, `protocol/app/repo-law.md:119-150`, `protocol/app/repo-law.md:152-180`, `protocol/app/lead.md:1045-1060`, `protocol/app/verifier.md:87-88`

### What happens when verification finds a gap?

The build team records repair tasks in the plan before starting workers, fixes gaps and checks again, recording repair attempts in the plan. Verify progress stays visible while repairs run. A gap surviving two fix attempts comes to you for a decision. In lighter plan modes suitable hardening can be deferred, but failed required validation and items you pulled back must be fixed; the done card identifies work pushed as it is.

Source: `protocol/app/sub-lead.md:189-199`, `protocol/app/sub-lead.md:422-430`, `protocol/app/sub-lead.md:449-467`, `protocol/app/lead.md:1011-1027`, `protocol/app/lead.md:1130`

### What happens if a verifier report is missing?

The build owner checks the private comparison status and reconciles the exact verifier attempt. The original round owner can replace an unresolved check in its slot after its evidence is protected and any live verifier is confirmed stopped. After a build owner handoff, the current owner protects the earlier evidence and runs the eligible checks in a fresh round at the current revision. Normal verification and coverage gates still apply.

A recovered historical report remains private in its original round. After its matching receipt, the current authorized owner can open it from build status, including after another handoff. It can inform the new check but cannot count as a result for the fresh round; no historical session notification is sent.

Source: `protocol/app/sub-lead.md:499-534`

### What is Check it yourself?

Check it yourself is a check card giving you steps to try, expected results and how to pick up the change. For full verification, an agent normally tries the steps on the exact version before Done, while a Post-verification card shows progress and offers **Skip**. Once finished, the Done card appears, followed by the check card, which says what matched, was not tried or appeared broken. **Fix it now** asks the lead to address a broken step on the checked version. If the pull request has merged, choose whether to keep going here in a new round or open a new thread. Quick and skip verification normally omit the check.

Source: `protocol/app/lead.md:94-96`, `protocol/app/lead.md:1190-1195`, `protocol/app/lead.md:1209-1215`, `protocol/app/cards-lead.md:267-270`, `protocol/app/cards-lead.md:273-281`, `viewer/pages/thread/cards-finish.js:183-190`, `viewer/pages/thread/cards.js:78`

### How do I skip post-verification?

Click **Skip** on the running Post-verification card to stop the agent trying the steps. The lead can post Done without waiting for the check. In a package, a check for reopened work keeps that part open after Resolve or Skip until the replacement Done is accepted. If you drop the reopened work, the member lead can withdraw the newer unbound check. The card keeps its **Finished** or **Skipped** label and shows the withdrawal reason. Skipping omits the check card used for auto-merge, leaving the pull request for you to merge.

Source: `viewer/pages/thread/cards-finish.js:183-196`, `viewer/pages/thread/cards.js:78`, `protocol/app/lead.md:1199-1207`, `viewer/app/package-completion.js:57-78`, `viewer/app/card.js:478-497`, `viewer/app/auto-merge.js:36-40`

### How do I audit a project's test suite or set up test caching?

Ask a thread lead (to audit and rework a repo) or the project lead (for a read-only audit and Board ideas) to audit the project's test suite or adopt wheelchair's testing standard. They follow `protocol/testing.md`: run `node <root>/test-support/test-audit.js --repo .` for an instant inventory of slow patterns, measure real suite timings, rank the highest-impact cleanups, add `### Test hygiene` rules to `CONTRIBUTING.md`, and optionally wire `wheelchair-tests.json` with `node <root>/test-support/cached-run.js --repo . --suite <name>` for content-addressed and V8 executed-code test caching across threads.

Source: `protocol/testing.md:1-189`, `test-support/test-audit.js:1-315`, `test-support/cached-run.js:1-460`, `protocol/app/lead.md:20`, `protocol/app/project-lead.md:87`
