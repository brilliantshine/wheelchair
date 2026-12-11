# Threads

A thread is a place to describe work and follow it through to a pull request, a proposal to merge changes. Its lead is the agent that runs the thread and talks to you.

### What is a thread?

A thread has its own worktree, a separate checkout of the project, and branch, a separate line of changes. Choose a project and machine and describe your request. A project with several repositories has a checkout for each; see [multi-repo projects](multi-repo.md). When the project has board groups, choose a **Group** on the New thread screen: **Auto (let lead pick)** is the default, or choose a group or **Ungrouped**.

Source: `viewer/pages/new.js:363`, `viewer/pages/new.js:372`, `machine/service.js:1437`, `viewer/pages/new.html:20`, `viewer/pages/new.html:22`, `viewer/pages/new.html:45`, `protocol/app/repo-law.md:3`


### Where do built screen comparisons appear?

They appear in the thread's chat as grouped Built and Mockup screens. Select a screen to inspect the pair; see [how to compare a built screen with its mockup](asides-diagrams-mockups.md#how-do-i-compare-a-built-screen-with-its-mockup) for availability and older builds.

Source: `viewer/app/chat-comparisons.js:38-58`, `viewer/pages/thread.js:3447-3469`

### How do I read older messages in a long thread?

A long thread opens with its recent messages. Press **Load older messages** to bring earlier messages into view, and repeat to read further back. Browser Find searches the messages currently loaded on the page. Use **Jump to the latest message** to return to recent activity.

Source: `viewer/pages/thread.html:59`, `viewer/pages/thread.js:182`, `viewer/app/compact.js:172`, `viewer/pages/thread.html:73`

### How can I see what the thread’s helpers are doing?

The strip above the message box shows how many helpers are working, whether any are waiting for an account, and the latest step from a working helper when available. Press the strip to see each helper’s title and current step. Press a helper’s row to open it in **Agents**.

An amber **may be stuck** count means the app has flagged a helper. Open the strip to see the reason, such as a permission prompt, a startup problem, a helper that ended its turn without sending the expected report and has stayed quiet after a reminder, or, for an idle helper, **An agent is stuck on its screen**. That last reason means the helper's screen needs you and messages for it are held; see [what if a quiet agent does not get my queued messages?](#what-if-a-quiet-agent-does-not-get-my-queued-messages).

Each helper disappears when its session finishes or stops. The strip goes away when there are no helpers left to show.

Source: `viewer/pages/thread.html:67`, `viewer/pages/thread.js:5498`, `viewer/pages/thread.js:5508`, `viewer/pages/thread.js:5510`, `viewer/pages/thread.js:5565`, `viewer/app/agents.js:256`, `viewer/app/agents.js:260`, `viewer/app/agents.js:263`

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

Source: `viewer/pages/thread.js:1198`, `viewer/pages/thread.js:1205`, `viewer/pages/thread.js:1219`, `viewer/pages/thread.js:1235`, `viewer/pages/thread.js:1322`, `viewer/pages/thread.js:1323`, `viewer/pages/thread.js:1324`, `viewer/pages/thread.js:1326`, `viewer/pages/thread.js:1327`, `viewer/pages/thread.js:1333`, `viewer/pages/thread.js:1334`, `viewer/pages/thread.js:1338`, `viewer/pages/thread.js:1347`, `viewer/pages/thread.js:1353`, `viewer/pages/thread.js:1354`, `viewer/pages/thread.js:1356`, `viewer/pages/thread.js:1361`, `viewer/app/routes.js:1161`, `viewer/app/routes.js:1192`, `machine/lib/try.js:372`, `machine/lib/try.js:378`, `machine/lib/try.js:388`, `machine/lib/try.js:406`, `machine/lib/try.js:408`, `machine/lib/try.js:430`, `machine/lib/try.js:452`, `machine/lib/try.js:480`, `machine/lib/try.js:486`, `machine/lib/try.js:559`, `machine/lib/try.js:569`, `machine/lib/try.js:573`, `machine/lib/try.js:548`, `machine/lib/try.js:570`, `machine/lib/try.js:628`, `machine/lib/try.js:631`, `machine/lib/try.js:651`, `machine/lib/try.js:255`

### What does Send now do?

