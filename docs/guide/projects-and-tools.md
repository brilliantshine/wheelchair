# Projects and tools

Projects give threads a place to work. Tools give agents extra capabilities.

### What is a project?

A project is a Git repository, a folder with version history; setting up an existing folder also checks its GitHub origin remote when present. A [multi-repo project](multi-repo.md) brings several repositories together.

Source: `machine/service.js:8358-8363`, `machine/lib/projects.js:414-415`, `machine/lib/projects.js:528`, `viewer/app/multi-repo.js:21`

### What can I see on the Projects page?

You can see a project's **Work**, **Board**, and **Settings** tabs. **Work** shows the **Features** pipeline across nine stages in order (**Idea**, **Planning**, **Review**, **Ready to build**, **Building**, **Verifying**, **Verified**, **Done**, **Merged**), each with a labeled stop and full count. On desktop (900px and wider), the stages sit on one horizontal row with compact empty stops. When the row overflows the panel, the Features region scrolls horizontally and shows **←** and **More stages →** buttons near the heading. On a phone (below 900px), the stages stack on a vertical rail.

Stages with more threads than fit in the preview — 3 in **Done** and **Merged**, and 4 in the other stages — show a preview and a **Show all N** button. Selecting **Show all N** expands the full list for that stage with **Show fewer** buttons at the top and bottom. The page remembers each project’s expansion choices, including **All projects**, until you leave.

**Settings** holds Tools and Verification default, the default checking level for new threads, which you can override per thread. It also holds **PR checks wait**, with **Auto**, **Wait 5 min**, and **No wait** choices, and **Repo law file**.

Source: `viewer/pages/projects.html:47`, `viewer/pages/projects.html:48`, `viewer/pages/projects.html:49`, `viewer/pages/projects.html:85`, `viewer/pages/projects.html:86-89`, `viewer/pages/projects.html:92-93`, `viewer/pages/projects.html:104-105`, `viewer/pages/projects.html:125`, `viewer/pages/projects.html:135`, `viewer/pages/projects.html:136`, `viewer/pages/projects.html:137`, `viewer/pages/projects.html:149`, `viewer/pages/projects.html:154`, `viewer/pages/projects.js:8-18`, `viewer/pages/projects.js:20-21`, `viewer/pages/projects.js:70-78`, `viewer/pages/projects.js:408-416`, `viewer/pages/projects.js:420-424`, `viewer/pages/projects.js:445`, `viewer/pages/projects.js:448`, `viewer/pages/projects.js:460`, `viewer/pages/projects.js:1249-1259`, `viewer/pages/views.css:60`, `viewer/pages/views.css:69`, `viewer/pages/views.css:72`, `viewer/pages/views.css:238`, `viewer/pages/views.css:245-246`

### Can I hide the Projects sidebar on desktop?

Yes. On screens 900px and wider, hover over the divider beside the **Projects and machines** sidebar to reveal a chevron tab, or reach it with **Tab**, and press it (click, **Enter**, or **Space**) to hide the sidebar so the main view expands into the freed space. Once hidden, hover at the left outer edge of the screen (or tab to the edge button) to reveal the chevron tab and show the sidebar again. Each browser remembers this choice independently from Threads and Agents, while narrower screens ignore it and keep the existing stacked and phone layouts.

Source: `viewer/pages/projects.html:21-24`, `viewer/pages/projects.js:1289-1295`, `viewer/pages/nav.js:84-117`, `viewer/pages/app.css:150-169`, `viewer/pages/views.css:231-238`

### How do I use a different file as a project's repo law?

Under **Projects → Settings → Repo law file**, enter a relative file path inside the repository, such as `AGENTS.md`, and save it. Clear the field and save, or choose **Reset**, to return to the default `CONTRIBUTING.md` lookup.

When a custom file is set, agents use only that file, with no fallback to `CONTRIBUTING.md`, and flag it if it is missing. Changes apply to new sessions and notify active threads automatically. In a multi-repo project, configure each member repository individually; its setting is shared with its standalone project settings.

Source: `viewer/pages/projects.html:150`, `viewer/pages/projects.js:790`, `viewer/pages/projects.js:797`, `viewer/pages/projects.js:806`, `viewer/pages/projects.js:818`, `viewer/pages/projects.js:819`, `viewer/pages/projects.js:840`, `viewer/app/settings.js:79`, `protocol/app/repo-law.md:5-9`, `protocol/app/repo-law.md:72-74`

### How do I search and manage the Projects Board?

Open a project and choose **Board**. **By priority** shows Active, Up next, Backlog and Someday lanes with plain counts. **By topic** shows columns for your groups and Ungrouped. Use the group chips in the priority view or lane chips in the topic view to filter items.

Each priority group has a **Show in list** checkbox controlling which groups appear in the Threads list and sidebar. Active and Up next are checked by default; Backlog and Someday are unchecked. The choice is saved per project. These checkboxes appear only in **By priority**, and are hidden in **By topic** and **Quick manage**.

