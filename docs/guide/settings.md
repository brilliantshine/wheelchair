# Settings and appearance

Settings controls how wheelchair chooses agents and how the app looks and communicates. An agent is an AI session; the lead is the agent that talks with you and guides a thread, the conversation for one request.

### What do the Voice settings do?

These settings apply to this browser only. **Spoken replies** turns reading aloud on or off (off by default). **Review before sending** keeps dictated words in the box for you to check (on by default); turn it off to send when you stop. **Push-to-talk shortcut** changes the computer shortcut. A shortcut must include **Ctrl**, **Alt** or **Meta** and one other key; combinations without one of those modifiers are refused. Choose the **Voice** and set **Speed** from 0.75× to 1.5×.

Source: `viewer/pages/voice.js:5-10`, `viewer/pages/voice.js:230-233`, `viewer/pages/voice.js:123-130`, `viewer/pages/settings.js:1074-1091`, `viewer/pages/settings.js:1096-1112`, `viewer/pages/settings.js:1120-1126`

### How long does a Run a command card wait before expiring?

By default, a waiting card expires after 1 hour. Under **Settings → Threads**, choose another interval or **Never**; changes also apply to cards already waiting.

Source: `viewer/app/settings.js:107`, `viewer/pages/settings.js:1477`, `viewer/pages/settings.js:1495`, `viewer/pages/settings.js:1500`

### Can I choose the default verification level?

Yes. On the **Projects** page, open your project's Settings and choose **Verification default**: Full, Quick or Skip. Full is the default, and a thread can override it. See [review and verification](review-and-verification.md).

Source: `viewer/pages/projects.html:110`, `viewer/pages/projects.html:111`, `viewer/pages/projects.html:112`, `viewer/pages/projects.js:603`, `viewer/pages/projects.js:637`, `viewer/app/settings.js:95`

### Can I choose who reviews and checks work?

Yes. Under **Models**, **Reviewers and checkers** lets you choose **Mix families**, which uses different AI providers for plan reviewers and the checker where available, or an available provider, a company supplying an AI service. If a selected family is unavailable, the app can fall back and report that.

Source: `viewer/pages/settings.js:1350`, `viewer/pages/settings.js:1351`, `viewer/app/balancer.js:340`

### Can I set model tiers and escalation?

Yes. A tier is a model level: **Light**, **Standard**, **Heavy** or **Critical**. Set models and role tiers under **Models**; **Escalation** offers **What steps up first**, **Highest effort**, **Highest tier** and **Ask me before**. Escalation changes apply to builds started afterwards.

Source: `viewer/pages/settings.js:29`, `viewer/pages/settings.js:30`, `viewer/pages/settings.js:31`, `viewer/pages/settings.js:32`, `viewer/pages/settings.js:1396`, `viewer/pages/settings.js:1421`, `viewer/pages/settings.js:1438`, `viewer/pages/settings.js:1453`, `viewer/pages/settings.js:1454`, `viewer/pages/settings.js:1455`, `viewer/pages/settings.js:1456`, `viewer/pages/settings.js:1457`

### How do existing Antigravity model settings carry over?

Existing Gemini pins stay in **Antigravity (Gemini)**; recognized Claude and GPT pins move to **Antigravity (third party)** with their effort settings. Third-party cells start off unless migrated. A saved model that cannot be classified remains visible for repair, and its cell is unavailable until it is identified or replaced. Existing standalone Claude and GPT settings are separate. You can save a valid pin before a remote machine reports that it supports the model, but the target machine must confirm third-party availability before launch.

Source: `codex/model.sh:28`, `codex/model.sh:136-150`, `codex/model.sh:164-183`, `codex/model.sh:703-714`, `viewer/app/agy-admission.js:58-77`

### Can I save capacity for leads?

Yes. Under **Usage and balancing**, **Keep for leads (%)** sets a margin for the provider reserved for leads. The checkboxes choose which roles go elsewhere or wait when current capacity is below the margin and a refill is known. Once current capacity falls below **Warn me below (%)**, a forecast of capacity below the margin at refill can also hold those roles. Forecast warnings may appear earlier. **Save for leads** changes which provider is tried first for sessions without a provider preference.

Source: `viewer/pages/settings.js:2800`, `viewer/pages/settings.js:2924-2930`, `viewer/app/balancer.js:148-150`, `viewer/app/usage.js:257-266`

### How often will agents draw diagrams?

Under **You → Diagrams**, choose **Ask**, **Default** or **High**. Ask avoids unprompted diagrams except a thread lead's proposed flow; Default draws when the arrangement itself is the answer; High draws whenever an answer has a shape. An answer without a shape does not get a picture at any level.

Source: `viewer/pages/settings.js:492`, `viewer/pages/settings.js:493`, `viewer/pages/settings.js:494`, `protocol/sensitivity.md:28`, `protocol/sensitivity.md:32`, `protocol/sensitivity.md:34`, `protocol/sensitivity.md:36`

### Can I change lessons and behavior templates?

Yes. Under **Agent behavior**, templates set role behavior and can be scoped to **All projects** or a project. **Lessons learned** are guidance saved by agents for future agents, with possible AI and project limits.

Source: `viewer/pages/settings.js:19`, `viewer/pages/settings.js:1713`, `viewer/pages/settings.js:2099`, `viewer/pages/settings.js:1754`

### Can I change the writing style and appearance?

Yes. Under **You**, **Writing style** controls length, lists and headings, technical terms, phrases to avoid and your own instructions; only leads follow it. Theme modes are system, light and dark, with presets and custom colors. **Background Customization** lets you set a background across devices.

Source: `viewer/pages/settings.js:2244`, `viewer/pages/settings.js:2250`, `viewer/pages/settings.js:2251`, `viewer/pages/settings.js:2252`, `viewer/pages/settings.js:2254`, `viewer/pages/settings.js:2258`, `viewer/app/theme.js:4`, `viewer/app/theme.js:5`, `viewer/app/theme.js:28`, `viewer/pages/settings.js:3146`, `viewer/app/theme.js:7`

### Can I turn the assistant and project leads on or off?

Yes. Use the separate **Personal assistant** and **Project leads** switches under **Assistant and project leads**. Turning a switch off starts stopping the running session, but that acknowledgment alone does not confirm the stop has finished. For a session with waiting messages or an inherited permission hold when you turn it off, wait for **Stop confirmed** in **Agents** before turning the switch back on and starting a replacement. Eligible queued messages stay with the original session while it remains live. See [personal assistant and project lead](assistant-and-project-lead.md) for their scope.

Source: `viewer/pages/settings.js:1465`, `viewer/pages/settings.js:1468`, `viewer/app/project-lead.js:450`, `viewer/app/agents.js:203-225`, `viewer/pages/agents.js:269-272`

### Why did updating wheelchair stop with "Local uncommitted changes"?

Updating from Settings refuses when files in the wheelchair folder have edits that are not committed, so it never overwrites your work. Edits to plan files under `docs/plans/` do not block it: the update keeps them. It stops only if the update itself changes one of those plan files, and then it names them so you can commit or discard those edits first.

Source: `machine/update-runner.js:53`, `machine/update-runner.js:54`, `machine/update-runner.js:58`
