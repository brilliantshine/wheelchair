# Linear

### How do I connect Linear?

Open **Projects**, select the project, and open its **Settings** tab. Under **Linear**, choose **Sign in to a workspace**, or **Sign in to another workspace** if one is already signed in here. In **Set up Linear**, switch to the right workspace in Linear, open **Open the prefilled Linear app form ↗**, and save it. Copy the client ID into **Client ID**, choose **Sign in**, and finish in Linear. Only a workspace admin can register the app; ask one for the client ID if needed.

Source: `viewer/pages/projects.html:117-122`, `viewer/pages/project-linear.js:44-52`, `viewer/pages/project-linear.js:78-80`, `viewer/pages/project-linear.js:87`

### Can projects share a sign-in or use different workspaces?

Yes. Under **Choose a workspace**, press **Choose** beside a workspace already signed in. Projects using it share that person's sign-in. To use a different workspace, choose **Sign in to another workspace** and complete its setup. Different projects can use different workspaces.

Source: `viewer/pages/project-linear.js:40-42`, `viewer/pages/project-linear.js:81-87`, `viewer/pages/project-linear.js:89`, `viewer/app/linear/projects.js:69-72`

### How do I change or stop using a workspace?

In the project's **Linear workspace** section, choose **Change workspace** or **Stop using Linear here**, then follow the confirmation. The page tells you how many posts are waiting. Changing or stopping drops that project's unfinished posts; a post already being sent may still reach Linear. Other projects keep their connection, and the person stays signed in.

Source: `viewer/pages/project-linear.js:81-90`, `viewer/pages/project-linear.js:101`, `viewer/app/linear/projects.js:69-72`, `viewer/app/linear/writes.js:183-187`

### What if a sign-in ends or the return address changes?

Choose **Reconnect** in the project's settings or under **Settings → Linear**. If needed, the page asks for a client ID. If another person signs in to a workspace already signed in here, Wheelchair refuses the new sign-in and tells you to sign out of that workspace first. If reconnecting returns to another workspace, the notice names both. If **Linear is unreachable**, Wheelchair keeps trying. For a changed return address, add the shown address in Linear, then choose **I added it** under **Settings → Linear**.

Source: `viewer/pages/project-linear.js:95-100`, `viewer/pages/linear-settings.js:33-42`, `viewer/pages/linear-common.js:27-28`, `viewer/app/linear/attempts.js:120-127`

### What happens when I sign out?

In main **Settings → Linear**, **Signed-in workspaces** lists each workspace and its projects. Choose **Sign out** for one workspace and confirm. The confirmation names projects that will lose their connection, including disconnected projects, and shows waiting posts. Signing out drops unfinished posts; a post already being sent may still reach Linear. If Linear could not be told to revoke access, Wheelchair says how to remove it in Linear's settings.

Source: `viewer/pages/linear-settings.js:25-26`, `viewer/pages/linear-settings.js:29-31`, `viewer/pages/linear-settings.js:40-41`, `viewer/pages/linear-settings.js:50`, `viewer/app/linear/signin.js:102-132`, `viewer/app/linear/writes.js:183-187`

### What happened to my sign-in from before the update?

An earlier readable sign-in moves to the workspace list, but no project is connected to it automatically. Choose it in a project's settings. Posts that had not gone out yet were dropped by the update. An unused earlier client ID is offered as **From before the update** when setting up a workspace.

Source: `viewer/app/linear/upgrade.js:43-63`, `viewer/pages/project-linear.js:42`, `viewer/app/linear/index.js:53-60`, `viewer/app/linear/index.js:72-77`, `viewer/pages/project-linear.js:48`

### What stays on this computer?

