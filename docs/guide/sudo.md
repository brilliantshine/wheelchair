# Commands you run

Some tasks need you to run a command. A root command has administrator privileges; an ordinary command runs as your normal user. You decide whether to run each request.

### How does an agent ask me to run an ordinary command?

The lead can post a Run a command card when an agent cannot run a command itself or needs your say-so. The card shows the command, what it does and why it is needed. Workers and sub-leads ask the lead to bring the request to you.

Source: `protocol/app/lead.md:1027`, `protocol/app/lead.md:1029`, `protocol/app/worker.md:35`, `protocol/app/sub-lead.md:158`, `protocol/app/cards-lead.md:324`, `protocol/app/cards-lead.md:328`, `protocol/app/cards-lead.md:329`, `protocol/app/cards-lead.md:330`, `viewer/pages/thread.js:2076`, `viewer/pages/thread.js:2077`, `viewer/pages/thread.js:2080`, `viewer/pages/thread.js:2082`

### What can I do with a Run a command card?

A waiting or unconfirmed-start card appears under **Needs you**. Choose Run to see “Run it now?”, then choose Yes, run it or Cancel. You can also choose Decline or Talk about it. The lead can withdraw a waiting card, and the assistant cannot press it for you.

The command runs on the thread's machine in its checkout as your normal user, not root, with no input and for at most 10 minutes. Anything it leaves running in its own process group is stopped when it ends. The card shows live output while Running and offers a one-tap **Stop** button. A stopped command shows **Cancelled** with any partial output; otherwise it shows Ran: exit N with the output, or Failed. Long output is marked Output cut. A waiting card expires after 1 hour by default, configurable in **Settings → Threads**, and shows Expired. Pressing **Run** moves the card to an unconfirmed-start state, `starting`, so a command cannot be silently declined or withdrawn while its reply is uncertain. If the machine clearly refuses to start it, the card moves to **Failed** with the reason.

Source: `protocol/app/cards-lead.md:334`, `protocol/app/cards-lead.md:335`, `viewer/pages/thread.js:2115`, `viewer/pages/thread.js:2128`, `viewer/pages/thread.js:2132`

If the reply is lost or times out, the card stays in that starting state across reloads. It shows **Starting…** briefly, then **Couldn’t confirm it started**, with **Try again** (no second confirmation tap), **Decline**, and **Talk about it**.

**Decline** asks the machine first. If the command never started, the machine blocks it and declines the card; if it already started or finished, the card adopts its real state. If the machine cannot be reached to confirm, **Decline** tells you roughly how many minutes remain until 11 minutes after the latest Run attempt. After 11 minutes, **Decline** succeeds locally as a final outcome; any late result arriving if the machine reconnects is ignored.

Source: `protocol/app/lead.md:1027`, `protocol/app/lead.md:1031`, `protocol/app/assistant.md:72`, `viewer/app/status.js:10`, `protocol/app/cards-lead.md:332`, `protocol/app/cards-lead.md:334`, `protocol/app/cards-lead.md:336`, `protocol/app/cards-lead.md:337`, `protocol/app/cards-lead.md:342`, `protocol/app/cards-lead.md:343`, `viewer/pages/thread.js:2091`, `viewer/pages/thread.js:2092`, `viewer/pages/thread.js:2095`, `viewer/pages/thread.js:2101`, `viewer/pages/thread.js:2105`, `viewer/pages/thread.js:2113`, `viewer/pages/thread.js:2117`, `viewer/pages/thread.js:2118`, `viewer/pages/thread.js:2122`, `viewer/pages/thread.js:2125`, `viewer/pages/thread.js:2126`, `viewer/pages/thread.js:2128`, `viewer/app/threads.js:542`, `viewer/app/threads.js:543`, `viewer/app/threads.js:561`, `viewer/app/threads.js:565`, `viewer/app/threads.js:569`, `viewer/app/threads.js:577`, `viewer/app/threads.js:580`, `viewer/app/cards.js:454`, `viewer/app/settings.js:102`, `viewer/pages/settings.js:1393`, `machine/lib/commands.js:80`, `machine/lib/commands.js:98`, `machine/lib/commands.js:101`, `viewer/app/chat.js:150`

### How does an agent ask to run a root command?

The lead, the agent running your thread, posts a sudo card with the exact command, what it changes and why it is needed. Workers and sub-leads, agents that build and coordinate work, ask the lead to bring a request to you. If the separate helper is not installed, the card cannot be posted and the lead tells you how to install it.

Source: `protocol/app/lead.md:1013`, `protocol/app/lead.md:1019`, `protocol/app/cards-lead.md:287`, `protocol/app/cards-lead.md:299`

### What can I do with a sudo card?

You can read the command and explanation, then choose Open to run, Decline, or Talk about it. Your password goes only to the helper's page. The card shows whether the request is waiting, running, ran, declined, expired or failed; a completed command shows its exit code and output, including a note if output was cut.

Source: `protocol/app/cards-lead.md:305`, `protocol/app/cards-lead.md:306`, `protocol/app/cards-lead.md:307`, `protocol/app/cards-lead.md:308`

### How do I install the root helper?

Install the helper from your main wheelchair checkout. Run `sudo <clone>/sudo-helper/install.sh`, replacing `<clone>` with the full path of the main wheelchair checkout. The helper runs separately as a system service, a background service managed by the operating system, from an installed copy owned by the administrator. The regular installer does not install or update it, and the helper installer refuses a worktree, an additional checkout of the repository.

Source: `sudo-helper/AGENTS.md:3`

### Can an agent run sudo itself?

No. The lead asks you through a sudo card instead. Agents must not run sudo themselves, and a card's command must not run a script or file an agent wrote or can edit; the card warns about editable files named in the command.

Source: `protocol/app/worker.md:33`, `protocol/app/lead.md:1013`, `protocol/app/lead.md:1017`, `protocol/app/cards-lead.md:292`, `protocol/app/cards-lead.md:298`
