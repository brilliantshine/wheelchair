# Agents and models

Agents are AI sessions that work on a thread, the conversation and work for one request. A provider supplies an AI service, and a model is the AI used for a job.

### What do the different agents do?

The lead talks with you and guides the work. A sub-lead can draft parts of a plan for the lead, and after you start the build it divides the approved plan into tasks and coordinates workers; a worker carries out an assigned task. A reviewer, called **Plan reviewers** in Settings, examines a plan for problems. The verifier, called **Checker** in Settings, independently checks whether work is done. The mapper, shown as **Code mapping**, explains existing code; the designer, shown as **Mockups**, drafts visual mockups. The dedicated read-only research agent, shown as **Research**, investigates broader questions on its own configured model and provider; Scout handles quick lookups and Code mapping maps existing code.

Source: `protocol/app/lead.md:3`, `protocol/app/sub-lead.md:4`, `protocol/app/worker.md:5`, `protocol/app/reviewer.md:5`, `protocol/app/verifier.md:5`, `protocol/app/mapper.md:5`, `protocol/app/designer.md:5`, `protocol/app/researcher.md:5`, `protocol/app/researcher.md:7`, `protocol/app/lead.md:413`, `protocol/app/lead.md:414`, `protocol/app/lead.md:415`, `protocol/app/lead.md:416`, `viewer/pages/settings.js:1042`, `viewer/pages/settings.js:1043`

### How do I restart a live lead?

On **Agents**, select an eligible live lead and press **Restart lead** near **Open terminal**. For a running assistant or project lead, you can use **Agents** or press **Restart** in that conversation's chat popup. Eligibility requires a live root lead with a launched session. An ordinary work-thread lead also needs a recorded checkout. Leads waiting for an account slot, archived or handed-off threads, and other agent roles do not show **Restart lead**.

**Confirm restart** ends the current turn and starts a fresh lead in the same thread. It keeps the conversation, queued messages, and saved work. **Cancel** leaves the lead running. While the restart is in progress, repeat submission is disabled. **Agents** shows progress, and the chat popup shows **Restarting…** and tells you that messages will queue until the new lead is ready. If the outgoing lead still has an unresolved delivery or an unsettled accepted turn, the replacement keeps the queued messages and waits for the original machine to settle that delivery and any turn completion or usage limits before sending later messages.

On success, **Agents** refreshes and selects the replacement lead (or shows it waiting for an account slot), keeping any selection change you made while waiting. On refusal or failure, **Agents** keeps the error visible in the tab that started the restart, even after reloading it. If the old lead has already stopped and no replacement started, **Open thread to restart** opens the thread page for the existing stopped-lead recovery. The chat popup shows the refusal or failure where you started the restart.

An Antigravity lead restarts in its original quota pool. Before stopping it, the app checks the lead model configured for that pool on the machine running the thread. If the pool is unknown, its lead model is off or unresolved, or the machine confirms that the model is unavailable, **Agents** shows the reason and leaves the lead running. After the lead stops, the replacement waits in the same pool if its model becomes unavailable or the pool needs current quota evidence. **Agents** shows the reason while the restart waits.

Source: `viewer/pages/agents.js:561-572`, `viewer/pages/agents.js:588-619`, `viewer/pages/agents.js:9-35`, `viewer/pages/agents.js:637-673`, `viewer/pages/nav.js:350-368`, `viewer/pages/assistant-popup.js:1139-1153`, `viewer/pages/assistant-popup.js:1201-1231`, `viewer/app/routes.js:1817-1821`, `viewer/app/live-restart.js:121-129`, `viewer/app/live-restart.js:141-175`, `viewer/app/live-restart.js:284-296`, `viewer/app/live-restart.js:821-835`, `viewer/app/live-restart.js:919-936`, `viewer/app/API.md:52`, `viewer/app/API.md:318`

### Which AI providers can I use?

The app lists Claude, GPT, Antigravity, Kimi Code and OpenRouter. Antigravity provides Gemini and supported third-party Claude and GPT models through one sign-in. An account is a login for a provider; use **Settings → AI providers** to manage providers and accounts, including **Leave it out** to disable a provider.