Wheelchair keeps each workspace's registration, sign-in and posts, and the projects' workspace choices in its local state. Settled post receipts are kept for 30 days. An agent that can read your files directly could open the saved sign-in. See [how to report a problem](threads.md#how-do-i-report-a-problem) for what problem reports filter and how to review one.

Source: `viewer/app/linear/workspace.js:19-26`, `viewer/app/linear/workspace.js:37-38`, `viewer/app/linear/projects.js:8-10`, `viewer/app/linear/writes.js:27`, `viewer/app/linear/signin.js:25`

### How do I show Linear issues on a board?

Connect a workspace in the project's settings. Under **Linear**, turn on **Show Linear issues on the board**, then choose a team or Linear project to follow. You can search the list. Turning it off, or changing the project's workspace, hides issues and notes but keeps your links and choices. A change already being sent can still finish.

Source: `viewer/pages/project-linear-board.js:93-137`, `viewer/app/linear-board/index.js:282-293`, `viewer/app/linear-board/index.js:34-38`, `viewer/app/linear-board/index.js:296-338`

### How do board lanes match Linear states?

In the same settings, choose a state for each lane, for each team. By default Active uses the first started state, Up next the first unstarted state, and Backlog the first backlog state. Someday starts unmatched. One state can match only one lane. An unmatched lane keeps moves on this board. Changing the matching sends nothing to Linear.

Source: `viewer/pages/project-linear-board.js:138-166`, `viewer/app/linear-board/match.js:7-27`, `viewer/app/linear-board/index.js:296-331`

### What Linear issues does the board show?

The board shows open issues you created or are assigned in the team or project you follow, alongside threads and saved ideas. A linked thread or idea takes the place of its issue card. Cards show the issue number and owner; the number opens Linear. Search can find an issue number or owner. Issue cards do not appear in the Threads list.

The board follows Linear. When someone changes an issue's state or its matching label there, its card moves, normally within about a minute. A state you matched to a lane puts the card in that lane. Other started states go to Active, other unstarted states to Up next, and the rest to Backlog.

Source: `viewer/app/linear-board/match.js:37-46`, `viewer/app/linear-board/index.js:68-113`, `viewer/pages/board-linear.js:86-102`, `viewer/pages/project-board.js:333`, `viewer/app/linear-board/match.js:14-21`, `viewer/app/linear-board/sync.js:171-190`

### How do I link, create or unlink an issue?

Open a thread or saved idea's card menu. Choose **Link an existing issue** and search by title or number. Or choose **Create an issue**, edit its title and description, and choose a team if asked. Creation sends the text you approve. A started thread's new issue is assigned to you; a saved idea's is unassigned. Linking a saved idea moves it to the issue's lane, and to its category if a label matches; a started thread stays where it is. To remove a link, choose **Unlink** and confirm. Linking and unlinking do not change the issue in Linear (though with **Give new threads an issue** on, an included linked thread then posts its status and key moments there), and unlinking drops a change that is still waiting to be sent.

Source: `viewer/pages/board-linear.js:177-193`, `viewer/pages/board-linear.js:208-253`, `viewer/pages/board-linear.js:415-465`, `viewer/app/linear-board/actions.js:142-215`, `viewer/app/linear-board/actions.js:359-415`

### How do I start work on an issue?

Choose **Start** on its card. If a teammate has it, the board names them and asks you to continue. The New thread screen opens filled in with the issue's title and description, which you can edit. Nothing starts until you press **Start**. Starting puts the thread in Active, assigns the issue to you and moves it to the team’s matching state, usually In Progress. An issue already in Active keeps its state. If Active has no match, the issue’s state stays as it is. If the owner changed while you were writing, you can go back or choose **Take it anyway**. If the issue is no longer available, your text stays and you can start without it. **Save for later** makes a linked idea without changing Linear. Opening a linked idea also warns before taking a teammate's issue. When an agent opens a linked idea for you, there is no warning: it takes the issue only if nobody or you have it, and leaves a teammate's issue alone.

If the issue has a handoff, use [the pickup action](#how-do-i-pick-up-a-linear-handoff) to continue the existing work.

Source: `viewer/pages/project-board.js:230-247`, `viewer/pages/new-linear.js:20-96`, `viewer/pages/thread/stub.js:280-335`, `viewer/app/linear-board/actions.js:430-504`, `viewer/app/linear-board/actions.js:554-592`

### How do I reassign an issue?

Choose its owner or **Reassign issue** in the card menu. Search the people picker and choose a teammate, yourself or Nobody. A linked thread stays on the board. An issue card can leave after reassignment if you did not create it and it is no longer yours. If you hold the linked thread and a teammate takes the issue, you can [offer the thread to that teammate](#how-do-i-send-a-thread-when-its-linear-issue-is-reassigned).

Source: `viewer/pages/board-linear.js:86-117`, `viewer/pages/board-linear.js:177-185`, `viewer/pages/board-linear.js:378-413`, `viewer/app/linear-board/match.js:43-46`, `viewer/app/linear-handoff-context.js:55-76`

### How do I send a thread when its Linear issue is reassigned?

After Linear confirms that an issue linked to your thread is assigned to a teammate, open the thread to see the handoff offer. This works whether you assigned the issue in Wheelchair or in Linear. While the thread is busy, the offer shows what it is waiting for. You can review it when the idea is confirmed and mapping is complete, when the plan is approved before building, when the work is complete and its pull request is still open, or when a package coordinator is quiet and on its branch. A build already underway needs to finish building and checking. See [when a thread can be exported](handoffs.md#when-can-i-export-a-thread) for other holds.

Source: `viewer/app/linear-board/sync.js:22-44`, `viewer/app/handoff.js:379-410`, `viewer/app/linear-handoffs.js:230-237`, `viewer/pages/thread/linear-handoff.js:145-160`

Choose **Review & share…** to see the assignee, workspace, issue and filename. Read the chat history in the preview or choose **Inspect full file**. Anyone who can view the issue can find the attachment. Any member of that Linear workspace who gets the file link can open it. Choose **Approve & attach to** the issue to share that exact file. A changed destination or export needs a fresh review. Use **Not now** to hide the offer and **Reopen Linear handoff** in the thread menu when you are ready. **Take it back** reassigns the issue to you.

Source: `viewer/pages/thread/linear-handoff.js:157-160`, `viewer/pages/thread/linear-handoff.js:309-351`, `viewer/pages/thread/head-menu.js:175-179`, `viewer/app/linear-handoffs.js:153-184`, `viewer/app/linear-handoffs.js:268-292`, `viewer/app/linear-handoff-publication.js:71-94`

The original thread stops taking work before the attachment becomes available. If Wheelchair is still waiting for Linear to confirm the attachment, use **Retry sharing** when offered. It checks the same attempt and keeps the approved file. **Attached · Waiting for pickup** means the file is on the issue. **Picked up elsewhere** appears once Wheelchair verifies the pickup receipt and the matching Git claim. The receipt confirms the recipient has applied the import and linked the issue. For taking the work back before pickup, see [Undo hand-off](handoffs.md#can-i-undo-a-handoff).

Source: `viewer/app/linear-handoff-publication.js:35-49`, `viewer/app/linear-handoff-publication.js:65-97`, `viewer/app/linear-handoffs.js:218-228`, `viewer/app/linear-handoffs.js:332-336`, `viewer/pages/thread/linear-handoff.js:165-187`, `viewer/pages/thread/linear-handoff.js:200-208`, `viewer/app/linear-handoff-receipts.js:94-112`, `viewer/app/handoff-ops.js:222-251`

### How do I pick up a Linear handoff?

On the board for the matching project, choose **Pick up handoff** on the assigned issue. Wheelchair saves the link before the lead can resume. The thread moves to Active and the issue moves to the team’s matching state if it needs to move forward. If the app shows **Resume pickup**, use it to finish the same import. If a teammate sends you back a newer handoff for that issue, choose **Pick up return** on your original handed-off thread. The newer handoff updates that thread and keeps its issue link.

Source: `viewer/pages/board-linear.js:259-327`, `viewer/pages/project-board.js:170-185`, `viewer/app/handoff-import.js:40-55`, `viewer/app/handoff-import.js:77-108`, `viewer/app/handoff-ops.js:228-277`, `viewer/app/linear-board/actions.js:95-134`, `viewer/app/linear-handoff-recipient.js:133-154`, `viewer/app/linear-handoff-recipient.js:332-368`

If the card shows **Access needed**, read the reason. You may need the project that matches the handoff, access to its GitHub repository, or the right Linear workspace and account. A temporary connection problem can also hold up a pickup. If another active thread already links the issue, Wheelchair reports the conflict and stops pickup. After fixing the access problem, press **Check access again**. It only checks access. Press **Pick up handoff** or **Pick up return** when the card is ready to claim the work. If you can open the issue in Linear, you can download the attachment there and [import the file manually](handoffs.md#how-do-i-import-a-handoff).

Source: `viewer/pages/board-linear.js:315-335`, `viewer/pages/board-linear.js:345-366`, `viewer/pages/project-board.js:170-192`, `viewer/app/handoff-import.js:61-69`, `viewer/app/linear-board/actions.js:45-83`, `viewer/app/linear-board/actions.js:93-102`, `viewer/app/linear-handoff-recipient.js:156-173`, `viewer/app/linear-handoff-recipient.js:302-368`

### What changes reach Linear?

Moving a linked card to a matched lane can change the issue's state. Moving it to a category can change matching labels. Reassigning, starting work and creating an issue also send changes. Changes are checked against what you saw, so a teammate's later edit can stop a send. A finished or deleted issue is not reopened by moving its card. Moving to an unmatched lane, setting up the board, saving for later, and creating, renaming or deleting categories send nothing. Linking and unlinking do not change the issue in Linear. With **Give new threads an issue** on, an included linked thread then posts its status and key moments there, as described below. When the switch is off, finishing, merging or archiving a thread sends nothing.

Source: `viewer/app/linear-board/match.js:97-127`, `viewer/app/linear-board/actions.js:225-302`, `viewer/app/linear-board/actions.js:474-504`, `viewer/app/linear-board/index.js:296-326`, `viewer/app/linear-board/changes.js:36-76`, `viewer/app/linear-board/changes.js:87-161`, `viewer/app/linear-updates/runs.js:8-16`, `viewer/app/linear-updates/index.js:257-270`

### How do categories match Linear labels?

A category matches a label with the same name, ignoring case and spaces around it. A team label wins over a workspace label; label groups do not match. Moving a card between categories removes labels that match board categories and adds the new match, leaving other labels alone. A category marked **On this board only** has no matching label for the teams in use. When only some teams lack the label, the board names them. Both notes show in the By topic view. Renaming a category does not move cards or change Linear.

Source: `viewer/app/linear-board/match.js:48-65`, `viewer/app/linear-board/match.js:103-117`, `viewer/app/linear-board/match.js:135-143`, `viewer/pages/project-board.js:360-362`

### What do the Linear notes and banners mean?

**Change waiting** means a change has not settled. If Linear changed in the meantime or refused a change, the card and a message above the lanes explain what happened. The card offers **Try again** or **Dismiss**. If someone takes an issue after you start, the thread keeps running; choose **Take it back** or **Dismiss**. A finished or cancelled issue is marked on its linked card. A deleted issue, or one you can no longer access, has an **Unlink issue** option. If creation is refused, try again with the text you entered.

If Linear is unreachable, the last known issues remain and the banner shows waiting changes. You can still use the board; issue search, choosing a team for a new issue and some settings need a connection. If your sign-in ended, reconnect from project settings. Waiting changes resume when the same person reconnects.

Source: `viewer/pages/board-linear.js:53-76`, `viewer/pages/board-linear.js:108-175`, `viewer/pages/board-linear.js:467-473`, `viewer/pages/project-linear-board.js:129-135`, `viewer/app/linear-board/changes.js:225-313`, `viewer/app/linear-board/changes.js:315-353`

### What can the project lead see and do with Linear?

The project lead can see the issue number, title, link, owner, status and whether a change is waiting or has a problem on a board card. It can search issues in the followed team or project and read the start of their descriptions (up to 1,000 characters), and look up teams, projects, labels and states. Descriptions can also reach an agent when you send them or save them in an idea. It can move a linked thread or idea, which can change its issue's state or labels, and open a saved idea, taking on its linked issue if nobody or you have it. It can save setup suggestions to create or link issues for your approval, and ask you to create labels, teams, states or projects on a card. It cannot move an issue card, reassign or unlink issues. Sign-in details do not go to agents, and saved issue details and links do not go into handoffs or problem reports.

Source: `viewer/app/project-lead-linear.js:226-272`, `viewer/app/project-lead-linear.js:60-86`, `viewer/app/linear-setup/creations.js:10-14`, `viewer/app/project-lead-actions.js:480-516`, `viewer/app/linear-board/index.js:49-65`, `viewer/app/linear-board/actions.js:225-248`, `viewer/test/linear-privacy.test.js:185-227`, `viewer/app/linear-board/actions.js:554-592`

### Who receives Linear comments?

New comments on a currently linked issue can reach its thread lead. A Linear mention of the person signed in to that workspace goes to its project lead when project leads are on. If project leads are off and the issue has a current link, its thread lead can receive the mention. If you deliberately stopped the project lead, its Linear Inbox mention stays available until you resume the lead.

The lead can answer on the Linear issue or ask you in Wheelchair. Replies carry the usual Wheelchair agent attribution. Wheelchair can post one reply to each source comment.

If several projects have equal claims, the comment stays in Linear. In the affected project’s **Settings** tab under **Linear**, the notice links to the issue and explains whether to keep one current link or narrow the overlapping scope.

Source: `viewer/app/linear-comments/index.js:647-669`, `viewer/app/linear-comments/index.js:716-761`, `viewer/app/linear-comments/actions.js:349-488`, `viewer/pages/project-linear.js:54-76`, `protocol/app/lead.md:226-236`

### What does Give new threads an issue do?

In the project's **Settings** tab under **Linear**, when **Show Linear issues on the board** is on, turn on **Give new threads an issue** (off by default). If you follow more than one team, choose one under **New issues go to**; otherwise the first followed team is used. If your chosen team stops being followed, Wheelchair falls back to the first followed team.

Threads that are already running when you turn the switch on are left alone. Turning it on records the current time, and only threads and rounds started at or after that time are included. Rounds that were already being updated carry on when you turn the switch off and on again. A thread that only answers a question gets no issue; the lead sends issue text once real work begins, such as at the start of a small fix or after planning is agreed. Assistant and project lead threads, handed-off threads, and the arriving round of an imported thread do not get automatic issues.

Once work begins on an unlinked thread, the lead writes the title, description and summary without asking you first, and Wheelchair creates the issue with the line "Written by an agent in Wheelchair." If a thread already has an issue (started from one, linked, or created by hand), Wheelchair uses that issue and never edits its title or description. For issues it created, later rewordings leave any field a person edited in Linear alone. Leads are instructed to write for teammates and never include private chat, stub or package summaries, roadmap titles or scope, reviewer findings, agent names, or local paths; text that matches a credential is refused before saving.

Source: `viewer/pages/project-linear-board.js:168-184`, `viewer/app/linear-board/store.js:16-17`, `viewer/app/linear-board/index.js:291`, `viewer/app/linear-board/index.js:277-280`, `viewer/app/linear-board/index.js:320-323`, `viewer/app/linear-updates/runs.js:8-16`, `viewer/app/linear-updates/runs.js:29-36`, `viewer/app/linear-updates/index.js:10`, `viewer/app/linear-updates/index.js:157-161`, `viewer/app/linear-updates/index.js:203-213`, `viewer/app/linear-updates/card.js:9-16`, `viewer/app/linear-updates/card.js:34-61`, `viewer/app/linear-updates/index.js:359-372`, `viewer/app/linear-updates/index.js:394-401`, `viewer/app/linear/writes.js:8-10`, `viewer/app/linear/writes.js:238-243`, `protocol/app/lead.md:213-220`, `protocol/app/coordinator.md:16-19`

### How are automatic issues updated for rounds, packages and outages?

The issue of each round gets one status comment, which Wheelchair edits in place. It shows the step (**Planning**, **Approved**, **Building**, **Checking**, **Pull request ready**, **Merged**, **Blocked** or **Stopped**), the lead's summary and any pull request links. When the step is **Blocked**, it shows what the work is blocked on instead of the summary. A package shows only **Planning**, **Building**, **Blocked**, **Stopped** or **Finished**, with how many parts are merged.

Wheelchair adds a new comment only at three moments: when a pull request is ready for review (once per pull request), when work becomes blocked (leads are told not to use this for a question or approval waiting on you), and when work is merged (once per round). A moment that is no longer true is not posted. For example, if work resumes before the ready comment is sent, that comment is dropped; if the pull request becomes ready again later, it can be posted then.

When a round merges, Wheelchair moves the issue to the team's first completed state. When a thread is archived without merging, the status comment says **Stopped** and the issue's state is left where it is. If finished work is reopened while the issue is still in the finished state recorded when it finished, Wheelchair moves it back to in progress; if someone moved it since, it is left alone.

Later rounds in the same thread get their own new issue; the earlier issue still gets its **Merged** status and moves to the completed state if that had not happened yet, and the new issue's description ends with `Follows <earlier issue URL>`. A package keeps one issue that tracks how many parts are merged and moves to the team's first completed state when the package is **Finished**, with no separate merged comment. Once the roadmap is confirmed and the package's issue exists in Linear, unstarted parts with coordinator-written titles and descriptions get sub-issues (or ordinary issues ending with `Part of <package issue URL>` if Linear refuses the parent). Removed parts are moved to a cancelled state, and starting a part moves its issue to the member thread. Unstarted parts are hidden from the board, and Link and Start on them are refused with "The package's coordinator starts this part."

Unlinking an issue stops automatic creation and updates for that round; linking another issue clears that stop and resumes updates on the new issue. While Linear is down or you are signed out, threads start and run normally and the lead's text is saved locally. When the connection returns, Wheelchair posts the latest status and any current key moment that has not already been sent. A moment that came and went during the outage is not posted. A comment that was already on its way when the outage began is still sent, so you may see two. Turning the switch off stops updates that are still waiting; only what is already on its way to Linear is sent.

Source: `viewer/app/linear-updates/steps.js:26-76`, `viewer/app/linear-updates/steps.js:5-23`, `viewer/app/linear-updates/index.js:257-270`, `viewer/app/linear-updates/index.js:327-357`, `viewer/app/linear-updates/index.js:374-390`, `viewer/app/linear-updates/runs.js:18-37`, `viewer/app/linear-updates/parts.js:10-74`, `viewer/app/linear-updates/outbox.js:10-86`, `viewer/app/linear-board/actions.js:167`, `viewer/app/linear-board/actions.js:170-172`, `viewer/app/linear-board/actions.js:199-212`, `viewer/app/linear-board/actions.js:439`, `viewer/app/linear-board/changes.js:78-85`, `viewer/app/linear-board/changes.js:246-255`, `viewer/app/linear-board/store.js:64-87`, `viewer/app/linear-board/sync.js:58-59`, `viewer/app/linear-board/match.js:128-132`, `viewer/app/linear-updates/card.js:34-61`, `protocol/app/lead.md:220-224`

### How do I move my existing board to Linear?

Turning **Show Linear issues on the board** on starts a setup job and wakes the project lead to compare your unlinked board items with open issues in the followed team or project, only when there is no setup for that workspace and team or project yet and something is left to list. If the board is already on, choose **Start setup** in the project's Linear settings. Open the setup page from there, or from **Open setup** on the **Needs you** card in the project lead's chat when the proposal is ready, stops, or waits after the lead stops comparing.

You can edit any row's action, text or target before approving. Only unopened saved ideas can be merged into another kept saved idea or dropped. An idea with attachments cannot be merged, and an idea that belongs to a package can be neither merged nor dropped. Merging appends the idea's text and archives it, and dropping archives it (with a warning when it has attachments). Archiving and created issues, labels, teams, states and projects have no undo. Only you can approve the setup on the setup page; the project lead can only save suggestions and cannot approve the setup.

After approval, the hub works through the list alone—labels, then creates and links in board order, then merges, then drops—settling about one created issue every ten seconds. You can **Pause** and **Resume** at any time; an item already being sent finishes or settles before stopping. If Linear is off or signed out, setup cannot approve or resume until you fix it ("Turn Linear on for this project first." or "Sign in to Linear again first."). If Linear refuses a write, setup stops and shows the reason so you can adjust the row and resume. On Linear's free plan (250 active issues and 2 teams), the page warns before approval when planned creates would pass 250 active issues.

Source: `viewer/app/linear-setup/routes.js:1-39`, `viewer/app/linear-setup/items.js:17-20`, `viewer/app/linear-setup/runner.js:10-19`, `viewer/app/linear-setup/notice.js:3-11`, `viewer/app/hub.js:97`, `protocol/app/project-lead.md:186-232`

### How do I ask the project lead to create labels, teams, states or projects in Linear?

Ask the project lead in chat. It posts a **Create in Linear?** card showing the exact items to create (up to 20 per card). The card can contain a new team and labels or states that belong to it; on the card, `#1` means the first item listed. Only you can press **Create** or **Don't create**—the assistant and project lead are refused. Once approved, the hub creates items one at a time and reports each result (`Created`, `Already there` or `Not created`) back to the project lead.

Source: `viewer/app/linear-setup/creations.js:10-14`, `viewer/app/linear-setup/creations.js:60-76`, `viewer/app/linear-setup/creations.js:156-185`, `viewer/app/project-lead-actions.js:641`, `viewer/app/threads.js:1480`, `protocol/app/cards-lead.md:559-589`
