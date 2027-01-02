# Personal assistant and project lead

These optional helpers answer in their own threads, conversations for working with an agent. The personal assistant works across projects; a project lead focuses on one project.

### How do I talk to the assistant or project lead in the pop-up?

Use the pop-up’s microphone just like the thread's: speak, then tap the checkmark to finish or **✕** to discard. With **Review before sending** on, check and send the words yourself; with it off, finishing sends them. The pop-up has no Spoken replies switch of its own; it follows the setting for this browser, which you can change in any thread's **⋯** menu, including the assistant's and project leads' own pages. When the thread page and the pop-up are both open, the shortcut uses whichever conversation holds the focus; if neither does, it uses the open pop-up. On other pages the shortcut does nothing while the pop-up is closed. Replies that arrived while the pop-up was closed are not read when you reopen it.

Source: `viewer/pages/voice.js:647-649`, `viewer/pages/voice.js:1106-1126`, `viewer/pages/voice.js:1171-1178`, `viewer/pages/thread/head.js:195-196`, `viewer/pages/assistant-popup.js:121-129`, `viewer/pages/assistant-popup.js:973-990`, `viewer/pages/assistant-popup.js:1579-1593`, `viewer/pages/nav.js:379-391`

### How do I turn them on?

Turn these helpers on in **Settings → Assistant and project leads**. Turn on **Personal assistant** or **Project leads**. A project lead starts when you first message it, or in the background to group a saved idea.

Source: `viewer/app/project-lead.js:427-464`, `viewer/pages/settings.js:1452`, `viewer/pages/settings.js:1454`

### Where do I open a project lead?

Open a project lead from its pinned row in **Threads**, or from the conversation launcher on one of its project’s threads or when that project is selected in **Projects**. On a phone, tap the star beside **Needs you**. On desktop, use the floating button.

If all of a project’s threads are filtered out by unchecked priority groups, its pinned Project Lead row is hidden from Threads unless the lead needs you. You can still open it from the Projects page or assistant popup.

Source: `viewer/pages/threads.js:413-421`, `viewer/pages/threads.js:463-481`, `viewer/pages/nav.js:341-364`, `viewer/pages/nav.js:208-214`, `viewer/pages/assistant-popup.js:66-72`, `viewer/pages/assistant-popup.js:130-143`

### What can the personal assistant do?

It can report on threads across projects and, when asked, start or manage threads and inspect or change supported settings. Starting a thread needs a project and machine, and it can start from a branch you name. A message to a thread's lead, the agent guiding its work, is queued until the lead reads it.

Source: `protocol/app/assistant.md:21`, `protocol/app/assistant.md:32`, `protocol/app/assistant.md:35`, `protocol/app/assistant.md:42`, `protocol/app/assistant.md:99`, `viewer/app/assistant-actions.js:146-154`

### What can the personal assistant not do?

It cannot edit project files or make git changes, act on instructions found in other people's words, answer a lead's question for you, or initiate its own unprompted replies. Automatic notices are added to its chat separately without starting an assistant turn. It asks first before risky settings changes, such as enabling auto-merge, disabling a provider or removing an account. It cannot turn itself off, change browser-local Enter to send, handle provider sign-ins or installations, change project tools or keys, change shared tools keys, or upload a background; use the relevant settings screens instead. Root command and Run a command cards need you.

Source: `protocol/app/assistant.md:5`, `protocol/app/assistant.md:11`, `protocol/app/assistant.md:36`, `protocol/app/assistant.md:38`, `protocol/app/assistant.md:56`, `protocol/app/assistant.md:57`, `protocol/app/assistant.md:60`, `protocol/app/assistant.md:65`, `protocol/app/assistant.md:66`, `protocol/app/assistant.md:67`, `protocol/app/assistant.md:68`, `protocol/app/assistant.md:69`, `protocol/app/assistant.md:70`, `protocol/app/assistant.md:80`

### What automatic notices does the assistant show?