Source: `connectors/claude/manifest.js:7`, `connectors/codex/manifest.js:7`, `connectors/kimi/manifest.js:7`, `connectors/pi/manifest.js:7`, `viewer/pages/settings.js:12`, `viewer/pages/settings.js:3352`, `connectors/agy/manifest.js:5`, `connectors/agy/manifest.js:6`, `viewer/app/providers.js:4`

### How does Antigravity use models and quotas?

Sign in once to Antigravity on each machine where you want to use it. **Models** and the model order show **Antigravity (Gemini)** and **Antigravity (third party)** separately; the latter covers supported Claude and GPT models served by Antigravity, independent of your standalone Claude and GPT accounts. The install, account settings, Ready check and provider enable or pause control remain shared.

The picker combines models observed on eligible signed-in machines. A model shown there may not be available on the machine selected for a thread. Third-party starts require that machine to report the model and a usable third-party quota with room. Missing or failed catalog or quota readings can leave availability unknown; try again after the machine refreshes. Gemini retains its existing tolerance for missing readings.

**Usage** shows separate Gemini and third-party quotas. Third-party observations are shown by machine and are not added together as separate purchased capacity. A reading can be stale or unknown; an absent or invalid window is not a zero-usage reading. An exhausted window without a known reset has no ETA and remains blocked until a newer reading establishes room or an elapsed reset. Third-party readings are tied to a machine's current sign-in, so a new sign-in requires fresh evidence before starting third-party work. A third-party limit does not consume the Gemini quota or block your standalone Claude or GPT accounts.

Source: `connectors/agy/selection.js:3-5`, `viewer/app/agy-catalog.js:44-95`, `viewer/app/agy-catalog.js:99-129`, `viewer/app/agy-admission.js:22-91`, `connectors/agy/machine.js:98-116`, `machine/API.md:342-356`, `viewer/app/usage.js:941-985`, `viewer/app/agy-usage.js:90-134`, `viewer/pages/settings.js:2738-2754`

### What happens when an account reaches its usage limit?

The app chooses an available account with room, or waits for a reset when no suitable account has room. Claude supports live switching. The app can move a running session to another available Claude account unless that role is held back by the **Keep for leads (%)** reserve. While an enrolled session's pane has an unresolved delivery, a buffered draft, or an unsettled turn completion, an automatic same-name live switch is deferred so the original pane can settle first; once delivery settles (if the limit has not expired and the thread has not been handed off), wheelchair re-evaluates the switch. If no switch happens, the original account stays in place and automatically receives `Continue.` when its limit expires.

At a usage limit, Codex can run a GPT lead's turn on Luna. When Wheelchair detects the downgrade, it pauses queued messages and lets any newer input Codex already accepted finish. It resumes the same conversation on the assigned model using another eligible GPT account or waits for ordinary usage to become available on the current account. It restores the original reasoning effort when known. If the first turn fell back to Luna and Wheelchair has no record of the original effort, the continuation says Codex is using its default. The queued messages go through after recovery.

Source: `viewer/app/balancer.js:148-165`, `viewer/app/lead-input.js:1624-1647`, `connectors/codex/machine.js:518-558`, `viewer/app/lead-recovery.js:125-136`, `viewer/app/lead-recovery.js:251-358`, `viewer/app/lead-recovery.js:630-811`


### What happens when a lead account nears its limit?

When queued work is ready and usage reaches the **Leave for you (%)** reserve, wheelchair can switch the lead to another eligible receipt-capable account before the next turn. It waits while a build approval is active. Pi/OpenRouter and machines without receipt support continue using existing limit handling.

Source: `viewer/app/succession-policy.js:20`, `viewer/app/succession-policy.js:26`, `viewer/app/succession-policy.js:106`, `viewer/app/succession-policy.js:107`, `viewer/app/succession-policy.js:108`, `viewer/app/succession-policy.js:110`, `viewer/app/succession-policy.js:94`, `viewer/app/succession-policy.js:95`, `viewer/app/lead-input.js:56`, `connectors/pi/manifest.js:22`

