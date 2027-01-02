# Projects and tools

Projects give threads a place to work. Tools give agents extra capabilities.

### What is a project?

A project is a Git repository, a folder with version history; setting up an existing folder also checks its GitHub origin remote when present. A [multi-repo project](multi-repo.md) brings several repositories together.

Source: `machine/lib/projects.js:414-415`, `machine/lib/projects.js:528`, `viewer/app/multi-repo.js:21`, `machine/lib/service/routes-machine.js:180-185`

### What can I see on the Projects page?

You can see a project's **Work**, **Board**, and **Settings** tabs. **Work** shows the **Features** pipeline across nine stages in order (**Idea**, **Planning**, **Review**, **Ready to build**, **Building**, **Verifying**, **Verified**, **Done**, **Merged**), each with a labeled stop and full count. On desktop (900px and wider), the stages sit on one horizontal row with compact empty stops. When the row overflows the panel, the Features region scrolls horizontally and shows **←** and **More stages →** buttons near the heading. On a phone (below 900px), the stages stack on a vertical rail.

Stages with more threads than fit in the preview — 3 in **Done** and **Merged**, and 4 in the other stages — show a preview and a **Show all N** button. Selecting **Show all N** expands the full list for that stage with **Show fewer** buttons at the top and bottom. The page remembers each project’s expansion choices, including **All projects**, until you leave.

