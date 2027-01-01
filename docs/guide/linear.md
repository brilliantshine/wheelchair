# Linear

### How do I connect Linear?

Open **Projects**, select the project, and open its **Settings** tab. Under **Linear**, choose **Sign in to a workspace**, or **Sign in to another workspace** if one is already signed in here. In **Set up Linear**, switch to the right workspace in Linear, open **Open the prefilled Linear app form ↗**, and save it. Copy the client ID into **Client ID**, choose **Sign in**, and finish in Linear. Only a workspace admin can register the app; ask one for the client ID if needed.

Source: `viewer/pages/projects.html:112-116`, `viewer/pages/project-linear.js:43-51`, `viewer/pages/project-linear.js:62-64`, `viewer/pages/project-linear.js:71`

### Can projects share a sign-in or use different workspaces?

Yes. Under **Choose a workspace**, press **Choose** beside a workspace already signed in. Projects using it share that person's sign-in. To use a different workspace, choose **Sign in to another workspace** and complete its setup. Different projects can use different workspaces.

Source: `viewer/pages/project-linear.js:39-41`, `viewer/pages/project-linear.js:65-71`, `viewer/pages/project-linear.js:73`, `viewer/app/linear/projects.js:67-70`

### How do I change or stop using a workspace?

In the project's **Linear workspace** section, choose **Change workspace** or **Stop using Linear here**, then follow the confirmation. The page tells you how many posts are waiting. Changing or stopping drops that project's unfinished posts; a post already being sent may still reach Linear. Other projects keep their connection, and the person stays signed in.

Source: `viewer/pages/project-linear.js:65-74`, `viewer/pages/project-linear.js:85`, `viewer/app/linear/projects.js:67-70`, `viewer/app/linear/writes.js:133-137`

### What if a sign-in ends or the return address changes?

Choose **Reconnect** in the project's settings or under **Settings → Linear**. If needed, the page asks for a client ID. If another person signs in to a workspace already signed in here, Wheelchair refuses the new sign-in and tells you to sign out of that workspace first. If reconnecting returns to another workspace, the notice names both. If **Linear is unreachable**, Wheelchair keeps trying. For a changed return address, add the shown address in Linear, then choose **I added it** under **Settings → Linear**.

Source: `viewer/pages/project-linear.js:79-84`, `viewer/pages/linear-settings.js:33-42`, `viewer/pages/linear-common.js:24-25`, `viewer/app/linear/attempts.js:119-126`

### What happens when I sign out?

In main **Settings → Linear**, **Signed-in workspaces** lists each workspace and its projects. Choose **Sign out** for one workspace and confirm. The confirmation names projects that will lose their connection, including disconnected projects, and shows waiting posts. Signing out drops unfinished posts; a post already being sent may still reach Linear. If Linear could not be told to revoke access, Wheelchair says how to remove it in Linear's settings.

Source: `viewer/pages/linear-settings.js:25-26`, `viewer/pages/linear-settings.js:29-31`, `viewer/pages/linear-settings.js:40-41`, `viewer/pages/linear-settings.js:50`, `viewer/app/linear/signin.js:102-129`, `viewer/app/linear/writes.js:133-137`

### What happened to my sign-in from before the update?

An earlier readable sign-in moves to the workspace list, but no project is connected to it automatically. Choose it in a project's settings. Posts that had not gone out yet were dropped by the update. An unused earlier client ID is offered as **From before the update** when setting up a workspace.

Source: `viewer/app/linear/upgrade.js:43-63`, `viewer/pages/project-linear.js:41`, `viewer/app/linear/index.js:23-30`, `viewer/app/linear/index.js:69-74`, `viewer/pages/project-linear.js:47`

### What stays on this computer?

