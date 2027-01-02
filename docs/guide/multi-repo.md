# Multi-repo projects

A multi-repo project brings repositories together for work that crosses them.

### What is a multi-repo project?

It is a project with at least two distinct Git repositories, folders with version history, each with a distinct GitHub origin, the remote address of its source. Each has an alias, a short name, and one is the primary repository.

Source: `viewer/app/multi-repo.js:21`, `viewer/app/multi-repo.js:28`, `viewer/app/multi-repo.js:31`, `machine/lib/multi-repo.js:36`, `machine/lib/multi-repo.js:37`

### How do I start work across repositories?

Start a thread in a multi-repo project to work across its repositories. Create or choose one on the New thread screen, then start a thread in it. The thread works in a workspace with a checkout, or working copy, of each repository; plan files live in the primary repository. Every repository in a round shares the same branch name; a new round moves all members together.

Source: `viewer/pages/new.html:71`, `viewer/pages/multi-repo-sheet.js:58`, `viewer/pages/new.js:26`, `protocol/app/lead.md:76-77`

### How many pull requests does a thread make?

It opens one pull request, a proposed change for review, for each repository with commits, or saved changes, ahead of its starting branch. Untouched repositories get none; the pull requests are checked together.

Source: `protocol/app/lead.md:1344-1350`, `protocol/app/lead.md:1344`, `machine/lib/multi-repo.js:56-68`

### Which branch does each repository start from?

Each repository has its own choice. New thread shows one **Start from** list per repository, and each pull request merges into that repository's branch. **Projects → Settings → Starting branch** has a row per repository, and branches are created one repository at a time. A follow-up matches its parent's branches repository by repository.

If a branch is missing when the thread starts, the message names the repository. A running thread moves one repository at a time: tell the lead which repository and branch. Merged repositories keep their branch. A new round can name a different branch for any repository.

Source: `viewer/pages/new.js:109-125`, `viewer/app/threads.js:97-122`, `viewer/pages/projects.js:895-925`, `machine/lib/branches.js:27-29`, `protocol/app/lead.md:105-107`, `protocol/app/lead.md:116`, `protocol/app/lead.md:129`

### Can I export a multi-repo thread?

No. Handoff export is not supported for multi-repo threads. A single-repository thread can use [handoffs](handoffs.md) at a suitable stopping point. Multi-repo threads load project tools only from the primary repository.

Source: `viewer/app/handoff.js:613`, `viewer/app/handoff.js:212`, `viewer/pages/project-tools.js:158`
