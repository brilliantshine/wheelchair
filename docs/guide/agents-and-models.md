# Agents and models

Agents are AI sessions that work on a thread, the conversation and work for one request. A provider supplies an AI service, and a model is the AI used for a job.

### Do agents need terminals?

By default, agents run without terminals in every project, including new ones, on Claude, GPT, Kimi Code, Antigravity and OpenRouter. Account sign-in still uses a terminal.

To use terminals, choose the machine in **Settings → AI providers** and turn off **Run agents without terminals**. New threads on that machine use terminals. A running lead and its helpers keep their current way of running; helpers started by that lead follow it. The thread changes when the lead restarts, including a restart after a crash or an account handoff. Turning the switch back on works the same way. The switch is per machine; an unreachable machine cannot be changed, and an older machine must be updated first.

Source: `machine/lib/native/selection.js:11-14`, `machine/lib/native/selection.js:336-340`, `machine/lib/native/selection.js:443-454`, `viewer/pages/settings.js:3473-3494`, `viewer/app/start-problems.js:33-35`, `viewer/app/succession.js:1113`

### Can agents use the AI's own helpers and skills?

Agents with full access can use Claude's, Codex's, Kimi's and Antigravity's built-in helpers. Claude's helper runs in the foreground. **Stop the lead** ends a Codex agent's current turn and its helpers, but a command Codex already moved to the background can keep running until the agent itself is stopped. Pi, the program behind OpenRouter, has no built-in helper, so it reads code itself. Claude, Codex, Kimi, Antigravity and Pi can use their own skills when the agent has full access; a skill does not grant the agent extra permissions.

Source: `connectors/claude/native.js:90-95`, `connectors/codex/native.js:231`, `connectors/kimi/native.js:6-9`, `connectors/agy/native.js:18-21`, `connectors/pi/native.js:14-16`, `connectors/pi/native.js:73`, `machine/lib/native/selection.js:25-37`

### Can agents use my personal tool servers?

