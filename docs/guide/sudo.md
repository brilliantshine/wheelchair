# Commands you run

Some tasks need you to run a command. A root command has administrator privileges; an ordinary command runs as your normal user. You decide whether to run each request.

### How does an agent ask me to run an ordinary command?

The lead can post a Run a command card when an agent cannot run a command itself or needs your say-so. The card shows the command, what it does and why it is needed. Workers and sub-leads ask the lead to bring the request to you.

Source: `protocol/app/lead.md:1449`, `protocol/app/lead.md:1451`, `protocol/app/worker.md:42`, `protocol/app/sub-lead.md:178`, `protocol/app/cards-lead.md:442`, `protocol/app/cards-lead.md:446`, `protocol/app/cards-lead.md:447`, `protocol/app/cards-lead.md:448`, `viewer/pages/thread.js:4401`, `viewer/pages/thread.js:4402`, `viewer/pages/thread.js:4405`, `viewer/pages/thread.js:4407`

### What can I do with a Run a command card?

A waiting or unconfirmed-start card appears under **Needs you**. Choose Run to see “Run it now?”, then choose Yes, run it or Cancel. You can also choose Decline or Talk about it. The lead can withdraw a waiting card, and the assistant cannot press it for you.

The command runs on the thread's machine in its checkout as your normal user, not root, with no input and for at most 10 minutes. Anything it leaves running in its own process group is stopped when it ends. The card shows live output while Running and offers a one-tap **Stop** button. A stopped command shows **Cancelled** with any partial output; otherwise it shows Ran: exit N with the output, or Failed. Long output is marked Output cut. A waiting card expires after 1 hour by default, configurable in **Settings → Threads**, and shows Expired. Pressing **Run** moves the card to an unconfirmed-start state, `starting`, so a command cannot be silently declined or withdrawn while its reply is uncertain. If the machine clearly refuses to start it, the card moves to **Failed** with the reason.

Source: `protocol/app/cards-lead.md:452`, `protocol/app/cards-lead.md:453`, `viewer/pages/thread.js:4415-4431`, `viewer/pages/thread.js:4437-4458`

If the reply is lost or times out, the card stays in that starting state across reloads. It shows **Starting…** briefly, then **Couldn’t confirm it started**, with **Try again** (no second confirmation tap), **Decline**, and **Talk about it**.

**Decline** asks the machine first. If the command never started, the machine blocks it and declines the card; if it already started or finished, the card adopts its real state. If the machine cannot be reached to confirm, **Decline** tells you roughly how many minutes remain until 11 minutes after the latest Run attempt. After 11 minutes, **Decline** succeeds locally as a final outcome; any late result arriving if the machine reconnects is ignored.

Source: `protocol/app/lead.md:1449`, `protocol/app/lead.md:1453`, `protocol/app/assistant.md:72`, `viewer/app/status.js:12`, `protocol/app/cards-lead.md:450`, `protocol/app/cards-lead.md:452`, `protocol/app/cards-lead.md:454`, `protocol/app/cards-lead.md:455`, `protocol/app/cards-lead.md:460`, `protocol/app/cards-lead.md:461`, `viewer/pages/thread.js:4416`, `viewer/pages/thread.js:4417`, `viewer/pages/thread.js:4420`, `viewer/pages/thread.js:4426`, `viewer/pages/thread.js:4430`, `viewer/pages/thread.js:4438`, `viewer/pages/thread.js:4442`, `viewer/pages/thread.js:4443`, `viewer/pages/thread.js:4446`, `viewer/pages/thread.js:4450`, `viewer/app/threads.js:855`, `viewer/app/threads.js:856`, `viewer/app/threads.js:873`, `viewer/app/threads.js:877`, `viewer/app/threads.js:881`, `viewer/app/threads.js:889`, `viewer/app/threads.js:892`, `viewer/app/cards.js:778`, `viewer/app/settings.js:102`, `viewer/pages/settings.js:1393`, `machine/lib/commands.js:80`, `machine/lib/commands.js:98`, `machine/lib/commands.js:101`, `viewer/app/chat.js:425`

### How does an agent ask to run a root command?

The lead, the agent running your thread, posts a sudo card with the exact command, what it changes and why it is needed. Workers and sub-leads, agents that build and coordinate work, ask the lead to bring a request to you. If the separate helper is not installed, the card cannot be posted and the lead tells you how to install it.

Source: `protocol/app/lead.md:1435`, `protocol/app/lead.md:1441`, `protocol/app/cards-lead.md:386`, `protocol/app/cards-lead.md:398`

### What can I do with a sudo card?

You can read the command and explanation, then choose Open to run, Decline, or Talk about it. Your password goes only to the helper's page. The card shows whether the request is waiting, running, ran, declined, expired or failed; a completed command shows its exit code and output, including a note if output was cut.

Source: `protocol/app/cards-lead.md:404`, `protocol/app/cards-lead.md:405`, `protocol/app/cards-lead.md:406`, `protocol/app/cards-lead.md:407`

### How do I install the root helper?

Install the helper from your main wheelchair checkout. Run `sudo <clone>/sudo-helper/install.sh`, replacing `<clone>` with the full path of the main wheelchair checkout. The helper runs separately as a system service, a background service managed by the operating system, from an installed copy owned by the administrator. The regular installer does not install or update it, and the helper installer refuses a worktree, an additional checkout of the repository.

Source: `sudo-helper/AGENTS.md:3`

### Can an agent run sudo itself?

No. The lead asks you through a sudo card instead. Agents must not run sudo themselves, and a card's command must not run a script or file an agent wrote or can edit; the card warns about editable files named in the command.

Source: `protocol/app/worker.md:40`, `protocol/app/lead.md:1435`, `protocol/app/lead.md:1439`, `protocol/app/cards-lead.md:391`, `protocol/app/cards-lead.md:397`
