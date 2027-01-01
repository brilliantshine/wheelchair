# Commands you run

Some tasks need you to run a command. A root command has administrator privileges; an ordinary command runs as your normal user. You decide whether to run each request.

### How does an agent ask me to run an ordinary command?

The lead can post a Run a command card when an agent cannot run a command itself or needs your say-so. The card shows the command, what it does and why it is needed. Workers and sub-leads ask the lead to bring the request to you.

Source: `protocol/app/sub-lead.md:189`, `protocol/app/lead.md:1615`, `protocol/app/worker.md:42`, `protocol/app/sub-lead.md:187`, `protocol/app/cards-lead.md:472`, `protocol/app/cards-lead.md:476`, `protocol/app/cards-lead.md:477`, `protocol/app/cards-lead.md:478`, `viewer/pages/thread/cards-requests.js:58`, `viewer/pages/thread/cards-requests.js:59`, `viewer/pages/thread/cards-requests.js:62`, `viewer/pages/thread/cards-requests.js:64`

### What can I do with a Run a command card?

A waiting or unconfirmed-start card appears under **Needs you**. Choose Run to see “Run it now?”, then choose Yes, run it or Cancel. You can also choose Decline or Talk about it. The lead can withdraw a waiting card, and the assistant cannot press it for you.

The command runs on the thread's machine in its checkout as your normal user, not root, with no input and for at most 10 minutes. Anything it leaves running in its own process group is stopped when it ends. The card shows live output while Running and offers a one-tap **Stop** button. A stopped command shows **Cancelled** with any partial output; otherwise it shows Ran: exit N with the output, or Failed. Long output is marked Output cut. A waiting card expires after 1 hour by default, configurable in **Settings → Threads**, and shows Expired. Pressing **Run** moves the card to an unconfirmed-start state, `starting`, so a command cannot be silently declined or withdrawn while its reply is uncertain. If the machine clearly refuses to start it, the card moves to **Failed** with the reason.

Source: `protocol/app/cards-lead.md:482`, `protocol/app/cards-lead.md:483`, `viewer/pages/thread/cards-requests.js:72-88`, `viewer/pages/thread/cards-requests.js:94-115`, `viewer/pages/thread/cards.js:95`

If the reply is lost or times out, the card stays in that starting state across reloads. It shows **Starting…** briefly, then **Couldn’t confirm it started**, with **Try again** (no second confirmation tap), **Decline**, and **Talk about it**.

**Decline** asks the machine first. If the command never started, the machine blocks it and declines the card; if it already started or finished, the card adopts its real state. If the machine cannot be reached to confirm, **Decline** tells you roughly how many minutes remain until 11 minutes after the latest Run attempt. After 11 minutes, **Decline** succeeds locally as a final outcome; any late result arriving if the machine reconnects is ignored.

Source: `protocol/app/lead.md:1615-1619`, `protocol/app/assistant.md:80`, `viewer/app/status.js:13`, `protocol/app/cards-lead.md:480`, `protocol/app/cards-lead.md:482`, `protocol/app/cards-lead.md:484`, `protocol/app/cards-lead.md:485`, `protocol/app/cards-lead.md:490`, `protocol/app/cards-lead.md:491`, `viewer/pages/thread/cards-requests.js:73`, `viewer/pages/thread/cards-requests.js:74`, `viewer/pages/thread/cards-requests.js:77`, `viewer/pages/thread/cards-requests.js:83`, `viewer/pages/thread/cards-requests.js:87`, `viewer/pages/thread/cards-requests.js:95`, `viewer/pages/thread/cards-requests.js:99`, `viewer/pages/thread/cards-requests.js:100`, `viewer/pages/thread/cards-requests.js:103`, `viewer/pages/thread/cards-requests.js:107`, `viewer/app/threads.js:1314`, `viewer/app/threads.js:1315`, `viewer/app/threads.js:1332`, `viewer/app/threads.js:1336`, `viewer/app/threads.js:1340`, `viewer/app/threads.js:1348`, `viewer/app/threads.js:1357`, `viewer/app/cards.js:1002-1010`, `viewer/app/settings.js:113-116`, `viewer/pages/settings.js:1486`, `machine/lib/commands.js:83`, `machine/lib/commands.js:101`, `machine/lib/commands.js:104`, `viewer/app/chat.js:622`

### How does an agent ask to run a root command?

The lead, the agent running your thread, posts a sudo card with the exact command, what it changes and why it is needed. Workers and sub-leads, agents that build and coordinate work, ask the lead to bring a request to you. If the separate helper is not installed, the card cannot be posted and the lead tells you how to install it.

Source: `protocol/app/lead.md:1601`, `protocol/app/lead.md:1603`, `protocol/app/cards-lead.md:414`, `protocol/app/cards-lead.md:427-429`

### What can I do with a sudo card?

You can read the command and explanation, then choose Open to run, Decline, or Talk about it. Your password goes only to the helper's page. The card shows whether the request is waiting, running, ran, declined, expired or failed; a completed command shows its exit code and output, including a note if output was cut.

Source: `protocol/app/cards-lead.md:432`, `protocol/app/cards-lead.md:433`, `protocol/app/cards-lead.md:434`, `protocol/app/cards-lead.md:435`

### How do I install the root helper?

Install the helper from your main wheelchair checkout. Run `sudo <clone>/sudo-helper/install.sh`, replacing `<clone>` with the full path of the main wheelchair checkout. The helper runs separately as a system service, a background service managed by the operating system, from an installed copy owned by the administrator. The regular installer does not install or update it, and the helper installer refuses a worktree, an additional checkout of the repository.

Source: `sudo-helper/AGENTS.md:3`

### Can an agent run sudo itself?

No. The lead asks you through a sudo card instead. Agents must not run sudo themselves, and a card's command must not run a script or file an agent wrote or can edit; the card warns about editable files named in the command.

Source: `protocol/app/worker.md:40`, `protocol/app/lead.md:1601`, `protocol/app/lead.md:1605`, `protocol/app/cards-lead.md:419`, `protocol/app/cards-lead.md:425`