Wheelchair keeps each workspace's registration, sign-in and posts, and the projects' workspace choices in its local state. Settled post receipts are kept for 30 days. An agent that can read your files directly could open the saved sign-in. See [how to report a problem](threads.md#how-do-i-report-a-problem) for what problem reports filter and how to review one.

Source: `viewer/app/linear/workspace.js:17-20`, `viewer/app/linear/workspace.js:31-32`, `viewer/app/linear/projects.js:8-10`, `viewer/app/linear/writes.js:9`, `viewer/app/linear/signin.js:25`

### How do I show Linear issues on a board?

Connect a workspace in the project's settings. Under **Linear**, turn on **Show Linear issues on the board**, then choose a team or Linear project to follow. You can search the list. Turning it off, or changing the project's workspace, hides issues and notes but keeps your links and choices. A change already being sent can still finish.

Source: `viewer/pages/project-linear-board.js:91-135`, `viewer/app/linear-board/index.js:255-266`, `viewer/app/linear-board/index.js:33-37`, `viewer/app/linear-board/index.js:269-298`

### How do board lanes match Linear states?

In the same settings, choose a state for each lane, for each team. By default Active uses the first started state, Up next the first unstarted state, and Backlog the first backlog state. Someday starts unmatched. One state can match only one lane. An unmatched lane keeps moves on this board. Changing the matching sends nothing to Linear.

Source: `viewer/pages/project-linear-board.js:136-163`, `viewer/app/linear-board/match.js:7-27`, `viewer/app/linear-board/index.js:269-297`

### What Linear issues does the board show?

The board shows open issues you created or are assigned in the team or project you follow, alongside threads and saved ideas. A linked thread or idea takes the place of its issue card. Cards show the issue number and owner; the number opens Linear. Search can find an issue number or owner. Issue cards do not appear in the Threads list.

The board follows Linear. When someone changes an issue's state or its matching label there, its card moves, normally within about a minute. A state you matched to a lane puts the card in that lane. Other started states go to Active, other unstarted states to Up next, and the rest to Backlog.

Source: `viewer/app/linear-board/match.js:37-46`, `viewer/app/linear-board/index.js:67-104`, `viewer/pages/board-linear.js:70-88`, `viewer/pages/project-board.js:277`, `viewer/app/linear-board/match.js:14-21`, `viewer/app/linear-board/sync.js:141-160`

### How do I link, create or unlink an issue?

Open a thread or saved idea's card menu. Choose **Link an existing issue** and search by title or number. Or choose **Create an issue**, edit its title and description, and choose a team if asked. Creation sends the text you approve. A started thread's new issue is assigned to you; a saved idea's is unassigned. Linking a saved idea moves it to the issue's lane, and to its category if a label matches; a started thread stays where it is. To remove a link, choose **Unlink** and confirm. Linking and unlinking do not change the issue in Linear (though with **Give new threads an issue** on, an included linked thread then posts its status and key moments there), and unlinking drops a change that is still waiting to be sent.

Source: `viewer/pages/board-linear.js:160-176`, `viewer/pages/board-linear.js:191-235`, `viewer/pages/board-linear.js:289-339`, `viewer/app/linear-board/actions.js:15-84`, `viewer/app/linear-board/actions.js:227-275`

### How do I start work on an issue?

Choose **Start** on its card. If a teammate has it, the board names them and asks you to continue. The New thread screen opens filled in with the issue's title and description, which you can edit. Nothing starts until you press **Start**. Starting assigns the issue to you and may move its state forward. If the owner changed while you were writing, you can go back or choose **Take it anyway**. If the issue is no longer available, your text stays and you can start without it. **Save for later** makes a linked idea without changing Linear. Opening a linked idea also warns before taking a teammate's issue. When an agent opens a linked idea for you, there is no warning: it takes the issue only if nobody or you have it, and leaves a teammate's issue alone.

Source: `viewer/pages/project-board.js:187-203`, `viewer/pages/new-linear.js:20-97`, `viewer/pages/thread/stub.js:280-335`, `viewer/app/linear-board/actions.js:290-368`, `viewer/app/linear-board/actions.js:418-453`

### How do I reassign an issue?

Choose its owner or **Reassign issue** in the card menu. Search the people picker and choose a teammate, yourself or Nobody. A linked thread stays on the board. An issue card can leave after reassignment if you did not create it and it is no longer yours.

Source: `viewer/pages/board-linear.js:70-100`, `viewer/pages/board-linear.js:160-168`, `viewer/pages/board-linear.js:252-287`, `viewer/app/linear-board/match.js:43-46`

### What changes reach Linear?

Moving a linked card to a matched lane can change the issue's state. Moving it to a category can change matching labels. Reassigning, starting work and creating an issue also send changes. Changes are checked against what you saw, so a teammate's later edit can stop a send. A finished or deleted issue is not reopened by moving its card. Moving to an unmatched lane, setting up the board, saving for later, and creating, renaming or deleting categories send nothing. Linking and unlinking do not change the issue in Linear. With **Give new threads an issue** on, an included linked thread then posts its status and key moments there, as described below. When the switch is off, finishing, merging or archiving a thread sends nothing.

Source: `viewer/app/linear-board/match.js:97-127`, `viewer/app/linear-board/actions.js:94-171`, `viewer/app/linear-board/actions.js:334-368`, `viewer/app/linear-board/index.js:269-297`, `viewer/app/linear-board/changes.js:36-76`, `viewer/app/linear-board/changes.js:87-161`, `viewer/app/linear-updates/runs.js:8-16`, `viewer/app/linear-updates/index.js:253-266`

### How do categories match Linear labels?

A category matches a label with the same name, ignoring case and spaces around it. A team label wins over a workspace label; label groups do not match. Moving a card between categories removes labels that match board categories and adds the new match, leaving other labels alone. A category marked **On this board only** has no matching label for the teams in use. When only some teams lack the label, the board names them. Both notes show in the By topic view. Renaming a category does not move cards or change Linear.

Source: `viewer/app/linear-board/match.js:48-65`, `viewer/app/linear-board/match.js:103-117`, `viewer/app/linear-board/match.js:135-143`, `viewer/pages/project-board.js:304-306`

### What do the Linear notes and banners mean?

**Change waiting** means a change has not settled. If Linear changed in the meantime or refused a change, the card and a message above the lanes explain what happened. The card offers **Try again** or **Dismiss**. If someone takes an issue after you start, the thread keeps running; choose **Take it back** or **Dismiss**. A finished or cancelled issue is marked on its linked card. A deleted issue, or one you can no longer access, has an **Unlink issue** option. If creation is refused, try again with the text you entered.

If Linear is unreachable, the last known issues remain and the banner shows waiting changes. You can still use the board; issue search, choosing a team for a new issue and some settings need a connection. If your sign-in ended, reconnect from project settings. Waiting changes resume when the same person reconnects.

Source: `viewer/pages/board-linear.js:44-67`, `viewer/pages/board-linear.js:94-158`, `viewer/pages/board-linear.js:341-347`, `viewer/pages/project-linear-board.js:129-135`, `viewer/app/linear-board/changes.js:201-296`, `viewer/app/linear-board/changes.js:298-336`

### What can the project lead see and do with Linear?

The project lead can see the issue number, title, link, owner, status and whether a change is waiting or has a problem on a board card. It can move a linked thread or idea, which can change its issue's state or labels. It can also open a saved idea, which takes on its linked issue if nobody or you have it. It cannot move an issue card or reassign, link, create or unlink issues. Issue descriptions reach an agent when you send them or save them in an idea. Sign-in details do not go to agents, and saved issue details and links do not go into handoffs or problem reports.

Source: `viewer/app/project-lead-actions.js:458-494`, `viewer/app/linear-board/index.js:48-64`, `viewer/app/linear-board/actions.js:94-117`, `viewer/test/linear-privacy.test.js:185-227`, `viewer/app/linear-board/actions.js:418-453`

### What does Give new threads an issue do?

In the project's **Settings** tab under **Linear**, when **Show Linear issues on the board** is on, turn on **Give new threads an issue** (off by default). If you follow more than one team, choose one under **New issues go to**; otherwise the first followed team is used. If your chosen team stops being followed, Wheelchair falls back to the first followed team.

Threads that are already running when you turn the switch on are left alone. Turning it on records the current time, and only threads and rounds started at or after that time are included. Rounds that were already being updated carry on when you turn the switch off and on again. A thread that only answers a question gets no issue; the lead sends issue text once real work begins, such as at the start of a small fix or after planning is agreed. Assistant and project lead threads, handed-off threads, and the arriving round of an imported thread do not get automatic issues.

Once work begins on an unlinked thread, the lead writes the title, description and summary without asking you first, and Wheelchair creates the issue with the line "Written by an agent in Wheelchair." If a thread already has an issue (started from one, linked, or created by hand), Wheelchair uses that issue and never edits its title or description. For issues it created, later rewordings leave any field a person edited in Linear alone. Leads are instructed to write for teammates and never include private chat, stub or package summaries, roadmap titles or scope, reviewer findings, agent names, or local paths; text that matches a credential is refused before saving.

Source: `viewer/pages/project-linear-board.js:164-180`, `viewer/app/linear-board/store.js:16-17`, `viewer/app/linear-board/index.js:264`, `viewer/app/linear-board/index.js:250-253`, `viewer/app/linear-board/index.js:292-295`, `viewer/app/linear-updates/runs.js:8-16`, `viewer/app/linear-updates/runs.js:29-36`, `viewer/app/linear-updates/index.js:10`, `viewer/app/linear-updates/index.js:153-157`, `viewer/app/linear-updates/index.js:199-209`, `viewer/app/linear-updates/card.js:9-16`, `viewer/app/linear-updates/card.js:34-61`, `viewer/app/linear-updates/index.js:355-368`, `viewer/app/linear-updates/index.js:390-397`, `viewer/app/linear/writes.js:5-7`, `viewer/app/linear/writes.js:163-167`, `protocol/app/lead.md:213-220`, `protocol/app/coordinator.md:16-19`

### How are automatic issues updated for rounds, packages and outages?

The issue of each round gets one status comment, which Wheelchair edits in place. It shows the step (**Planning**, **Approved**, **Building**, **Checking**, **Pull request ready**, **Merged**, **Blocked** or **Stopped**), the lead's summary and any pull request links. When the step is **Blocked**, it shows what the work is blocked on instead of the summary. A package shows only **Planning**, **Building**, **Blocked**, **Stopped** or **Finished**, with how many parts are merged.

Wheelchair adds a new comment only at three moments: when a pull request is ready for review (once per pull request), when work becomes blocked (leads are told not to use this for a question or approval waiting on you), and when work is merged (once per round). A moment that is no longer true is not posted. For example, if work resumes before the ready comment is sent, that comment is dropped; if the pull request becomes ready again later, it can be posted then.

When a round merges, Wheelchair moves the issue to the team's first completed state. When a thread is archived without merging, the status comment says **Stopped** and the issue's state is left where it is. If finished work is reopened while the issue is still in the finished state recorded when it finished, Wheelchair moves it back to in progress; if someone moved it since, it is left alone.

Later rounds in the same thread get their own new issue; the earlier issue still gets its **Merged** status and moves to the completed state if that had not happened yet, and the new issue's description ends with `Follows <earlier issue URL>`. A package keeps one issue that tracks how many parts are merged and moves to the team's first completed state when the package is **Finished**, with no separate merged comment. Once the roadmap is confirmed and the package's issue exists in Linear, unstarted parts with coordinator-written titles and descriptions get sub-issues (or ordinary issues ending with `Part of <package issue URL>` if Linear refuses the parent). Removed parts are moved to a cancelled state, and starting a part moves its issue to the member thread. Unstarted parts are hidden from the board, and Link and Start on them are refused with "The package's coordinator starts this part."

Unlinking an issue stops automatic creation and updates for that round; linking another issue clears that stop and resumes updates on the new issue. While Linear is down or you are signed out, threads start and run normally and the lead's text is saved locally. When the connection returns, Wheelchair posts the latest status and any current key moment that has not already been sent. A moment that came and went during the outage is not posted. A comment that was already on its way when the outage began is still sent, so you may see two. Turning the switch off stops updates that are still waiting; only what is already on its way to Linear is sent.

Source: `viewer/app/linear-updates/steps.js:26-76`, `viewer/app/linear-updates/steps.js:5-23`, `viewer/app/linear-updates/index.js:253-266`, `viewer/app/linear-updates/index.js:323-353`, `viewer/app/linear-updates/index.js:370-386`, `viewer/app/linear-updates/runs.js:18-37`, `viewer/app/linear-updates/parts.js:10-74`, `viewer/app/linear-updates/outbox.js:10-86`, `viewer/app/linear-board/actions.js:32`, `viewer/app/linear-board/actions.js:40-42`, `viewer/app/linear-board/actions.js:69-81`, `viewer/app/linear-board/actions.js:299`, `viewer/app/linear-board/changes.js:78-85`, `viewer/app/linear-board/changes.js:222-231`, `viewer/app/linear-board/store.js:64-87`, `viewer/app/linear-board/sync.js:30-31`, `viewer/app/linear-board/match.js:128-132`, `viewer/app/linear-updates/card.js:34-61`, `protocol/app/lead.md:220-224`
