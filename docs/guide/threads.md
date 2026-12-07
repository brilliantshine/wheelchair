# Threads

A thread is a place to describe work and follow it through to a pull request, a proposal to merge changes. Its lead is the agent that runs the thread and talks to you.

### What is a thread?

A thread has its own worktree, a separate checkout of the project, and branch, a separate line of changes. Choose a project and machine and describe your request. A project with several repositories has a checkout for each; see [multi-repo projects](multi-repo.md). When the project has board groups, choose a **Group** on the New thread screen: **Auto (let lead pick)** is the default, or choose a group or **Ungrouped**.

Source: `viewer/pages/new.js:363`, `viewer/pages/new.js:372`, `machine/service.js:1044`, `viewer/pages/new.html:20`, `viewer/pages/new.html:22`, `viewer/pages/new.html:45`, `protocol/app/repo-law.md:3`


## How do I try a thread in my own copy?

In the thread's **Your copy** panel, press **Try it in my copy** to switch your copy to the thread's merged work so far. Close apps using the folder first. **Get newest** updates it when more work has been merged, and **Switch back** returns to what you had before. Anything changed while trying is backed up automatically as a saved commit before switching.

If a switch is interrupted or stops partway, press **Finish** to recover your copy. It backs up leftovers if needed, finishes switching back if **Switch back** already moved partway to your branch, or clears the interruption where your copy still sits (leaving an active trial in place if **Switch back** had not moved off it).

If **Finish** is hidden, fix the problem at your computer first: for example, a broken Git filter, a deleted return branch, a merge or rebase in progress, or an `index.lock` file. You can restore files from the shown backup ref if needed, then press **Done**. If **Switch back** stopped, restore or switch to your branch at your computer if needed, or press **Switch back** again after **Done**.

**Saved commits** shows each saved ref, its label and date, and a file list and count when present. **Delete** removes a saved backup or commit pin.

To restore backed-up files at your computer, use the shown ref in place of `<ref>`:

- `git stash apply <ref>` applies the backed-up leftover changes without overwriting unrelated files on your branch. Use `git stash apply --index <ref>` to also restore staged changes.
- `git restore --source=<ref> -- <path>` restores one working-copy file. If a file was staged and then edited, `git restore --source=<ref>^2 -- <path>` restores its staged version.
- If a required Git filter is broken or would transform the bytes, extract raw bytes with `out=$(mktemp) && git show <ref>:<path> > "$out"`. Verify that `git show` succeeded and inspect `"$out"` before replacing `<path>`.

Never run `git checkout <ref> -- .`: it would overwrite unrelated tracked files on your branch.

Source: `viewer/pages/thread.js:799`, `viewer/pages/thread.js:806`, `viewer/pages/thread.js:820`, `viewer/pages/thread.js:836`, `viewer/pages/thread.js:923`, `viewer/pages/thread.js:924`, `viewer/pages/thread.js:925`, `viewer/pages/thread.js:927`, `viewer/pages/thread.js:928`, `viewer/pages/thread.js:934`, `viewer/pages/thread.js:935`, `viewer/pages/thread.js:939`, `viewer/pages/thread.js:948`, `viewer/pages/thread.js:954`, `viewer/pages/thread.js:955`, `viewer/pages/thread.js:957`, `viewer/pages/thread.js:962`, `viewer/app/routes.js:1041`, `viewer/app/routes.js:1072`, `machine/lib/try.js:372`, `machine/lib/try.js:378`, `machine/lib/try.js:388`, `machine/lib/try.js:406`, `machine/lib/try.js:408`, `machine/lib/try.js:430`, `machine/lib/try.js:452`, `machine/lib/try.js:480`, `machine/lib/try.js:486`, `machine/lib/try.js:559`, `machine/lib/try.js:569`, `machine/lib/try.js:573`, `machine/lib/try.js:548`, `machine/lib/try.js:570`, `machine/lib/try.js:628`, `machine/lib/try.js:631`, `machine/lib/try.js:651`, `machine/lib/try.js:255`

### What does Send now do?

While a Claude, Codex, or Antigravity lead is busy on a turn, tap **Send now** on a queued message to send it into the running turn at the next step instead of waiting for the turn to end. Other queued messages stay queued until the turn finishes. **Send now** is unavailable while a live lead restart is in progress, until the replacement lead receives its restart context, or when an earlier unresolved delivery already owns the next dispatch. If the intended turn ends before **Send now** is sent, or if the machine cannot confirm a shared turn boundary, the message keeps its priority behind any required restart context (and ahead of automatic `Continue.`) and waits for ordinary delivery once turn completion and usage holds settle.

