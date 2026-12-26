# Multi-repo projects

A multi-repo project brings repositories together for work that crosses them.

### What is a multi-repo project?

It is a project with at least two distinct Git repositories, folders with version history, each with a distinct GitHub origin, the remote address of its source. Each has an alias, a short name, and one is the primary repository.

Source: `viewer/app/multi-repo.js:21`, `viewer/app/multi-repo.js:28`, `viewer/app/multi-repo.js:31`, `machine/lib/multi-repo.js:36`, `machine/lib/multi-repo.js:37`

### How do I start work across repositories?

Start a thread in a multi-repo project to work across its repositories. Create or choose one on the New thread screen, then start a thread in it. The thread works in a workspace with a checkout, or working copy, of each repository; plan files live in the primary repository. Every repository in a round shares the same branch name; a new round moves all members together.

Source: `viewer/pages/new.html:61`, `viewer/pages/new.js:59`, `viewer/pages/new.js:325`, `protocol/app/lead.md:74-75`

### How many pull requests does a thread make?

It opens one pull request, a proposed change for review, for each repository with commits, or saved changes, ahead of its default branch. Untouched repositories get none; the pull requests are checked together.

Source: `protocol/app/lead.md:1303-1309`

### Can I export a multi-repo thread?

No. Handoff export is not supported for multi-repo threads. A single-repository thread can use [handoffs](handoffs.md) at a suitable stopping point. Multi-repo threads load project tools only from the primary repository.

Source: `viewer/app/handoff.js:395`, `viewer/app/handoff.js:192`, `viewer/pages/project-tools.js:158`