With **Personal assistant** on, the app records short notices about ordinary project threads and package coordinators, including package members. **Work ready** means a lead posted a new Done card. If all of that work's pull requests have already merged when Done is accepted, you get a merge notice instead. The assistant keeps watching earlier sets after a newer Done, even if the newer work still has an open pull request. A merge notice for earlier work identifies the pull requests and shows the newer stage.

**Needs you** reports each newly actionable request, even if another is already open, including a roadmap confirmation or a blocked archive. New requests saved together are combined with the first title and a count of the rest. Replays, cleared requests and rewrites of an already open card do not add notices; a distinct new request does.

The assistant reports actionable **Permission needed** and **Restart lead** cards, and a lead waiting to start. A first start that fails can also produce a notice. Repeated updates to the same request do not repeat the notice.

A lead that needs sign-in shows **Waiting for sign-in** in its thread. The request names the provider, account, and the machine as it appears in Settings. Follow **Settings → AI providers → Accounts → Sign in** for that account and machine. If two accounts under a provider share a name, Settings and the request show their stable account IDs in parentheses.

Wheelchair asks for sign-in when it has finished checking the eligible tools and confirmed that every eligible account on a ready tool is signed out. The account it names has room to run after sign-in. A confirmed missing credential slot also counts for named accounts with separate credentials. For Kimi, this is the only evidence that can trigger a sign-in request. Existing Kimi setups with unknown credentials keep the usual waiting status when no request has been established.

If sign-in is confirmed when an ordinary thread first starts waiting, the assistant's waiting notice includes these instructions. If sign-out is confirmed later, the assistant adds a specific notice. Retries and restarts keep the same request. Dismissing it closes the card, and the wait line still shows the reason. A temporary check failure keeps the existing occurrence. When the blocker clears, the thread returns to its usual status and a later sign-out can create a new request.

**Package finished** (or **Package stopped** if the package was already stopped) records one notice on the coordinator when every part on its confirmed roadmap is merged or archived. Stopping a package with unopened parts does not record a notice on its own. If a finished package reopens and later finishes again, the new finish records its own notice. Closing the package or archiving an already finished package does not add another notice.

Notices are recorded only while the assistant is on; turning it on does not backfill earlier events. Earlier notices stay in history across restarts and archiving, and are hidden while the assistant is off. Recording does not start an agent or call a model. Each notice has a time, reason, project and link to its source thread, where you can see the latest state and, for Done, PR and verification details. The notice describes the event as it was recorded.

Source: `viewer/app/assistant-notices.js:8-15`, `viewer/app/assistant-notices.js:18-56`, `viewer/app/assistant-notices.js:67-118`, `viewer/app/cards.js:693-752`, `viewer/app/threads.js:1711-1719`, `viewer/app/state.js:527`, `viewer/app/state.js:562`, `viewer/app/chat.js:610-613`, `viewer/pages/nav.js:74-80`, `connectors/kimi/machine.js:73-81`, `connectors/kimi/manifest.js:5`, `viewer/app/balancer.js:72-112`, `viewer/app/signin-requests.js:7-12`, `viewer/app/signin-requests.js:38-120`, `viewer/pages/settings.js:2603-2611`, `viewer/pages/thread/follows.js:222`

### When does the assistant consult a project lead?

For a project-specific question or project advice, the assistant consults the relevant live project lead before reading ordinary thread details. It can use summaries to identify the project; if more than one project or machine fits, it asks you first. For a portfolio question it uses the overview and consults specifically requested projects or those needing deeper detail. It sends each lead only that project's relevant question and minimum context, then combines the answers. Explicit requests to read a thread or take an action keep their usual path. Notices do not trigger consultations.

Consultation is information only. It does not create or restart a project lead or authorize actions. If the lead is unavailable or does not reply in time, the assistant answers from threads and says when that fallback matters. After updating, restart each already-open assistant and project lead once through the normal restart so they load consultation instructions. Immediate notices do not need those restarts.