Search threads by title, group name (including Ungrouped), priority lane or status. Use **×** to clear the search. On a phone, columns with matches expand automatically.

Create a group with **New group**; **Manage groups** lets you rename or delete one. Deleting a group leaves its items Ungrouped. Use each item's **Move** and **Group** controls to change its lane or group. On a phone, use the chevron to expand or collapse a lane or column.

When Project leads are on and a project has groups, Save for later with Group on **Auto** asks the project lead to place the idea in a fitting existing group in the background after any files finish uploading. It never creates a group or overrides your choice. If the idea is not placed, its own lead can place it when opened.

When a project has groups, an ungrouped thread's lead places it in a fitting group on its first working turn. If none fits, it stays ungrouped. Choosing a group or explicit **Ungrouped** on the New thread screen, in the Thread page's **⋯** menu, or on the Projects Board pins that choice and turns off auto-placement. If the chosen group is later deleted, the pin clears and the thread is eligible again.

Turn on **Quick manage** to clear active filters and switch cards to a compact layout in both **By priority** and **By topic**. On desktop, drag a card to another lane or group to move it. On a phone, hold a card to pick it and pin it at the top. Scroll and expand columns as normal, then hold a lane or group to place it, or tap the pinned card to cancel. Turn Quick manage off to return to the normal card controls.

**Open →** opens the thread page for both active threads and unopened stubs, where you can choose whether to start a stub. Threads started by the personal assistant or project lead land in Up next. Multi-repo projects have their own boards too.

Source: `viewer/app/project-lead.js:427-460`, `viewer/app/routes.js:1641-1684`, `protocol/app/project-lead.md:109`, `viewer/app/boards.js:15-17`, `viewer/app/boards.js:77-85`, `viewer/app/routes.js:183`, `viewer/pages/project-board.js:195-200`, `viewer/pages/views.css:535-539`, `protocol/app/lead.md:335`, `viewer/app/boards.js:131`, `viewer/app/boards.js:169`, `viewer/pages/new.js:372`, `viewer/pages/thread.js:1382`, `viewer/pages/thread.js:1801-1835`, `viewer/pages/project-board.js:3`, `viewer/pages/project-board.js:142`, `viewer/pages/project-board.js:145`, `viewer/pages/project-board.js:154`, `viewer/pages/project-board.js:159`, `viewer/pages/project-board.js:160`, `viewer/pages/project-board.js:161`, `viewer/pages/project-board.js:166`, `viewer/pages/project-board.js:167`, `viewer/pages/project-board.js:181`, `viewer/pages/project-board.js:193`, `viewer/pages/project-board.js:194`, `viewer/pages/project-board.js:213`, `viewer/pages/project-board.js:214`, `viewer/pages/project-board.js:219`, `viewer/pages/views.css:570`, `viewer/pages/views.css:577`, `viewer/app/boards.js:31`, `viewer/app/assistant-actions.js:176`, `protocol/app/project-lead.md:142`, `viewer/pages/project-board.js:29`, `viewer/pages/project-board.js:112`, `viewer/pages/project-board.js:122`, `viewer/pages/project-board.js:124`, `viewer/pages/project-board.js:125`, `viewer/pages/project-board.js:146`, `viewer/pages/project-board.js:147`, `viewer/pages/project-board.js:148`, `viewer/pages/project-board.js:150`, `viewer/pages/project-board.js:172`, `viewer/pages/project-board.js:175`, `viewer/pages/project-board.js:176`, `viewer/pages/project-board.js:185`, `viewer/pages/project-board.js:186`, `viewer/pages/project-board.js:188`, `viewer/pages/project-board.js:191`, `viewer/pages/project-board.js:207`, `viewer/pages/project-board.js:208`, `viewer/pages/views.css:594`, `viewer/pages/views.css:602`, `viewer/pages/views.css:617`

### How do I give agents tools?

Give agents tools by adding folder tools or project tool servers to the project. Add a folder tool, a folder with a description and its files, under `.wheelchair/tools/`; valid folder tools connect automatically for supported agents without editing `.mcp.json`. Or put project tool servers in `.mcp.json` at the repository root in the `.mcp.json` server format used by Claude Code, an AI coding tool, committed on the branch new threads start from. MCP (Model Context Protocol) lets agents call external tools. The [tool guide](../../protocol/tools.md) explains how to make and test folder tools. Under Projects → Settings → Tools, see project and shared folder tools alongside `.mcp.json` servers, add custom servers, and browse built-in wheelchair tools.

