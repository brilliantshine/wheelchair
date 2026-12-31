# How do I approach…

These starting points help you choose a workflow for a goal.

### How do I fix something small?

Start a thread and describe the fix; the lead, the agent guiding the thread, makes a small fix directly, with no plan. Pick the machine and project on New thread. The fix is checked at the thread's verification level, which defaults to the project's setting unless you override it on New thread. See [small fixes](threads.md#how-does-the-lead-choose-between-a-small-fix-and-a-planned-feature).

Source: `viewer/pages/new.html:27`, `viewer/pages/new.html:29`, `viewer/pages/new.html:48`, `viewer/app/settings.js:102`, `protocol/app/lead.md:356`, `viewer/pages/new.js:174-180`

### How do I turn a big idea into a feature?

Start a thread, describe the idea, and take it into planning. Choose **Take it into planning**, confirm the goal and answer design questions; after review, decide when to start building. See [feature planning](threads.md#what-happens-when-a-feature-goes-into-planning).

Source: `protocol/app/lead.md:379`, `protocol/app/cards-lead.md:17`, `protocol/app/lead.md:500`, `protocol/app/lead.md:510`, `protocol/app/lead.md:956-958`

### How do I work on two things at once in the same project?

Start a separate thread for each piece of work, in the same project. Each thread gets its own worktree, a separate working copy, and branch, a separate line of changes. See [threads](threads.md#what-is-a-thread).

Source: `viewer/pages/new.html:29`, `machine/lib/service/worktrees.js:230`

### How do I change several repositories together?

Use a multi-repo project: create one with **New multi-repo project** on the New thread screen (or pick an existing one), then start a thread in it. Each repository gets a working copy and the plan lives in the primary repository. See [working across repositories](multi-repo.md#how-do-i-start-work-across-repositories).

Source: `viewer/pages/new.html:127`, `viewer/pages/multi-repo-sheet.js:58`, `protocol/app/repo-law.md:3`

### How do I pick up a thread on another machine or account?

Hand it off: export a handoff at a quiet stopping point, then choose **Import a handoff** on the other machine or account and select the machine, project and file. The project must match the GitHub origin and its branch must contain the exported work. Multi-repo threads cannot be exported. See [handoff timing](handoffs.md#when-can-i-export-a-thread) and [importing a handoff](handoffs.md#how-do-i-import-a-handoff).

Source: `viewer/app/handoff.js:198`, `viewer/app/handoff.js:324`, `viewer/app/handoff.js:402`, `viewer/pages/new.html:63`, `viewer/app/handoff-import.js:43`, `viewer/app/handoff-import.js:44`, `viewer/pages/new.html:27`

### How do I see where things stand across projects?

Ask the personal assistant. Turn on **Personal assistant** in **Settings → Assistant and project leads**, then ask it where things stand. It can report across your threads and highlight what is waiting for you. See [the personal assistant](assistant-and-project-lead.md#what-can-the-personal-assistant-do).

Source: `viewer/pages/settings.js:1448`, `viewer/pages/settings.js:1451`, `protocol/app/assistant.md:21`

### How do I give agents a tool or an API key?

Give the project a tool: add a folder tool to the project, or manage project tool servers under **Projects → Settings → Tools**. Put a project tool's key under **Keys on this machine**; each machine keeps its own keys, and a tool missing a required key is not offered. See [giving agents tools](projects-and-tools.md#how-do-i-give-agents-tools) and [API keys](projects-and-tools.md#where-do-i-put-a-tools-api-key).

Source: `protocol/tools.md:3`, `viewer/pages/project-tools.js:156`, `viewer/pages/project-tools.js:342`, `machine/lib/project-tools.js:262`, `protocol/tools.md:89`, `protocol/tools.md:93`

### How do I use a different AI for some of the work?

Choose the AI for reviews and checks in Settings. In **Settings → Models → Reviewers and checkers**, choose an available AI provider or **Mix families** to use different AI makers for review and checking when available. See [choosing reviewers and checkers](settings.md#can-i-choose-who-reviews-and-checks-work).

Source: `viewer/pages/settings.js:1336`, `viewer/pages/settings.js:1337`

### How do I let an agent run a command that needs root?

Approve it through a sudo card. Tell the lead what needs doing. The lead can present a sudo card with the exact command and why it is needed; read it and choose **Open to run**, **Decline**, or **Talk about it**. The separate root helper must be installed first. See [root command requests](sudo.md#how-does-an-agent-ask-to-run-a-root-command) and [sudo cards](sudo.md#what-can-i-do-with-a-sudo-card).

Source: `protocol/app/lead.md:1601`, `protocol/app/cards-lead.md:414`, `protocol/app/cards-lead.md:427`, `protocol/app/cards-lead.md:433`

### How do I try the engineering pilot on a feature?

When a planned feature has a meaningful choice about ownership or module boundaries, the lead can [ask for a comparison of credible designs](../../protocol/app/lead.md#handing-long-planning-work-to-a-sub-lead) and record the choice in the plan. An ordinary fix with a clear owner follows its usual path.

For stronger evidence, ask: “Use the engineering pilot for this feature and save the result with the plan.” The optional [playbook](../../protocol/app/engineering-pilot.md) applies to one planned feature with a real design choice and a plausible small follow-up. Before asking for advice, the lead saves an initial estimate and that fixed follow-up. After the build, a fresh agent tries the follow-up in an isolated scratch copy; the result goes into the feature's `COMPLETION.md` and the thread.

The [thread history search pilot](../plans/thread-history-search/COMPLETION.md#engineering-pilot) and [message start confirmation pilot](../plans/confirm-agent-message-start/COMPLETION.md#engineering-pilot) each passed find it, change it and check it. Only the implemented designs were exercised; the initial designs were estimates, and neither pilot established time savings.

Source: `protocol/app/lead.md:549-560`, `protocol/app/lead.md:606-610`, `protocol/app/engineering-pilot.md:3`, `protocol/app/engineering-pilot.md:7`, `protocol/app/engineering-pilot.md:13`, `protocol/app/engineering-pilot.md:42`, `protocol/app/engineering-pilot.md:70`, `docs/plans/thread-history-search/COMPLETION.md:139-145`, `docs/plans/confirm-agent-message-start/COMPLETION.md:130-136`
