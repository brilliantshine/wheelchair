# How do I approach…

These starting points help you choose a workflow for a goal.

### How do I fix something small?

Start a thread and describe the fix; the lead, the agent guiding the thread, makes a small fix directly, with no plan. Pick the machine and project on New thread. The fix is checked at the thread's verification level, which defaults to the project's setting unless you override it on New thread. See [small fixes](threads.md#how-does-the-lead-choose-between-a-small-fix-and-a-planned-feature).

Source: `viewer/pages/new.html:20`, `viewer/pages/new.html:22`, `viewer/pages/new.html:37`, `viewer/app/settings.js:95`, `protocol/app/lead.md:286`, `protocol/app/lead.md:240`

### How do I turn a big idea into a feature?

Start a thread, describe the idea, and take it into planning. Choose **Take it into planning**, confirm the goal and answer design questions; after review, decide when to start building. See [feature planning](threads.md#what-happens-when-a-feature-goes-into-planning).

Source: `protocol/app/lead.md:307`, `protocol/app/cards-lead.md:17`, `protocol/app/lead.md:376`, `protocol/app/lead.md:386`, `protocol/app/lead.md:810`

### How do I work on two things at once in the same project?

Start a separate thread for each piece of work, in the same project. Each thread gets its own worktree, a separate working copy, and branch, a separate line of changes. See [threads](threads.md#what-is-a-thread).

Source: `viewer/pages/new.html:22`, `machine/service.js:1487`

### How do I change several repositories together?

Use a multi-repo project: create one with **New multi-repo project** on the New thread screen (or pick an existing one), then start a thread in it. Each repository gets a working copy and the plan lives in the primary repository. See [working across repositories](multi-repo.md#how-do-i-start-work-across-repositories).

Source: `viewer/pages/new.html:116`, `viewer/pages/new.js:59`, `protocol/app/repo-law.md:3`

### How do I pick up a thread on another machine or account?

Hand it off: export a handoff at a quiet stopping point, then choose **Import a handoff** on the other machine or account and select the machine, project and file. The project must match the GitHub origin and its branch must contain the exported work. Multi-repo threads cannot be exported. See [handoff timing](handoffs.md#when-can-i-export-a-thread) and [importing a handoff](handoffs.md#how-do-i-import-a-handoff).

Source: `viewer/app/handoff.js:188`, `viewer/app/handoff.js:313`, `viewer/app/handoff.js:383`, `viewer/pages/new.html:52`, `viewer/app/handoff-import.js:41`, `viewer/app/handoff-import.js:42`, `viewer/pages/new.html:20`

### How do I see where things stand across projects?

Ask the personal assistant. Turn on **Personal assistant** in **Settings → Assistant and project leads**, then ask it where things stand. It can report across your threads and highlight what is waiting for you. See [the personal assistant](assistant-and-project-lead.md#what-can-the-personal-assistant-do).

Source: `viewer/pages/settings.js:1365`, `viewer/pages/settings.js:1368`, `protocol/app/assistant.md:21`

### How do I give agents a tool or an API key?

Give the project a tool: add a folder tool to the project, or manage project tool servers under **Projects → Settings → Tools**. Put a project tool's key under **Keys on this machine**; each machine keeps its own keys, and a tool missing a required key is not offered. See [giving agents tools](projects-and-tools.md#how-do-i-give-agents-tools) and [API keys](projects-and-tools.md#where-do-i-put-a-tools-api-key).

Source: `protocol/tools.md:3`, `viewer/pages/project-tools.js:156`, `viewer/pages/project-tools.js:342`, `machine/lib/project-tools.js:262`, `protocol/tools.md:89`, `protocol/tools.md:93`

### How do I use a different AI for some of the work?

Choose the AI for reviews and checks in Settings. In **Settings → Models → Reviewers and checkers**, choose an available AI provider or **Mix families** to use different AI makers for review and checking when available. See [choosing reviewers and checkers](settings.md#can-i-choose-who-reviews-and-checks-work).

Source: `viewer/pages/settings.js:1253`, `viewer/pages/settings.js:1254`

### How do I let an agent run a command that needs root?

Approve it through a sudo card. Tell the lead what needs doing. The lead can present a sudo card with the exact command and why it is needed; read it and choose **Open to run**, **Decline**, or **Talk about it**. The separate root helper must be installed first. See [root command requests](sudo.md#how-does-an-agent-ask-to-run-a-root-command) and [sudo cards](sudo.md#what-can-i-do-with-a-sudo-card).

Source: `protocol/app/lead.md:1451`, `protocol/app/cards-lead.md:393`, `protocol/app/cards-lead.md:406`, `protocol/app/cards-lead.md:412`

### How do I try the engineering pilot on a feature?

This is an invitation to one trial on one planned feature, not a standing setting. Add one line to an ordinary feature request: "Use the engineering pilot for this feature and save the result with the plan." The feature lead then reads `protocol/app/engineering-pilot.md` in the Wheelchair checkout it was started from, which works from any project. The lead saves its first design and one follow-up request, asks a planning specialist to compare designs, and after the build has a fresh agent try that follow-up on a scratch copy. The result appears in the feature's `COMPLETION.md` and in the thread before merge. Once this trial has a result, this recipe describes how it was run. Planning, review, build and verification work as usual, and wider adoption is a separate decision. A feature with no real design choice is a poor trial and runs normally.

Source: `protocol/app/engineering-pilot.md:3`, `protocol/app/engineering-pilot.md:8`, `protocol/app/engineering-pilot.md:9`, `protocol/app/engineering-pilot.md:22`, `protocol/app/engineering-pilot.md:42`, `protocol/app/engineering-pilot.md:70`, `protocol/app/engineering-pilot.md:74`