While a Claude, Codex, or Antigravity lead is working, tap **Send now** to try sending a queued message during the current turn. Claude can take the message during that turn or queue it for the next one. The other messages keep their place in the queue. **Send now** is unavailable while a live lead restart is in progress, until the replacement lead receives its restart context, or when an earlier unresolved delivery already owns the next dispatch. If the intended turn ends before **Send now** is sent, or if the machine cannot confirm a shared turn boundary, the message keeps its priority behind any required restart context (and ahead of automatic `Continue.`) and waits for ordinary delivery once turn completion and usage holds settle.

Wheelchair starts Antigravity sessions with `queuedMessages: 'send-immediately'`. To send a browser-terminal draft to an enrolled lead, copy it to chat, clear the terminal draft, and use **Send now** on the queued message. The terminal shows this guidance if you press Enter on a draft. On an older machine or an unenrolled session, terminal input follows the legacy path. Sessions started before the Antigravity setting need a restart to pick it up.

Source: `machine/test/lead-send-now-evidence.test.js:252-272`, `viewer/app/sessions.js:1261-1270`, `viewer/app/sessions.js:1321-1364`, `viewer/app/sessions.js:1452-1475`, `viewer/app/sessions.js:2159-2214`, `connectors/agy/machine.js:332`, `machine/lib/lead-terminal.js:1018-1029`, `viewer/pages/term-view.js:5-8`, `viewer/pages/term-view.js:94-100`

### Can I take back a queued message?

Tap **Take back** on a queued message to remove it from the queue and put its text back in the input box. On the thread page, attached files return as removable chips. In the assistant or project-lead pop-up, attached-file lines stay as text in the input box.

If the message was already delivered, the app tells you. If delivery already started and its outcome is still uncertain, it shows **may already be sent** instead and **Take back** stays unavailable until the machine confirms whether the lead received it (timeouts do not clear ownership). Once the machine confirms the message was not sent—or rejects a provider-local command such as a Claude slash command or shell-mode prefix before input—**Take back** becomes available again. Confirmed sent messages appear in thread chat even if the provider transcript is temporarily unavailable, and merge once when the transcript returns.

While a live lead restart is in progress (including when no live lead is running yet), you can still write messages and upload attachments into the held queue. Card actions that require a live lead stay unavailable until one is running. If sending a message fails after attachments have uploaded, your thread draft keeps both the text and the uploaded attachment chips across a reload or retry.

Source: `viewer/pages/thread.js:2283`, `viewer/app/sessions.js:2143`, `viewer/app/sessions.js:2148`, `viewer/pages/thread.js:2448`, `viewer/pages/thread.js:2451-2453`, `viewer/pages/thread.js:2458`, `viewer/pages/thread.js:2460`, `viewer/pages/thread.js:5225-5237`, `viewer/pages/thread.js:5312-5326`, `viewer/pages/assistant-popup.js:572`, `viewer/pages/assistant-popup.js:574`, `viewer/pages/thread.js:2483`, `viewer/pages/assistant-popup.js:609`, `viewer/pages/thread.js:2285`, `viewer/pages/assistant-popup.js:293`

### What if a quiet agent does not get my queued messages?

Queued messages reach an agent once its turn is over. If an agent has finished its work but Wheelchair has not seen the turn end, Wheelchair checks it after about 5 minutes with no activity, then again about every 5 minutes while it stays quiet. Activity means its log grows, its screen changes, it is working, or a key is sent. The 5 minutes is approximate. If its screen shows an empty message box and it is not working, Wheelchair ends the turn and your messages continue. Other holds still apply. For example, a usage limit, an open permission request, a restart, an account switch, or a context compaction can keep messages waiting.

If the screen shows something else, Wheelchair posts a needs card in the thread, **An agent is stuck on its screen**, and holds the queue. The card names the agent and what it sees: a question, unfinished text in its message box, or something Wheelchair cannot read. Wheelchair does not type your queued messages into that screen. **Send now** can bypass the stuck-screen hold.

