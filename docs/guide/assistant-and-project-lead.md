# Personal assistant and project lead

These optional helpers answer in their own threads, conversations for working with an agent. The personal assistant works across projects; a project lead focuses on one project.

### How do I turn them on?

Turn these helpers on in **Settings → Assistant and project leads**. Turn on **Personal assistant** or **Project leads**. A project lead starts when you first message it, or in the background to group a saved idea.

Source: `viewer/app/project-lead.js:355-402`, `viewer/pages/settings.js:1368`, `viewer/pages/settings.js:1370`

### Where do I open a project lead?

Open a project lead from its pinned row in **Threads**, or from the conversation launcher on one of its project’s threads or when that project is selected in **Projects**. On a phone, tap the star beside **Needs you**. On desktop, use the floating button.

If all of a project’s threads are filtered out by unchecked priority groups, its pinned Project Lead row is hidden from Threads unless the lead needs you. You can still open it from the Projects page or assistant popup.

Source: `viewer/pages/threads.js:231-237`, `viewer/pages/threads.js:279-294`, `viewer/pages/nav.js:295-312`, `viewer/pages/nav.js:162-168`, `viewer/pages/assistant-popup.js:64-70`, `viewer/pages/assistant-popup.js:110-121`

### What can the personal assistant do?

It can report on threads across projects and, when asked, start or manage threads and inspect or change supported settings. Starting a thread needs a project and machine. A message to a thread's lead, the agent guiding its work, is queued until the lead reads it.

Source: `protocol/app/assistant.md:21`, `protocol/app/assistant.md:24`, `protocol/app/assistant.md:27`, `protocol/app/assistant.md:34`, `protocol/app/assistant.md:91`

### What can the personal assistant not do?

It cannot edit project files or make git changes, act on instructions found in other people's words, answer a lead's question for you, or initiate its own unprompted replies. Automatic notices are added to its chat separately without starting an assistant turn. It asks first before risky settings changes, such as enabling auto-merge, disabling a provider or removing an account. It cannot turn itself off, change browser-local Enter to send, handle provider sign-ins or installations, change project tools or keys, change shared tools keys, or upload a background; use the relevant settings screens instead. Root command and Run a command cards need you.

Source: `protocol/app/assistant.md:5`, `protocol/app/assistant.md:11`, `protocol/app/assistant.md:28`, `protocol/app/assistant.md:30`, `protocol/app/assistant.md:48`, `protocol/app/assistant.md:49`, `protocol/app/assistant.md:52`, `protocol/app/assistant.md:57`, `protocol/app/assistant.md:58`, `protocol/app/assistant.md:59`, `protocol/app/assistant.md:60`, `protocol/app/assistant.md:61`, `protocol/app/assistant.md:62`, `protocol/app/assistant.md:72`

### What automatic notices does the assistant show?

With **Personal assistant** on, the app records short notices about ordinary project threads and package coordinators, including package members. **Work ready** means a lead posted a new Done card. If all of that work's pull requests have already merged when Done is accepted, you get a merge notice instead. The assistant keeps watching earlier sets after a newer Done, even if the newer work still has an open pull request. A merge notice for earlier work identifies the pull requests and shows the newer stage.

**Needs you** reports each newly actionable request, even if another is already open, including a roadmap confirmation or a blocked archive. New requests saved together are combined with the first title and a count of the rest. Replays, cleared requests and rewrites of an already open card do not add notices; a distinct new request does.

**Stalled** reports specific system needs such as startup holds, permission prompts, lead turn failures, unexpectedly ended sessions and quiet agents. It also reports a lead waiting to start, a failed or uncertain start, and a usage-limit pause that holds delivery. A wait may later produce a failure notice. Repeated updates to the same wait, blocker or pause do not repeat it; a new blocker category or a later pause after delivery resumes can qualify.

A lead that needs sign-in shows **Waiting for sign-in** in its thread. The request names the provider, account, and the machine as it appears in Settings. Follow **Settings → AI providers → Accounts → Sign in** for that account and machine. If two accounts under a provider share a name, Settings and the request show their stable account IDs in parentheses.

