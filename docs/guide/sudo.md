# Commands you run

Some tasks need you to run a command. A root command has administrator privileges; an ordinary command runs as your normal user. You decide whether to run each request.

### How does an agent ask me to run an ordinary command?

The lead can post a Run a command card when an agent cannot run a command itself or needs your say-so. The card shows the command, what it does and why it is needed. Workers and sub-leads ask the lead to bring the request to you.

Source: `protocol/app/lead.md:1298`, `protocol/app/lead.md:1300`, `protocol/app/worker.md:42`, `protocol/app/sub-lead.md:172`, `protocol/app/cards-lead.md:377`, `protocol/app/cards-lead.md:381`, `protocol/app/cards-lead.md:382`, `protocol/app/cards-lead.md:383`, `viewer/pages/thread.js:3143`, `viewer/pages/thread.js:3144`, `viewer/pages/thread.js:3147`, `viewer/pages/thread.js:3149`

### What can I do with a Run a command card?

A waiting or unconfirmed-start card appears under **Needs you**. Choose Run to see “Run it now?”, then choose Yes, run it or Cancel. You can also choose Decline or Talk about it. The lead can withdraw a waiting card, and the assistant cannot press it for you.

The command runs on the thread's machine in its checkout as your normal user, not root, with no input and for at most 10 minutes. Anything it leaves running in its own process group is stopped when it ends. The card shows live output while Running and offers a one-tap **Stop** button. A stopped command shows **Cancelled** with any partial output; otherwise it shows Ran: exit N with the output, or Failed. Long output is marked Output cut. A waiting card expires after 1 hour by default, configurable in **Settings → Threads**, and shows Expired. Pressing **Run** moves the card to an unconfirmed-start state, `starting`, so a command cannot be silently declined or withdrawn while its reply is uncertain. If the machine clearly refuses to start it, the card moves to **Failed** with the reason.

Source: `protocol/app/cards-lead.md:387`, `protocol/app/cards-lead.md:388`, `viewer/pages/thread.js:3149-3165`, `viewer/pages/thread.js:3171-3192`

If the reply is lost or times out, the card stays in that starting state across reloads. It shows **Starting…** briefly, then **Couldn’t confirm it started**, with **Try again** (no second confirmation tap), **Decline**, and **Talk about it**.

**Decline** asks the machine first. If the command never started, the machine blocks it and declines the card; if it already started or finished, the card adopts its real state. If the machine cannot be reached to confirm, **Decline** tells you roughly how many minutes remain until 11 minutes after the latest Run attempt. After 11 minutes, **Decline** succeeds locally as a final outcome; any late result arriving if the machine reconnects is ignored.

Source: `protocol/app/lead.md:1298`, `protocol/app/lead.md:1302`, `protocol/app/assistant.md:72`, `viewer/app/status.js:12`, `protocol/app/cards-lead.md:385`, `protocol/app/cards-lead.md:387`, `protocol/app/cards-lead.md:389`, `protocol/app/cards-lead.md:390`, `protocol/app/cards-lead.md:395`, `protocol/app/cards-lead.md:396`, `viewer/pages/thread.js:3158`, `viewer/pages/thread.js:3159`, `viewer/pages/thread.js:3162`, `viewer/pages/thread.js:3168`, `viewer/pages/thread.js:3172`, `viewer/pages/thread.js:3180`, `viewer/pages/thread.js:3184`, `viewer/pages/thread.js:3185`, `viewer/pages/thread.js:3188`, `viewer/pages/thread.js:3192`, `viewer/app/threads.js:806`, `viewer/app/threads.js:807`, `viewer/app/threads.js:824`, `viewer/app/threads.js:828`, `viewer/app/threads.js:832`, `viewer/app/threads.js:840`, `viewer/app/threads.js:843`, `viewer/app/cards.js:542`, `viewer/app/settings.js:102`, `viewer/pages/settings.js:1393`, `machine/lib/commands.js:80`, `machine/lib/commands.js:98`, `machine/lib/commands.js:101`, `viewer/app/chat.js:440`

### How does an agent ask to run a root command?

The lead, the agent running your thread, posts a sudo card with the exact command, what it changes and why it is needed. Workers and sub-leads, agents that build and coordinate work, ask the lead to bring a request to you. If the separate helper is not installed, the card cannot be posted and the lead tells you how to install it.

Source: `protocol/app/lead.md:1284`, `protocol/app/lead.md:1290`, `protocol/app/cards-lead.md:321`, `protocol/app/cards-lead.md:333`

### What can I do with a sudo card?

You can read the command and explanation, then choose Open to run, Decline, or Talk about it. Your password goes only to the helper's page. The card shows whether the request is waiting, running, ran, declined, expired or failed; a completed command shows its exit code and output, including a note if output was cut.

Source: `protocol/app/cards-lead.md:339`, `protocol/app/cards-lead.md:340`, `protocol/app/cards-lead.md:341`, `protocol/app/cards-lead.md:342`

### How do I install the root helper?

Install the helper from your main wheelchair checkout. Run `sudo <clone>/sudo-helper/install.sh`, replacing `<clone>` with the full path of the main wheelchair checkout. The helper runs separately as a system service, a background service managed by the operating system, from an installed copy owned by the administrator. The regular installer does not install or update it, and the helper installer refuses a worktree, an additional checkout of the repository.

Source: `sudo-helper/AGENTS.md:3`

### Can an agent run sudo itself?

No. The lead asks you through a sudo card instead. Agents must not run sudo themselves, and a card's command must not run a script or file an agent wrote or can edit; the card warns about editable files named in the command.

Source: `protocol/app/worker.md:40`, `protocol/app/lead.md:1284`, `protocol/app/lead.md:1288`, `protocol/app/cards-lead.md:326`, `protocol/app/cards-lead.md:332`