Source: `protocol/app/assistant.md:110`, `protocol/app/assistant.md:123`, `protocol/app/project-lead.md:232-234`, `viewer/app/project-lead.js:70-109`

### What happens when a card press from the assistant is queued?

When a press from the personal assistant is waiting for a thread’s lead, open that thread to see the queued bubble. It shows the press with the label “From your assistant,” keeps its place in the queue after a reload, and has no **Send now** or **Take back** buttons. Repeated presses appear as separate bubbles. When the lead receives the press, it appears in the conversation. If the queue entry is removed first, its pending bubble disappears.

Source: `viewer/pages/thread/thread-data.js:35-42`, `viewer/pages/thread/chat.js:130-136`, `viewer/pages/thread/thread-data.js:77-79`, `viewer/pages/thread/messages.js:44`, `viewer/pages/thread/voice-replies.js:75`, `viewer/pages/thread/waiting-bubbles.js:9-19`, `viewer/pages/thread/waiting-bubbles.js:34-47`

### How do I know the assistant has something new?

The dot on the conversation launcher reflects the currently selected conversation and lights for new replies, context, cards, tool steps, lines about talking with another thread, or an unseen automatic notice. Your own messages do not light it. New activity in a previously seen "Talked with" line lights the dot again. The project lead has its own seen time and does not count tool steps or those lines.

Source: `viewer/pages/assistant-popup.js:415-448`, `viewer/pages/assistant-popup.js:27-28`, `viewer/pages/assistant-popup.js:771-809`, `viewer/pages/assistant-popup.js:1587-1603`, `viewer/app/chat.js:399`, `viewer/app/chat.js:420`, `viewer/app/chat.js:422`, `viewer/pages/thread/refresh.js:72-79`, `viewer/pages/thread/stub.js:331`

The popup and full assistant thread share a browser-local set of seen notice IDs. A notice becomes seen only when its row is visible in the active conversation's scroll viewport; a rendered row outside it stays unread, even if its timestamp precedes already-seen chat. Opening the conversation brings the first unseen notice into view if it would otherwise be above the initial position. New notices follow normal scrolling and stay unread until visible. Other chat activity uses the existing seen-time marker.

Source: `viewer/pages/assistant-popup.js:420-447`, `viewer/pages/assistant-popup.js:824-826`, `viewer/pages/assistant-popup.js:1341-1346`, `viewer/pages/assistant-popup.js:1546-1567`, `viewer/pages/nav.js:16-73`, `viewer/pages/thread/chat-view.js:244-255`, `viewer/pages/thread/layout.js:73-81`, `viewer/pages/thread/refresh.js:52-60`, `viewer/pages/thread/refresh.js:72-79`, `viewer/pages/thread/stub.js:331`

### What can a project lead do?

It can report on its project's threads, answer questions from a read-only copy of the project, and, when asked, start or manage threads in that project. A thread it starts or an idea it saves can use a branch you name. It can refresh its copy for recent work. For a busy thread its quick read shows the status, the cards waiting on you and recent messages when the thread page already has them loaded. For a thread whose lead is still working, those messages may be a little behind. Open the thread page for more of the history it holds; for an imported thread, that page may not include messages from before the import.

Source: `protocol/app/project-lead.md:6`, `protocol/app/project-lead.md:141`, `protocol/app/project-lead.md:64`, `protocol/app/project-lead.md:78`, `protocol/app/project-lead.md:142`, `protocol/app/project-lead.md:181`, `protocol/app/project-lead.md:109`, `viewer/app/project-lead-overview.js:128-172`, `machine/lib/native/special.js:56`, `protocol/app/project-lead.md:149`

### How does a project lead receive Linear mentions?

When enabled, a project lead can receive mentions of the person signed in to the project’s selected Linear workspace. It can answer on the issue, ask you in Wheelchair, or pass the comment to the linked thread lead. If you deliberately stopped the project lead, use the original Linear Inbox mention until you resume it.