**Settings** holds [**Linear**](linear.md), Tools and Verification default, the default checking level for new threads, which you can override per thread. It holds [**Starting branch**](#how-do-i-choose-the-branch-new-threads-start-from). It also holds **PR checks wait**, with **Auto**, **Wait 5 min**, and **No wait** choices, and **Repo law file**.

Source: `viewer/pages/projects.html:119-122`, `viewer/pages/projects.html:62`, `viewer/pages/projects.html:63`, `viewer/pages/projects.html:64`, `viewer/pages/projects.html:100`, `viewer/pages/projects.html:101-104`, `viewer/pages/projects.html:107-108`, `viewer/pages/projects.html:125-126`, `viewer/pages/projects.html:158`, `viewer/pages/projects.html:168`, `viewer/pages/projects.html:169`, `viewer/pages/projects.html:170`, `viewer/pages/projects.html:152`, `viewer/pages/projects.html:181`, `viewer/pages/projects.js:8-18`, `viewer/pages/projects.js:20-21`, `viewer/pages/projects.js:71-79`, `viewer/pages/projects.js:410-418`, `viewer/pages/projects.js:422-426`, `viewer/pages/projects.js:447`, `viewer/pages/projects.js:450`, `viewer/pages/projects.js:462`, `viewer/pages/project-overflow.js:13-23`, `viewer/pages/views.css:60`, `viewer/pages/views.css:69`, `viewer/pages/views.css:72`, `viewer/pages/views.css:243`, `viewer/pages/views.css:250-251`, `viewer/pages/projects.html:145-149`

### How do I choose the branch new threads start from?

Under **Projects → Settings → Starting branch**, pick a branch or create one. New threads in the project start there and merge their work back there. Choose the **Repository default** entry to clear the setting. You can still choose [another branch for one thread](threads.md#which-branch-does-a-thread-start-from).

The setting affects only threads started afterwards. Running threads stay as they are. A multi-repo project has one row per repository, and each setting is shared with that repository's standalone project.

Project tools, shared tools and a project lead's own copy keep using the repository's default branch.

Source: `viewer/pages/projects.html:145-149`, `viewer/pages/projects.js:895-950`, `viewer/app/routes.js:687-698`, `viewer/app/settings.js:84-89`, `viewer/app/threads.js:237-238`, `machine/lib/project-tools.js:66`, `machine/lib/project-tools.js:205`, `protocol/tools.md:101`

### Can I hide the Projects sidebar on desktop?

Yes. On screens 900px and wider, hover over the divider beside the **Projects and machines** sidebar to reveal a chevron tab, or reach it with **Tab**, and press it (click, **Enter**, or **Space**) to hide the sidebar so the main view expands into the freed space. Once hidden, hover at the left outer edge of the screen (or tab to the edge button) to reveal the chevron tab and show the sidebar again. Each browser remembers this choice independently from Threads and Agents, while narrower screens ignore it and keep the existing stacked and phone layouts.

Source: `viewer/pages/projects.html:36-39`, `viewer/pages/projects.js:1356-1362`, `viewer/pages/nav.js:84-117`, `viewer/pages/app.css:150-169`, `viewer/pages/views.css:236-243`

### How do I use a different file as a project's repo law?

Under **Projects → Settings → Repo law file**, enter a relative file path inside the repository, such as `AGENTS.md`, and save it. Clear the field and save, or choose **Reset**, to return to the default `CONTRIBUTING.md` lookup.

When a custom file is set, agents use only that file, with no fallback to `CONTRIBUTING.md`, and flag it if it is missing. Changes apply to new sessions and notify active threads automatically. In a multi-repo project, configure each member repository individually; its setting is shared with its standalone project settings.

Source: `viewer/pages/projects.html:153`, `viewer/pages/projects.js:792`, `viewer/pages/projects.js:799`, `viewer/pages/projects.js:808`, `viewer/pages/projects.js:820`, `viewer/pages/projects.js:821`, `viewer/pages/projects.js:847`, `viewer/app/settings.js:79`, `protocol/app/repo-law.md:5-9`, `protocol/app/repo-law.md:72-74`

### How do I search and manage the Projects Board?

Open a project and choose **Board**. **By priority** shows Active, Up next, Backlog and Someday lanes with plain counts. **By topic** shows columns for your groups and Ungrouped. Use the group chips in the priority view or lane chips in the topic view to filter items.

Each priority group has a **Show in list** checkbox controlling which groups appear in the Threads list and sidebar. Active and Up next are checked by default; Backlog and Someday are unchecked. The choice is saved per project. These checkboxes appear only in **By priority**, and are hidden in **By topic** and **Quick manage**.

Search threads by title, group name (including Ungrouped), priority lane or status. Use **×** to clear the search. On a phone, columns with matches expand automatically.

Create a group with **New group**; **Manage groups** lets you rename or delete one. Deleting a group leaves its items Ungrouped. Use each item's **Move** and **Group** controls to change its lane or group. On a phone, use the chevron to expand or collapse a lane or column.

When Project leads are on and a project has groups, Save for later with Group on **Auto** asks the project lead to place the idea in a fitting existing group in the background after any files finish uploading. It never creates a group or overrides your choice. If the idea is not placed, its own lead can place it when opened.

When a project has groups, an ungrouped thread's lead places it in a fitting group on its first working turn. If none fits, it stays ungrouped. Choosing a group or explicit **Ungrouped** on the New thread screen, in the Thread page's **⋯** menu, or on the Projects Board pins that choice and turns off auto-placement. If the chosen group is later deleted, the pin clears and the thread is eligible again.

Turn on **Quick manage** to clear active filters and switch cards to a compact layout in both **By priority** and **By topic**. On desktop, drag a card to another lane or group to move it. On a phone, hold a card to pick it and pin it at the top. Scroll and expand columns as normal, then hold a lane or group to place it, or tap the pinned card to cancel. Turn Quick manage off to return to the normal card controls.

**Open →** opens the thread page for both active threads and unopened stubs, where you can choose whether to start a stub. Starting a thread puts it in Active, including when the personal assistant, project lead or package coordinator starts it. A saved idea waiting on its parent stays in its lane until it starts. Multi-repo projects have their own boards too.

Source: `viewer/app/project-lead.js:427-464`, `viewer/app/routes.js:1690-1736`, `protocol/app/project-lead.md:109`, `viewer/app/boards.js:15-17`, `viewer/app/boards.js:81-89`, `viewer/app/routes.js:185`, `viewer/pages/project-board.js:342-347`, `viewer/pages/views.css:558-562`, `protocol/app/lead.md:386`, `viewer/app/boards.js:135`, `viewer/app/boards.js:178`, `viewer/pages/new.js:81`, `viewer/pages/thread/head-menu.js:94`, `viewer/pages/thread/head.js:112-145`, `viewer/pages/project-board.js:3`, `viewer/pages/project-board.js:274`, `viewer/pages/project-board.js:277`, `viewer/pages/project-board.js:296`, `viewer/pages/project-board.js:301`, `viewer/pages/project-board.js:302`, `viewer/pages/project-board.js:303`, `viewer/pages/project-board.js:308`, `viewer/pages/project-board.js:309`, `viewer/pages/project-board.js:328`, `viewer/pages/project-board.js:340`, `viewer/pages/project-board.js:341`, `viewer/pages/project-board.js:363`, `viewer/pages/project-board.js:365`, `viewer/pages/project-board.js:223`, `viewer/pages/views.css:593`, `viewer/pages/views.css:600`, `viewer/app/boards.js:31`, `viewer/app/assistant-actions.js:220-236`, `viewer/app/threads.js:532-544`, `viewer/app/boards.js:230-234`, `protocol/app/project-lead.md:142`, `viewer/pages/project-board.js:31`, `viewer/pages/project-board.js:114`, `viewer/pages/project-board.js:124`, `viewer/pages/project-board.js:126`, `viewer/pages/project-board.js:127`, `viewer/pages/project-board.js:278`, `viewer/pages/project-board.js:279`, `viewer/pages/project-board.js:280`, `viewer/pages/project-board.js:282`, `viewer/pages/project-board.js:314`, `viewer/pages/project-board.js:322`, `viewer/pages/project-board.js:323`, `viewer/pages/project-board.js:332`, `viewer/pages/project-board.js:333`, `viewer/pages/project-board.js:335`, `viewer/pages/project-board.js:338`, `viewer/pages/project-board.js:354`, `viewer/pages/project-board.js:355`, `viewer/pages/views.css:617`, `viewer/pages/views.css:625`, `viewer/pages/views.css:640`

### How do I give agents tools?

Give agents tools by adding folder tools or project tool servers to the project. Add a folder tool, a folder with a description and its files, under `.wheelchair/tools/`; valid folder tools connect automatically for supported agents without editing `.mcp.json`. Or put project tool servers in `.mcp.json` at the repository root in the `.mcp.json` server format used by Claude Code, an AI coding tool, committed on the branch new threads start from. MCP (Model Context Protocol) lets agents call external tools. The [tool guide](../../protocol/tools.md) explains how to make and test folder tools. Under Projects → Settings → Tools, see project and shared folder tools alongside `.mcp.json` servers, add custom servers, and browse built-in wheelchair tools.

Codex and Antigravity are AI tools wheelchair can run. For `.mcp.json` servers, Codex sees each as `project_<name>`; give both names in project instructions. Calls are pre-approved. Codex accepts `Authorization: Bearer ${NAME}`, a whole header value `${NAME}`, and literal headers; an `env` value exactly `${KEY}` passes that variable through. It skips SSE servers (a streaming connection type), duplicate headers, unsupported `${...}` forms, and names outside letters, digits, `_` and `-`. A stdio server is a program communicating through standard input and output. In a terminal Antigravity receives a private per-agent configuration file, removed after the agent ends; without a terminal it receives servers at session setup. It accepts `${...}` only in a stdio `env` entry `KEY: ${KEY}` and skips the same SSE, duplicate-header and name cases. A missing stdio program is reported. A Project tools problem card lists skipped or broken tools and closes after a clean start; `wc.js session list` shows `project_tools.problems` on the lead's entry. The startup problems check covers configuration and whether programs exist.

Source: `protocol/tools.md:3`, `viewer/pages/project-tools.js:156`, `viewer/pages/project-tools.js:342`, `machine/lib/project-tools.js:262`, `connectors/codex/machine.js:157`, `connectors/codex/machine.js:167`, `connectors/codex/machine.js:170`, `connectors/codex/machine.js:188-215`, `connectors/codex/machine.js:209`, `connectors/agy/machine.js:338-355`, `connectors/agy/machine.js:458-468`, `connectors/native-acp.js:197-200`, `machine/API.md:12`, `machine/lib/project-programs.js:42`, `viewer/app/sessions/tool-status.js:9-16`, `viewer/app/sessions/tool-status.js:40-48`, `viewer/app/sessions/tool-status.js:60-71`, `viewer/app/sessions/agent-requests.js:63-67`, `viewer/app/sessions/tool-status.js:18-35`

### How do I add tools that come with wheelchair?

Under Projects → Settings → Tools, choose **Browse wheelchair tools** to see built-in tools such as MCP for Unity. Add a tool, then use the Save PR flow to add its entry to the project's `.mcp.json`; new threads get the change after the pull request is merged.

Source: `machine/lib/builtin-tools.js:8`, `machine/lib/builtin-tools.js:27`, `viewer/pages/project-tools.js:344`, `viewer/pages/project-tools.js:472`, `viewer/pages/project-tools.js:1133`, `viewer/pages/project-tools.js:1169`, `machine/lib/project-tools.js:262`

### How do I add Godot AI?

Under Projects → Settings → Tools, choose **Browse wheelchair tools** and add Godot AI. Install Godot 4.7 or newer, uv, and the Godot AI add-on at the version shown in the catalog. On WSL, install Godot and uv on Windows. Enable the add-on, turn off Telemetry in its settings, and skip its Configure step. Open the game once, commit the add-on and Godot's changes, and ignore `.godot/`. On WSL, each agent opens Godot on its own copy. On Mac and Linux, open each agent's checkout yourself.

On WSL, the Godot AI card shows where Godot is on this PC. Choose **Change** to save an executable path or use automatic discovery. Wheelchair looks for the project's Godot version; a saved location is used when it matches.

Source: `machine/lib/builtin-tools.js:33`, `machine/lib/win-godot.js:130`, `viewer/pages/project-tools.js:677`

### Which agents get project tools?

The lead running the thread, sub-leads coordinating work, workers building it, verifiers checking it and researchers investigating broader questions can get project tools with supported agents. Reviewers and mappers, who review plans and explore the project, do not. Agents without terminals get these tools too when they have full command access. Claude, Codex and Antigravity receive supported project and folder servers; Kimi Code and OpenRouter agents run folder scripts with `wc.js tool` but do not receive those project servers. Their [personal servers](agents-and-models.md#can-agents-use-my-personal-tool-servers) follow separate rules. Shared tools are included. Older versions may start without servers and show a warning. A changed tool or key takes effect the next time the agent starts.

Source: `machine/lib/project-mcp.js:9`, `machine/lib/native/lead.js:377-392`, `connectors/kimi/machine.js:491`, `connectors/pi/machine.js:98`, `connectors/claude/manifest.js:4`, `connectors/codex/manifest.js:4`, `connectors/agy/manifest.js:4`

### Where do I put a tool's API key?

Put a tool's API key in the key settings for its machine. Set a project tool's secret key under Projects, the project's Settings tab, Tools, **Keys on this machine**. A shared tool is offered to other projects from a selected shared tools project; set its key under Settings, Shared tools, **Shared keys on this machine**. Each machine has its own keys; a folder tool declares the key names it needs, and a tool missing a key is not offered. Do not put secrets in committed tool files. See the [key details](../../protocol/tools.md#keys). For an owner-approved HTTPS operation that needs a production credential, use [private key entry](private-credentials.md#how-do-i-enter-a-private-api-key).

Source: `viewer/pages/projects.html:70`, `viewer/pages/project-tools.js:1226`, `viewer/pages/settings.js:3655`, `protocol/tools.md:101`, `protocol/tools.md:72`, `protocol/tools.md:89`, `protocol/tools.md:93`, `protocol/tools.md:95`

### Can I share tools across projects?

Yes. Choose a shared tools project in Settings to offer its tools to other projects; each machine uses its merged default branch. A project tool takes precedence over a shared tool with the same name, and a `.mcp.json` server takes precedence over a folder tool with the same name.

Source: `protocol/tools.md:101`
