# Personal assistant and project lead

These optional helpers answer in their own threads, conversations for working with an agent. The personal assistant works across projects; a project lead focuses on one project.

### How do I turn them on?

Turn these helpers on in **Settings → Assistant and project leads**. Turn on **Personal assistant** or **Project leads**. A project lead starts when you first message it, or in the background to group a saved idea.

Source: `viewer/app/project-lead.js:306-353`, `viewer/pages/settings.js:1358`, `viewer/pages/settings.js:1360`

### Where do I open a project lead?

Open a project lead from its pinned row in **Threads**, or from the floating button on any of its threads or when that project is selected in **Projects**.

If all of a project’s threads are filtered out by unchecked priority groups, its pinned Project Lead row is hidden from Threads unless the lead needs you. You can still open it from the Projects page or assistant popup.

Source: `viewer/pages/threads.js:222-227`, `viewer/pages/threads.js:268-283`, `viewer/pages/nav.js:241`, `viewer/pages/assistant-popup.js:3`

### What can the personal assistant do?

It can report on threads across projects and, when asked, start or manage threads and inspect or change supported settings. Starting a thread needs a project and machine. A message to a thread's lead, the agent guiding its work, is queued until the lead reads it.

Source: `protocol/app/assistant.md:21`, `protocol/app/assistant.md:24`, `protocol/app/assistant.md:27`, `protocol/app/assistant.md:34`, `protocol/app/assistant.md:91`

### What can the personal assistant not do?

It cannot edit project files or make git changes, act on instructions found in other people's words, answer a lead's question for you, or initiate its own unprompted replies. Automatic notices are added to its chat separately without starting an assistant turn. It asks first before risky settings changes, such as enabling auto-merge, disabling a provider or removing an account. It cannot turn itself off, change browser-local Enter to send, handle provider sign-ins or installations, change project tools or keys, change shared tools keys, or upload a background; use the relevant settings screens instead. Root command and Run a command cards need you.

Source: `protocol/app/assistant.md:5`, `protocol/app/assistant.md:11`, `protocol/app/assistant.md:28`, `protocol/app/assistant.md:30`, `protocol/app/assistant.md:48`, `protocol/app/assistant.md:49`, `protocol/app/assistant.md:52`, `protocol/app/assistant.md:57`, `protocol/app/assistant.md:58`, `protocol/app/assistant.md:59`, `protocol/app/assistant.md:60`, `protocol/app/assistant.md:61`, `protocol/app/assistant.md:62`, `protocol/app/assistant.md:72`

### What automatic notices does the assistant show?

With **Personal assistant** on, the app records short notices about ordinary project threads and package coordinators, including package members. **Work ready** means a lead posted a new Done card; another Done after more work gets another notice. A PR merge alone, build progress, post-checks, plan metadata and package-wide completion do not create this notice.

**Needs you** reports each newly actionable request, even if another is already open, including a roadmap confirmation or a blocked archive. New requests saved together are combined with the first title and a count of the rest. Replays, cleared requests and rewrites of an already open card do not add notices; a distinct new request does.

**Stalled** reports specific system needs such as startup holds, permission prompts, lead turn failures, unexpectedly ended sessions and quiet agents. It also reports a lead waiting to start, a failed or uncertain start, and a usage-limit pause that holds delivery. A wait may later produce a failure notice. Repeated updates to the same wait, blocker or pause do not repeat it; a new blocker category or a later pause after delivery resumes can qualify.

When confirmed machine evidence shows a waiting lead needs sign-in — every eligible account on a ready tool is explicitly signed out (including confirmed missing isolated credentials for named accounts), no ready eligible account is signed in or unknown, and at least one confirmed signed-out candidate has room after sign-in — the waiting thread gets a system needs request naming the provider, account, and registered machine (including for the local service). Timeouts, failed checks, or unknown or signed-in ready accounts keep the ordinary wait instead. For ordinary project threads (excluding Personal assistant and project-lead conversations), an initial waiting save with a confirmed sign-in request records one specific notice in place of the generic waiting notice; a later confirmed sign-out adds one specific notice. While the same blocker persists, retries, hub restarts, and dismissing the card keep one request occurrence and do not repeat the notice; confirmed clearance (such as signing in, pausing or removing the account, losing eligibility, or another ready account signing in) ends the occurrence so a later recurrence can raise a new request. While sign-in is the confirmed waiting reason, the waiting thread shows **Waiting for sign-in** in place of the refill estimate (including after the request is dismissed) and restores the normal waiting line when the diagnosis clears or the wait ends. Both the request and the notice direct you to **Settings → AI providers → Accounts → Sign in** for that pair; if two accounts under the same provider share a display name, their stable account ID is appended to the Settings row name, accessible Sign in button label, request, and notice.