Codex and Antigravity are AI tools wheelchair can run. For `.mcp.json` servers, Codex sees each as `project_<name>`; give both names in project instructions. Calls are pre-approved. Codex accepts `Authorization: Bearer ${NAME}`, a whole header value `${NAME}`, and literal headers; an `env` value exactly `${KEY}` passes that variable through. It skips SSE servers (a streaming connection type), duplicate headers, unsupported `${...}` forms, and names outside letters, digits, `_` and `-`. A stdio server is a program communicating through standard input and output. Antigravity receives a private per-agent configuration file, removed after the agent ends; it accepts `${...}` only in a stdio `env` entry `KEY: ${KEY}` and skips the same SSE, duplicate-header and name cases. A missing stdio program is reported. A Project tools problem card lists skipped or broken tools and closes after a clean start; `wc.js session list` shows `project_tools.problems` on the lead's entry. The startup problems check covers configuration and whether programs exist.

Source: `protocol/tools.md:3`, `machine/service.js:2802`, `machine/service.js:2810`, `machine/service.js:2838`, `viewer/pages/project-tools.js:156`, `viewer/pages/project-tools.js:342`, `machine/lib/project-tools.js:262`, `connectors/codex/machine.js:157`, `connectors/codex/machine.js:167`, `connectors/codex/machine.js:170`, `connectors/codex/machine.js:185`, `connectors/codex/machine.js:191`, `connectors/codex/machine.js:204`, `connectors/codex/machine.js:220`, `connectors/agy/machine.js:357`, `connectors/agy/machine.js:362`, `connectors/agy/machine.js:367`, `connectors/agy/machine.js:381`, `connectors/agy/machine.js:385`, `machine/API.md:12`, `machine/lib/project-programs.js:42`, `viewer/app/sessions.js:240-247`, `viewer/app/sessions.js:271-279`, `viewer/app/sessions.js:291-302`, `viewer/app/sessions.js:4916-4920`, `viewer/app/sessions.js:249-266`

### How do I add tools that come with wheelchair?

Under Projects → Settings → Tools, choose **Browse wheelchair tools** to see built-in tools such as MCP for Unity. Add a tool, then use the Save PR flow to add its entry to the project's `.mcp.json`; new threads get the change after the pull request is merged.

Source: `machine/lib/builtin-tools.js:8`, `machine/lib/builtin-tools.js:27`, `viewer/pages/project-tools.js:344`, `viewer/pages/project-tools.js:472`, `viewer/pages/project-tools.js:1134`, `viewer/pages/project-tools.js:1170`, `machine/lib/project-tools.js:262`

### How do I add Godot AI?

Under Projects → Settings → Tools, choose **Browse wheelchair tools** and add Godot AI. Install Godot 4.7 or newer, uv, and the Godot AI add-on at the version shown in the catalog. On WSL, install Godot and uv on Windows. Enable the add-on, turn off Telemetry in its settings, and skip its Configure step. Open the game once, commit the add-on and Godot's changes, and ignore `.godot/`. On WSL, each agent opens Godot on its own copy. On Mac and Linux, open each agent's checkout yourself.

On WSL, the Godot AI card shows where Godot is on this PC. Choose **Change** to save an executable path or use automatic discovery. Wheelchair looks for the project's Godot version; a saved location is used when it matches.

Source: `machine/lib/builtin-tools.js:33`, `machine/lib/win-godot.js:130`, `viewer/pages/project-tools.js:677`

### Which agents get project tools?

The lead running the thread, sub-leads coordinating work, workers building it, verifiers checking it and researchers investigating broader questions can get project tools with supported agents. Reviewers and mappers, who review plans and explore the project, do not. Kimi Code and OpenRouter agents can run folder script tools, but do not receive folder server tools.

Source: `machine/lib/project-mcp.js:9`, `protocol/tools.md:127`, `connectors/kimi/manifest.js:7`, `connectors/pi/manifest.js:7`

### Where do I put a tool's API key?

Put a tool's API key in the key settings for its machine. Set a project tool's secret key under Projects, the project's Settings tab, Tools, **Keys on this machine**. A shared tool is offered to other projects from a selected shared tools project; set its key under Settings, Shared tools, **Shared keys on this machine**. Each machine has its own keys; a folder tool declares the key names it needs, and a tool missing a key is not offered. Do not put secrets in committed tool files. See the [key details](../../protocol/tools.md#keys). For an owner-approved HTTPS operation that needs a production credential, use [private key entry](private-credentials.md#how-do-i-enter-a-private-api-key).

Source: `viewer/pages/projects.html:55`, `viewer/pages/project-tools.js:1227`, `viewer/pages/settings.js:3633`, `protocol/tools.md:101`, `protocol/tools.md:72`, `protocol/tools.md:89`, `protocol/tools.md:93`, `protocol/tools.md:95`

### Can I share tools across projects?

Yes. Choose a shared tools project in Settings to offer its tools to other projects; each machine uses its merged default branch. A project tool takes precedence over a shared tool with the same name, and a `.mcp.json` server takes precedence over a folder tool with the same name.

Source: `protocol/tools.md:101`
