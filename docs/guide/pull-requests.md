# Pull requests

A pull request proposes the thread's changes for merging into the project. The done card, a box reporting finished work, links to it.

### How many pull requests does a thread make?

A round of work normally makes one pull request; in a multi-repository project it makes one per changed repository and none for untouched repositories. The lead, the agent running the thread and talking to you, waits until GitHub reports the pull request ready to merge before posting done. The lead considers a blocked pull request ready if no check has failed or is pending, even if a review is still needed. Its readiness wait has a 30-minute window; the lead never merges the pull request. When no checks have appeared, each project’s **PR checks wait** setting controls the extra wait: **Auto** waits five minutes if the repository has files in `.github/workflows` or CI was previously seen on it. On the Projects page you can choose **Wait 5 min** or **No wait** instead.

Source: `protocol/app/lead.md:74-80`, `protocol/app/lead.md:1304-1310`, `protocol/app/lead.md:1330-1345`, `protocol/app/lead.md:1334`, `protocol/app/lead.md:1338`, `protocol/app/lead.md:1339`, `viewer/pages/projects.html:135-137`

If a failed check needs a fix, Done includes **Why it broke:**. When its cause needs its own plan, the lead asks whether to ship a labelled stopgap or open a follow-up. A follow-up stops the thread and asks you to archive it.

Source: `protocol/app/lead.md:381-401`, `protocol/app/lead.md:1298-1301`

### How do I turn on automatic merging?

In Settings, turn **Merge pull requests when done** On; it defaults to Off. While it is On, **Delete the branch after merging** appears as a separate choice. It applies to pull requests checked after you turn it on, not earlier checks. A branch is the thread's separate line of changes. If selected, deletion is attempted only after the app merges and only when GitHub identifies the repository holding the branch; the thread keeps its local copy.

Source: `viewer/app/settings.js:416`, `viewer/pages/settings.js:1472`, `viewer/pages/settings.js:1501`, `viewer/pages/settings.js:1502`, `viewer/pages/settings.js:1504`, `viewer/app/auto-merge.js:104`, `viewer/app/auto-merge.js:184`

### When does the app try to merge?

The app considers merging after a check card, the **Check it yourself** result, for the current done card. It quietly does nothing if the setting is off, the thread is an assistant or project-lead thread, verification is quick or skip, there is no check card or current done card, the check and done name different commits, the pull request is the thread's target pull request (someone else’s proposed change), that commit has already been tried, or a check step is broken. Quick and skip pull requests are left for you to merge. Skipping post-verification also omits the check card, so the app does not auto-merge and leaves merging to you. It also stops quietly if the current completion is already confirmed merged, or GitHub says the pull request is already merged or closed, or if the setting is switched off while it waits.

Source: `viewer/app/auto-merge.js:25-37`, `viewer/app/cards.js:891`, `viewer/app/auto-merge.js:29-37`, `viewer/app/auto-merge.js:71-72`, `viewer/app/auto-merge.js:90`

### When does the app tell me it cannot merge automatically?

The app posts **Not merged automatically** if the thread was imported from another machine during the current round, a done card in the current round lacks a recorded passing check (excluding retracted, replaced and pre-import done cards), or no Check it yourself step could be tried by an agent. It also reports GitHub requirements or merge failures. A confirmed merge clears held needs tied to that completion. A later Check for that completion does not create another need. An attempt that finishes after its work has been confirmed merged still records its outcome. The notice says “The pull request is still open; you can merge it on GitHub” when the outcome is known.

Source: `viewer/app/auto-merge.js:20-23`, `viewer/app/auto-merge.js:33`, `viewer/app/auto-merge.js:38-48`, `viewer/app/auto-merge.js:112`, `viewer/app/auto-merge.js:133-148`, `viewer/app/threads.js:1475-1484`

### What does the app wait for on GitHub?

For a single pull request, the app checks GitHub for up to two minutes, polling every 20 seconds while GitHub is still working out whether it can merge or cannot be reached. Conflicts, a branch behind its base, failing, running or blocked checks, a mismatched branch, base or commit, or other GitHub requirements stop the attempt immediately. Even a blocked pull request with no failing checks is not ready for automatic merging. A notice explains why it stopped.

When ready, the app asks GitHub to make a merge commit that combines the changes, pinned to the exact commit on the done card. If the merge request times out after 60 seconds, check GitHub for the outcome.

Source: `viewer/app/auto-merge.js:13`, `viewer/app/auto-merge.js:17`, `viewer/app/auto-merge.js:69`, `viewer/app/auto-merge.js:79`, `viewer/app/auto-merge.js:83`, `viewer/app/auto-merge.js:85`, `viewer/app/auto-merge.js:94`, `viewer/app/auto-merge.js:97`, `viewer/app/pr-gate.js:20`, `viewer/app/pr-gate.js:35`, `viewer/app/pr-gate.js:37`, `viewer/app/pr-gate.js:38`, `viewer/app/auto-merge.js:112`

### What happens when a project has several pull requests?

The app reads all pull requests once, without waiting for GitHub to finish its checks, before merging any pending ones. If one is not ready, the whole set stops. Otherwise it merges pending pull requests in order. If branch deletion is enabled, it deletes a merged branch only if it still points to the merged commit. If GitHub refuses one, earlier ones may already be merged; **Not merged automatically** lists confirmed merges and remaining pull requests.

Switching the setting off or changing the done card stops further merges; if some already merged, a notice lists the rest. If the app restarts mid-merge, it checks GitHub, records confirmed merges and reports the remaining pull requests rather than resuming them. See [multi-repo projects](multi-repo.md).

Source: `viewer/app/auto-merge.js:131`, `viewer/app/auto-merge.js:156`, `viewer/app/auto-merge.js:163`, `viewer/app/auto-merge.js:166`, `viewer/app/auto-merge.js:169`, `viewer/app/auto-merge.js:173`, `viewer/app/auto-merge.js:184`, `viewer/app/auto-merge.js:191`, `viewer/app/auto-merge.js:197`, `viewer/app/auto-merge.js:199`, `viewer/app/auto-merge.js:202`, `viewer/app/hub.js:160`

### What if I find a problem after done?

Tell the lead in the same thread. It can check what happened and then ask how to proceed.
While the pull request is open, it can offer an in-place fix on the same branch. If
parallel work is needed, it offers **Open a follow-up**. Once merged, choose **Keep going here**, **Open a new thread**, or **Leave it**.
**Keep going here** starts a new round in the same thread. **Open a follow-up** and **Open a new thread**
create a stub, a saved starting point for another thread. **Leave it** creates nothing. If
the pull request was closed without merging, the lead can offer an independent follow-up.
If an in-place fix misses the merge, the lead saves the fix's commits and offers
**Open a follow-up** to carry them to a new thread.
With several repositories, the lead checks which affected pull requests are open, merged
or closed. See [stubs](stubs.md).

Source: `protocol/app/lead.md:74-80`, `protocol/app/lead.md:1089-1096`, `protocol/app/lead.md:1363-1377`

A fix records its cause in the commit and Done explains **Why it broke:**. If the cause needs its own plan, choose a labelled stopgap or a follow-up; choosing the follow-up drops the in-place fix.

Source: `protocol/app/lead.md:1101-1103`, `protocol/app/lead.md:381-401`, `protocol/app/lead.md:1298-1301`