Wheelchair starts Antigravity sessions with `queuedMessages: 'send-immediately'`. To send a browser-terminal draft to an enrolled lead, copy it to chat, clear the terminal draft, and use **Send now** on the queued message. The terminal shows this guidance if you press Enter on a draft. On an older machine or an unenrolled session, terminal input follows the legacy path. Sessions started before the Antigravity setting need a restart to pick it up.

Source: `viewer/pages/thread.js:1644`, `viewer/app/sessions.js:865`, `viewer/app/sessions.js:1181`, `viewer/app/sessions.js:1299`, `viewer/app/sessions.js:1302`, `viewer/app/sessions.js:1576`, `viewer/app/sessions.js:1579`, `viewer/app/sessions.js:1630`, `viewer/app/sessions.js:1817`, `machine/service.js:2616-2628`, `connectors/agy/machine.js:282`, `viewer/app/sessions.js:969`, `machine/lib/lead-input.js:389`, `viewer/pages/term-view.js:221-228`, `machine/lib/lead-terminal.js:1018-1029`

### Can I take back a queued message?

Tap **Take back** on a queued message to remove it from the queue and put its text back in the input box. On the thread page, attached files return as removable chips. In the assistant or project-lead pop-up, attached-file lines stay as text in the input box.

If the message was already delivered, the app tells you. If delivery already started and its outcome is still uncertain, it shows **may already be sent** instead and **Take back** stays unavailable until the machine confirms whether the lead received it (timeouts do not clear ownership). Once the machine confirms the message was not sent—or rejects a provider-local command such as a Claude slash command or shell-mode prefix before input—**Take back** becomes available again. Confirmed sent messages appear in thread chat even if the provider transcript is temporarily unavailable, and merge once when the transcript returns.

While a live lead restart is in progress (including when no live lead is running yet), you can still write messages and upload attachments into the held queue. Card actions that require a live lead stay unavailable until one is running. If sending a message fails after attachments have uploaded, your thread draft keeps both the text and the uploaded attachment chips across a reload or retry.

Source: `viewer/pages/thread.js:1645`, `viewer/app/sessions.js:1566`, `viewer/app/sessions.js:1571`, `viewer/pages/thread.js:1727`, `viewer/pages/thread.js:1730-1732`, `viewer/pages/thread.js:1737`, `viewer/pages/thread.js:1739`, `viewer/pages/thread.js:3143`, `viewer/pages/assistant-popup.js:496`, `viewer/pages/assistant-popup.js:498`, `viewer/pages/thread.js:1762`, `viewer/pages/assistant-popup.js:533`, `viewer/pages/thread.js:1647`, `viewer/pages/assistant-popup.js:282`, `viewer/app/sessions.js:1528`, `viewer/app/chat.js:150`

### How do I copy a code block from chat?

Tap **Copy** at the top of the code block. **Copied** confirms that the block's text is on your clipboard, with its line breaks and indentation intact. The button appears when your browser offers clipboard access.

Source: `viewer/pages/md.js:161`

### How does the lead choose between a small fix and a planned feature?

The lead chooses based on the size and nature of the work. A small fix usually touches a couple of files and has nothing to divide among agents; the lead makes it without plan documents and checks it at the chosen verification level. Bigger work gets a card, a box with buttons, offering **Take it into planning** or **Keep talking first**.

Source: `protocol/app/lead.md:203`, `protocol/app/lead.md:224`

### What happens when a feature goes into planning?

You agree on the idea, answer design questions, review the plan and decide when to start building. A mapper, an agent that examines the project, investigates while you discuss the idea; the lead confirms the goal before design questions. Independent reviewers examine the plan, and you can discuss objections before pressing **Start building**. A sub-lead, an agent coordinating the build, directs workers, agents that implement tasks; the result is checked and the lead opens a pull request. See [plan modes](plan-modes.md), [review and verification](review-and-verification.md), and [pull requests](pull-requests.md).

Source: `protocol/app/lead.md:278`, `protocol/app/lead.md:293`, `protocol/app/lead.md:303`, `protocol/app/lead.md:380`, `protocol/app/lead.md:501`, `protocol/app/lead.md:511`, `protocol/app/lead.md:528`, `protocol/app/lead.md:572`

