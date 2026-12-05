# Pull requests

A pull request proposes the thread's changes for merging into the project. The done card, a box reporting finished work, links to it.

### How many pull requests does a thread make?

A thread normally makes one pull request; in a multi-repository project it makes one per changed repository and none for untouched repositories. The lead, the agent running the thread and talking to you, waits until GitHub reports the pull request ready to merge before posting done. The lead considers a blocked pull request ready if no check has failed or is pending, even if a review is still needed. Its readiness wait has a 30-minute window; the lead never merges the pull request. When no checks have appeared, each project’s **PR checks wait** setting controls the extra wait: **Auto** waits five minutes if the repository has files in `.github/workflows` or CI was previously seen on it. On the Projects page you can choose **Wait 5 min** or **No wait** instead.

Source: `protocol/app/lead.md:574`, `protocol/app/lead.md:576`, `protocol/app/lead.md:801`, `protocol/app/lead.md:805`, `protocol/app/lead.md:823`, `protocol/app/lead.md:838`, `protocol/app/lead.md:842`, `protocol/app/lead.md:843`, `viewer/pages/projects.html:117-119`

### How do I turn on automatic merging?

In Settings, turn **Merge pull requests when done** On; it defaults to Off. While it is On, **Delete the branch after merging** appears as a separate choice. It applies to pull requests checked after you turn it on, not earlier checks. A branch is the thread's separate line of changes. If selected, deletion is attempted only after the app merges and only when GitHub identifies the repository holding the branch; the thread keeps its local copy.

Source: `viewer/app/settings.js:407`, `viewer/pages/settings.js:1368`, `viewer/pages/settings.js:1397`, `viewer/pages/settings.js:1398`, `viewer/pages/settings.js:1400`, `viewer/app/auto-merge.js:100`, `viewer/app/auto-merge.js:170`

### When does the app try to merge?

The app considers merging after a check card, the **Check it yourself** result, for the current done card. It quietly does nothing if the setting is off, the thread is an assistant or project-lead thread, verification is quick or skip, there is no check card or current done card, the check and done name different commits, the pull request is the thread's target pull request (someone else’s proposed change), that commit has already been tried, or a check step is broken. Quick and skip pull requests are left for you to merge. Skipping post-verification also omits the check card, so the app does not auto-merge and leaves merging to you. It also stops quietly if the current completion is already confirmed merged, or GitHub says the pull request is already merged or closed, or if the setting is switched off while it waits.

Source: `protocol/app/lead.md:696-700`, `viewer/app/cards.js:412`, `viewer/app/assistant.js:7`, `viewer/app/auto-merge.js:27`, `viewer/app/auto-merge.js:28`, `viewer/app/auto-merge.js:29`, `viewer/app/auto-merge.js:30`, `viewer/app/auto-merge.js:31`, `viewer/app/auto-merge.js:33`, `viewer/app/auto-merge.js:34`, `viewer/app/auto-merge.js:67`, `viewer/app/auto-merge.js:68`, `viewer/app/auto-merge.js:86`, `viewer/app/auto-merge.js:67`

### When does the app tell me it cannot merge automatically?

The app posts **Not merged automatically** if the thread was imported from another machine, a done card in the thread lacks a recorded passing check (excluding retracted, replaced and pre-import done cards), or no Check it yourself step could be tried by an agent. It also reports GitHub requirements or merge failures. A held need is resolved only when its own completion is confirmed merged; a later Check for an already merged completion does not create another need. The notice says “The pull request is still open; you can merge it on GitHub” when the outcome is known.

Source: `viewer/app/auto-merge.js:18`, `viewer/app/auto-merge.js:19`, `viewer/app/auto-merge.js:37`, `viewer/app/auto-merge.js:38`, `viewer/app/auto-merge.js:39`, `viewer/app/auto-merge.js:43`, `viewer/app/auto-merge.js:108`, `viewer/app/threads.js:861`

### What does the app wait for on GitHub?

For a single pull request, the app checks GitHub for up to two minutes, polling every 20 seconds while GitHub is still working out whether it can merge or cannot be reached. Conflicts, a branch behind its base, failing, running or blocked checks, a mismatched branch, base or commit, or other GitHub requirements stop the attempt immediately. Even a blocked pull request with no failing checks is not ready for automatic merging. A notice explains why it stopped.

When ready, the app asks GitHub to make a merge commit that combines the changes, pinned to the exact commit on the done card. If the merge request times out after 60 seconds, check GitHub for the outcome.

Source: `viewer/app/auto-merge.js:10`, `viewer/app/auto-merge.js:14`, `viewer/app/auto-merge.js:65`, `viewer/app/auto-merge.js:75`, `viewer/app/auto-merge.js:79`, `viewer/app/auto-merge.js:81`, `viewer/app/auto-merge.js:90`, `viewer/app/auto-merge.js:93`, `viewer/app/pr-gate.js:11`, `viewer/app/pr-gate.js:26`, `viewer/app/pr-gate.js:28`, `viewer/app/pr-gate.js:29`, `viewer/app/auto-merge.js:108`

### What happens when a project has several pull requests?

The app reads all pull requests once, without waiting for GitHub to finish its checks, before merging any pending ones. If one is not ready, the whole set stops. Otherwise it merges pending pull requests in order. If branch deletion is enabled, it deletes a merged branch only if it still points to the merged commit. If GitHub refuses one, earlier ones may already be merged; **Not merged automatically** lists confirmed merges and remaining pull requests.

Switching the setting off or changing the done card stops further merges; if some already merged, a notice lists the rest. If the app restarts mid-merge, it checks GitHub, records confirmed merges and reports the remaining pull requests rather than resuming them. See [multi-repo projects](multi-repo.md).

Source: `viewer/app/auto-merge.js:127`, `viewer/app/auto-merge.js:142`, `viewer/app/auto-merge.js:149`, `viewer/app/auto-merge.js:152`, `viewer/app/auto-merge.js:155`, `viewer/app/auto-merge.js:159`, `viewer/app/auto-merge.js:170`, `viewer/app/auto-merge.js:177`, `viewer/app/auto-merge.js:183`, `viewer/app/auto-merge.js:185`, `viewer/app/auto-merge.js:188`, `viewer/app/hub.js:105`

### What if I find a problem after done?

Tell the lead in the same thread. While the pull request is open, the lead can fix and check the problem on the same branch; if parallel workers, agents implementing tasks, are needed, it offers a follow-up instead. After merge, the fix becomes a stub, a saved starting point for another thread. If the pull request is closed without merging, the lead leaves it unchanged and can create a stub if you ask. With several repositories, the result depends on which affected pull requests are open, merged or closed. See [stubs](stubs.md).

Source: `protocol/app/lead.md:594`, `protocol/app/lead.md:604`, `protocol/app/lead.md:605`, `protocol/app/lead.md:606`, `protocol/app/lead.md:607`
