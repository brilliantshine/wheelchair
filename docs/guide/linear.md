# Linear

### How do I connect Linear?

Open **Projects**, select the project, and open its **Settings** tab. Under **Linear**, choose **Sign in to a workspace**, or **Sign in to another workspace** if one is already signed in here. In **Set up Linear**, switch to the right workspace in Linear, open **Open the prefilled Linear app form ↗**, and save it. Copy the client ID into **Client ID**, choose **Sign in**, and finish in Linear. Only a workspace admin can register the app; ask one for the client ID if needed.

Source: `viewer/pages/projects.html:117-122`, `viewer/pages/project-linear.js:44-52`, `viewer/pages/project-linear.js:63-65`, `viewer/pages/project-linear.js:72`

### Can projects share a sign-in or use different workspaces?

Yes. Under **Choose a workspace**, press **Choose** beside a workspace already signed in. Projects using it share that person's sign-in. To use a different workspace, choose **Sign in to another workspace** and complete its setup. Different projects can use different workspaces.

Source: `viewer/pages/project-linear.js:40-42`, `viewer/pages/project-linear.js:66-72`, `viewer/pages/project-linear.js:74`, `viewer/app/linear/projects.js:69-72`

### How do I change or stop using a workspace?

In the project's **Linear workspace** section, choose **Change workspace** or **Stop using Linear here**, then follow the confirmation. The page tells you how many posts are waiting. Changing or stopping drops that project's unfinished posts; a post already being sent may still reach Linear. Other projects keep their connection, and the person stays signed in.

Source: `viewer/pages/project-linear.js:66-75`, `viewer/pages/project-linear.js:86`, `viewer/app/linear/projects.js:69-72`, `viewer/app/linear/writes.js:138-142`

### What if a sign-in ends or the return address changes?

Choose **Reconnect** in the project's settings or under **Settings → Linear**. If needed, the page asks for a client ID. If another person signs in to a workspace already signed in here, Wheelchair refuses the new sign-in and tells you to sign out of that workspace first. If reconnecting returns to another workspace, the notice names both. If **Linear is unreachable**, Wheelchair keeps trying. For a changed return address, add the shown address in Linear, then choose **I added it** under **Settings → Linear**.

Source: `viewer/pages/project-linear.js:80-85`, `viewer/pages/linear-settings.js:33-42`, `viewer/pages/linear-common.js:27-28`, `viewer/app/linear/attempts.js:120-127`

### What happens when I sign out?

In main **Settings → Linear**, **Signed-in workspaces** lists each workspace and its projects. Choose **Sign out** for one workspace and confirm. The confirmation names projects that will lose their connection, including disconnected projects, and shows waiting posts. Signing out drops unfinished posts; a post already being sent may still reach Linear. If Linear could not be told to revoke access, Wheelchair says how to remove it in Linear's settings.

Source: `viewer/pages/linear-settings.js:25-26`, `viewer/pages/linear-settings.js:29-31`, `viewer/pages/linear-settings.js:40-41`, `viewer/pages/linear-settings.js:50`, `viewer/app/linear/signin.js:102-132`, `viewer/app/linear/writes.js:138-142`

### What happened to my sign-in from before the update?

An earlier readable sign-in moves to the workspace list, but no project is connected to it automatically. Choose it in a project's settings. Posts that had not gone out yet were dropped by the update. An unused earlier client ID is offered as **From before the update** when setting up a workspace.

Source: `viewer/app/linear/upgrade.js:43-63`, `viewer/pages/project-linear.js:42`, `viewer/app/linear/index.js:25-32`, `viewer/app/linear/index.js:71-76`, `viewer/pages/project-linear.js:48`

### What stays on this computer?