Personal tool servers are available according to the AI. For Claude, Kimi, Antigravity and Pi, the agent’s access also matters; mappers, designers and reviewers can have full access. Project tools have their own rules; see [which agents get project tools](projects-and-tools.md#which-agents-get-project-tools).

- **Claude:** Wheelchair reads `.claude.json` in the session's account folder, or `~/.claude.json` for the default account, including its general and project entries. It carries the server types in that file. Servers connected through Claude's online account or plugins are not carried.
- **GPT / Codex:** Codex loads the personal servers in `config.toml` in its Codex home for every role, including the assistant, the project lead and its helpers. Wheelchair runs Codex with full access in every one of these roles. To keep a server away from all Codex agents, set `enabled = false` for it in `config.toml`.
- **Kimi Code:** Wheelchair reads `mcp.json` in `KIMI_CODE_HOME`, or `~/.kimi-code/mcp.json`. Command, HTTP and SSE servers can be carried.
- **Antigravity:** Wheelchair reads `~/.gemini/config/mcp_config.json`. Command and HTTP servers can be carried; SSE servers are skipped.
- **OpenRouter / Pi:** Agents with full access load Pi’s own personal servers; Pi reviewers never get them. Its project server file is also approved for eligible agents.

For Claude, Kimi and Antigravity, Wheelchair passes personal servers only to agents with full access, so the assistant, project lead and its helpers do not receive them. For the files Wheelchair reads, a server you switched off stays off. A personal project entry wins over a project server of the same name, which wins over a general personal entry. Wheelchair reserves `wheelchair`, `wheelchair-tools` and `wheelchair-private-tools`. Kimi and Antigravity skip and name servers with unsupported names, transports, or settings they cannot carry, such as a working folder, tool limits or special sign-in settings. Invalid entries and unreadable files are also noted. Look for the skipped-server note in the thread's project-tools problems; the agent still starts.

Personal servers see the environment of Wheelchair's machine service. They do not see variables set only in login files such as `.bashrc`, or that AI's own sign-in variables. Codex gives a server only a few basic variables plus the ones its entry lists in `env_vars`. Codex agents without full access to Wheelchair's commands, such as the project lead, still load their servers, but with a smaller environment, so a server that needs another variable may not start.

Sign-ins are never copied. A server that needs sign-in can fail to connect; sign in using that AI's own command.

Source: `machine/lib/native/selection.js:25-37`, `machine/lib/native/lead.js:420-444`, `machine/lib/personal-tools.js:9-14`, `machine/lib/personal-tools.js:22-24`, `machine/lib/personal-tools.js:34-53`, `machine/lib/personal-tools.js:57-67`, `machine/lib/personal-tools.js:72-90`, `machine/lib/folder-tools.js:10`, `machine/lib/private-secret.js:7`, `connectors/claude/native.js:16-20`, `connectors/claude/native.js:97-98`, `connectors/codex/native.js:34-42`, `connectors/codex/machine.js:6-7`, `viewer/app/sessions/start-request.js:140-141`, `connectors/kimi/native.js:11-15`, `connectors/agy/native.js:23-27`, `connectors/pi/native.js:7-16`, `viewer/app/sessions/tool-status.js:7-16`, `viewer/app/sessions/tool-status.js:37-71`

### What environment do an agent's commands use?

On its first command, an agent without a terminal reads your interactive login environment once, so tools set up by your login files are available. Wheelchair keeps its own session settings in place. If the login files fail or take too long, the first command's result says: “Your login files did not load, so tools they set up may be missing.” The agent uses the machine service's environment for that session instead.

Source: `machine/lib/native/shell.js:52-62`, `machine/lib/native/shell.js:73`, `machine/lib/native/shell.js:116-140`, `machine/lib/native/shell.js:188-192`

### What do the different agents do?

The lead talks with you and guides the work. A sub-lead can draft parts of a plan for the lead, and after you start the build it divides the approved plan into tasks and coordinates workers; a worker carries out an assigned task. A reviewer, called **Plan reviewers** in Settings, examines a plan for problems. The verifier, called **Checker** in Settings, independently checks whether work is done. The mapper, shown as **Code mapping**, explains existing code; the designer, shown as **Mockups**, drafts visual mockups. The dedicated research agent, shown as **Research**, investigates broader questions on its own configured model and provider; Scout handles quick lookups when the AI has a built-in helper, and Code mapping maps existing code.

Source: `protocol/app/lead.md:3`, `protocol/app/sub-lead.md:4`, `protocol/app/worker.md:5`, `protocol/app/reviewer.md:5`, `protocol/app/verifier.md:5`, `protocol/app/mapper.md:5`, `protocol/app/designer.md:5`, `protocol/app/researcher.md:5`, `protocol/app/researcher.md:7`, `protocol/app/lead.md:474`, `protocol/app/lead.md:475`, `protocol/app/lead.md:476`, `protocol/app/lead.md:477`, `viewer/pages/settings.js:1126`, `viewer/pages/settings.js:1127`

### How do I restart a live lead?

On **Agents**, select an eligible live lead and press **Restart lead** near **Open terminal**. For a running assistant or project lead, you can use **Agents** or press **Restart** in that conversation's chat popup. Eligibility requires a live root lead with a launched session. An ordinary work-thread lead also needs a recorded checkout. Leads waiting for an account slot, archived or handed-off threads, and other agent roles do not show **Restart lead**.

**Confirm restart** ends the current turn and starts a fresh lead in the same thread. It keeps the conversation, queued messages, and saved work. **Cancel** leaves the lead running. While the restart is in progress, repeat submission is disabled. **Agents** shows progress, and the chat popup shows **Restarting…** and tells you that messages will queue until the new lead is ready. If the outgoing lead still has an unresolved delivery or an unsettled accepted turn, the replacement keeps the queued messages and waits for the original machine to settle that delivery and any turn completion or usage limits before sending later messages.

On success, **Agents** refreshes and selects the replacement lead (or shows it waiting for an account slot), keeping any selection change you made while waiting. On refusal or failure, **Agents** keeps the error visible in the tab that started the restart, even after reloading it. If the old lead has already stopped and no replacement started, **Open thread to restart** opens the thread page for the existing stopped-lead recovery. The chat popup shows the refusal or failure where you started the restart.

An Antigravity lead restarts in its original quota pool. Before stopping it, the app checks the lead model configured for that pool on the machine running the thread. If the pool is unknown, its lead model is off or unresolved, or the machine confirms that the model is unavailable, **Agents** shows the reason and leaves the lead running. After the lead stops, the replacement waits in the same pool if its model becomes unavailable or the pool needs current quota evidence. **Agents** shows the reason while the restart waits.

Source: `viewer/pages/agents.js:565-580`, `viewer/pages/agents.js:592-627`, `viewer/pages/agents.js:9-35`, `viewer/pages/agents.js:645-681`, `viewer/pages/nav.js:356-374`, `viewer/pages/assistant-popup.js:1226-1240`, `viewer/pages/assistant-popup.js:1292-1322`, `viewer/app/routes.js:1947-1951`, `viewer/app/live-restart.js:121-129`, `viewer/app/live-restart.js:141-175`, `viewer/app/live-restart.js:284-296`, `viewer/app/live-restart.js:828-842`, `viewer/app/live-restart.js:928-947`, `viewer/app/API.md:57`, `viewer/app/API.md:326`

### Which AI providers can I use?

The app lists Claude, GPT, Antigravity, Kimi Code and OpenRouter. Antigravity provides Gemini and supported third-party Claude and GPT models through one sign-in. An account is a login for a provider; use **Settings → AI providers** to manage providers and accounts, including **Leave it out** to disable a provider.

Source: `connectors/claude/manifest.js:9`, `connectors/codex/manifest.js:9`, `connectors/kimi/manifest.js:8`, `connectors/pi/manifest.js:8`, `viewer/pages/settings-categories.js:5`, `viewer/pages/settings.js:3437`, `connectors/agy/manifest.js:7`, `connectors/agy/manifest.js:8`, `viewer/app/providers.js:4`

### How does Antigravity use models and quotas?

Sign in once to Antigravity on each machine where you want to use it. **Models** and the model order show **Antigravity (Gemini)** and **Antigravity (third party)** separately; the latter covers supported Claude and GPT models served by Antigravity, independent of your standalone Claude and GPT accounts. The install, account settings, Ready check and provider enable or pause control remain shared.

The picker combines models observed on eligible signed-in machines. A model shown there may not be available on the machine selected for a thread. Third-party starts require that machine to report the model and a usable third-party quota with room. Missing or failed catalog or quota readings can leave availability unknown; try again after the machine refreshes. Gemini retains its existing tolerance for missing readings.

**Usage** shows separate Gemini and third-party quotas. Third-party observations are shown by machine and are not added together as separate purchased capacity. A reading can be stale or unknown; an absent or invalid window is not a zero-usage reading. An exhausted window without a known reset has no ETA and remains blocked until a newer reading establishes room or an elapsed reset. Third-party readings are tied to a machine's current sign-in, so a new sign-in requires fresh evidence before starting third-party work. A third-party limit does not consume the Gemini quota or block your standalone Claude or GPT accounts.

Source: `connectors/agy/selection.js:3-5`, `viewer/app/agy-catalog.js:44-95`, `viewer/app/agy-catalog.js:99-129`, `viewer/app/agy-admission.js:22-91`, `connectors/agy/machine.js:98-116`, `machine/API.md:369-383`, `viewer/app/usage.js:958-1002`, `viewer/app/agy-usage.js:90-134`, `viewer/pages/settings.js:2822-2838`

### What happens when an account reaches its usage limit?

For a native agent at a usage limit, Wheelchair waits silently and resumes at the reset if no eligible account has room. If another eligible account has room, a helper moves there through replacement; a lead gets a **Restart lead** card to move it. Antigravity’s Gemini and third-party quotas are separate. For terminal agents, the app chooses an available account with room, or waits for a reset when no suitable account has room. Claude supports live switching. The app can move a running session to another available Claude account unless that role is held back by the **Keep for leads (%)** reserve. While an enrolled session's pane has an unresolved delivery, a buffered draft, or an unsettled turn completion, an automatic same-name live switch is deferred so the original pane can settle first; once delivery settles (if the limit has not expired and the thread has not been handed off), wheelchair re-evaluates the switch. If no switch happens, the original account stays in place and automatically receives `Continue.` when its limit expires.

At a usage limit, Codex can run a GPT lead's turn on Luna. When Wheelchair detects the downgrade, it pauses queued messages and lets any newer input Codex already accepted finish. It resumes the same conversation on the assigned model using another eligible GPT account or waits for ordinary usage to become available on the current account. It restores the original reasoning effort when known. If the first turn fell back to Luna and Wheelchair has no record of the original effort, the continuation says Codex is using its default. The queued messages go through after recovery.

Source: `viewer/app/sessions/usage-holds.js:47-80`, `viewer/app/quiet.js:28-34`, `viewer/app/balancer.js:139-156`, `viewer/app/lead-input.js:1723-1748`, `connectors/codex/machine.js:539-579`, `viewer/app/lead-recovery.js:114-125`, `viewer/app/lead-recovery.js:228-335`, `viewer/app/lead-recovery.js:607-788`

### What happens when a lead account nears its limit?

When queued work is ready and usage reaches the **Leave for you (%)** reserve, wheelchair can switch the lead to another eligible receipt-capable account before the next turn. It waits while a build approval is active. Pi/OpenRouter and machines without receipt support continue using existing limit handling.

Source: `viewer/app/succession-policy.js:20`, `viewer/app/succession-policy.js:26`, `viewer/app/succession-policy.js:120`, `viewer/app/succession-policy.js:121`, `viewer/app/succession-policy.js:122`, `viewer/app/succession-policy.js:124`, `viewer/app/succession-policy.js:110`, `viewer/app/succession-policy.js:111`, `viewer/app/lead-input.js:53-64`, `connectors/pi/manifest.js:23`

### How are lead account handoffs shown?

On **Agents**, account handoffs connect the previous leads to the current lead. Earlier leads show **Superseded**. On a phone, the current and most recent previous lead appear together, with controls to reach earlier handoffs.

Source: `viewer/pages/agents.js:388-406`

### How do observed usage, the weekly forecast and actual limits differ?

**Observed usage** is the freshest weekly reading per account. The provider bar combines those readings by account weight. **The weekly forecast** estimates whether the provider will run out before its first refill if the observed pace continues. A short burst counts toward usage. A forecast warning requires evidence of sustained use. The forecast can hold selected roles under **Keep for leads (%)** once the provider's current allowance drops below **Warn me below (%)**. **Provider limits** can end a turn and hold an account until its reset. Wheelchair also checks **Leave for you (%)** when choosing an account for a start or switch. Both checks apply independently of the forecast.

Source: `viewer/pages/settings.js:2536`, `viewer/pages/settings.js:2542`, `viewer/pages/settings.js:2829`, `viewer/pages/settings.js:2874`, `viewer/app/usage.js:69-78`, `viewer/app/usage.js:185-218`, `viewer/app/usage.js:244-267`, `viewer/app/usage.js:51-54`, `viewer/app/sessions/event-limits.js:58-62`

### How are models chosen?

The app chooses a model using the job's tier, provider order and available accounts on the thread's machine. A tier is a model level: **Light**, **Standard**, **Heavy** or **Critical**. Settings maps models to tiers and sets role preferences; the thread lead stays with its chosen provider, except when an account handoff moves the lead to another provider because no account for the current one has room (see the handoff answer above).

Source: `viewer/pages/settings.js:14`, `viewer/pages/settings.js:15`, `viewer/pages/settings.js:16`, `viewer/pages/settings.js:17`, `viewer/pages/settings.js:1382`, `viewer/pages/settings.js:1407`, `viewer/app/balancer.js:196`, `viewer/app/balancer.js:248`, `viewer/app/balancer.js:325-333`, `viewer/pages/settings.js:1418`, `viewer/app/settings.js:38`, `viewer/app/balancer.js:325-333`, `viewer/app/succession-policy.js:111`

### Where can I see agents and their terminals?

Open **Agents** to inspect the listed leads and their agents. [Native agents](threads.md#can-i-take-control-of-a-native-agent) have no terminal, so the terminal controls below do not appear for them. For other agents you can open a session's terminal, a live text view of the agent. The terminal panel offers **Full screen**, **Pop out** and **Close**. **Open in terminal** in a thread header's **⋯** menu and a session needs card (**Open terminal**) also open the terminal page; when opened from a thread, the terminal page's back link reads **← Back to thread** and returns to that thread, while opening it from **Agents** keeps **← Agents**.

Turn on **Typing** to send keys directly to a managed agent's live terminal, including Enter at a prompt or model picker, or while a warning or queued delivery is present. It also works while a new agent is still starting: Wheelchair's own startup keys and first message wait until you leave Typing. If you leave text in the input box, the first message waits until you clear or send it. The on-screen keys work too. Labeled actions such as **Back** remain scoped to the displayed prompt; if it has changed, the action is refused. View only remains the default.

Only one view controls a terminal at a time. Turning on **Typing** in another view takes control and returns the first view to View only. Typing times out after two minutes without a key or labeled action; turn it on again to send keys. A failed send may have reached the terminal: unsent keys are discarded, including a waiting Enter, and are not replayed.

Typing pauses queued chat. If Wheelchair has already pasted an unedited message into an enrolled lead terminal, pressing **Enter** under **Typing** submits it as that message's continuation and settles it from the transcript; editing keys on Wheelchair's owned draft stay refused to protect it. After leaving Typing or timing out, Wheelchair can retry its own proven draft and resumes other messages in order when it is safe. A different draft or an unknown input state keeps messages waiting. If taking control affects a chat delivery, its original text stays in chat for review as **may already be sent**, with no **Send now**, **Retry delivery** or **Take back** for that entry.

Wheelchair trusts the repository you work on by itself, so agents in terminals get past their trust screen without you. If Claude Code asks to trust more than that, such as your home folder, the choice is yours: open the terminal, turn on **Typing** and answer it.

Wheelchair closes a recognised Codex rate-limit model picker for you when nobody is typing.
Source: `connectors/codex/machine.js:707-710`, `viewer/pages/agents.js:296`, `viewer/pages/agents.js:480`, `viewer/pages/agents.js:90`, `viewer/pages/agents.html:34`, `viewer/pages/thread/head.js:148`, `viewer/pages/thread/head.js:151`, `viewer/pages/thread/cards-progress.js:131`, `viewer/pages/terminal.html:21`, `viewer/pages/terminal.js:11`, `viewer/pages/terminal.js:13-15`, `viewer/pages/term-view.js:440-447`, `viewer/pages/term-view.js:463-464`, `viewer/pages/term-view.js:555-563`, `viewer/pages/term-view.js:231-257`, `machine/lib/terminal-typing.js:82-89`, `machine/lib/terminal-typing.js:171-194`, `machine/lib/lead-input.js:389-401`, `viewer/app/typing-transfers.js:92-107`, `viewer/pages/thread/waiting-bubbles.js:33-46`

### How do I read an agent's report?

Select a finished agent in **Agents**. Its **Report** appears in the details panel with the same formatting as chat, including lists, tables and code blocks. Web links and links to a thread's plan documents open when you select them. Links to other files show the name and path as text.

Source: `viewer/pages/agents.js:564`, `viewer/pages/md.js:80-86`, `viewer/pages/md.js:378-381`

### Can I hide the Agents sidebars on desktop?

Yes. On screens 900px and wider when a lead tree is shown, hover over the divider beside the **Leads** list or the **Details** panel to reveal a chevron tab, or reach it with **Tab**, and press it (click, **Enter**, or **Space**) to hide that panel so the tree uses the freed space. Once a panel is hidden, hover at the matching left or right outer edge of the screen (or tab to the edge button) to reveal the chevron tab and show it again. Each panel's state is saved independently in your browser, your current selection stays intact, and narrower screens ignore the saved desktop states and keep the existing Leads, tree and details navigation.

Source: `viewer/pages/agents.html:20-25`, `viewer/pages/agents.html:29-33`, `viewer/pages/agents.js:59-61`, `viewer/pages/nav.js:84-117`, `viewer/pages/app.css:150-169`, `viewer/pages/views.css:458-479`, `viewer/pages/views.css:491`

### What are Internal agents on the Agents tree?

Open **Agents** and select a lead to see its tree. Wheelchair shows native subagents from Claude Code, Codex and Kimi Code beneath the session that started them. Antigravity and OpenRouter do not have this coverage. Multiple visible Internal agents on a branch share a stack. Open the stack and pick an agent to see its details. A single Internal agent opens directly from its tile. It runs inside its parent session and has no terminal of its own.

**Working** means a start was observed. **Finished** means the provider reported a completed, failed or cancelled run. **No status reported** means wheelchair knows about the subagent but cannot determine its current state. Use **Show finished agents** to include finished Internal agents. The sidebar includes unknown entries only in the total.

Source: `connectors/claude/machine.js:467`, `connectors/codex/machine.js:222`, `connectors/kimi/machine.js:133`, `viewer/app/agents.js:151`, `viewer/pages/agents.js:161`, `viewer/pages/agents.js:312`, `viewer/pages/agents.js:326`, `viewer/pages/agents.js:487`

### Where can I see archived packages?

On **Agents**, open **Archived packages** in the sidebar to see archived coordinators and their member leads and items. The section starts closed each visit and appears when there are archived packages with a coordinator lead record. These trees are read-only; double-click a coordinator or member to open its thread.

Source: `viewer/app/agents.js:186`, `viewer/pages/agents.js:6`, `viewer/pages/agents.js:299`, `viewer/pages/agents.js:420`, `viewer/pages/agents.js:480`, `viewer/app/agents.js:81`, `viewer/app/agents.js:103`

### How do I use a new model?

Wheelchair keeps the agent programs it installed current, along with Codex installed with its own installer, checking once a day when their agents are idle. This does not switch your model. In **Settings → Models**, choose Claude's **Latest <family>** or enter its exact name in **Other**. For GPT, Kimi and OpenRouter, choose a listed model or enter one in **Other**. Antigravity can use only models its catalog lists; updating its program alone does not add a model to that catalog.

Source: `viewer/app/harness-update.js:110-124`, `viewer/pages/settings.js:563-567`, `viewer/pages/settings.js:694-712`, `connectors/claude/manifest.js:43`, `viewer/app/agy-catalog.js:44-95`

### What if an AI cannot start an agent?

Wheelchair may choose another available AI and show a note explaining which one it skipped. If none can start, a card explains what needs attention. Sign in or install the program in **Settings → AI providers**, or choose another AI in **Settings → Models**. For an outdated program managed by Wheelchair, press **Update** on the card; it waits for that program’s agents to finish. Otherwise update it yourself. You can also turn off **Run agents without terminals** in **Settings → AI providers** for that machine. Press **Try again** after fixing the problem.

The thread’s helper strip counts agents that cannot start separately. A waiting restart also shows its reason on **Agents**.

Source: `viewer/app/start-problems.js:55-66`, `viewer/app/start-problems.js:103-122`, `viewer/app/harness-update.js:110-134`, `viewer/pages/thread/lead-status.js:120-131`, `viewer/pages/agents.js:592-600`
