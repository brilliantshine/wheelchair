# Threads

A thread is a place to describe work and follow it through to a pull request, a proposal to merge changes. Its lead is the agent that runs the thread and talks to you.

### What is a thread?

A thread has its own worktree, a separate checkout of the project, and branch, a separate line of changes. Choose a project and machine and describe your request. A project with several repositories has a checkout for each; see [multi-repo projects](multi-repo.md). When the project has board groups, choose a **Group** on the New thread screen: **Auto (let lead pick)** is the default, or choose a group or **Ungrouped**.

Source: `viewer/pages/new.js:363`, `viewer/pages/new.js:372`, `machine/service.js:975`, `viewer/pages/new.html:20`, `viewer/pages/new.html:22`, `viewer/pages/new.html:45`, `protocol/app/repo-law.md:3`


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

Source: `viewer/pages/thread.js:855`, `viewer/pages/thread.js:862`, `viewer/pages/thread.js:876`, `viewer/pages/thread.js:892`, `viewer/pages/thread.js:979`, `viewer/pages/thread.js:980`, `viewer/pages/thread.js:981`, `viewer/pages/thread.js:983`, `viewer/pages/thread.js:984`, `viewer/pages/thread.js:990`, `viewer/pages/thread.js:991`, `viewer/pages/thread.js:995`, `viewer/pages/thread.js:1004`, `viewer/pages/thread.js:1010`, `viewer/pages/thread.js:1011`, `viewer/pages/thread.js:1013`, `viewer/pages/thread.js:1018`, `viewer/app/routes.js:1063`, `viewer/app/routes.js:1094`, `machine/lib/try.js:372`, `machine/lib/try.js:378`, `machine/lib/try.js:388`, `machine/lib/try.js:406`, `machine/lib/try.js:408`, `machine/lib/try.js:430`, `machine/lib/try.js:452`, `machine/lib/try.js:480`, `machine/lib/try.js:486`, `machine/lib/try.js:559`, `machine/lib/try.js:569`, `machine/lib/try.js:573`, `machine/lib/try.js:548`, `machine/lib/try.js:570`, `machine/lib/try.js:628`, `machine/lib/try.js:631`, `machine/lib/try.js:651`, `machine/lib/try.js:255`

### What does Send now do?

While a Claude, Codex, or Antigravity lead is busy on a turn, tap **Send now** on a queued message to send it into the running turn at the next step instead of waiting for the turn to end. Other queued messages stay queued until the turn finishes. **Send now** is unavailable while a live lead restart is in progress and until the replacement lead receives its restart context.

Wheelchair starts Antigravity sessions with `queuedMessages: 'send-immediately'`, so pressing Enter directly in an Antigravity session's browser terminal while it is busy also joins the running turn, matching Claude and Codex. Antigravity sessions started before this update need a restart to pick up the setting.

Source: `viewer/pages/thread.js:1788`, `viewer/app/sessions.js:771`, `viewer/app/sessions.js:842`, `viewer/app/sessions.js:903`, `viewer/app/sessions.js:906`, `viewer/app/sessions.js:1113`, `viewer/app/sessions.js:1116`, `viewer/app/sessions.js:1137`, `viewer/app/sessions.js:1292`, `machine/service.js:2303-2315`, `connectors/agy/machine.js:179`

### Can I take back a queued message?

Tap **Take back** on a queued message to remove it from the queue and put its text back in the input box. On the thread page, attached files return as removable chips. In the assistant or project-lead pop-up, attached-file lines stay as text in the input box.

If the message was already delivered, the app tells you. If delivery already started and may have reached the lead, it shows **may already be sent** instead and **Take back** is unavailable.

While a live lead restart is in progress (including when no live lead is running yet), you can still write messages and upload attachments into the held queue. Card actions that require a live lead stay unavailable until one is running. If sending a message fails after attachments have uploaded, your thread draft keeps both the text and the uploaded attachment chips across a reload or retry.

Source: `viewer/pages/thread.js:1789`, `viewer/app/sessions.js:1103`, `viewer/app/sessions.js:1108`, `viewer/pages/thread.js:1954`, `viewer/pages/thread.js:1957-1959`, `viewer/pages/thread.js:1964`, `viewer/pages/thread.js:1966`, `viewer/pages/thread.js:3784-3796`, `viewer/pages/thread.js:3871-3885`, `viewer/pages/assistant-popup.js:514`, `viewer/pages/assistant-popup.js:516`, `viewer/pages/thread.js:1989`, `viewer/pages/assistant-popup.js:551`, `viewer/pages/thread.js:1791`, `viewer/pages/assistant-popup.js:293`

### How do I copy a code block from chat?