Wheelchair keeps each workspace's registration, sign-in and posts, and the projects' workspace choices in its local state. Settled post receipts are kept for 30 days. An agent that can read your files directly could open the saved sign-in. See [how to report a problem](threads.md#how-do-i-report-a-problem) for what problem reports filter and how to review one.

Source: `viewer/app/linear/workspace.js:17-20`, `viewer/app/linear/workspace.js:31-32`, `viewer/app/linear/projects.js:8-10`, `viewer/app/linear/writes.js:11`, `viewer/app/linear/signin.js:25`

### How do I show Linear issues on a board?

Connect a workspace in the project's settings. Under **Linear**, turn on **Show Linear issues on the board**, then choose a team or Linear project to follow. You can search the list. Turning it off, or changing the project's workspace, hides issues and notes but keeps your links and choices. A change already being sent can still finish.

Source: `viewer/pages/project-linear-board.js:91-135`, `viewer/app/linear-board/index.js:261-272`, `viewer/app/linear-board/index.js:34-38`, `viewer/app/linear-board/index.js:275-309`

### How do board lanes match Linear states?

In the same settings, choose a state for each lane, for each team. By default Active uses the first started state, Up next the first unstarted state, and Backlog the first backlog state. Someday starts unmatched. One state can match only one lane. An unmatched lane keeps moves on this board. Changing the matching sends nothing to Linear.

Source: `viewer/pages/project-linear-board.js:138-166`, `viewer/app/linear-board/match.js:7-27`, `viewer/app/linear-board/index.js:275-308`

### What Linear issues does the board show?

The board shows open issues you created or are assigned in the team or project you follow, alongside threads and saved ideas. A linked thread or idea takes the place of its issue card. Cards show the issue number and owner; the number opens Linear. Search can find an issue number or owner. Issue cards do not appear in the Threads list.

The board follows Linear. When someone changes an issue's state or its matching label there, its card moves, normally within about a minute. A state you matched to a lane puts the card in that lane. Other started states go to Active, other unstarted states to Up next, and the rest to Backlog.

Source: `viewer/app/linear-board/match.js:37-46`, `viewer/app/linear-board/index.js:68-105`, `viewer/pages/board-linear.js:70-88`, `viewer/pages/project-board.js:277`, `viewer/app/linear-board/match.js:14-21`, `viewer/app/linear-board/sync.js:138-157`

### How do I link, create or unlink an issue?

Open a thread or saved idea's card menu. Choose **Link an existing issue** and search by title or number. Or choose **Create an issue**, edit its title and description, and choose a team if asked. Creation sends the text you approve. A started thread's new issue is assigned to you; a saved idea's is unassigned. Linking a saved idea moves it to the issue's lane, and to its category if a label matches; a started thread stays where it is. To remove a link, choose **Unlink** and confirm. Linking and unlinking do not change the issue in Linear, and unlinking drops a change that is still waiting to be sent.

Source: `viewer/pages/board-linear.js:160-176`, `viewer/pages/board-linear.js:191-235`, `viewer/pages/board-linear.js:289-339`, `viewer/app/linear-board/actions.js:9-75`, `viewer/app/linear-board/actions.js:217-258`

### How do I start work on an issue?

Choose **Start** on its card. If a teammate has it, the board names them and asks you to continue. The New thread screen opens filled in with the issue's title and description, which you can edit. Nothing starts until you press **Start**. Starting assigns the issue to you and may move its state forward. If the owner changed while you were writing, you can go back or choose **Take it anyway**. If the issue is no longer available, your text stays and you can start without it. **Save for later** makes a linked idea without changing Linear. Opening a linked idea also warns before taking a teammate's issue. When an agent opens a linked idea for you, there is no warning: it takes the issue only if nobody or you have it, and leaves a teammate's issue alone.

Source: `viewer/pages/project-board.js:187-203`, `viewer/pages/new-linear.js:20-96`, `viewer/pages/thread/stub.js:280-335`, `viewer/app/linear-board/actions.js:267-350`, `viewer/app/linear-board/actions.js:401-436`

### How do I reassign an issue?

Choose its owner or **Reassign issue** in the card menu. Search the people picker and choose a teammate, yourself or Nobody. A linked thread stays on the board. An issue card can leave after reassignment if you did not create it and it is no longer yours.

Source: `viewer/pages/board-linear.js:70-100`, `viewer/pages/board-linear.js:160-168`, `viewer/pages/board-linear.js:252-287`, `viewer/app/linear-board/match.js:43-46`

### What changes reach Linear?

Moving a linked card to a matched lane can change the issue's state. Moving it to a category can change matching labels. Reassigning, starting work and creating an issue also send changes. Changes are checked against what you saw, so a teammate's later edit can stop a send. A finished or deleted issue is not reopened by moving its card. Moving to an unmatched lane, setting up the board, linking, unlinking, saving for later, and creating, renaming or deleting categories send nothing. Finishing, merging or archiving a thread also sends nothing.

Source: `viewer/app/linear-board/match.js:97-127`, `viewer/app/linear-board/actions.js:84-161`, `viewer/app/linear-board/actions.js:316-350`, `viewer/app/linear-board/index.js:275-308`, `viewer/app/linear-board/changes.js:35-66`, `viewer/app/linear-board/changes.js:68-122`

### How do categories match Linear labels?

A category matches a label with the same name, ignoring case and spaces around it. A team label wins over a workspace label; label groups do not match. Moving a card between categories removes labels that match board categories and adds the new match, leaving other labels alone. A category marked **On this board only** has no matching label for the teams in use. When only some teams lack the label, the board names them. Both notes show in the By topic view. Renaming a category does not move cards or change Linear.

Source: `viewer/app/linear-board/match.js:48-65`, `viewer/app/linear-board/match.js:103-117`, `viewer/app/linear-board/match.js:129-137`, `viewer/pages/project-board.js:304-306`

### What do the Linear notes and banners mean?

**Change waiting** means a change has not settled. If Linear changed in the meantime or refused a change, the card and a message above the lanes explain what happened. The card offers **Try again** or **Dismiss**. If someone takes an issue after you start, the thread keeps running; choose **Take it back** or **Dismiss**. A finished or cancelled issue is marked on its linked card. A deleted issue, or one you can no longer access, has an **Unlink issue** option. If creation is refused, try again with the text you entered.

If Linear is unreachable, the last known issues remain and the banner shows waiting changes. You can still use the board; issue search, choosing a team for a new issue and some settings need a connection. If your sign-in ended, reconnect from project settings. Waiting changes resume when the same person reconnects.

Source: `viewer/pages/board-linear.js:44-67`, `viewer/pages/board-linear.js:94-158`, `viewer/pages/board-linear.js:341-347`, `viewer/pages/project-linear-board.js:129-135`, `viewer/app/linear-board/changes.js:164-223`, `viewer/app/linear-board/changes.js:225-263`

### What can the project lead see and do with Linear?

The project lead can see the issue number, title, link, owner, status and whether a change is waiting or has a problem on a board card. It can search issues in the followed team or project and read the start of their descriptions (up to 1,000 characters), and look up teams, projects, labels and states. Descriptions can also reach an agent when you send them or save them in an idea. It can move a linked thread or idea, which can change its issue's state or labels, and open a saved idea, taking on its linked issue if nobody or you have it. It can save setup suggestions to create or link issues for your approval, and ask you to create labels, teams, states or projects on a card. It cannot move an issue card, reassign or unlink issues. Sign-in details do not go to agents, and saved issue details and links do not go into handoffs or problem reports.

Source: `viewer/app/project-lead-linear.js:226-272`, `viewer/app/project-lead-linear.js:60-86`, `viewer/app/linear-setup/creations.js:10-14`, `viewer/app/project-lead-actions.js:480-516`, `viewer/app/linear-board/index.js:49-65`, `viewer/app/linear-board/actions.js:84-107`, `viewer/test/linear-privacy.test.js:185-227`, `viewer/app/linear-board/actions.js:401-436`

### How do I move my existing board to Linear?

Turning **Show Linear issues on the board** on starts a setup job and wakes the project lead to compare your unlinked board items with open issues in the followed team or project, only when there is no setup for that workspace and team or project yet and something is left to list. If the board is already on, choose **Start setup** in the project's Linear settings. Open the setup page from there, or from **Open setup** on the **Needs you** card in the project lead's chat when the proposal is ready, stops, or waits after the lead stops comparing.

You can edit any row's action, text or target before approving. Only unopened saved ideas can be merged into another kept saved idea or dropped. An idea with attachments cannot be merged, and an idea that belongs to a package can be neither merged nor dropped. Merging appends the idea's text and archives it, and dropping archives it (with a warning when it has attachments). Archiving and created issues, labels, teams, states and projects have no undo. Only you can approve the setup on the setup page; the project lead can only save suggestions and cannot approve the setup.

After approval, the hub works through the list alone—labels, then creates and links in board order, then merges, then drops—settling about one created issue every ten seconds. You can **Pause** and **Resume** at any time; an item already being sent finishes or settles before stopping. If Linear is off or signed out, setup cannot approve or resume until you fix it ("Turn Linear on for this project first." or "Sign in to Linear again first."). If Linear refuses a write, setup stops and shows the reason so you can adjust the row and resume. On Linear's free plan (250 active issues and 2 teams), the page warns before approval when planned creates would pass 250 active issues.

Source: `viewer/app/linear-setup/routes.js:1-39`, `viewer/app/linear-setup/items.js:16-19`, `viewer/app/linear-setup/runner.js:10-19`, `viewer/app/linear-setup/notice.js:3-11`, `viewer/app/hub.js:86`, `protocol/app/project-lead.md:186-217`

### How do I ask the project lead to create labels, teams, states or projects in Linear?

Ask the project lead in chat. It posts a **Create in Linear?** card showing the exact items to create (up to 20 per card). The card can contain a new team and labels or states that belong to it; on the card, `#1` means the first item listed. Only you can press **Create** or **Don't create**—the assistant and project lead are refused. Once approved, the hub creates items one at a time and reports each result (`Created`, `Already there` or `Not created`) back to the project lead.

Source: `viewer/app/linear-setup/creations.js:10-14`, `viewer/app/linear-setup/creations.js:60-76`, `viewer/app/linear-setup/creations.js:155-185`, `viewer/app/project-lead-actions.js:641`, `viewer/app/threads.js:1482`, `protocol/app/cards-lead.md:559-589`