### How are lead account handoffs shown?

On **Agents**, account handoffs connect the previous leads to the current lead. Earlier leads show **Superseded**. On a phone, the current and most recent previous lead appear together, with controls to reach earlier handoffs.

Source: `viewer/pages/agents.js:386-404`

### How do observed usage, the weekly forecast and actual limits differ?

**Observed usage** is the freshest weekly reading per account. The provider bar combines those readings by account weight. **The weekly forecast** estimates whether the provider will run out before its first refill if the observed pace continues. A short burst counts toward usage. A forecast warning requires evidence of sustained use. The forecast can hold selected roles under **Keep for leads (%)** once the provider's current allowance drops below **Warn me below (%)**. **Provider limits** can end a turn and hold an account until its reset. Wheelchair also checks **Leave for you (%)** when choosing an account for a start or switch. Both checks apply independently of the forecast.

Source: `viewer/pages/settings.js:2452`, `viewer/pages/settings.js:2458`, `viewer/pages/settings.js:2745`, `viewer/pages/settings.js:2790`, `viewer/app/usage.js:68-77`, `viewer/app/usage.js:184-217`, `viewer/app/usage.js:243-266`, `viewer/app/usage.js:50-53`, `viewer/app/sessions.js:3765-3766`

### How are models chosen?

The app chooses a model using the job's tier, provider order and available accounts on the thread's machine. A tier is a model level: **Light**, **Standard**, **Heavy** or **Critical**. Settings maps models to tiers and sets role preferences; the thread lead stays with its chosen provider, except when an account handoff moves the lead to another provider because no account for the current one has room (see the handoff answer above).

Source: `viewer/pages/settings.js:26`, `viewer/pages/settings.js:27`, `viewer/pages/settings.js:28`, `viewer/pages/settings.js:29`, `viewer/pages/settings.js:1299`, `viewer/pages/settings.js:1324`, `viewer/app/balancer.js:205`, `viewer/app/balancer.js:245`, `viewer/app/balancer.js:310-313`, `viewer/pages/settings.js:1335`, `viewer/app/settings.js:36`, `viewer/app/balancer.js:310-313`, `viewer/app/succession-policy.js:95`

### Where can I see agents and their terminals?

