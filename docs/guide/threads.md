# Threads

A thread is a place to describe work and follow it through to a pull request, a proposal to merge changes. Its lead is the agent that runs the thread and talks to you.

### What is a thread?

A thread has its own worktree, a separate checkout of the project, and branch, a separate line of changes. Choose a project and machine and describe your request. A project with several repositories has a checkout for each; see [multi-repo projects](multi-repo.md).

Source: `machine/service.js:777`, `viewer/pages/new.html:19`, `viewer/pages/new.html:21`, `viewer/pages/new.html:42`, `protocol/app/repo-law.md:3`

### How does the lead choose between a small fix and a planned feature?

The lead chooses based on the size and nature of the work. A small fix usually touches a couple of files and has nothing to divide among agents; the lead makes it without plan documents and checks it at the chosen verification level. Bigger work gets a card, a box with buttons, offering **Take it into planning** or **Keep talking first**.

Source: `protocol/app/lead.md:201`, `protocol/app/lead.md:223`

### What happens when a feature goes into planning?

You agree on the idea, answer design questions, review the plan and decide when to start building. A mapper, an agent that examines the project, investigates while you discuss the idea; the lead confirms the goal before design questions. Independent reviewers examine the plan, and you can discuss objections before pressing **Start building**. A sub-lead, an agent coordinating the build, directs workers, agents that implement tasks; the result is checked and the lead opens a pull request. See [plan modes](plan-modes.md), [review and verification](review-and-verification.md), and [pull requests](pull-requests.md).

Source: `protocol/app/lead.md:277`, `protocol/app/lead.md:292`, `protocol/app/lead.md:302`, `protocol/app/lead.md:379`, `protocol/app/lead.md:500`, `protocol/app/lead.md:510`, `protocol/app/lead.md:527`, `protocol/app/lead.md:571`

### How do I find my way around the app?

The top bar's **Needs you** gathers open questions, needs, approvals, merged notices, reach and permit cards, and waiting or unconfirmed-start **Run a command** cards across threads. Reach and permit cards ask for permission to contact another lead or push to another person's pull request. The planning offer and **Run a command as root** requests appear only in their thread; see [cards](cards.md) and [sudo](sudo.md).

Select text in a lead's message and choose **Ask about this**, **Say it simpler**, or **Draw it**, or use **Ask about this message**, to open an aside, a side conversation. **This changes my answer** drafts what you settled for you to edit and press **Send**; **Done, back to …** closes it without sending. The Files list includes pictures; **Open full size** opens one on its own page. See [asides and pictures](asides-diagrams-mockups.md).

On screens narrower than 900px, the header's **⋯** menu holds **Open in terminal**, **Verification**, **Agents**, **Export** and **Archive** when available. An amber dot marks the menu when Verification is Quick or Skip. The header's **Files** button opens a scrollable sheet. On desktop (900px and wider), the actions stay inline and Files stays in the right-hand sidebar. Hover a vertical divider edge to reveal a tab you can click to hide the thread list or Files panel; once hidden, hover the outer edge of the screen to reveal the tab and show it again.

A project's **Work** tab lists features by stage; **Settings** holds its verification default and Tools, and the project page lists machines. **Agents** lists sessions and opens their browser terminals. See [projects and tools](projects-and-tools.md) and [agents](agents-and-models.md).

Source: `viewer/pages/thread.html:23`, `viewer/pages/thread.html:81`, `viewer/pages/thread.css:527`, `viewer/pages/thread.css:535`, `viewer/pages/thread.css:536`, `viewer/pages/thread.css:537`, `viewer/pages/thread.css:538`, `viewer/pages/thread.css:550`, `viewer/pages/thread.js:83`, `viewer/pages/thread.js:84`, `viewer/pages/thread.js:94`, `viewer/pages/thread.js:95`, `viewer/pages/nav.js:100`, `viewer/pages/projects.js:16`, `viewer/app/views.js:147`, `viewer/app/views.js:148`, `viewer/pages/thread.js:388`, `viewer/pages/thread.js:393`, `viewer/pages/thread.js:453`, `viewer/pages/thread.js:460`, `viewer/pages/thread.js:463`, `viewer/pages/thread.js:474`, `viewer/pages/thread.js:486`, `viewer/pages/thread.js:615`, `viewer/pages/thread.html:90`, `viewer/pages/thread.css:256`, `viewer/pages/thread.css:258`, `viewer/pages/thread.css:281`, `viewer/pages/thread.css:320`, `viewer/pages/aside.js:63`, `viewer/pages/aside.js:68`, `viewer/pages/aside.js:84`, `viewer/pages/aside.js:96`, `viewer/pages/thread.js:818`, `viewer/pages/projects.html:36`, `viewer/pages/projects.html:43`, `viewer/pages/agents.js:159`, `viewer/pages/agents.js:177`, `viewer/pages/agents.js:271`, `viewer/pages/agents.js:34`, `viewer/pages/projects.html:87`, `viewer/pages/projects.js:277`

### How do I collapse projects, search, or sort the thread list?