Tap **Copy** at the top of the code block. **Copied** confirms that the block's text is on your clipboard, with its line breaks and indentation intact. The button appears when your browser offers clipboard access.

Source: `viewer/pages/md.js:161`

### How does the lead choose between a small fix and a planned feature?

The lead chooses based on the size and nature of the work. A small fix usually touches a couple of files and has nothing to divide among agents; the lead makes it without plan documents and checks it at the chosen verification level. Bigger work gets a card, a box with buttons, offering **Take it into planning** or **Keep talking first**.

Source: `protocol/app/lead.md:260`, `protocol/app/lead.md:281`

### What happens when a feature goes into planning?

You agree on the idea, answer design questions, review the plan and decide when to start building. A mapper, an agent that examines the project, investigates while you discuss the idea; the lead confirms the goal before design questions. Independent reviewers examine the plan, and you can discuss objections before pressing **Start building**. A sub-lead, an agent coordinating the build, directs workers, agents that implement tasks; the result is checked and the lead opens a pull request. See [plan modes](plan-modes.md), [review and verification](review-and-verification.md), and [pull requests](pull-requests.md).

Source: `protocol/app/lead.md:335`, `protocol/app/lead.md:350`, `protocol/app/lead.md:360`, `protocol/app/lead.md:476`, `protocol/app/lead.md:700`, `protocol/app/lead.md:712`, `protocol/app/lead.md:739`, `protocol/app/lead.md:783`

### How do I find my way around the app?

The top bar's **Needs you** gathers open questions, needs, approvals, reach and permit cards, waiting root commands, and waiting or unconfirmed-start **Run a command** cards across threads. Reach and permit cards ask for permission to contact another lead or push to another person's pull request. Merged notices do not appear there; the planning offer appears only in its thread; see [cards](cards.md) and [sudo](sudo.md).

Select text in a lead's message and choose **Ask about this**, **Say it simpler**, or **Draw it**, or use **Ask about this message**, to open an aside, a side conversation. **This changes my answer** drafts what you settled for you to edit and press **Send**; **Done, back to …** closes it without sending. The Files list includes pictures; **Open full size** opens one on its own page. See [asides and pictures](asides-diagrams-mockups.md).

On screens narrower than 900px, the header's **⋯** menu holds **Open in terminal**, **Verification**, **Agents**, **Export** and **Archive** when available. An amber dot marks the menu when Verification is Quick or Skip. The header's **Files** button opens a scrollable sheet. On desktop (900px and wider), the actions stay inline and Files stays in the right-hand sidebar. Hover a vertical divider edge to reveal a tab you can click to hide the thread list or Files panel; once hidden, hover the outer edge of the screen to reveal the tab and show it again.

The Thread page header has a **Group** picker for open, non-special threads when the project has groups. It shows **Auto (ungrouped)** while auto-placement is still eligible. Choosing a group or **Ungrouped** turns off auto-placement; deleting the chosen group clears the pin so the thread is eligible again.

A project's **Work** tab lists features by stage; **Settings** holds its verification default and Tools, and the project page lists machines. **Agents** lists sessions and opens their browser terminals. See [projects and tools](projects-and-tools.md) and [agents](agents-and-models.md).

Source: `viewer/pages/thread.js:712`, `viewer/pages/thread.js:717`, `viewer/pages/thread.js:719`, `viewer/pages/thread.js:723`, `viewer/pages/thread.js:601`, `viewer/app/boards.js:124`, `viewer/pages/thread.html:25`, `viewer/pages/thread.html:87`, `viewer/pages/thread.css:536`, `viewer/pages/thread.css:543`, `viewer/pages/app.css:152`, `viewer/pages/thread.css:544`, `viewer/pages/thread.css:545`, `viewer/pages/app.css:164`, `viewer/pages/thread.js:234`, `viewer/pages/thread.js:243`, `viewer/pages/thread.js:251`, `viewer/pages/thread.js:252`, `viewer/pages/nav.js:164`, `viewer/pages/projects.js:19`, `viewer/app/status.js:11`, `viewer/app/status.js:12`, `viewer/app/status.js:13`, `viewer/pages/thread.js:639`, `viewer/pages/thread.js:644`, `viewer/pages/thread.js:708`, `viewer/pages/thread.js:733`, `viewer/pages/thread.js:737`, `viewer/pages/thread.js:748`, `viewer/pages/thread.js:760`, `viewer/pages/thread.js:902`, `viewer/pages/thread.html:96`, `viewer/pages/thread.css:260`, `viewer/pages/thread.css:262`, `viewer/pages/thread.css:290`, `viewer/pages/thread.css:329`, `viewer/pages/aside.js:63`, `viewer/pages/aside.js:68`, `viewer/pages/aside.js:84`, `viewer/pages/aside.js:96`, `viewer/pages/thread.js:1114`, `viewer/pages/projects.html:54`, `viewer/pages/projects.html:46`, `viewer/pages/agents.js:288`, `viewer/pages/agents.js:307`, `viewer/pages/agents.js:361`, `viewer/pages/agents.js:90`, `viewer/pages/projects.html:110`, `viewer/pages/projects.js:293`

