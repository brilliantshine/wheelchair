# Agents and models

Agents are AI sessions that work on a thread, the conversation and work for one request. A provider supplies an AI service, and a model is the AI used for a job.

### What do the different agents do?

The lead talks with you and guides the work. A sub-lead divides an approved plan into tasks and coordinates workers; a worker carries out an assigned task. A reviewer, called **Plan reviewers** in Settings, examines a plan for problems. The verifier, called **Checker** in Settings, independently checks whether work is done. The mapper, shown as **Code mapping**, explains existing code; the designer, shown as **Mockups**, drafts visual mockups. The dedicated read-only research agent, shown as **Research**, investigates broader questions on its own configured model and provider; Scout handles quick lookups and Code mapping maps existing code.

Source: `protocol/app/lead.md:3`, `protocol/app/sub-lead.md:4`, `protocol/app/worker.md:5`, `protocol/app/reviewer.md:5`, `protocol/app/verifier.md:5`, `protocol/app/mapper.md:5`, `protocol/app/designer.md:5`, `protocol/app/researcher.md:5`, `protocol/app/researcher.md:7`, `protocol/app/lead.md:269`, `protocol/app/lead.md:270`, `protocol/app/lead.md:271`, `protocol/app/lead.md:272`, `viewer/pages/settings.js:1032`, `viewer/pages/settings.js:1033`

### Which AI providers can I use?

The app lists Claude, GPT, Antigravity, Kimi Code and OpenRouter. Antigravity provides access to Gemini. An account is a login for a provider; use **Settings → AI providers** to manage providers and accounts, including **Leave it out** to disable a provider.

Source: `connectors/claude/manifest.js:6`, `connectors/codex/manifest.js:5`, `connectors/kimi/manifest.js:7`, `connectors/pi/manifest.js:7`, `viewer/pages/settings.js:12`, `viewer/pages/settings.js:3268`, `connectors/agy/manifest.js:5`, `connectors/agy/manifest.js:6`, `viewer/app/providers.js:4`

### What happens when an account reaches its usage limit?

The app chooses an available account with room, or waits for a reset when no suitable account has room. Claude supports live switching: the app can move a running session to another available Claude account.

Source: `viewer/app/balancer.js:109`, `viewer/app/balancer.js:149`, `viewer/app/sessions.js:824`, `connectors/registry.json:21`, `viewer/app/balancer.js:137`

### How are models chosen?

The app chooses a model using the job's tier, provider order and available accounts on the thread's machine. A tier is a model level: **Light**, **Standard**, **Heavy** or **Critical**. Settings maps models to tiers and sets role preferences; the thread lead stays with its chosen provider.

Source: `viewer/pages/settings.js:26`, `viewer/pages/settings.js:27`, `viewer/pages/settings.js:28`, `viewer/pages/settings.js:29`, `viewer/pages/settings.js:1289`, `viewer/pages/settings.js:1314`, `viewer/app/balancer.js:73`, `viewer/app/balancer.js:93`, `viewer/app/balancer.js:109`, `viewer/pages/settings.js:1325`, `viewer/app/settings.js:31`, `viewer/app/balancer.js:107`

### Where can I see agents and their terminals?

Open **Agents** to inspect the listed leads and their agents and open a session's terminal, a live text view of the agent. The terminal panel offers **Full screen**, **Pop out** and **Close**. A thread header (**Open in terminal**) and a session needs card (**Open terminal**) also open the terminal page; when opened from a thread, the terminal page's back link reads **← Back to thread** and returns to that thread, while opening it from **Agents** keeps **← Agents**.

Source: `viewer/pages/agents.js:159`, `viewer/pages/agents.js:272`, `viewer/pages/agents.js:34`, `viewer/pages/agents.html:22`, `viewer/pages/thread.js:550`, `viewer/pages/thread.js:1998`, `viewer/pages/terminal.html:20`, `viewer/pages/terminal.js:11`, `viewer/pages/terminal.js:13-15`

### What are Internal agents on the Agents tree?

Open **Agents** and select a lead to see its tree. An **Internal** tile appears beneath the managed session that started it when wheelchair observes a native subagent in Claude Code, Codex or Kimi Code. Antigravity and OpenRouter do not have this coverage. Select a tile for its details; it runs inside its parent session and has no terminal of its own.

**Working** means a start was observed. **Finished** means the subagent stopped responding, including after failure or cancellation; it does not mean success. **No status reported** means wheelchair knows about the subagent but cannot determine its current state. Use **Show finished agents** to reveal finished Internal tiles; they remain individual tiles. Unknown entries count in the total but not as active in the sidebar fraction.

Source: `docs/plans/internal-subagents/PLAN.md:45`, `docs/plans/internal-subagents/PLAN.md:54`, `docs/plans/internal-subagents/PLAN.md:61`, `viewer/pages/agents.js:56`, `viewer/pages/agents.js:174`, `viewer/pages/agents.js:207`, `viewer/pages/agents.js:276`

### Where can I see archived packages?

On **Agents**, open **Archived packages** in the sidebar to see archived coordinators and their member leads and items. The section starts closed each visit and appears when there are archived packages with a coordinator lead record. These trees are read-only; double-click a coordinator or member to open its thread.

Source: `viewer/app/agents.js:136`, `viewer/pages/agents.js:6`, `viewer/pages/agents.js:162`, `viewer/pages/agents.js:222`, `viewer/pages/agents.js:272`, `viewer/app/agents.js:72`, `viewer/app/agents.js:75`