Select a project header to collapse or expand its group. A collapsed header shows the number of top-level threads and packages, and an amber dot if a hidden thread, project lead, or package member needs you. Your browser remembers collapsed projects and syncs them across its tabs. Searching temporarily expands matching projects without changing your saved choices; clearing the search restores them.

Search by project name, thread or package title, or displayed status. Natural terms such as `reviewing`, `verifying`, and `needs you` work too. In Archived view, search matches project names, thread or package titles, `archived`, and displayed row statuses such as `Done` or a small-fix progress stage; it does not search live plan stages for archived threads.

Use **Sort by** to choose **Last user turn** (the default), **Creation date**, or **Project name**. Threads stay grouped by project in every mode, and your browser remembers your choice.

Source: `viewer/pages/threads.html:21`, `viewer/pages/threads.html:25`, `viewer/pages/thread.html:34`, `viewer/pages/thread.html:38`, `viewer/pages/threads.js:17`, `viewer/pages/threads.js:21`, `viewer/pages/threads.js:22`, `viewer/pages/threads.js:35`, `viewer/pages/threads.js:38`, `viewer/pages/threads.js:100`, `viewer/pages/threads.js:135`, `viewer/pages/threads.js:139`, `viewer/pages/threads.js:146`, `viewer/pages/threads.js:149`, `viewer/pages/threads.js:217`, `viewer/pages/threads.js:218`, `viewer/pages/threads.js:260`, `viewer/pages/threads.js:288`, `viewer/pages/threads.js:294`, `viewer/pages/threads.js:299`, `viewer/pages/threads.js:301`, `viewer/pages/threads.js:304`, `viewer/pages/threads.js:312`, `viewer/pages/threads.js:322`, `viewer/pages/threads.js:323`, `viewer/pages/threads.js:324`, `viewer/pages/threads.js:330`, `viewer/pages/threads.js:355`, `viewer/app/views.js:35`, `viewer/pages/app.css:356`

### Does the thread list remember collapsed packages?

Yes. When you collapse a package group in the thread list, it stays collapsed when you reload in that browser. Each browser remembers its own choices.

Source: `viewer/pages/threads.js:53`, `viewer/pages/threads.js:158`

### Can I resize the sidebars on desktop?

Yes. On screens 900px and wider, drag the inner edge of the thread list or the right-hand Files sidebar with the mouse to resize it, or focus the divider and use Left/Right arrows. Double-click the divider (or press Home) to reset it to its default width. Each browser remembers your chosen widths.

Source: `viewer/pages/threads.js:444`, `viewer/pages/thread.js:2424`, `viewer/pages/app.css:112`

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

Source: `protocol/app/mapper.md:43`, `protocol/app/mapper.md:61`, `protocol/app/mapper.md:62`, `protocol/templates/IDEA.md:10`, `protocol/templates/IDEA.md:31`, `protocol/app/lead.md:292`, `protocol/templates/PLAN.md:16`, `protocol/templates/PLAN.md:38`, `protocol/templates/PLAN.md:48`, `protocol/templates/PLAN.md:87`, `protocol/templates/PLAN.md:124`, `protocol/app/lead.md:1191`, `protocol/app/sub-lead.md:284`, `protocol/app/sub-lead.md:286`, `protocol/app/sub-lead.md:383`, `protocol/app/lead.md:297`, `protocol/app/lead.md:319`, `protocol/app/lead.md:495`, `protocol/app/lead.md:530`, `protocol/app/sub-lead.md:289`, `protocol/app/lead.md:571`, `protocol/app/lead.md:176`, `protocol/app/sub-lead.md:264`

### What if the lead stops or I am finished with a thread?

When the lead is no longer live and the thread is eligible, **Restart lead** starts a replacement that picks up from the plan files and thread context. **Archive** stops the thread’s sessions and removes it from active lists. For ordinary worktrees, it attempts to commit changes, including a merge in progress, then removes the worktree if clean. It keeps worktrees with a rebase in progress or where a commit, status check or removal fails. Stopping a verifier force-removes its separate checkout without committing changes. A pending session or rebase can prevent archive from finishing; retry after resolving it. **Archive** is refused while a **Run a command** card is running or might still be starting (within 11 minutes of its latest Run attempt), leaving the thread unchanged until it finishes or its state is confirmed.

Source: `viewer/pages/thread.js:982`, `viewer/pages/thread.js:914`, `protocol/app/lead.md:1115`, `viewer/pages/thread.js:502`, `viewer/app/threads.js:276`, `viewer/app/threads.js:278`, `protocol/app/lead.md:1253`, `viewer/app/threads.js:286`, `viewer/app/threads.js:308`, `viewer/app/threads.js:321`, `viewer/app/threads.js:335`, `viewer/app/threads.js:342`, `viewer/pages/threads.js:217`, `viewer/app/views.js:35`, `machine/service.js:1725`, `machine/service.js:1727`, `machine/service.js:1730`, `machine/service.js:1791`, `machine/service.js:1813`, `machine/service.js:1816`, `machine/service.js:1820`, `machine/service.js:1825`, `machine/service.js:1828`, `machine/service.js:1831`