### How do I collapse projects, search, or sort the thread list?

Select a project header to collapse or expand its group. A collapsed header shows the number of top-level threads and packages, and an amber dot if a hidden thread, project lead, or package member needs you. Your browser remembers collapsed projects and syncs them across its tabs. Searching temporarily expands matching projects without changing your saved choices; clearing the search restores them.

The Threads list and thread sidebar show the priority groups checked on each project’s Board: Active and Up next by default. Project sections with no threads left after filtering are hidden, along with their ordinary Project Lead rows. Needs you threads, including Project Leads, still appear; the currently open sidebar thread also stays visible, subject to saved collapse choices. Search results and Archived view include matching threads from unchecked groups.

Search by project name, thread or package title, or displayed status. Natural terms such as `reviewing`, `verifying`, and `needs you` work too. In Archived view, search matches project names, thread or package titles, `archived`, and each row's displayed status.

Use **Sort by** to choose **Last user turn** (the default), **Creation date**, or **Project name**. Within each project, started threads and packages appear above unopened stubs. With the default sort, the main list and thread sidebar move threads with a pulsing Working dot to the top of their project and bring those projects higher in the list. Search omits the extra priority for working threads, and Archived view sorts by the selected option alone. Threads stay grouped by project in every mode, and your browser remembers your choice.

Source: `viewer/app/boards.js:15-17`, `viewer/app/boards.js:88-100`, `viewer/app/routes.js:993`, `viewer/pages/threads.js:225-237`, `viewer/pages/threads.js:279-298`, `viewer/pages/threads.html:21`, `viewer/pages/threads.html:25`, `viewer/pages/thread.html:36`, `viewer/pages/thread.html:40`, `viewer/pages/threads.js:17`, `viewer/pages/threads.js:21`, `viewer/pages/threads.js:22`, `viewer/pages/threads.js:35`, `viewer/pages/threads.js:38`, `viewer/pages/threads.js:101`, `viewer/pages/threads.js:136`, `viewer/pages/threads.js:140`, `viewer/pages/threads.js:151`, `viewer/pages/threads.js:155`, `viewer/pages/threads.js:229`, `viewer/pages/threads.js:233-241`, `viewer/pages/threads.js:282`, `viewer/pages/threads.js:315-323`, `viewer/pages/threads.js:321`, `viewer/pages/threads.js:329`, `viewer/pages/threads.js:330`, `viewer/pages/threads.js:333`, `viewer/pages/threads.js:339`, `viewer/pages/threads.js:347`, `viewer/pages/threads.js:356`, `viewer/pages/threads.js:357`, `viewer/pages/threads.js:358`, `viewer/pages/threads.js:361`, `viewer/app/routes.js:998`, `viewer/pages/app.css:389`

### Does the thread list remember collapsed packages?

Yes. When you collapse a package group in the thread list, it stays collapsed when you reload in that browser. Each browser remembers its own choices.

Source: `viewer/pages/threads.js:54`, `viewer/pages/threads.js:170`

### Can I resize the sidebars on desktop?

Yes. On screens 900px and wider, drag the inner edge of the thread list or the right-hand Files sidebar with the mouse to resize it, or focus the divider and use Left/Right arrows. Double-click the divider (or press Home) to reset it to its default width. Each browser remembers your chosen widths.

Source: `viewer/pages/threads.js:484`, `viewer/pages/thread.js:3934`, `viewer/pages/app.css:123`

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

Source: `protocol/app/mapper.md:45`, `protocol/app/mapper.md:63`, `protocol/app/mapper.md:64`, `protocol/templates/IDEA.md:10`, `protocol/templates/IDEA.md:31`, `protocol/app/lead.md:350`, `protocol/templates/PLAN.md:16`, `protocol/templates/PLAN.md:38`, `protocol/templates/PLAN.md:48`, `protocol/templates/PLAN.md:83`, `protocol/templates/PLAN.md:132`, `protocol/app/lead.md:1619`, `protocol/app/sub-lead.md:307`, `protocol/app/sub-lead.md:313`, `protocol/app/sub-lead.md:413`, `protocol/app/lead.md:355`, `protocol/app/lead.md:377`, `protocol/app/lead.md:693`, `protocol/app/lead.md:742`, `protocol/app/sub-lead.md:290`, `protocol/app/lead.md:783`, `protocol/app/lead.md:233`, `protocol/app/sub-lead.md:286-290`