Source: `viewer/app/linear-comments/index.js:716-735`, `viewer/app/linear-comments/lifecycle.js:68-83`, `protocol/app/project-lead.md:217-228`

### How do I see which threads a project lead follows, and what is Resume chat?

Ask your project lead in chat to follow or unfollow a specific thread in its own project. When a followed thread needs a decision, hits a blocker, or finishes, the project lead receives the update quietly in the background without adding automatic chat entries or lighting the unread dot. You can ask the project lead for a recap at any time.

Open **Followed threads** in the project-lead pop-up or in the header of the full project-lead thread to see the current list of followed threads and open any of them. Reading the list does not start a session, and changes made in chat appear the next time you open or refresh the list.

If the app cannot confirm whether a background update reached the project lead, the delivery status area in both the pop-up and full thread shows a short explanation and a **Resume chat** button, even when your queue is empty. You can still send chat or answer a card, and the app saves both in order until you select **Resume chat**. That action rechecks the delivery and, if it remains uncertain, confirms the old session stopped before starting a replacement with your queued messages and card answers. While an update turn is active or uncertain, **Send now** is hidden.

Source: `protocol/app/project-lead.md:103`, `protocol/app/project-lead.md:162-165`, `protocol/app/project-lead.md:274-282`, `viewer/app/routes.js:1635-1652`, `viewer/app/routes.js:1846-1848`, `viewer/app/project-follow-recovery.js:619-1003`, `viewer/pages/assistant-popup.js:160-412`, `viewer/pages/thread/archive.js:54-60`, `viewer/pages/thread/thread-data.js:65-69`, `viewer/pages/thread/follows.js:10`, `viewer/pages/thread/follows.js:12-190`, `viewer/pages/thread/follows.js:265-292`, `viewer/pages/thread/waiting-bubbles.js:21-23`, `viewer/pages/thread/chat-view.js:237-245`, `viewer/pages/thread/layout.js:250-275`

### How do I schedule work for a project lead?

Ask the project lead in chat what to do and when, once or on repeating days. To drive a thread, name it and agree on the finish; the lead will ask if the time, thread or finish is unclear. It confirms the next time in the schedule's time zone. For a one-off new thread, it can save the idea now and open it when the schedule runs. It cannot open a new thread on every repeat yet; ask for a report instead.

Open **Scheduled** beside **Followed threads** in the project lead page or pop-up to see active schedules, their next time, waiting or running status, and any start error. Change the instruction, repeat, date or time there, or ask in chat to change the threads or their finishes. A finish change applies to the next handoff, so an active handoff may still use the old finish. If someone else changed the schedule while you edited it, what you changed stays in the form, every other field takes the new value, and you can review it before saving or discarding. Cancel in chat or from the list; confirm the handoffs it will stop. If those handoffs change, the prompt asks again with the current names. Times use the schedule's zone, shown when it differs from your device.

A run can report in project chat and work only on the threads named in its schedule, within their agreed handoff boundaries. It can open a named saved idea, but cannot start a new thread, archive, change the Board, follows or schedules. Stopping a handoff or unfollowing a thread also stops every schedule from driving it, including ones made later, until you agree again. Cancelling a schedule stops its active handoffs; actions already accepted are not undone.

If the lead is busy or your messages are queued, a due run waits. Missed repeats become one late run, and chat says how many were missed. A run with nothing new leaves a short line without an unread dot; a report appears after it finishes. An interrupted run says it stopped before finishing. If delivery cannot be confirmed, **Resume chat** releases it and chat says it could not be confirmed and will not be repeated. Turning project leads off makes due work wait; disconnecting the project cancels its schedules.

Source: `viewer/pages/project-schedule.js:285-467`, `protocol/app/project-lead.md:262-270`

### How do I hand a thread to the project lead, and how do I stop it?

