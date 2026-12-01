# Threads

A thread is a place to describe work and follow it through to a pull request, a proposal to merge changes. Its lead is the agent that runs the thread and talks to you.

### What is a thread?

A thread has its own worktree, a separate checkout of the project, and branch, a separate line of changes. Choose a project and machine and describe your request. A project with several repositories has a checkout for each; see [multi-repo projects](multi-repo.md).

Source: `machine/service.js:764`, `viewer/pages/new.html:19`, `viewer/pages/new.html:21`, `viewer/pages/new.html:42`, `protocol/app/repo-law.md:3`

### How does the lead choose between a small fix and a planned feature?

The lead chooses based on the size and nature of the work. A small fix usually touches a couple of files and has nothing to divide among agents; the lead makes it without plan documents and checks it at the chosen verification level. Bigger work gets a card, a box with buttons, offering **Take it into planning** or **Keep talking first**.

Source: `protocol/app/lead.md:201`, `protocol/app/lead.md:223`

### What happens when a feature goes into planning?

You agree on the idea, answer design questions, review the plan and decide when to start building. A mapper, an agent that examines the project, investigates while you discuss the idea; the lead confirms the goal before design questions. Independent reviewers examine the plan, and you can discuss objections before pressing **Start building**. A sub-lead, an agent coordinating the build, directs workers, agents that implement tasks; the result is checked and the lead opens a pull request. See [plan modes](plan-modes.md), [review and verification](review-and-verification.md), and [pull requests](pull-requests.md).

Source: `protocol/app/lead.md:262`, `protocol/app/lead.md:275`, `protocol/app/lead.md:285`, `protocol/app/lead.md:362`, `protocol/app/lead.md:483`, `protocol/app/lead.md:493`, `protocol/app/lead.md:510`, `protocol/app/lead.md:552`

### How do I find my way around the app?

The top bar's **Needs you** gathers open questions, needs, approvals, merged notices, reach and permit cards across threads. Reach and permit cards ask for permission to contact another lead or push to another person's pull request. The planning offer and **Run a command as root** requests appear only in their thread; see [cards](cards.md) and [sudo](sudo.md).

Select text in a lead's message and choose **Ask about this**, **Say it simpler**, or **Draw it**, or use **Ask about this message**, to open an aside, a side conversation. **This changes my answer** drafts what you settled for you to edit and press **Send**; **Done, back to …** closes it without sending. The Files list includes pictures; **Open full size** opens one on its own page. See [asides and pictures](asides-diagrams-mockups.md).

On screens narrower than 900px, the header's **⋯** menu holds **Open in terminal**, **Verification**, **Agents**, **Export** and **Archive** when available. An amber dot marks the menu when Verification is Quick or Skip. The header's **Files** button opens a scrollable sheet. On desktop, the actions stay inline and Files stays in the right-hand sidebar.

A project's **Work** tab lists features by stage; **Settings** holds its verification default and Project tools, and the project page lists machines. **Agents** lists sessions and opens their browser terminals. See [projects and tools](projects-and-tools.md) and [agents](agents-and-models.md).

Source: `viewer/pages/nav.js:100`, `viewer/pages/projects.js:16`, `viewer/app/views.js:147`, `viewer/pages/thread.js:1770`, `viewer/pages/thread.js:374`, `viewer/pages/thread.js:379`, `viewer/pages/thread.js:439`, `viewer/pages/thread.js:446`, `viewer/pages/thread.js:449`, `viewer/pages/thread.js:460`, `viewer/pages/thread.js:472`, `viewer/pages/thread.js:601`, `viewer/pages/thread.html:72`, `viewer/pages/thread.css:256`, `viewer/pages/thread.css:258`, `viewer/pages/thread.css:281`, `viewer/pages/thread.css:320`, `viewer/pages/aside.js:63`, `viewer/pages/aside.js:68`, `viewer/pages/aside.js:84`, `viewer/pages/aside.js:96`, `viewer/pages/thread.js:804`, `viewer/pages/projects.html:36`, `viewer/pages/projects.html:43`, `viewer/pages/agents.js:160`, `viewer/pages/agents.js:176`, `viewer/pages/agents.js:254`, `viewer/pages/agents.js:34`, `viewer/pages/projects.html:87`, `viewer/pages/projects.js:275`

### Does the thread list remember collapsed packages?

Yes. When you collapse a package group in the thread list, it stays collapsed when you reload in that browser. Each browser remembers its own choices.

Source: `viewer/pages/threads.js:22`, `viewer/pages/threads.js:108`

### What files does a planned feature leave behind?

The feature's records live under `docs/plans/<slug>/` in the project:

| File | What it holds |
|---|---|
| `MAP.md` | How the code works today, with file and line evidence and what was not checked |
| `IDEA.md` | The plain-language goal and non-goals, confirmed before design questions |
| `PLAN.md` | Open questions, decisions, specification, review rounds and implementation tasks |
| `artifacts/` | Pictures drawn during planning |
| `COMPLETION.md`, `REMEDIATION-N.md` | What was built with evidence, and each verification repair loop |

The `status:` in `PLAN.md` tracks `planning → ready-for-review → approved → implementing → verifying → done`. With verification set to skip, it goes directly from `implementing` to `done`.

Source: `protocol/app/mapper.md:43`, `protocol/app/mapper.md:61`, `protocol/app/mapper.md:62`, `protocol/templates/IDEA.md:10`, `protocol/templates/IDEA.md:31`, `protocol/app/lead.md:275`, `protocol/templates/PLAN.md:16`, `protocol/templates/PLAN.md:38`, `protocol/templates/PLAN.md:48`, `protocol/templates/PLAN.md:87`, `protocol/templates/PLAN.md:124`, `protocol/app/lead.md:1152`, `protocol/app/sub-lead.md:267`, `protocol/app/sub-lead.md:269`, `protocol/app/sub-lead.md:366`, `protocol/app/lead.md:280`, `protocol/app/lead.md:302`, `protocol/app/lead.md:478`, `protocol/app/lead.md:513`, `protocol/app/sub-lead.md:272`, `protocol/app/lead.md:552`, `protocol/app/lead.md:176`, `protocol/app/sub-lead.md:247`

### What if the lead stops or I am finished with a thread?

When the lead is no longer live and the thread is eligible, **Restart lead** starts a replacement that picks up from the plan files and thread context. **Archive** stops the thread’s sessions and removes it from active lists. For ordinary worktrees, it attempts to commit changes, including a merge in progress, then removes the worktree if clean. It keeps worktrees with a rebase in progress or where a commit, status check or removal fails. A verifier’s separate checkout with changes is kept without committing them. A pending session or rebase can prevent archive from finishing; retry after resolving it.

Source: `viewer/pages/thread.js:952`, `viewer/pages/thread.js:945`, `protocol/app/lead.md:1077`, `viewer/pages/thread.js:472`, `viewer/app/threads.js:285`, `viewer/app/threads.js:289`, `viewer/app/threads.js:294`, `viewer/app/threads.js:312`, `viewer/pages/projects.js:564`, `machine/service.js:1770`, `machine/service.js:1787`, `machine/service.js:1792`, `machine/service.js:1802`, `machine/service.js:1807`, `machine/service.js:1810`