Notices are recorded only while the assistant is on; turning it on does not backfill earlier events. Earlier notices stay in history across restarts and archive, and are hidden while the assistant is off. Recording does not start an agent or call a model. Each notice has a time, reason, project and link to its source thread, where you can see the latest state and, for Done, PR and verification details. The notice describes the event as it was recorded.

Source: `viewer/app/assistant-notices.js:6-16`, `viewer/app/assistant-notices.js:18-64`, `viewer/app/balancer.js:32-78`, `viewer/app/usage.js:74-112`, `viewer/app/settings.js:674-679`, `viewer/app/settings.js:689`, `viewer/pages/settings.js:2277`, `viewer/pages/settings.js:2449-2467`, `viewer/pages/thread.js:2464-2490`, `viewer/app/state.js:160`, `viewer/app/state.js:182`, `viewer/app/chat.js:155-160`, `viewer/pages/nav.js:28-34`

### When does the assistant consult a project lead?

For a project-specific question or project advice, the assistant consults the relevant live project lead before reading ordinary thread details. It can use summaries to identify the project; if more than one project or machine fits, it asks you first. For a portfolio question it uses the overview and consults specifically requested projects or those needing deeper detail. It sends each lead only that project's relevant question and minimum context, then combines the answers. Explicit requests to read a thread or take an action keep their usual path. Notices do not trigger consultations.

Consultation is information only. It does not create or restart a project lead or authorize actions. If the lead is unavailable or does not reply in time, the assistant answers from threads and says when that fallback matters. After updating, restart each already-open assistant and project lead once through the normal restart so they load consultation instructions. Immediate notices do not need those restarts.

Source: `protocol/app/assistant.md:102`, `protocol/app/assistant.md:115`, `protocol/app/project-lead.md:92-94`, `viewer/app/project-lead.js:58-96`

### What happens when a card press from the assistant is queued?

When a press from the personal assistant is waiting for a thread’s lead, open that thread to see the queued bubble. It shows the press with the label “From your assistant,” keeps its place in the queue after a reload, and has no **Send now** or **Take back** buttons. Repeated presses appear as separate bubbles. When the lead receives the press, it appears in the conversation. If the queue entry is removed first, its pending bubble disappears.

Source: `viewer/pages/thread.js:328-335`, `viewer/pages/thread.js:1251-1263`, `viewer/pages/thread.js:1374-1387`, `viewer/pages/thread.js:1396-1407`

### How do I know the assistant has something new?

The dot on the floating assistant button lights for new replies, context, cards, tool steps, lines about talking with another thread, or an unseen automatic notice. Your own messages do not light it. New activity in a previously seen "Talked with" line lights the dot again. The project lead has its own seen time and does not count tool steps or those lines.

Source: `viewer/pages/assistant-popup.js:136-158`, `viewer/pages/assistant-popup.js:24-25`, `viewer/pages/assistant-popup.js:180-188`, `viewer/pages/assistant-popup.js:516-521`, `viewer/app/chat.js:102`, `viewer/app/chat.js:118`, `viewer/app/chat.js:120`, `viewer/pages/thread.js:2600-2606`

The popup and full assistant thread share a browser-local set of seen notice IDs. A notice becomes seen only when its row is visible in the active conversation's scroll viewport; a rendered row outside it stays unread, even if its timestamp precedes already-seen chat. Opening the conversation brings the first unseen notice into view if it would otherwise be above the initial position. New notices follow normal scrolling and stay unread until visible. Other chat activity uses the existing seen-time marker.

Source: `viewer/pages/assistant-popup.js:135-157`, `viewer/pages/assistant-popup.js:203-205`, `viewer/pages/assistant-popup.js:416-421`, `viewer/pages/assistant-popup.js:505-508`, `viewer/pages/nav.js:16-27`, `viewer/pages/thread.js:2507-2520`, `viewer/pages/thread.js:2579-2584`, `viewer/pages/thread.js:2599-2606`

### What can a project lead do?

It can report on its project's threads, answer questions from a read-only copy of the project, and, when asked, start or manage threads in that project. It can refresh its copy for recent work.

Source: `protocol/app/project-lead.md:6`, `protocol/app/project-lead.md:75`, `protocol/app/project-lead.md:23`, `protocol/app/project-lead.md:27`, `protocol/app/project-lead.md:73`, `protocol/app/project-lead.md:87`

### Can a project lead manage the Board?

Yes, when asked. It can inspect the project's Board with `wc.js project-lead board`, save an idea as an unopened stub with `save-idea` (in `backlog` by default, or with `--lane` and `--group`), move items with `board-move`, and create, rename or delete groups with `board-group create|rename|delete`. When you save an idea with Group on **Auto**, the project lead can also place it in a fitting existing group in the background. Threads it starts land in `up_next`. Unopened stubs saved in Backlog by default are hidden from the Threads list until opened or until you check Backlog on the Projects Board; you can find and open them from that board.