### How do I find my way around the app?

The top bar's **Needs you** gathers open questions, needs, approvals, reach and permit cards, waiting root commands, and waiting or unconfirmed-start **Run a command** cards across threads. Reach and permit cards ask for permission to contact another lead or push to another person's pull request. Merged notices do not appear there; the planning offer appears only in its thread; see [cards](cards.md) and [sudo](sudo.md).

Select text in a lead's message and choose **Ask about this**, **Say it simpler**, or **Draw it**, or use **Ask about this message**, to open an aside, a side conversation. **This changes my answer** drafts what you settled for you to edit and press **Send**; **Done, back to …** closes it without sending. The Files list includes pictures; **Open full size** opens one on its own page. See [asides and pictures](asides-diagrams-mockups.md).

On screens narrower than 900px, the header's **⋯** menu holds **Open in terminal**, **Verification**, **Agents**, **Export** and **Archive** when available. An amber dot marks the menu when Verification is Quick or Skip. The header's **Files** button opens a scrollable sheet. On desktop (900px and wider), the actions stay inline and Files stays in the right-hand sidebar. Hover a vertical divider edge to reveal a tab you can click to hide the thread list or Files panel; once hidden, hover the outer edge of the screen to reveal the tab and show it again.

The Thread page header has a **Group** picker for open, non-special threads when the project has groups. It shows **Auto (ungrouped)** while auto-placement is still eligible. Choosing a group or **Ungrouped** turns off auto-placement; deleting the chosen group clears the pin so the thread is eligible again.

A project's **Work** tab lists features by stage; **Settings** holds its verification default and Tools, and the project page lists machines. **Agents** lists sessions and opens their browser terminals. See [projects and tools](projects-and-tools.md) and [agents](agents-and-models.md).

Source: `viewer/pages/thread.js:656`, `viewer/pages/thread.js:661`, `viewer/pages/thread.js:663`, `viewer/pages/thread.js:667`, `viewer/pages/thread.js:545`, `viewer/app/boards.js:124`, `viewer/pages/thread.html:24`, `viewer/pages/thread.html:86`, `viewer/pages/thread.css:536`, `viewer/pages/thread.css:543`, `viewer/pages/app.css:152`, `viewer/pages/thread.css:544`, `viewer/pages/thread.css:545`, `viewer/pages/app.css:164`, `viewer/pages/thread.js:234`, `viewer/pages/thread.js:243`, `viewer/pages/thread.js:251`, `viewer/pages/thread.js:252`, `viewer/pages/nav.js:164`, `viewer/pages/projects.js:19`, `viewer/app/status.js:9`, `viewer/app/status.js:10`, `viewer/app/status.js:11`, `viewer/pages/thread.js:583`, `viewer/pages/thread.js:588`, `viewer/pages/thread.js:652`, `viewer/pages/thread.js:677`, `viewer/pages/thread.js:681`, `viewer/pages/thread.js:692`, `viewer/pages/thread.js:704`, `viewer/pages/thread.js:846`, `viewer/pages/thread.html:95`, `viewer/pages/thread.css:260`, `viewer/pages/thread.css:262`, `viewer/pages/thread.css:290`, `viewer/pages/thread.css:329`, `viewer/pages/aside.js:63`, `viewer/pages/aside.js:68`, `viewer/pages/aside.js:84`, `viewer/pages/aside.js:96`, `viewer/pages/thread.js:1058`, `viewer/pages/projects.html:54`, `viewer/pages/projects.html:46`, `viewer/pages/agents.js:288`, `viewer/pages/agents.js:307`, `viewer/pages/agents.js:361`, `viewer/pages/agents.js:90`, `viewer/pages/projects.html:110`, `viewer/pages/projects.js:293`

### How do I collapse projects, search, or sort the thread list?

Select a project header to collapse or expand its group. A collapsed header shows the number of top-level threads and packages, and an amber dot if a hidden thread, project lead, or package member needs you. Your browser remembers collapsed projects and syncs them across its tabs. Searching temporarily expands matching projects without changing your saved choices; clearing the search restores them.

The Threads list and thread sidebar show the priority groups checked on each project’s Board: Active and Up next by default. Project sections with no threads left after filtering are hidden, along with their ordinary Project Lead rows. Needs you threads, including Project Leads, still appear; the currently open sidebar thread also stays visible, subject to saved collapse choices. Search results and Archived view include matching threads from unchecked groups.

