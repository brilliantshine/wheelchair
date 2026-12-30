# Linear

### How do I connect Linear?

Open **Projects**, select the project, and open its **Settings** tab. Under **Linear**, choose **Sign in to a workspace**, or **Sign in to another workspace** if one is already signed in here. In **Set up Linear**, switch to the right workspace in Linear, open **Open the prefilled Linear app form ↗**, and save it. Copy the client ID into **Client ID**, choose **Sign in**, and finish in Linear. Only a workspace admin can register the app; ask one for the client ID if needed.

Source: `viewer/pages/projects.html:109-113`, `viewer/pages/project-linear.js:37-45`, `viewer/pages/project-linear.js:56-58`, `viewer/pages/project-linear.js:65`

### Can projects share a sign-in or use different workspaces?

Yes. Under **Choose a workspace**, press **Choose** beside a workspace already signed in. Projects using it share that person's sign-in. To use a different workspace, choose **Sign in to another workspace** and complete its setup. Different projects can use different workspaces.

Source: `viewer/pages/project-linear.js:33-35`, `viewer/pages/project-linear.js:59-65`, `viewer/pages/project-linear.js:67`, `viewer/app/linear/projects.js:67-70`

### How do I change or stop using a workspace?

In the project's **Linear workspace** section, choose **Change workspace** or **Stop using Linear here**, then follow the confirmation. The page tells you how many posts are waiting. Changing or stopping drops that project's unfinished posts; a post already being sent may still reach Linear. Other projects keep their connection, and the person stays signed in.

Source: `viewer/pages/project-linear.js:59-68`, `viewer/pages/project-linear.js:79`, `viewer/app/linear/projects.js:67-70`, `viewer/app/linear/writes.js:95-99`

### What if a sign-in ends or the return address changes?

Choose **Reconnect** in the project's settings or under **Settings → Linear**. If needed, the page asks for a client ID. If another person signs in to a workspace already signed in here, Wheelchair refuses the new sign-in and tells you to sign out of that workspace first. If reconnecting returns to another workspace, the notice names both. If **Linear is unreachable**, Wheelchair keeps trying. For a changed return address, add the shown address in Linear, then choose **I added it** under **Settings → Linear**.

Source: `viewer/pages/project-linear.js:73-78`, `viewer/pages/linear-settings.js:33-42`, `viewer/pages/linear-common.js:24-25`, `viewer/app/linear/attempts.js:119-126`

### What happens when I sign out?

In main **Settings → Linear**, **Signed-in workspaces** lists each workspace and its projects. Choose **Sign out** for one workspace and confirm. The confirmation names projects that will lose their connection, including disconnected projects, and shows waiting posts. Signing out drops unfinished posts; a post already being sent may still reach Linear. If Linear could not be told to revoke access, Wheelchair says how to remove it in Linear's settings.

Source: `viewer/pages/linear-settings.js:25-26`, `viewer/pages/linear-settings.js:29-31`, `viewer/pages/linear-settings.js:40-41`, `viewer/pages/linear-settings.js:50`, `viewer/app/linear/signin.js:101-127`, `viewer/app/linear/writes.js:95-99`

### What happened to my sign-in from before the update?

An earlier readable sign-in moves to the workspace list, but no project is connected to it automatically. Choose it in a project's settings. Posts that had not gone out yet were dropped by the update. An unused earlier client ID is offered as **From before the update** when setting up a workspace.

Source: `viewer/app/linear/upgrade.js:43-63`, `viewer/pages/project-linear.js:35`, `viewer/app/linear/index.js:23-30`, `viewer/app/linear/index.js:69-74`, `viewer/pages/project-linear.js:41`

### What stays on this computer?

Wheelchair keeps each workspace's registration, sign-in and posts, and the projects' workspace choices in its local state. Settled post receipts are kept for 30 days. An agent that can read your files directly could open the saved sign-in. See [how to report a problem](threads.md#how-do-i-report-a-problem) for what problem reports filter and how to review one.

Source: `viewer/app/linear/workspace.js:16-21`, `viewer/app/linear/projects.js:8-10`, `viewer/app/linear/writes.js:9`, `viewer/app/linear/signin.js:25`

### Can I see Linear issues here?

Not yet. This connection provides the groundwork for later features; it does not show Linear issues or notice changes in Linear.

Source: `viewer/app/linear/routes.js:20-31`, `viewer/pages/project-linear.js:56-79`, `viewer/pages/linear-settings.js:29-42`