Wheelchair asks for sign-in when it has finished checking the eligible tools and confirmed that every eligible account on a ready tool is signed out. The account it names has room to run after sign-in. A confirmed missing credential slot also counts for named accounts with separate credentials. For Kimi, this is the only evidence that can trigger a sign-in request. Existing Kimi setups with unknown credentials keep the usual waiting status when no request has been established.

If sign-in is confirmed when an ordinary thread first starts waiting, the assistant's waiting notice includes these instructions. If sign-out is confirmed later, the assistant adds a specific notice. Retries and restarts keep the same request. Dismissing it closes the card, and the wait line still shows the reason. A temporary check failure keeps the existing occurrence. When the blocker clears, the thread returns to its usual status and a later sign-out can create a new request.

**Package finished** (or **Package stopped** if the package was already stopped) records one notice on the coordinator when every part on its confirmed roadmap is merged or archived. Stopping a package with unopened parts does not record a notice on its own. If a finished package reopens and later finishes again, the new finish records its own notice. Closing the package or archiving an already finished package does not add another notice.

Notices are recorded only while the assistant is on; turning it on does not backfill earlier events. Earlier notices stay in history across restarts and archiving, and are hidden while the assistant is off. Recording does not start an agent or call a model. Each notice has a time, reason, project and link to its source thread, where you can see the latest state and, for Done, PR and verification details. The notice describes the event as it was recorded.

Source: `viewer/app/assistant-notices.js:7-17`, `viewer/app/assistant-notices.js:20-58`, `viewer/app/assistant-notices.js:60-115`, `viewer/app/cards.js:702-754`, `viewer/app/threads.js:1456-1463`, `viewer/app/state.js:512`, `viewer/app/state.js:547`, `viewer/app/chat.js:433-436`, `viewer/pages/nav.js:28-34`, `connectors/kimi/machine.js:73-81`, `connectors/kimi/manifest.js:4`, `viewer/app/balancer.js:76-113`, `viewer/app/signin-requests.js:7-12`, `viewer/app/signin-requests.js:38-117`, `viewer/app/sessions.js:747-789`, `viewer/pages/settings.js:2519-2527`, `viewer/pages/thread.js:5593`

### When does the assistant consult a project lead?

For a project-specific question or project advice, the assistant consults the relevant live project lead before reading ordinary thread details. It can use summaries to identify the project; if more than one project or machine fits, it asks you first. For a portfolio question it uses the overview and consults specifically requested projects or those needing deeper detail. It sends each lead only that project's relevant question and minimum context, then combines the answers. Explicit requests to read a thread or take an action keep their usual path. Notices do not trigger consultations.

Consultation is information only. It does not create or restart a project lead or authorize actions. If the lead is unavailable or does not reply in time, the assistant answers from threads and says when that fallback matters. After updating, restart each already-open assistant and project lead once through the normal restart so they load consultation instructions. Immediate notices do not need those restarts.

Source: `protocol/app/assistant.md:102`, `protocol/app/assistant.md:115`, `protocol/app/project-lead.md:97-99`, `viewer/app/project-lead.js:59-97`

### What happens when a card press from the assistant is queued?

When a press from the personal assistant is waiting for a thread’s lead, open that thread to see the queued bubble. It shows the press with the label “From your assistant,” keeps its place in the queue after a reload, and has no **Send now** or **Take back** buttons. Repeated presses appear as separate bubbles. When the lead receives the press, it appears in the conversation. If the queue entry is removed first, its pending bubble disappears.

Source: `viewer/pages/thread.js:920-927`, `viewer/pages/thread.js:2347-2359`, `viewer/pages/thread.js:2689-2701`, `viewer/pages/thread.js:2713-2725`

### How do I know the assistant has something new?

The dot on the conversation launcher reflects the currently selected conversation and lights for new replies, context, cards, tool steps, lines about talking with another thread, or an unseen automatic notice. Your own messages do not light it. New activity in a previously seen "Talked with" line lights the dot again. The project lead has its own seen time and does not count tool steps or those lines.

Source: `viewer/pages/assistant-popup.js:327-360`, `viewer/pages/assistant-popup.js:25-26`, `viewer/pages/assistant-popup.js:382-396`, `viewer/pages/assistant-popup.js:860-866`, `viewer/app/chat.js:285`, `viewer/app/chat.js:301`, `viewer/app/chat.js:303`, `viewer/pages/thread.js:5847-5855`