Search by project name, thread or package title, or displayed status. Natural terms such as `reviewing`, `verifying`, and `needs you` work too. In Archived view, search matches project names, thread or package titles, `archived`, and each row's displayed status.

Use **Sort by** to choose **Last user turn** (the default), **Creation date**, or **Project name**. With the default sort, the main list and thread sidebar move threads with a pulsing Working dot to the top of their project and bring those projects higher in the list. Search and Archived view sort by the selected option alone. Threads stay grouped by project in every mode, and your browser remembers your choice.

Source: `viewer/app/boards.js:15-17`, `viewer/app/boards.js:88-100`, `viewer/app/routes.js:973`, `viewer/pages/threads.js:224-235`, `viewer/pages/threads.js:276-295`, `viewer/pages/threads.html:21`, `viewer/pages/threads.html:25`, `viewer/pages/thread.html:35`, `viewer/pages/thread.html:39`, `viewer/pages/threads.js:17`, `viewer/pages/threads.js:21`, `viewer/pages/threads.js:22`, `viewer/pages/threads.js:35`, `viewer/pages/threads.js:38`, `viewer/pages/threads.js:101`, `viewer/pages/threads.js:136`, `viewer/pages/threads.js:139`, `viewer/pages/threads.js:150`, `viewer/pages/threads.js:154`, `viewer/pages/threads.js:228`, `viewer/pages/threads.js:232-238`, `viewer/pages/threads.js:279`, `viewer/pages/threads.js:312-320`, `viewer/pages/threads.js:318`, `viewer/pages/threads.js:326`, `viewer/pages/threads.js:327`, `viewer/pages/threads.js:330`, `viewer/pages/threads.js:336`, `viewer/pages/threads.js:344`, `viewer/pages/threads.js:353`, `viewer/pages/threads.js:354`, `viewer/pages/threads.js:355`, `viewer/pages/threads.js:358`, `viewer/app/routes.js:978`, `viewer/pages/app.css:389`

### Does the thread list remember collapsed packages?

Yes. When you collapse a package group in the thread list, it stays collapsed when you reload in that browser. Each browser remembers its own choices.

Source: `viewer/pages/threads.js:54`, `viewer/pages/threads.js:169`

### Can I resize the sidebars on desktop?

Yes. On screens 900px and wider, drag the inner edge of the thread list or the right-hand Files sidebar with the mouse to resize it, or focus the divider and use Left/Right arrows. Double-click the divider (or press Home) to reset it to its default width. Each browser remembers your chosen widths.

Source: `viewer/pages/threads.js:481`, `viewer/pages/thread.js:3270`, `viewer/pages/app.css:123`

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

Source: `protocol/app/mapper.md:45`, `protocol/app/mapper.md:63`, `protocol/app/mapper.md:64`, `protocol/templates/IDEA.md:10`, `protocol/templates/IDEA.md:31`, `protocol/app/lead.md:293`, `protocol/templates/PLAN.md:16`, `protocol/templates/PLAN.md:38`, `protocol/templates/PLAN.md:48`, `protocol/templates/PLAN.md:87`, `protocol/templates/PLAN.md:124`, `protocol/app/lead.md:1263`, `protocol/app/sub-lead.md:285`, `protocol/app/sub-lead.md:287`, `protocol/app/sub-lead.md:384`, `protocol/app/lead.md:298`, `protocol/app/lead.md:320`, `protocol/app/lead.md:496`, `protocol/app/lead.md:531`, `protocol/app/sub-lead.md:290`, `protocol/app/lead.md:572`, `protocol/app/lead.md:176`, `protocol/app/sub-lead.md:265`

### What if the lead stops or I am finished with a thread?