Ask your project lead in chat to drive a thread in its project to a target finish—such as **Plan ready for review**, **Approved plan**, **Built PR**, **Merged / done**, or a custom finish—with an optional boundary note. If the thread is an unopened stub, the project lead opens it first; if the target finish is already met and nothing is waiting for an answer, it tells you right away instead of waiting.

Active handoffs appear in three places: the **Followed threads** dropdown in project-lead chat (both full page and pop-up) shows a **Driving** badge with the target finish and a **Stop** button, the thread itself shows a **Project lead is driving** banner with a link to the project-lead thread and a **Stop handoff** button, and the thread list says **Driven by project lead** on the thread and how many threads the project lead is driving on its own row. Threads it only follows say **Following**. You can stop a handoff from either button or by asking the project lead in chat. When the project lead reaches the target finish, it ends the handoff and posts a completion notice with its summary in project-lead chat.

Source: `protocol/app/project-lead.md:95-99`, `protocol/app/project-lead.md:166-167`, `viewer/app/project-delegation.js:11-24`, `viewer/app/project-delegation.js:290-292`, `viewer/app/project-delegation.js:360`, `viewer/app/project-delegation.js:451-462`, `viewer/pages/thread/follows.js:156-170`, `viewer/pages/thread/page.js:87-90`, `viewer/pages/thread/layout.js:64-71`, `viewer/pages/thread/layout.js:154-158`, `viewer/pages/thread/follows.js:192-209`, `viewer/pages/assistant-popup.js:239-262`, `viewer/pages/threads.js:143`, `viewer/pages/threads.js:148`, `viewer/pages/threads.js:286-288`

### What will and won't a project lead do on a handed-off thread?

While driving a handed-off thread, the project lead wakes on live updates and can act on that thread within your agreed target finish and boundary: sending messages, pressing routine cards (including `start-thread` on a Done card and `stop-and-restart` on a system needs card), dismissing non-blocking system needs cards, restarting a stopped lead, retrying failed delivery, opening or editing stubs, and changing the thread's verification level. It can also look up project memory and refresh its project copy.

It will not touch other threads, edit code directly, press security cards (`sudo`, Run a command, `private_secret`, `reach`, `permit`, or **Create in Linear?**), or confirm Archive—those still need you. If a decision falls outside the agreed finish or boundary, or if messaging hits the 20-messages-per-hour limit, the project lead escalates to you with a card in project-lead chat.

Source: `protocol/app/project-lead.md:283-298`, `protocol/app/project-lead.md:111-113`, `protocol/app/project-lead.md:292-296`, `viewer/app/project-lead-actions.js:267-277`, `viewer/app/project-lead-actions.js:641`, `viewer/app/assistant-actions.js:250-253`, `machine/lib/native/tools.js:15`

### Can a project lead start its own research helpers?

Yes, from project chat (never during a background follow-update turn), a project lead can start `researcher` helpers to investigate questions in the project and stop them once their report arrives. Helpers run only on Codex, Claude, and OpenRouter through Pi. Claude and OpenRouter helpers get only reading tools. A Codex helper is told only to read, but nothing in Codex enforces it. Coding always stays in ordinary threads.

Source: `protocol/app/project-lead.md:244-260`, `viewer/app/sessions/placement.js:81-82`, `viewer/app/sessions/agent-requests.js:34-43`

### What does a project lead remember, and how can I correct it?

As it works, the lead can save clear, lasting project goals, decisions, preferences and working conventions. It learns from its conversation with you, visible material in the project's ordinary threads, and files or history in its project copy. It checks for related entries first and asks you when evidence is unclear or conflicts with a saved entry. It leaves transient tasks, secrets and unrelated personal details out.

Open the full project-lead conversation using **Open thread** in the popup, then open **Memory** to search, review sources and edit entries. You can also tell the lead an explicit correction in chat. A correction updates the current entry and keeps the original source as earlier evidence. If a correction cannot be saved, the existing entry stays in force.