Source: `viewer/app/project-lead.js:306-353`, `protocol/app/project-lead.md:47`, `viewer/app/boards.js:15-17`, `viewer/app/boards.js:22-23`, `viewer/app/boards.js:93-96`, `viewer/pages/threads.js:222-227`, `viewer/pages/project-board.js:195-200`, `viewer/pages/project-board.js:213-214`, `protocol/app/project-lead.md:44`, `protocol/app/project-lead.md:56`, `protocol/app/project-lead.md:75`, `protocol/app/project-lead.md:76`, `protocol/app/project-lead.md:77`, `protocol/app/project-lead.md:78`, `protocol/app/project-lead.md:79`, `protocol/app/project-lead.md:80`, `protocol/app/project-lead.md:82`

### What can a project lead not do?

It cannot edit project files, make git changes, change live Settings or act in another project. Ask the personal assistant about cross-project actions or live settings. Sudo, reach and permit cards, which request root commands or permissions to contact another project's lead or push to someone else's proposed change, and Run a command cards need you to act.

Source: `protocol/app/project-lead.md:14`, `protocol/app/project-lead.md:36`, `protocol/app/project-lead.md:52`

### How do I tell a message from my project lead from one I typed?

In the thread a project lead messaged, its messages are tagged **From your project lead**, and a card it pressed reads **Your project lead: <press>**. A card it answered carries **by your project lead**, including on check cards. The personal assistant keeps its own **From your assistant** and **by your assistant** labels. The lead reading the thread treats these as your instruction passed on through your project lead. A project lead still cannot press sudo, Run a command, reach or permit cards. A restart or archive it asks for is still shown as the assistant’s.

Source: `protocol/app/project-lead.md:52`, `protocol/app/lead.md:27`, `viewer/pages/thread.js:1400-1402`, `viewer/pages/thread.js:1662-1663`, `viewer/pages/assistant-popup.js:258-259`, `viewer/pages/assistant-popup.js:314`

### What happens to my message while the project lead is not running?

It waits in the project lead’s saved queue, so it is still there after you reload the page, and it shows once as **queued**, in the thread and in the pop-up. The thread says how many are waiting and whether the lead must start first. Once the lead starts, it can receive the queued messages. **Take back** is available for messages you typed while they are still waiting.

Source: `viewer/pages/thread.js:1387`, `viewer/pages/thread.js:1402`, `viewer/pages/thread.js:2591`, `viewer/pages/thread.js:1397`, `viewer/pages/assistant-popup.js:249-261`, `viewer/pages/assistant-popup.js:501`, `viewer/app/sessions.js:695-696`

### What happens if a project lead stops unexpectedly?

When wheelchair confirms that a project lead ended on its own and you have a message still waiting, it tries once to start a replacement and hands the queue to it. It does not retry if the replacement also stops with only messages it already tried, but a message you send later can trigger another attempt. It does nothing if you stopped the lead, turned **Project leads** off, the machine is merely unreachable, only a background grouping wake is waiting, or no message from you is queued. A start waiting for a free slot stays pending. Sending a message or **Restart** still works.

When a waiting project lead needs sign-in from confirmed machine evidence, the project-lead thread shows **Waiting for sign-in** in place of the refill estimate and gets the same system needs request naming the provider, account (with its stable account ID appended if two accounts under that provider share a name), and registered machine, pointing to **Settings → AI providers → Accounts → Sign in**. One request is kept per occurrence across retries, restarts, and dismissal until the blocker clears or the wait ends. Because project-lead conversations are excluded from personal-assistant automatic notices, no assistant notice is added for a project lead's wait.

Source: `viewer/app/sessions.js:1183`, `viewer/app/project-lead.js:245-256`, `viewer/app/project-lead.js:259-280`, `viewer/app/threads.js:340-355`, `viewer/app/assistant-notices.js:29`, `viewer/app/balancer.js:32-78`, `viewer/pages/thread.js:2467`, `viewer/pages/settings.js:2449-2467`

### Where do I see a failed start, and how do I restart?

If the automatic start fails, the queue stays intact and the thread and the pop-up show **Could not start the lead** with the reason, still there after a reload. A newer failure from a message or Restart replaces the reason, and a successful start clears it. Press **Restart lead** in the thread, or **Restart** in the pop-up.

Source: `viewer/app/project-lead.js:200-207`, `viewer/app/hub.js:347`, `viewer/app/hub.js:352`, `viewer/pages/thread.js:1158`, `viewer/pages/thread.js:1167`, `viewer/pages/assistant-popup.js:398`, `viewer/pages/assistant-popup.js:405`