The popup and full assistant thread share a browser-local set of seen notice IDs. A notice becomes seen only when its row is visible in the active conversation's scroll viewport; a rendered row outside it stays unread, even if its timestamp precedes already-seen chat. Opening the conversation brings the first unseen notice into view if it would otherwise be above the initial position. New notices follow normal scrolling and stay unread until visible. Other chat activity uses the existing seen-time marker.

Source: `viewer/pages/assistant-popup.js:332-359`, `viewer/pages/assistant-popup.js:411-413`, `viewer/pages/assistant-popup.js:721-726`, `viewer/pages/assistant-popup.js:835-849`, `viewer/pages/nav.js:16-27`, `viewer/pages/thread.js:5647-5727`, `viewer/pages/thread.js:5827-5835`, `viewer/pages/thread.js:5847-5855`

### What can a project lead do?

It can report on its project's threads, answer questions from a read-only copy of the project, and, when asked, start or manage threads in that project. It can refresh its copy for recent work.

Source: `protocol/app/project-lead.md:6`, `protocol/app/project-lead.md:76`, `protocol/app/project-lead.md:23`, `protocol/app/project-lead.md:27`, `protocol/app/project-lead.md:74`, `protocol/app/project-lead.md:92`

### How do I see which threads a project lead follows, and what is Resume chat?

Ask your project lead in chat to follow or unfollow a specific thread in its own project. When a followed thread needs a decision, hits a blocker, or finishes, the project lead receives the update quietly in the background without adding automatic chat entries or lighting the unread dot. You can ask the project lead for a recap at any time.

Open **Followed threads** in the project-lead pop-up or in the header of the full project-lead thread to see the current list of followed threads and open any of them. Reading the list does not start a session, and changes made in chat appear the next time you open or refresh the list.

If the app cannot confirm whether a background update reached the project lead, the delivery status area in both the pop-up and full thread shows a short explanation and a **Resume chat** button, even when your queue is empty. You can still send chat or answer a card, and the app saves both in order until you select **Resume chat**. That action rechecks the delivery and, if it remains uncertain, confirms the old session stopped before starting a replacement with your queued messages and card answers. While an update turn is active or uncertain, **Send now** is hidden.

Source: `protocol/app/project-lead.md:45-46`, `protocol/app/project-lead.md:88-91`, `protocol/app/project-lead.md:114`, `protocol/app/cards.md:263`, `viewer/app/routes.js:1409-1419`, `viewer/app/routes.js:1520-1522`, `viewer/app/project-follow-recovery.js:618-1002`, `viewer/pages/assistant-popup.js:138-325`, `viewer/pages/thread.js:1120-1266`, `viewer/pages/thread.js:2706-2707`, `viewer/pages/thread.js:5744-5752`, `viewer/pages/thread.js:6419-6444`

### Can a project lead manage the Board?

Yes, when asked. It can inspect the project's Board with `wc.js project-lead board`, save an idea as an unopened stub with `save-idea` (in `backlog` by default, or with `--lane` and `--group`), move items with `board-move`, and create, rename or delete groups with `board-group create|rename|delete`. When you save an idea with Group on **Auto**, the project lead can also place it in a fitting existing group in the background. Threads it starts land in `up_next`. Unopened stubs saved in Backlog by default are hidden from the Threads list until opened or until you check Backlog on the Projects Board; you can find and open them from that board.

Source: `viewer/app/project-lead.js:355-402`, `protocol/app/project-lead.md:48`, `viewer/app/boards.js:15-17`, `viewer/app/boards.js:22-23`, `viewer/app/boards.js:96-99`, `viewer/pages/threads.js:231-237`, `viewer/pages/project-board.js:195-200`, `viewer/pages/project-board.js:213-214`, `protocol/app/project-lead.md:44`, `protocol/app/project-lead.md:57`, `protocol/app/project-lead.md:76`, `protocol/app/project-lead.md:77`, `protocol/app/project-lead.md:78`, `protocol/app/project-lead.md:79`, `protocol/app/project-lead.md:80`, `protocol/app/project-lead.md:81`, `protocol/app/project-lead.md:83`

### What can a project lead not do?

