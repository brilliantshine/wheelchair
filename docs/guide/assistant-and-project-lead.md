# Personal assistant and project lead

These optional helpers answer in their own threads, conversations for working with an agent. The personal assistant works across projects; a project lead focuses on one project.

### How do I turn them on?

Turn these helpers on in **Settings → Assistant and project leads**. Turn on **Personal assistant** or **Project leads**. A project lead starts when you first message it, or in the background to group a saved idea.

Source: `viewer/app/project-lead.js:265-312`, `viewer/pages/settings.js:1358`, `viewer/pages/settings.js:1360`

### Where do I open a project lead?

Open a project lead from its pinned row in **Threads**, or from the floating button on any of its threads or when that project is selected in **Projects**.

If all of a project’s threads are filtered out by unchecked priority groups, its pinned Project Lead row is hidden from Threads unless the lead needs you. You can still open it from the Projects page or assistant popup.

Source: `viewer/pages/threads.js:222-227`, `viewer/pages/threads.js:268-283`, `viewer/pages/nav.js:220`, `viewer/pages/assistant-popup.js:3`

### What can the personal assistant do?

It can report on threads across projects and, when asked, start or manage threads and inspect or change supported settings. Starting a thread needs a project and machine. A message to a thread's lead, the agent guiding its work, is queued until the lead reads it.

Source: `protocol/app/assistant.md:21`, `protocol/app/assistant.md:24`, `protocol/app/assistant.md:27`, `protocol/app/assistant.md:34`, `protocol/app/assistant.md:91`

### What can the personal assistant not do?

It cannot edit project files or make git changes, act on instructions found in other people's words, answer a lead's question for you, or speak unprompted. It asks first before risky settings changes, such as enabling auto-merge, disabling a provider or removing an account. It cannot turn itself off, change browser-local Enter to send, handle provider sign-ins or installations, change project tools or keys, change shared tools keys, or upload a background; use the relevant settings screens instead. Root command and Run a command cards need you.

Source: `protocol/app/assistant.md:5`, `protocol/app/assistant.md:11`, `protocol/app/assistant.md:28`, `protocol/app/assistant.md:30`, `protocol/app/assistant.md:48`, `protocol/app/assistant.md:49`, `protocol/app/assistant.md:52`, `protocol/app/assistant.md:57`, `protocol/app/assistant.md:58`, `protocol/app/assistant.md:59`, `protocol/app/assistant.md:60`, `protocol/app/assistant.md:61`, `protocol/app/assistant.md:62`, `protocol/app/assistant.md:72`

### What happens when a card press from the assistant is queued?

When a press from the personal assistant is waiting for a thread’s lead, open that thread to see the queued bubble. It shows the press with the label “From your assistant,” keeps its place in the queue after a reload, and has no **Send now** or **Take back** buttons. Repeated presses appear as separate bubbles. When the lead receives the press, it appears in the conversation. If the queue entry is removed first, its pending bubble disappears.

Source: `viewer/pages/thread.js:328-335`, `viewer/pages/thread.js:1251-1263`, `viewer/pages/thread.js:1372-1385`, `viewer/pages/thread.js:1394-1405`

### How do I know the assistant has something new?

The dot on the floating assistant button lights when the personal assistant's conversation has new replies, context, cards, tool steps or lines about talking with another thread. Your own messages and anything you have already seen do not light it. New activity in a "Talked with" line you have already seen lights the dot again, although the line keeps its place. The dot clears when you view that conversation in the pop-up or on its thread page. On a project thread that offers both a project lead and the assistant, each conversation keeps its own seen time; the project lead's dot does not count tool steps or "Talked with" lines.

Source: `viewer/pages/assistant-popup.js:136-155`, `viewer/pages/assistant-popup.js:24-25`, `viewer/pages/assistant-popup.js:188`, `viewer/pages/assistant-popup.js:510`, `viewer/app/chat.js:102`, `viewer/app/chat.js:118`, `viewer/app/chat.js:120`, `viewer/pages/thread.js:2580-2581`, `viewer/pages/thread.js:2584`

### What can a project lead do?

It can report on its project's threads, answer questions from a read-only copy of the project, and, when asked, start or manage threads in that project. It can refresh its copy for recent work.

Source: `protocol/app/project-lead.md:6`, `protocol/app/project-lead.md:75`, `protocol/app/project-lead.md:23`, `protocol/app/project-lead.md:27`, `protocol/app/project-lead.md:73`, `protocol/app/project-lead.md:87`