Open **Agents** to inspect the listed leads and their agents. [Native agents](threads.md#can-i-take-control-of-a-native-agent) have no terminal, so the terminal controls below do not appear for them. For other agents you can open a session's terminal, a live text view of the agent. The terminal panel offers **Full screen**, **Pop out** and **Close**. **Open in terminal** in a thread header's **⋯** menu and a session needs card (**Open terminal**) also open the terminal page; when opened from a thread, the terminal page's back link reads **← Back to thread** and returns to that thread, while opening it from **Agents** keeps **← Agents**.

Turn on **Typing** to send keys directly to a managed agent's live terminal, including Enter at a prompt or model picker, or while a warning or queued delivery is present. The on-screen keys work too. Labeled actions such as **Back** remain scoped to the displayed prompt; if it has changed, the action is refused. View only remains the default.

Only one view controls a terminal at a time. Turning on **Typing** in another view takes control and returns the first view to View only. Typing times out after two minutes without a key or labeled action; turn it on again to send keys. A failed send may have reached the terminal: unsent keys are discarded, including a waiting Enter, and are not replayed.

Typing pauses queued chat. If Wheelchair has already pasted an unedited message into an enrolled lead terminal, pressing **Enter** under **Typing** submits it as that message's continuation and settles it from the transcript; editing keys on Wheelchair's owned draft stay refused to protect it. After leaving Typing or timing out, waiting messages resume in order only when the terminal is ready and its composer is positively empty. If a draft or an unknown input state remains, messages stay queued until it is safe. If taking control affects a chat delivery, its original text stays in chat for review as **may already be sent**, with no **Send now**, **Retry delivery** or **Take back** for that entry.

When the Codex rate-limit model picker is open, the **Agents** terminal offers **Back** for its displayed action. Turn on **Typing** and choose **Back** with the picker’s Back line in view. Closing it can make the composer usable again while the lead queue continues to wait for delivery evidence.
Source: `viewer/pages/agents.js:294`, `viewer/pages/agents.js:478`, `viewer/pages/agents.js:90`, `viewer/pages/agents.html:32`, `viewer/pages/thread.js:1818`, `viewer/pages/thread.js:1821`, `viewer/pages/thread.js:5498`, `viewer/pages/terminal.html:20`, `viewer/pages/terminal.js:11`, `viewer/pages/terminal.js:13-15`, `viewer/pages/term-view.js:440-447`, `viewer/pages/term-view.js:463-464`, `viewer/pages/term-view.js:555-563`, `viewer/pages/term-view.js:231-257`, `machine/lib/terminal-typing.js:81-88`, `machine/lib/terminal-typing.js:170-193`, `machine/lib/lead-input.js:405-417`, `viewer/app/typing-transfers.js:92-107`, `viewer/pages/thread.js:3196-3209`

### Can I hide the Agents sidebars on desktop?

Yes. On screens 900px and wider when a lead tree is shown, hover over the divider beside the **Leads** list or the **Details** panel to reveal a chevron tab, or reach it with **Tab**, and press it (click, **Enter**, or **Space**) to hide that panel so the tree uses the freed space. Once a panel is hidden, hover at the matching left or right outer edge of the screen (or tab to the edge button) to reveal the chevron tab and show it again. Each panel's state is saved independently in your browser, your current selection stays intact, and narrower screens ignore the saved desktop states and keep the existing Leads, tree and details navigation.

Source: `viewer/pages/agents.html:18-23`, `viewer/pages/agents.html:27-31`, `viewer/pages/agents.js:59-61`, `viewer/pages/nav.js:84-117`, `viewer/pages/app.css:150-169`, `viewer/pages/views.css:453-474`, `viewer/pages/views.css:486`

### What are Internal agents on the Agents tree?

Open **Agents** and select a lead to see its tree. Wheelchair shows native subagents from Claude Code, Codex and Kimi Code beneath the session that started them. Antigravity and OpenRouter do not have this coverage. Multiple visible Internal agents on a branch share a stack. Open the stack and pick an agent to see its details. A single Internal agent opens directly from its tile. It runs inside its parent session and has no terminal of its own.

**Working** means a start was observed. **Finished** means the provider reported a completed, failed or cancelled run. **No status reported** means wheelchair knows about the subagent but cannot determine its current state. Use **Show finished agents** to include finished Internal agents. The sidebar includes unknown entries only in the total.

Source: `connectors/claude/machine.js:387`, `connectors/codex/machine.js:229`, `connectors/kimi/machine.js:133`, `viewer/app/agents.js:142`, `viewer/pages/agents.js:161`, `viewer/pages/agents.js:310`, `viewer/pages/agents.js:324`, `viewer/pages/agents.js:485`

### Where can I see archived packages?

On **Agents**, open **Archived packages** in the sidebar to see archived coordinators and their member leads and items. The section starts closed each visit and appears when there are archived packages with a coordinator lead record. These trees are read-only; double-click a coordinator or member to open its thread.

Source: `viewer/app/agents.js:177`, `viewer/pages/agents.js:6`, `viewer/pages/agents.js:297`, `viewer/pages/agents.js:418`, `viewer/pages/agents.js:478`, `viewer/app/agents.js:80`, `viewer/app/agents.js:102`

### How do I use a new model?

Wheelchair keeps the agent programs it installed current, checking once a day when their agents are idle. This does not switch your model. In **Settings → Models**, choose Claude's **Latest <family>** or enter its exact name in **Other**. For GPT, Kimi and OpenRouter, choose a listed model or enter one in **Other**. Antigravity can use only models its catalog lists; updating its program alone does not add a model to that catalog.

Source: `viewer/app/harness-update.js:43-55`, `viewer/pages/settings.js:573-577`, `viewer/pages/settings.js:704-722`, `connectors/claude/manifest.js:41`, `viewer/app/agy-catalog.js:44-95`