### What if the lead stops or I am finished with a thread?

When the lead is no longer live and the thread is eligible, **Restart lead** on the thread starts a replacement that picks up from the plan files and thread context (this stopped-lead panel stays hidden while a live restart from **Agents** is in progress). **Archive** stops the thread’s sessions and removes it from active lists. For ordinary worktrees, it attempts to commit changes, including a merge in progress, then removes the worktree if clean. It keeps worktrees with a rebase in progress or where a commit, status check or removal fails. Stopping a verifier force-removes its separate checkout without committing changes. A pending session or rebase can prevent archive from finishing; retry after resolving it. **Archive** is refused while a live lead restart or its cleanup is in progress, and while a **Run a command** card is running or might still be starting (within 11 minutes of its latest Run attempt), leaving the thread unchanged until it finishes or its state is confirmed.

A package coordinator can archive once every linked part owned here is archived or has merged its current work. A reopened part or a linked part still starting blocks archive. A finished confirmed roadmap also needs its current closing summary card.

Source: `viewer/pages/thread.js:1384`, `viewer/pages/thread.js:1210`, `protocol/app/lead.md:1410`, `viewer/pages/thread.js:776`, `viewer/app/threads.js:530`, `viewer/app/threads.js:532`, `protocol/app/lead.md:1681`, `viewer/app/threads.js:557-579`, `viewer/app/threads.js:599`, `viewer/app/threads.js:612`, `viewer/app/threads.js:629`, `viewer/app/threads.js:636`, `viewer/pages/threads.js:229`, `viewer/app/views.js:40`, `machine/service.js:2506`, `machine/service.js:2508`, `machine/service.js:2511`, `machine/service.js:2694`, `machine/service.js:2716`, `machine/service.js:2719`, `machine/service.js:2723`, `machine/service.js:2728`, `machine/service.js:2731`, `machine/service.js:2734`

### What if the lead ends a turn before finishing my request?

In an ordinary thread, when Wheelchair can confirm the lead received your message or card answer and the lead's turn ends with that work still due, it gives the lead one chance to pick it up. Your queued messages go first, so a stop or a correction wins. An answered question, a decision or agent the lead is waiting on, and work you stopped are left alone. A restarted lead gets the same unfinished requests as background, with the same single chance.

If the app cannot tell whether a saved idea reached the previous lead, the replacement keeps the idea in view and checks what already happened. It can ask whether to continue when those checks leave the next step unclear.

A report that something is wrong lets the lead look, not change anything. It asks with a card (**Fix it**, **Plan the fix** or **Open a follow-up**, and **Leave it**). Only a clear yes counts: a question typed into the card gets an answer, and whichever decision reaches the card first is the one followed. If the pull request has since merged or closed, the lead asks again.

Source: `protocol/app/lead.md:61`, `protocol/app/lead.md:68`, `protocol/app/lead.md:75`, `protocol/app/lead.md:87`, `protocol/app/lead.md:100`, `protocol/app/lead.md:104`

### How does Wheelchair finish and recover Codex turns?

Supported managed Codex panes use a Stop hook to tell Wheelchair a turn may have ended. Wheelchair saves the notice locally and waits for Codex’s session record to confirm the outcome. If Codex continues working after an initial Stop, the spinner stays on until the turn finishes. A fresh pane can establish its session record from its first verified Stop.

In a regular project thread with a live, ready Codex lead whose session record is already linked, Wheelchair can also recover a successful turn or a verified ordinary usage limit when Stop is missing. This applies to enrolled messages sent from the app and saved agent results. Other terminal failures and interruptions on structured Stop panes need the Stop notice. Already-running legacy panes keep their existing notification path.

When a successful turn uses the last of the ordinary quota, waiting messages resume in order after reset or an independent account switch. If an ordinary limit interrupted the turn, Wheelchair queues one `Continue.` ahead of waiting work. A limit recovered from the session record waits for reset. This recovery does not start a live account switch.

Scanner recovery requires an enrolled turn with an existing session record. If a pre-upgrade lead is already stuck, let it exit cleanly and press **Restart lead** to move its waiting queue to a replacement.

Source: `connectors/codex/machine.js:498`, `machine/lib/structured-turns.js:177`, `connectors/codex/stop-evidence.js:158`, `viewer/app/sessions.js:785`, `viewer/app/sessions.js:819`, `machine/lib/managed-turns.js:333`, `viewer/pages/thread.js:1384`
