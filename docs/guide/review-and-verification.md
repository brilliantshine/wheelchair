# Review and verification

Plan review examines the design before building. Verification checks the built work against the request and plan.

### How is a plan reviewed?

Fresh reviewers, agents who examine a plan for problems, examine the plan before building for whether it serves the request and whether its design will work. These agents read it without the conversation. Under Settings → **Reviewers and checkers**, **Mix families** uses two reviewers from different AI makers, such as Claude and GPT, when available; if both land on the same maker, each still takes one perspective. A single maker uses one reviewer for both. Before any round completes, reviewers examine the whole plan; once a round completes, later rounds examine what changed since the last completed review and how those changes interact with the rest of the plan, without re-reviewing unrelated settled parts.

The lead, the agent running the thread and talking to you, assesses findings. A round passes when the lead agrees with no finding serious enough to block the plan or require major changes, and no user decision remains open. A thread has a hard total of at most eight numbered review rounds (1 through 8). While rounds remain, after three triaged rounds without a clean result since your last decision, the soft check-in still lets you continue or discuss the objections. If the eighth round finishes clean and the candidate still preserves the reviewed scope and expected results, it goes straight to normal approval. **Move to build** is used at the eight-round limit only if another review round would otherwise be needed: no ninth round starts, the lead resolves any remaining design defects or forks with you (or offers a split, replacement thread, or pause), and once the design is safe to build offers **Move to build** or pause. Choosing **Move to build** carries any open implementation timing or behavior checks into **Check Once Built** for the build to validate, then still runs the **Ready** check and posts a separate **Start building** approval card before anything builds. A card is a box in the thread with buttons you press.

Source: `viewer/pages/settings.js:1244`, `protocol/app/lead.md:444-447`, `protocol/app/lead.md:481-510`, `protocol/app/lead.md:563-570`, `protocol/app/lead.md:629-635`, `protocol/app/lead.md:654-682`, `protocol/app/lead.md:696-718`, `protocol/app/reviewer.md:39-51`

### What do full quick and skip verification mean?

**Full** checks the work against the plan or request and runs the project’s full test suite where required. A project full run is the project’s prescribed whole-suite test run. **Quick** uses a verifier, an agent that checks the work, for the main behavior and targeted checks, without the full run or exhaustive edge and regression checks. **Skip** starts no verifier or full run; planned-build task checks and assigned or integrated **Check Once Built** build checks still run.

For quick to be recorded as passed, a passing result must name the checked commit, the done version, the commit reported as finished, may differ only in plan documents, and no surviving gap may have been pushed as it is. Otherwise the done card, the box reporting finished work, explains the limitation. Quick and skip normally omit Check it yourself and are left for you to merge.

Source: `protocol/app/lead.md:226-240`, `protocol/app/lead.md:242-248`, `protocol/app/verifier.md:6`, `protocol/app/verifier.md:101`, `protocol/app/sub-lead.md:84-90`, `protocol/app/sub-lead.md:280-302`, `protocol/app/lead.md:914-917`, `viewer/app/auto-merge.js:32`

### Does a docs or prompt fix run the full test suite again?

On **Full**, a project that offers a reuse check, as wheelchair does, can carry an earlier passing full run forward when only eligible documentation or prompt text has changed. Examples include a README, the guide, plan notes, contributor instructions and agent prompts. The comparison starts at the commit the full run tested and ends at the exact commit about to be pushed. The verifier runs the focused tests that read the changed files. If the lead makes another edit that selects a focused test, a verifier runs the focused checks again on the final commit. An identical test failure on the main branch is recorded and counts toward coverage. The test summary says which commit had the full run and which checks ran later.

Changes to code, tests, test data, settings the program reads, or documents that tests run or load as data take the normal path: verification, then a full run where required. So does a missing, incomplete or failed record of the earlier run. Projects without a reuse check keep the earlier rule, and Quick and Skip are unchanged.

For a planned feature, the lead checks this again after marking the plan done and before pushing, meaning uploading the commits for the pull request. With several repositories, every changed one passes before any is first pushed. A failed check holds the push. After two fix attempts you choose whether to push as it is or leave it unpublished. A restarted lead reuses a run only if it can still find its saved results.

Source: `AGENTS.md:85`, `AGENTS.md:93`, `test-support/pick-tests.js:33-47`, `protocol/app/repo-law.md:112-117`, `protocol/app/repo-law.md:119-150`, `protocol/app/repo-law.md:152-180`, `protocol/app/lead.md:809-823`

### What happens when verification finds a gap?

The build team fixes gaps and checks again, recording repair attempts in the plan. A gap surviving two fix attempts comes to you for a decision. In lighter plan modes suitable hardening can be deferred, but failed required validation and items you pulled back must be fixed; the done card identifies work pushed as it is.

Source: `protocol/app/sub-lead.md:381-389`, `protocol/app/sub-lead.md:408-423`, `protocol/app/lead.md:774-791`, `protocol/app/lead.md:896-897`

### What is Check it yourself?

Check it yourself is a check card giving you steps to try, expected results and how to pick up the change. For full verification, an agent normally tries the steps on the exact version before Done, while a Post-verification card shows progress and offers **Skip**. Once finished, the Done card appears, followed by the check card, which says what matched, was not tried or appeared broken. **Fix it now** asks the lead to address a broken step on the checked version. If the pull request has merged, approve **Open a follow-up** to start a new thread for the issue. Quick and skip verification normally omit the check.

Source: `protocol/app/lead.md:914-917`, `protocol/app/lead.md:955-960`, `protocol/app/lead.md:974-980`, `protocol/app/lead.md:989-992`, `protocol/app/cards-lead.md:250-253`, `protocol/app/cards-lead.md:256-264`, `viewer/pages/thread.js:3380-3387`

## How do I skip post-verification?

Click **Skip** on the running Post-verification card to stop the agent trying the steps. The lead can post Done without waiting for the check. In a package, a check for reopened work keeps that part open after Resolve or Skip until the replacement Done is accepted. If you drop the reopened work, the member lead can withdraw the newer unbound check. The card keeps its **Finished** or **Skipped** label and shows the withdrawal reason. Skipping omits the check card used for auto-merge, leaving the pull request for you to merge.

Source: `viewer/pages/thread.js:3380-3393`, `protocol/app/lead.md:964-972`, `viewer/app/package-completion.js:56-77`, `viewer/app/card.js:395-414`, `viewer/app/auto-merge.js:29-33`