To clear it, open the agent from **Agents** to see its browser terminal. Clear the terminal screen: answer the question, or clear or send the unfinished text, so the message box is empty and no prompt is waiting. Closing the card does not release the hold. The next check, within about 5 minutes, sees the clear screen, closes the card as **Cleared**, and messages resume unless another hold still applies. If the screen is still blocked, the card can come back, at most about every 5 minutes. For a lead, the card can end by saying a message to it may not have gone through; if its messages do not resume, restart it as described in [what if the lead stops or I am finished with a thread](#what-if-the-lead-stops-or-i-am-finished-with-a-thread).

Source: `machine/lib/activity.js:8`, `machine/lib/activity.js:46-53`, `machine/service.js:2907`, `machine/service.js:2939`, `viewer/app/sessions.js:2304-2305`, `viewer/app/delivery-checks.js:14-25`, `viewer/app/delivery-checks.js:29-32`, `viewer/app/delivery-checks.js:34-36`, `viewer/app/sessions.js:1293-1294`, `viewer/app/sessions.js:1335`

### How do I copy a code block from chat?

Tap **Copy** at the top of the code block. **Copied** confirms that the block's text is on your clipboard, with its line breaks and indentation intact. The button appears when your browser offers clipboard access.

Source: `viewer/pages/md.js:161`

### How does the lead choose between a small fix and a planned feature?

The lead chooses based on the size and nature of the work. A small fix usually touches a couple of files and has nothing to divide among agents; the lead makes it without plan documents and checks it at the chosen verification level. Bigger work gets a card, a box with buttons, offering **Take it into planning** or **Keep talking first**.

Source: `protocol/app/lead.md:286`, `protocol/app/lead.md:307`

### What happens when a feature goes into planning?

You agree on the idea, answer design questions, review the plan and decide when to start building. A mapper, an agent that examines the project, investigates while you discuss the idea; the lead confirms the goal before design questions. Independent reviewers examine the plan, and you can discuss objections before pressing **Start building**. A sub-lead, an agent coordinating the build, directs workers, agents that implement tasks; the result is checked and the lead opens a pull request. See [plan modes](plan-modes.md), [review and verification](review-and-verification.md), and [pull requests](pull-requests.md).

Source: `protocol/app/lead.md:361`, `protocol/app/lead.md:376`, `protocol/app/lead.md:386`, `protocol/app/lead.md:568`, `protocol/app/lead.md:804`, `protocol/app/lead.md:817`, `protocol/app/lead.md:845`, `protocol/app/lead.md:893`

### Can I keep talking while the plan is being drafted?

Yes. For a long piece of planning, such as comparing options or writing a first draft, the lead can hand the work to a sub-lead, which appears on **Agents** under a title saying what it is doing. The lead can then answer your questions and take corrections while the draft is underway. The draft goes to the lead and stays out of your chat; the lead checks it, updates the plan and tells you the resulting proposal or choice in its own words. Decisions about the design stay between you and the lead.

If you change direction, the lead records it and sets aside a draft written for the old direction, asking for a new one if needed. A restarted lead picks up from the recorded decisions and handles your waiting messages before using a returned draft. A new sub-lead starts the build after you press **Start building** for the saved plan. If the plan changes before that sub-lead starts, the lead needs a fresh approval.

Source: `protocol/app/lead.md:416-421`, `protocol/app/lead.md:434-435`, `protocol/app/lead.md:439-446`, `protocol/app/lead.md:463-473`, `protocol/app/lead.md:789-791`, `protocol/app/lead.md:849-850`, `protocol/app/lead.md:1616-1624`

### How do I find my way around the app?

The top bar's **Needs you** gathers open questions, needs, approvals, reach and permit cards, waiting root commands, and waiting or unconfirmed-start **Run a command** cards across threads. Reach and permit cards ask for permission to contact another lead or push to another person's pull request. Merged notices do not appear there; the planning offer appears only in its thread; see [cards](cards.md) and [sudo](sudo.md).

Select text in a lead's message and choose **Ask about this**, **Say it simpler**, or **Draw it**, or use **Ask about this message**, to open an aside, a side conversation. **This changes my answer** drafts what you settled for you to edit and press **Send**; **Done, back to …** closes it without sending. The Files list includes pictures; **Open full size** opens one on its own page. See [asides and pictures](asides-diagrams-mockups.md).

The thread header's **⋯** menu holds **Group**, **Pull request**, **Open in terminal**, **Verification**, **Agents**, **Export** and **Archive** when available. An amber dot marks the menu when Verification is Quick or Skip. The **Mockups** button appears in the header when the thread has mockups and opens the full current set over the thread. On phones (narrower than 900px), the **Files** button in the header opens the files sheet and shows an amber dot when Your copy needs attention. On desktop, Files is in the right-hand sidebar. Hover a vertical divider edge to reveal a tab you can click to hide the thread list or Files panel. Once hidden, hover the outer edge of the screen to reveal the tab and show it again.

The **Group** picker sits at the top of the **⋯** menu for open, non-special threads when the project has groups. It shows **Auto (ungrouped)** while auto-placement is still eligible. Choosing a group or **Ungrouped** turns off auto-placement. Deleting the chosen group clears the pin so the thread is eligible again.

A project's **Work** tab lists features by stage; **Settings** holds its verification default and Tools, and the project page lists machines. **Agents** lists sessions and opens their browser terminals. See [projects and tools](projects-and-tools.md) and [agents](agents-and-models.md).

Source: `viewer/pages/thread.js:1057-1071`, `viewer/pages/thread.js:910`, `viewer/app/boards.js:131`, `viewer/pages/thread.html:25`, `viewer/pages/thread.html:92`, `viewer/pages/thread.css:572`, `viewer/pages/thread.css:579`, `viewer/pages/app.css:152`, `viewer/pages/thread.css:580`, `viewer/pages/thread.css:581`, `viewer/pages/app.css:164`, `viewer/pages/thread.js:539`, `viewer/pages/thread.js:548`, `viewer/pages/thread.js:556`, `viewer/pages/thread.js:557`, `viewer/pages/nav.js:164`, `viewer/pages/projects.js:19`, `viewer/app/status.js:11`, `viewer/app/status.js:12`, `viewer/app/status.js:13`, `viewer/pages/thread.js:974-990`, `viewer/pages/thread.js:1050-1053`, `viewer/pages/thread.js:1074-1129`, `viewer/pages/thread.js:1260-1277`, `viewer/pages/thread.js:1517-1534`, `viewer/pages/thread.css:260-276`, `viewer/pages/thread.css:294-299`, `viewer/pages/thread.css:345-362`, `viewer/pages/aside.js:91`, `viewer/pages/aside.js:96`, `viewer/pages/aside.js:112`, `viewer/pages/aside.js:124`, `viewer/pages/thread.js:1457`, `viewer/pages/projects.html:54`, `viewer/pages/projects.html:46`, `viewer/pages/agents.js:294`, `viewer/pages/agents.js:313`, `viewer/pages/agents.js:478`, `viewer/pages/agents.js:90`, `viewer/pages/projects.html:110`, `viewer/pages/projects.js:293`

### How do I collapse projects, search, or sort the thread list?

Select a project header to collapse or expand its group. A collapsed header shows the number of top-level threads and packages, and an amber dot if a hidden thread, project lead, or package member needs you. Your browser remembers collapsed projects and syncs them across its tabs. Searching temporarily expands matching projects without changing your saved choices; clearing the search restores them.

The Threads list and thread sidebar show the priority groups checked on each project’s Board: Active and Up next by default. Project sections with no threads left after filtering are hidden, along with their ordinary Project Lead rows. Needs you threads, including Project Leads, still appear; the currently open sidebar thread also stays visible, subject to saved collapse choices. Search results and Archived view include matching threads from unchecked groups.

Search by project name, thread or package title, or displayed status. Natural terms such as `reviewing`, `verifying`, and `needs you` work too. In Archived view, search matches project names, thread or package titles, `archived`, and each row's displayed status.

Use **Sort by** to choose **Last user turn** (the default), **Creation date**, or **Project name**. Within each project, started threads and packages appear above unopened stubs. With the default sort, the main list and thread sidebar move threads with a pulsing Working dot to the top of their project and bring those projects higher in the list. Search omits the extra priority for working threads, and Archived view sorts by the selected option alone. Threads stay grouped by project in every mode, and your browser remembers your choice.

Source: `viewer/app/boards.js:15-17`, `viewer/app/boards.js:88-100`, `viewer/app/routes.js:1074`, `viewer/pages/threads.js:225-237`, `viewer/pages/threads.js:279-298`, `viewer/pages/threads.html:21`, `viewer/pages/threads.html:25`, `viewer/pages/thread.html:36`, `viewer/pages/thread.html:40`, `viewer/pages/threads.js:17`, `viewer/pages/threads.js:21`, `viewer/pages/threads.js:22`, `viewer/pages/threads.js:35`, `viewer/pages/threads.js:38`, `viewer/pages/threads.js:101`, `viewer/pages/threads.js:136`, `viewer/pages/threads.js:140`, `viewer/pages/threads.js:151`, `viewer/pages/threads.js:155`, `viewer/pages/threads.js:229`, `viewer/pages/threads.js:233-241`, `viewer/pages/threads.js:282`, `viewer/pages/threads.js:315-323`, `viewer/pages/threads.js:321`, `viewer/pages/threads.js:329`, `viewer/pages/threads.js:330`, `viewer/pages/threads.js:333`, `viewer/pages/threads.js:339`, `viewer/pages/threads.js:347`, `viewer/pages/threads.js:356`, `viewer/pages/threads.js:357`, `viewer/pages/threads.js:358`, `viewer/pages/threads.js:361`, `viewer/app/routes.js:1079`, `viewer/pages/app.css:389`

### Does the thread list remember collapsed packages?

Yes. When you collapse a package group in the thread list, it stays collapsed when you reload in that browser. Each browser remembers its own choices.

Source: `viewer/pages/threads.js:54`, `viewer/pages/threads.js:170`

### Can I resize the sidebars on desktop?

Yes. On screens 900px and wider, drag the inner edge of the thread list or the right-hand Files sidebar with the mouse to resize it, or focus the divider and use Left/Right arrows. Double-click the divider (or press Home) to reset it to its default width. Each browser remembers your chosen widths.

Source: `viewer/pages/threads.js:484`, `viewer/pages/thread.js:5376`, `viewer/pages/app.css:123`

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

Source: `protocol/app/mapper.md:45`, `protocol/app/mapper.md:63`, `protocol/app/mapper.md:64`, `protocol/templates/IDEA.md:10`, `protocol/templates/IDEA.md:31`, `protocol/app/lead.md:376`, `protocol/templates/PLAN.md:16`, `protocol/templates/PLAN.md:38`, `protocol/templates/PLAN.md:48`, `protocol/templates/PLAN.md:83`, `protocol/templates/PLAN.md:132`, `protocol/app/lead.md:1830`, `protocol/app/sub-lead.md:326`, `protocol/app/sub-lead.md:332`, `protocol/app/sub-lead.md:450`, `protocol/app/lead.md:381`, `protocol/app/lead.md:403`, `protocol/app/lead.md:797`, `protocol/app/lead.md:848`, `protocol/app/sub-lead.md:307`, `protocol/app/lead.md:893`, `protocol/app/lead.md:259`, `protocol/app/sub-lead.md:303-307`

### What if the lead stops or I am finished with a thread?

When the lead is no longer live and the thread is eligible, **Restart lead** on the thread starts a replacement that picks up from the plan files and thread context (this stopped-lead panel stays hidden while a live restart from **Agents** is in progress). If an earlier queued delivery or its turn completion is still unsettled on the previous lead, the replacement waits to send later queued messages until the original machine settles that delivery and any usage holds; a message confirmed unsent returns to the queue in its original order. **Archive** stops the thread’s sessions and removes it from active lists. For ordinary worktrees, it attempts to commit changes, including a merge in progress, then removes the worktree if clean. It keeps worktrees with a rebase in progress or where a commit, status check or removal fails. Stopping a verifier force-removes its separate checkout without committing changes. A pending session or rebase can prevent archive from finishing; retry after resolving it. **Archive** is also refused before stopping or removing anything while a live lead restart or its cleanup is in progress, while a **Run a command** card is running or might still be starting (within 11 minutes of its latest Run attempt), or while an enrolled delivery, pinned legacy send, or receipt-linked turn completion is still unsettled (even when the queue is already empty), leaving the thread, uploads, and worktree intact until it finishes or settles.

On an older machine, a lost reply can leave a queued message held. The hub waits for evidence from the original legacy receipt before deciding whether the message was delivered, even after the machine upgrades. If the original message was already acknowledged, a confirmed stop can release its remaining turn hold and allow the replacement to continue.

If **Permission needed** is still open after an update, Wheelchair may be waiting for proof that the dismissal belongs to that card. This can happen even when the prompt has disappeared from the terminal. If the card stays open, use **Restart lead** in **Agents** for an eligible live lead, or use **Restart lead** in the thread once the original lead is confirmed stopped. The waiting messages stay in order and resume on the replacement, subject to any earlier unresolved delivery.

A package coordinator can archive once every linked part owned here is archived or has merged its current work. A reopened part or a linked part still starting blocks archive. A finished confirmed roadmap also needs its current closing summary card.

Source: `viewer/pages/thread.js:1732`, `viewer/pages/thread.js:1558`, `protocol/app/lead.md:1605`, `viewer/pages/thread.js:1108`, `viewer/app/threads.js:701`, `viewer/app/threads.js:703`, `protocol/app/lead.md:1895`, `viewer/app/threads.js:737-772`, `viewer/app/threads.js:800`, `viewer/app/threads.js:814`, `viewer/app/threads.js:832`, `viewer/app/threads.js:841`, `viewer/pages/threads.js:229`, `viewer/app/views.js:40`, `machine/service.js:3669`, `machine/service.js:3671`, `machine/service.js:3672`, `machine/service.js:3917`, `machine/service.js:3940`, `machine/service.js:3943`, `machine/service.js:3947`, `machine/service.js:3952`, `machine/service.js:3955`, `machine/service.js:3958`

### What if the lead ends a turn before finishing my request?

In an ordinary thread, when Wheelchair can confirm the lead received your message or card answer and the lead's turn ends with that work still due, it gives the lead one chance to pick it up. Your queued messages go first, so a stop or a correction wins. An answered question, a decision or agent the lead is waiting on, and work you stopped are left alone. A restarted lead gets the same unfinished requests as background, with the same single chance.

If the app cannot tell whether a saved idea reached the previous lead, the replacement keeps the idea in view and checks what already happened. It can ask whether to continue when those checks leave the next step unclear.

From chat, the lead can answer questions and investigate without making changes.
Before it starts a fix, plan or follow-up you asked for in chat, it asks you on a card.
Press **Fix it**, **Plan the fix** or **Open a follow-up**, or type a clear yes in that
card’s text box. A go-ahead in chat prompts the lead to point you to the card or ask which
offer you mean. **Leave it** closes the offer. The lead asks again if the pull request has
since merged or closed.

Source: `protocol/app/lead.md:61`, `protocol/app/lead.md:68`, `protocol/app/lead.md:86`, `protocol/app/lead.md:102`, `protocol/app/lead.md:128`

### How does Wheelchair finish and recover Codex turns?

Supported managed Codex panes use a Stop hook to tell Wheelchair a turn may have ended. Wheelchair saves the notice locally and waits for Codex’s session record to confirm the outcome. If Codex continues working after an initial Stop, the spinner stays on until the turn finishes. A fresh pane can establish its session record from its first verified Stop. Later Stops on the same log can reuse the verified position so earlier turns do not slow down the check.

Queued messages, card answers, saved reviewer reports, **Send now**, and restart context use durable receipts on enrolled Claude, Codex, Antigravity, and Kimi Code leads. OpenRouter/Pi uses its existing delivery path.

In a regular project thread with a live, ready Codex lead and a bound session record, a retained turn can recover a missed ending even if the queue is empty or a receipt owns a buffered draft. On structured Stop panes, Wheelchair can recover success, an ordinary usage limit, or an interruption tied to an accepted delivery receipt. Other terminal failures require the Stop notice. Already-running legacy panes keep their existing notification path.

When a successful turn uses the last of the ordinary quota, waiting messages resume in order after reset or an independent account switch. If an ordinary limit interrupted the turn, Wheelchair queues one `Continue.` ahead of waiting work. A limit recovered from the session record waits for reset. This recovery does not start a live account switch.

Scanner recovery requires an enrolled turn with an existing session record. If a pre-upgrade lead is already stuck, let it exit cleanly and press **Restart lead** to move its waiting queue to a replacement.

Source: `connectors/codex/machine.js:498`, `machine/lib/structured-turns.js:193`, `connectors/codex/stop-evidence.js:94`, `viewer/app/sessions.js:1366`, `viewer/app/sessions.js:1413`, `machine/lib/managed-turns.js:349`, `viewer/pages/thread.js:1732`


### What if the new lead cannot finish starting?

The thread shows **The new lead could not finish starting** and holds queued work. Press **Stop and restart** to stop that attempt and start recovery.

Source: `viewer/app/succession.js:968-984`, `viewer/pages/thread.js:4176`