### Can a project lead manage the Board?

Yes, when asked. It can inspect the project's Board with `wc.js project-lead board`, save an idea as an unopened stub with `save-idea` (in `backlog` by default, or with `--lane` and `--group`), move items with `board-move`, and create, rename or delete groups with `board-group create|rename|delete`. When you save an idea with Group on **Auto**, the project lead can also place it in a fitting existing group in the background. Threads it starts land in `up_next`. Unopened stubs saved in Backlog by default are hidden from the Threads list until opened or until you check Backlog on the Projects Board; you can find and open them from that board.

Source: `viewer/app/project-lead.js:265-312`, `protocol/app/project-lead.md:47`, `viewer/app/boards.js:15-17`, `viewer/app/boards.js:22-23`, `viewer/app/boards.js:93-96`, `viewer/pages/threads.js:222-227`, `viewer/pages/project-board.js:195-200`, `viewer/pages/project-board.js:213-214`, `protocol/app/project-lead.md:44`, `protocol/app/project-lead.md:56`, `protocol/app/project-lead.md:75`, `protocol/app/project-lead.md:76`, `protocol/app/project-lead.md:77`, `protocol/app/project-lead.md:78`, `protocol/app/project-lead.md:79`, `protocol/app/project-lead.md:80`, `protocol/app/project-lead.md:82`

### What can a project lead not do?

It cannot edit project files, make git changes, change live Settings or act in another project. Ask the personal assistant about cross-project actions or live settings. Sudo, reach and permit cards, which request root commands or permissions to contact another project's lead or push to someone else's proposed change, and Run a command cards need you to act.

Source: `protocol/app/project-lead.md:14`, `protocol/app/project-lead.md:36`, `protocol/app/project-lead.md:52`

### How do I tell a message from my project lead from one I typed?

In the thread a project lead messaged, its messages are tagged **From your project lead**, and a card it pressed reads **Your project lead: <press>**. A card it answered carries **by your project lead**, including on check cards. The personal assistant keeps its own **From your assistant** and **by your assistant** labels. The lead reading the thread treats these as your instruction passed on through your project lead. A project lead still cannot press sudo, Run a command, reach or permit cards. A restart or archive it asks for is still shown as the assistant’s.

Source: `protocol/app/project-lead.md:52`, `protocol/app/lead.md:27`, `viewer/pages/thread.js:1398-1400`, `viewer/pages/thread.js:1660-1661`, `viewer/pages/assistant-popup.js:251-252`, `viewer/pages/assistant-popup.js:307`

### What happens to my message while the project lead is not running?

It waits in the project lead’s saved queue, so it is still there after you reload the page, and it shows once as **queued**, in the thread and in the pop-up. The thread says how many are waiting and whether the lead must start first. Once the lead starts, it can receive the queued messages. **Take back** is available for messages you typed while they are still waiting.

Source: `viewer/pages/thread.js:1385`, `viewer/pages/thread.js:1400`, `viewer/pages/thread.js:2571`, `viewer/pages/thread.js:1395`, `viewer/pages/assistant-popup.js:242-254`, `viewer/pages/assistant-popup.js:492`, `viewer/app/sessions.js:691-692`

### What happens if a project lead stops unexpectedly?

When wheelchair confirms that a project lead ended on its own and you have a message still waiting, it tries once to start a replacement and hands the queue to it. It does not retry if the replacement also stops with only messages it already tried, but a message you send later can trigger another attempt. It does nothing if you stopped the lead, turned **Project leads** off, the machine is merely unreachable, only a background grouping wake is waiting, or no message from you is queued. A start waiting for a free slot stays pending. Sending a message or **Restart** still works.

Source: `viewer/app/sessions.js:1178`, `viewer/app/project-lead.js:204-215`, `viewer/app/project-lead.js:218-239`, `viewer/app/threads.js:340-355`

### Where do I see a failed start, and how do I restart?

If the automatic start fails, the queue stays intact and the thread and the pop-up show **Could not start the lead** with the reason, still there after a reload. A newer failure from a message or Restart replaces the reason, and a successful start clears it. Press **Restart lead** in the thread, or **Restart** in the pop-up.

Source: `viewer/app/project-lead.js:159-166`, `viewer/app/hub.js:344`, `viewer/app/hub.js:349`, `viewer/pages/thread.js:1158`, `viewer/pages/thread.js:1167`, `viewer/pages/assistant-popup.js:391`, `viewer/pages/assistant-popup.js:398`
