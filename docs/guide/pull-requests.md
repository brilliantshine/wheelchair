# Pull requests

A pull request proposes the thread's changes for merging into the project. The done card, a box reporting finished work, links to it.

### How many pull requests does a thread make?

A thread normally makes one pull request; in a multi-repository project it makes one per changed repository and none for untouched repositories. The lead, the agent running the thread and talking to you, waits until GitHub reports the pull request ready to merge before posting done. The lead never merges it.

Source: `protocol/app/lead.md:554`, `protocol/app/lead.md:556`, `protocol/app/lead.md:738`, `protocol/app/lead.md:742`, `protocol/app/lead.md:757`

### How do I turn on automatic merging?

In Settings, turn **Merge pull requests when done** On; it defaults to Off. While it is On, **Delete the branch after merging** appears as a separate choice. A branch is the thread's separate line of changes. If selected, deletion is attempted only after the app merges and only when GitHub identifies the repository holding the branch; the thread keeps its local copy.

Source: `viewer/app/settings.js:355`, `viewer/pages/settings.js:1374`, `viewer/pages/settings.js:1375`, `viewer/pages/settings.js:1377`, `viewer/app/auto-merge.js:99`, `viewer/app/auto-merge.js:168`

### When does the app try to merge?

The app considers merging after a check card, the **Check it yourself** result, for the current done card. It quietly does nothing if the setting is off, the thread is an assistant or project-lead thread, verification is quick or skip, the check is for an older commit than done, the pull request is the thread's own target pull request, that commit has already been tried, or a check step is broken. Quick and skip pull requests are left for you to merge. It also stops quietly if GitHub says the pull request is already merged or closed, or if the setting is switched off while it waits.

Source: `viewer/app/cards.js:358`, `viewer/app/assistant.js:7`, `viewer/app/auto-merge.js:27`, `viewer/app/auto-merge.js:30`, `viewer/app/auto-merge.js:31`, `viewer/app/auto-merge.js:33`, `viewer/app/auto-merge.js:34`, `viewer/app/auto-merge.js:67`, `viewer/app/auto-merge.js:68`, `viewer/app/auto-merge.js:86`

### When does the app tell me it cannot merge automatically?

The app posts **Not merged automatically** if the thread was imported from another machine, any done card anywhere in the thread lacks a recorded passing check, or no Check it yourself step could be tried by an agent. It also reports GitHub requirements or merge failures; you can merge the open pull request yourself.

Source: `viewer/app/auto-merge.js:19`, `viewer/app/auto-merge.js:37`, `viewer/app/auto-merge.js:38`, `viewer/app/auto-merge.js:39`, `viewer/app/auto-merge.js:42`, `viewer/app/auto-merge.js:108`

### What does the app wait for on GitHub?

For a single pull request, the app checks GitHub for up to two minutes, polling every 20 seconds while GitHub is still working out whether it can merge or cannot be reached. Conflicts, a branch behind its base, failing or blocked checks, a mismatched branch, base or commit, or other GitHub requirements stop the attempt immediately. Even a blocked pull request with no failing checks is not ready for automatic merging. A notice explains why it stopped.

When ready, the app asks GitHub to make a merge commit that combines the changes, pinned to the exact commit on the done card. If the merge request times out after 60 seconds, check GitHub for the outcome.

Source: `viewer/app/auto-merge.js:10`, `viewer/app/auto-merge.js:14`, `viewer/app/auto-merge.js:65`, `viewer/app/auto-merge.js:75`, `viewer/app/auto-merge.js:79`, `viewer/app/auto-merge.js:81`, `viewer/app/auto-merge.js:90`, `viewer/app/auto-merge.js:93`, `viewer/app/pr-gate.js:11`, `viewer/app/pr-gate.js:26`, `viewer/app/auto-merge.js:108`

### What happens when a project has several pull requests?

The app reads all pull requests once, without waiting for GitHub to finish its checks, before merging any pending ones. If one is not ready, the whole set stops. Otherwise it merges pending pull requests in order. If GitHub refuses one, earlier ones may already be merged; **Not merged automatically** lists confirmed merges and remaining pull requests.

Switching the setting off or changing the done card stops further merges; if some already merged, a notice lists the rest. If the app restarts mid-merge, it checks GitHub, records confirmed merges and reports the remaining pull requests rather than resuming them. See [multi-repo projects](multi-repo.md).

Source: `viewer/app/auto-merge.js:126`, `viewer/app/auto-merge.js:140`, `viewer/app/auto-merge.js:147`, `viewer/app/auto-merge.js:150`, `viewer/app/auto-merge.js:153`, `viewer/app/auto-merge.js:156`, `viewer/app/auto-merge.js:175`, `viewer/app/auto-merge.js:181`, `viewer/app/auto-merge.js:183`, `viewer/app/auto-merge.js:186`, `viewer/app/hub.js:101`

### What if I find a problem after done?

Tell the lead in the same thread. While the pull request is open, the lead can fix and check the problem on the same branch; if parallel workers, agents implementing tasks, are needed, it offers a follow-up instead. After merge, the fix becomes a stub, a saved starting point for another thread. If the pull request is closed without merging, the lead leaves it unchanged and can create a stub if you ask. With several repositories, the result depends on which affected pull requests are open, merged or closed. See [stubs](stubs.md).

Source: `protocol/app/lead.md:574`, `protocol/app/lead.md:578`, `protocol/app/lead.md:584`, `protocol/app/lead.md:586`, `protocol/app/lead.md:590`