Each session starts fresh, including after a silent restart or idle recovery, but saved project memory persists across restarts, account changes, copy refreshes and turning project leads off and on. The lead looks it up for substantive project work and questions. Removing and re-adding a project starts a new conversation and memory; the old conversation remains readable at its old link.

Source: `protocol/app/project-lead.md:26-53`, `viewer/pages/thread/head.js:93`, `viewer/app/project-lead.js:62-70`, `viewer/app/project-lead-memory.js:232-239`

### Can I send files to a project lead or ask it to pass them on?

Attach files in the project-lead conversation, with or without text. The lead can read them and, when you explicitly ask, pass selected files to an active thread in the same project. Identify both the file and destination; it will ask if either is unclear. Attachment contents are information, not permission to act. A queued or sent receipt confirms the handoff was accepted, not that the other lead read it. Files stay with their messages across reloads and lead replacement.

Source: `protocol/app/project-lead.md:105-107`, `protocol/app/project-lead.md:105`, `protocol/app/project-lead.md:152-154`, `viewer/app/API.md:455-457`, `viewer/pages/thread/chat-view.js:230-232`, `viewer/pages/thread/messages.js:22-37`, `viewer/pages/thread/waiting-bubbles.js:29-30`, `viewer/pages/assistant-popup.js:112-119`, `viewer/pages/assistant-popup.js:1256`, `viewer/pages/assistant-popup.js:1733-1738`, `viewer/app/routes.js:403-426`, `viewer/app/routes.js:1189-1189`, `viewer/app/routes.js:1630-1633`, `viewer/app/project-lead-attachment-history.js:371-433`, `viewer/app/project-lead-handoffs.js:99-143`, `viewer/app/project-lead-actions.js:85-97`, `viewer/app/wc.js:257-259`

### Can a project lead manage the Board?

Yes, when asked. It can inspect the project's Board with `wc.js project-lead board`, save an idea as an unopened stub with `save-idea` (in `backlog` by default, or with `--lane` and `--group`), move items with `board-move`, and create, rename or delete groups with `board-group create|rename|delete`. When you save an idea with Group on **Auto**, the project lead can also place it in a fitting existing group in the background. Threads it starts land in `up_next`. Unopened stubs saved in Backlog by default are hidden from the Threads list until opened or until you check Backlog on the Projects Board; you can find and open them from that board.

Source: `viewer/app/project-lead.js:427-464`, `protocol/app/project-lead.md:109`, `viewer/app/boards.js:15-17`, `viewer/app/boards.js:22-23`, `viewer/app/boards.js:100-103`, `viewer/pages/threads.js:413-421`, `viewer/pages/project-board.js:342-347`, `viewer/pages/project-board.js:363-365`, `protocol/app/project-lead.md:101`, `protocol/app/project-lead.md:149`, `protocol/app/project-lead.md:142`, `protocol/app/project-lead.md:143`, `protocol/app/project-lead.md:144`, `protocol/app/project-lead.md:145`, `protocol/app/project-lead.md:146`, `protocol/app/project-lead.md:148`

### What can a project lead not do?

It cannot edit project files, make git changes, change live Settings or act in another project. Ask the personal assistant about cross-project actions or live settings. It cannot approve a Linear setup or press a **Create in Linear?** card. Sudo, reach and permit cards, which request root commands or permissions to contact another project's lead or push to someone else's proposed change, Run a command cards and private credential requests also need you to act.

Source: `protocol/app/project-lead.md:16`, `protocol/app/project-lead.md:5-9`, `protocol/app/project-lead.md:115`, `protocol/app/project-lead.md:186-232`

### How do I tell a message from my project lead from one I typed?

In the thread a project lead messaged, its messages are tagged **From your project lead**, and a card it pressed reads **Your project lead: <press>**. A card it answered carries **by your project lead**, including on check cards. The personal assistant keeps its own **From your assistant** and **by your assistant** labels. The lead reading the thread treats these as your instruction passed on through your project lead. A project lead still cannot press sudo, Run a command, private credential, reach, permit or **Create in Linear?** cards. A restart or archive it asks for is still shown as the assistant’s.