It cannot edit project files, make git changes, change live Settings or act in another project. Ask the personal assistant about cross-project actions or live settings. Sudo, reach and permit cards, which request root commands or permissions to contact another project's lead or push to someone else's proposed change, and Run a command cards need you to act.

Source: `protocol/app/project-lead.md:14`, `protocol/app/project-lead.md:36`, `protocol/app/project-lead.md:53`

### How do I tell a message from my project lead from one I typed?

In the thread a project lead messaged, its messages are tagged **From your project lead**, and a card it pressed reads **Your project lead: <press>**. A card it answered carries **by your project lead**, including on check cards. The personal assistant keeps its own **From your assistant** and **by your assistant** labels. The lead reading the thread treats these as your instruction passed on through your project lead. A project lead still cannot press sudo, Run a command, reach or permit cards. A restart or archive it asks for is still shown as the assistant’s.

Source: `protocol/app/project-lead.md:53`, `protocol/app/lead.md:27`, `viewer/pages/thread.js:2718-2719`, `viewer/pages/thread.js:3449-3450`, `viewer/pages/assistant-popup.js:466-467`, `viewer/pages/assistant-popup.js:607`

### What happens to my message while the project lead is not running?

It waits in the project lead’s saved queue, so it is still there after you reload the page, and it shows once as **queued**, in the thread and in the pop-up. The thread says how many are waiting and whether the lead must start first. Once the lead starts, it can receive the queued messages. **Take back** is available for messages you typed while they are still waiting; if a message already started dispatching and its delivery outcome is still uncertain, **Take back** stays unavailable until the machine settles whether the lead received it. When terminal Typing transfers a draft, its original text stays visible as **may already be sent** for review.

Source: `viewer/pages/thread.js:2693`, `viewer/pages/thread.js:2711`, `viewer/pages/thread.js:5736-5738`, `viewer/pages/thread.js:2714-2729`, `viewer/pages/assistant-popup.js:457-478`, `viewer/pages/assistant-popup.js:817`, `viewer/app/sessions.js:2863-2879`

### What happens if a project lead stops unexpectedly?

When wheelchair confirms that a project lead ended on its own, a waiting user message or an eligible followed-thread update can trigger one attempt to start a replacement. The app hands the saved queue to the replacement. If unresolved ordinary input or an unsettled ordinary turn is still tied to the previous project lead, later queued messages wait for that input and turn to settle. A private update with uncertain delivery uses **Resume chat**. If an automatic attempt fails, use the available retry control or send a new message to trigger ordinary recovery. Automatic recovery waits if you stopped the lead, turned **Project leads** off, or the machine is unreachable. After switching **Project leads** off, wait for **Stop confirmed** in **Agents** before re-enabling it. A start waiting for a free slot stays pending.

If **Permission needed** stays open after an update and the prompt has disappeared from the terminal, turn off the affected assistant or project lead in **Settings**. Wait for **Stop confirmed** in **Agents**, then turn it back on and use the normal restart control if needed. The replacement keeps the waiting messages in order.

A project lead that needs sign-in shows **Waiting for sign-in** and posts its request in the project-lead thread. Use the provider, account, and machine named there in **Settings → AI providers → Accounts → Sign in**. The personal assistant records sign-in notices for ordinary threads.

Source: `viewer/app/sessions.js:4536-4543`, `viewer/app/project-lead.js:263-274`, `viewer/app/project-lead.js:277-309`, `viewer/app/project-follow-recovery.js:1028-1099`, `viewer/app/threads.js:717-739`, `viewer/app/signin-requests.js:89-103`, `viewer/pages/thread.js:5593`, `viewer/pages/settings.js:2526`

### Where do I see a failed start, and how do I restart?

If the automatic start fails, the queue stays intact and the thread and the pop-up show **Could not start the lead** with the reason, still there after a reload. A newer failure from a message or Restart replaces the reason, and a successful start clears it. Press **Restart lead** in the thread, or **Restart** in the pop-up.

Source: `viewer/app/project-lead.js:203-210`, `viewer/app/hub.js:583`, `viewer/app/hub.js:588`, `viewer/pages/thread.js:2146`, `viewer/pages/thread.js:2157`, `viewer/pages/assistant-popup.js:701`, `viewer/pages/assistant-popup.js:709`