When the lead is no longer live and the thread is eligible, **Restart lead** on the thread starts a replacement that picks up from the plan files and thread context (this stopped-lead panel stays hidden while a live restart from **Agents** is in progress). If an earlier queued delivery or its turn completion is still unsettled on the previous lead, the replacement waits to send later queued messages until the original machine settles that delivery and any usage holds; a message confirmed unsent returns to the queue in its original order. **Archive** stops the thread’s sessions and removes it from active lists. For ordinary worktrees, it attempts to commit changes, including a merge in progress, then removes the worktree if clean. It keeps worktrees with a rebase in progress or where a commit, status check or removal fails. Stopping a verifier force-removes its separate checkout without committing changes. A pending session or rebase can prevent archive from finishing; retry after resolving it. **Archive** is also refused before stopping or removing anything while a live lead restart or its cleanup is in progress, while a **Run a command** card is running or might still be starting (within 11 minutes of its latest Run attempt), or while an enrolled delivery, pinned legacy send, or receipt-linked turn completion is still unsettled (even when the queue is already empty), leaving the thread, uploads, and worktree intact until it finishes or settles.

On an older machine, a lost reply can leave a queued message held. The hub waits for evidence from the original legacy receipt before deciding whether the message was delivered, even after the machine upgrades. If the original message was already acknowledged, a confirmed stop can release its remaining turn hold and allow the replacement to continue.

If **Permission needed** is still open after an update, Wheelchair may be waiting for proof that the dismissal belongs to that card. This can happen even when the prompt has disappeared from the terminal. If the card stays open, use **Restart lead** in **Agents** for an eligible live lead, or use **Restart lead** in the thread once the original lead is confirmed stopped. The waiting messages stay in order and resume on the replacement, subject to any earlier unresolved delivery.

A package coordinator can archive once every linked part owned here is archived or has merged its current work. A reopened part or a linked part still starting blocks archive. A finished confirmed roadmap also needs its current closing summary card.

Source: `viewer/pages/thread.js:1328`, `viewer/pages/thread.js:1154`, `protocol/app/lead.md:1189`, `viewer/pages/thread.js:720`, `viewer/app/threads.js:525`, `viewer/app/threads.js:527`, `protocol/app/lead.md:1325`, `viewer/app/threads.js:554-589`, `viewer/app/threads.js:617`, `viewer/app/threads.js:631`, `viewer/app/threads.js:649`, `viewer/app/threads.js:656`, `viewer/pages/threads.js:228`, `viewer/app/views.js:40`, `machine/service.js:2853`, `machine/service.js:2855`, `machine/service.js:2858`, `machine/service.js:3064`, `machine/service.js:3086`, `machine/service.js:3089`, `machine/service.js:3093`, `machine/service.js:3098`, `machine/service.js:3101`, `machine/service.js:3104`, `viewer/app/lead-input.js:169`, `machine/service.js:2867`, `viewer/app/sessions.js:841-848`, `viewer/app/lead-recovery.js:367-414`, `viewer/app/lead-input.js:113-127`, `viewer/app/lead-input.js:59-64`, `viewer/app/threads.js:430-437`, `viewer/app/live-restart.js:1039-1055`

### What if a Codex lead finishes a turn while messages stay queued?

In a regular project thread with a live, ready Codex lead whose rollout is already bound, if an ordinary app-sent message or saved agent result was accepted and its turn-end notification is missed, wheelchair checks the bound rollout and pane once the lead is idle with an empty input box and resumes queued delivery automatically. If that recovered turn hit a usage limit, wheelchair holds delivery until the limit resets (without starting a live account switch) and sends `Continue.` ahead of queued messages once it expires.

Enrolled lead deliveries (ordinary messages, card answers, saved reviewer results, **Send now**, and restart context) use durable receipts across Claude, Codex, Antigravity, and Kimi Code; OpenRouter/Pi stays on its existing delivery path. Retained Codex turns with a valid managed generation—including after same-turn **Send now**, with an empty queue, or with a receipt-owned draft still in the input box—continue to recover missed turn endings, and matched Codex aborts settle as interrupted turns. Startup turns before binding, turns started before upgrading, unbound sessions, browser-terminal **Enter**, direct terminal inputs, and OpenRouter/Pi stay outside this recovery. For an already stuck pre-upgrade Codex lead, let the old lead exit cleanly and then press **Restart lead** to move its waiting queue to a replacement.

Source: `viewer/app/sessions.js:288`, `viewer/app/sessions.js:946`, `viewer/app/sessions.js:1721`, `viewer/app/sessions.js:2636`, `viewer/app/sessions.js:2637`, `machine/lib/managed-turns.js:4`, `connectors/codex/managed-turn.js:300`, `connectors/codex/managed-turn.js:322`, `viewer/pages/thread.js:1328`, `viewer/app/sessions.js:2535`, `machine/lib/lead-input.js:1149`