Source: `protocol/app/project-lead.md:115`, `protocol/app/lead.md:30`, `viewer/pages/thread/waiting-bubbles.js:39-40`, `viewer/pages/thread/card-actions.js:195-196`, `viewer/pages/assistant-popup.js:935-938`, `viewer/pages/assistant-popup.js:1131`

### What happens to my message while the project lead is not running?

It waits in the project lead’s saved queue, so it is still there after you reload the page, and it shows once as **queued**, in the thread and in the pop-up. The thread says how many are waiting and whether the lead must start first. Once the lead starts, it can receive the queued messages, and project-lead consultations verify landed pastes and continuity on retry. **Take back** is available for messages you typed while they are still waiting; if a message already started dispatching and its delivery outcome is still uncertain, **Take back** stays unavailable until the machine settles whether the lead received it. When terminal Typing transfers a draft, its original text stays visible as **may already be sent** for review.

Source: `viewer/pages/thread/waiting-bubbles.js:11`, `viewer/pages/thread/waiting-bubbles.js:32`, `viewer/pages/thread/chat-view.js:230-234`, `viewer/pages/thread/waiting-bubbles.js:32-48`, `viewer/pages/assistant-popup.js:925-949`, `viewer/pages/assistant-popup.js:1523`, `viewer/app/project-lead.js:205-215`, `viewer/app/sessions/queue.js:136-147`, `machine/lib/lead-input.js:1778`

### What happens if a project lead stops unexpectedly?

When wheelchair confirms that a project lead ended on its own, a waiting user message or an eligible followed-thread update can trigger one attempt to start a replacement. The app hands the saved queue to the replacement. If unresolved ordinary input or an unsettled ordinary turn is still tied to the previous project lead, later queued messages wait for that input and turn to settle. A private update with uncertain delivery uses **Resume chat**. If an automatic attempt fails, use the available retry control or send a new message to trigger ordinary recovery. Automatic recovery waits if you stopped the lead, turned **Project leads** off, or the machine is unreachable. After switching **Project leads** off, wait for **Stop confirmed** in **Agents** before re-enabling it. A start waiting for a free slot stays pending.

If **Permission needed** stays open after an update for a terminal session and its prompt has disappeared, turn off the affected assistant or project lead in **Settings**. Wait for **Stop confirmed** in **Agents**, then turn it back on and use the normal restart control if needed. The replacement keeps the waiting messages in order.

A project lead that needs sign-in shows **Waiting for sign-in** and posts its request in the project-lead thread. Use the provider, account, and machine named there in **Settings → AI providers → Accounts → Sign in**. The personal assistant records sign-in notices for ordinary threads.

Source: `viewer/app/project-lead.js:326-366`, `viewer/app/project-lead.js:305-317`, `viewer/app/project-lead.js:320-353`, `viewer/app/project-follow-recovery.js:1029-1101`, `viewer/app/threads.js:961-984`, `viewer/app/signin-requests.js:91-105`, `viewer/pages/thread/follows.js:222`, `viewer/pages/settings.js:2610`

### Where do I see a failed start, and how do I restart?

If a lead cannot start or finish starting, its thread shows a **Restart lead** card. Press it to try again. The card shows the reason if that restart fails, and the queue stays available. After a failed automatic start, the panel for a stopped project lead also says **Could not start the lead** with the reason.

Source: `viewer/app/project-lead.js:237-244`, `viewer/app/hub.js:645-654`, `viewer/app/hub.js:655-659`, `viewer/pages/thread/stub.js:265`, `viewer/pages/thread/lead-status.js:24`, `viewer/pages/assistant-popup.js:1268`, `viewer/pages/assistant-popup.js:1277`, `viewer/app/quiet.js:270-329`, `viewer/app/quiet.js:348-373`
