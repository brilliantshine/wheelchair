# Threads

A thread is a place to describe work and follow it through to a pull request, a proposal to merge changes. Its lead is the agent that runs the thread and talks to you.

### How do I talk to a thread instead of typing?

Tap the microphone beside the message box and speak. Your words fill the box as you talk. Tap the checkmark to finish and keep them, or **✕** in the **Mic on** row to throw the spoken words away. Anything you type while the mic is on stays either way. With **Review before sending** on (the default), check the words and send them yourself. Turn it off in Settings to send when you finish. On a computer, hold **Ctrl+Shift+Space** while you speak and release to stop. **Esc** discards, like **✕**. A press shorter than 200 ms does nothing. Switching tabs or locking your phone stops listening and keeps the words in the box without sending them.

Voice input needs built-in speech recognition, available in Chrome, Edge, Safari and Android Chrome. Where recognition is missing, the mic says **Voice input isn’t available** and that the browser doesn’t support voice input. Browsers only allow the microphone on a secure page, so on a phone open wheelchair at its Tailscale HTTPS address rather than plain HTTP. The listening is done by your browser's own recognition: Chrome sends your audio to Google, Edge to Microsoft and Safari to Apple. Wheelchair keeps no audio and adds no server for voice. Cards are still answered by tapping on screen.

Source: `viewer/pages/voice.js:293-305`, `viewer/pages/voice.js:800-806`, `viewer/pages/voice.js:892-1067`, `viewer/pages/voice.js:1074-1127`, `viewer/pages/voice.js:1146-1149`, `viewer/pages/voice.js:1164-1168`, `viewer/pages/voice.js:1203-1208`, `viewer/pages/voice.js:1231-1235`, `viewer/pages/voice.js:1244-1268`, `viewer/pages/voice.js:1409-1436`

### Can replies be read aloud?

Open the thread's **⋯** menu and turn on **Spoken replies**. It is off by default and saved for this browser. New lead replies are read in short form; code, paths, lists, links and tables are skipped, and when anything was skipped or cut Wheelchair adds **More on screen.** Use **Stop speaking** to stop. If your browser blocks speech until you tap, **Tap to turn on spoken replies** appears above the message box; tap it and the waiting reply plays.

Source: `viewer/pages/voice.js:5-10`, `viewer/pages/voice.js:13-92`, `viewer/pages/voice.js:607-617`, `viewer/pages/voice.js:1316-1324`, `viewer/pages/voice.js:1381-1403`, `viewer/pages/voice.js:1560-1568`, `viewer/pages/thread/head.js:195-196`, `viewer/pages/thread/voice-replies.js:7-22`, `viewer/pages/assistant-popup.js:973-986`

### What is a thread?

A thread has its own worktree, a separate checkout of the project, and branch, a separate line of changes. Choose a project and machine and describe your request. A project with several repositories has a checkout for each; see [multi-repo projects](multi-repo.md). When the project has board groups, choose a **Group** on the New thread screen: **Auto (let lead pick)** is the default, or choose a group or **Ungrouped**.

The thread starts from a branch you can choose; see [which branch a thread starts from](#which-branch-does-a-thread-start-from). A new thread’s branch gets a short readable name from its first title, followed by the thread ID. Retitling does not rename the branch. A later round starts on a new branch. Existing threads and branches already on GitHub keep their names.

Source: `viewer/app/branch-name.js:17`, `viewer/pages/new.js:72`, `viewer/pages/new.js:81`, `machine/lib/service/worktrees.js:230`, `viewer/pages/new.html:27`, `viewer/pages/new.html:29`, `viewer/pages/new.html:56`, `protocol/app/repo-law.md:3`

### Which branch does a thread start from?

On the New thread screen, **Start from** sits between **Project** and **Group**. Leave it alone to use the project's [Starting branch](projects-and-tools.md#how-do-i-choose-the-branch-new-threads-start-from) setting, or the repository's default branch when there is no setting. To choose another, open the list and use **Find a branch**. Branches that wheelchair makes for its own work are not listed.

The thread starts from the latest commit of that branch, and its pull request merges back into it. The choice is fixed when the lead first starts: changing the project's setting later does not move the thread.

Source: `viewer/pages/new.html:42-45`, `viewer/pages/new.js:97-132`, `viewer/app/threads.js:97-122`, `viewer/app/threads.js:237-257`, `machine/lib/service/worktrees.js:163-179`, `machine/lib/branches.js:6-11`, `machine/lib/branches.js:19-25`

### Can I create a branch from the app?

Yes. Choose **Create a branch…** at the bottom of the branch list, give it a name and, if you want, change **Create from** from the repository default. The new branch is then selected. An existing branch is never moved.

The form says why when it cannot: the name is not valid or is one wheelchair uses for threads, the branch already exists (with **Use it**), the source branch is gone, this machine's GitHub account cannot push, one of GitHub's rules refuses it, or GitHub cannot be reached, in which case nothing was created.

Source: `viewer/pages/branch-picker.js:102-141`, `viewer/pages/branch-picker.js:250-310`, `machine/lib/branches.js:13-17`, `machine/lib/branches.js:45-70`

### What if the branch is gone, or GitHub cannot be reached?

**When a thread starts.** If the branch is no longer on GitHub, the start fails and says so, and no other branch is used. The thread and your first message are kept. The thread page shows the same branch list: choose a branch and the start runs again, with your message delivered once. Messages you write while it waits are kept too. Not being able to reach GitHub is reported as that, never as a missing branch.

**On the New thread screen.** If the list cannot be loaded, the default choice stays usable, the screen says the other branches could not be loaded and offers **Try again**. You can still start; the branch is checked then. A saved branch that is no longer in a loaded list is marked **no longer on GitHub**.

**In a running thread.** It keeps its checkout and work. The lead asks whether to create the branch again or move the thread to another one.

Source: `machine/lib/branches.js:27-43`, `viewer/app/sessions/start.js:382-396`, `viewer/app/threads.js:184-192`, `viewer/app/threads.js:207-234`, `viewer/pages/branch-picker.js:315-335`, `viewer/pages/branch-picker.js:163-167`, `protocol/app/lead.md:118`

### How do I see which branch a thread is on?

The thread header shows **on <branch>** when the thread's branch is not the repository's own default. A thread on the default shows nothing extra. You can also ask the lead.

Source: `viewer/pages/thread/head.js:75-77`, `viewer/app/sessions/start-checks.js:25-26`, `viewer/app/sessions/start-checks.js:38-39`, `protocol/app/lead.md:12`

### Which branch do saved ideas and follow-ups use?

A branch you pick for that thread itself always wins. Without one:

- A saved idea uses the project's setting at the time you open it. Its edit form has the same branch list; it shows the fallback, such as **Project default (dev)**, and saves a branch only when you pick one.
- A follow-up that needs its parent's work uses the branch of the parent's round that it builds on. For a repository the parent does not have, it uses the project's setting.
- An independent follow-up uses the project's setting when you open it.
- A part of a package uses the coordinating thread's branch.

Source: `viewer/app/threads.js:88-122`, `viewer/app/threads.js:130-140`, `viewer/app/threads.js:517`, `protocol/app/lead.md:1167-1169`

### Can I move a running thread to another branch?

Yes, until its work is merged: tell the lead which branch. If that branch does not exist, the lead asks whether to create it.

**What moves.** Only this thread's own changes, replayed on the new branch as one combined commit. Other work on the old branch does not come along. The originals are kept in a local backup.

**Conflicts.** The lead fixes them and carries on, or aborts. Aborting puts the old branch and base back and keeps anything new in the backup. An undone switch leaves the protection on: files ignored before it, and files only the new base ignored that were written during it, stay protected for the rest of the thread, as after a finished switch. If the kept work adds one, the lead is told to redo the other changes without it instead of bringing that commit back. Private files written during the switch are not put in the backup: they are copied to a folder in Wheelchair's own state, and the lead tells you which file is where. A file the old branch ignores, such as a new `.env`, also stays in the checkout. Where the new branch has a file at that path, it leaves with the new branch, and whatever was written over it is then only in the copy. A private version of a file the old branch tracks is also only in the copy. A new file in a folder the old branch ignores as a whole is left out of commits and named. Files that only the old branch ignored, such as a `.env`, stay in the checkout through the switch and later new rounds, are not backed up, and agents never publish them: a commit, merge or push that would is refused or leaves them out. Bringing one back from a local commit is refused too: a squash merge, cherry-pick or revert that would put other contents at such a file than the branch has stops before it starts, and the lead asks you about the file. While a merge or switch is stopped on conflicts, one that only one side has is committed only as that side has it. A switch does not start while the thread's unpublished commits add such a file; the lead asks you about it. While a thread has such files, agents push only their own checkout's branch to `origin`; any other push is a command for you to run. If one is meant to be shared, the lead posts a command for you to run; it names the file and warns that everyone who can see the repository will see it. Once the thread's branch on GitHub holds it, it is edited and pushed like any other file. A switch can only push it with the contents GitHub's branch has when the switch is finished, or as a later edit: an edit you had not pushed before the switch stops the finish, so the lead aborts, pushes the edit and switches again. Once GitHub has the moved branch, the switch can only be finished.

**What is checked again.** Earlier test runs, verification, screen comparisons and done cards count as history. The lead rechecks the plan or verifies again, depending on how far the thread got; on **Full**, a fresh verifier and full run come before the move is pushed. An open pull request is pointed at the new branch when the switch finishes, and the lead tells you what moved, any conflicts and what was checked.

**What refuses it.** Helpers still working or starting; a lead restart, new round or handoff under way; a running or waiting command; uncommitted changes or an unfinished merge; commits on the thread's GitHub branch that the lead has not merged in; a branch that is missing, hidden or already the thread's; a merged pull request; a fix to someone else's pull request; or a package that has already opened a part. While a switch is unfinished, nothing is pushed and no pull request, done card, handoff, new round or automatic merge goes ahead. Archiving first settles the switch.

After a merge, start [a new round from another branch](#can-a-new-round-start-from-another-branch) instead.

Source: `protocol/app/lead.md:114-129`, `machine/lib/base-switch.js:1178-1218`, `machine/lib/base-switch.js:1414-1487`, `machine/lib/base-switch.js:1536-1566`, `machine/lib/base-switch.js:1637-1641`, `machine/lib/service/git.js:29`, `viewer/app/round-start.js:52-72`, `viewer/app/base-switch.js:239-251`, `viewer/app/base-switch.js:432-450`, `machine/lib/base-switch.js:732-764`, `machine/lib/base-switch.js:781-804`, `machine/lib/base-switch.js:1293-1314`, `machine/lib/base-switch.js:1359-1411`, `machine/lib/base-switch.js:459-467`, `machine/lib/thread-round.js:166-186`

### Can a new round start from another branch?

A new round keeps the thread's branch unless you ask for another. When you do, the lead puts it in the question you approve, so you can see it. It applies to that round and the later ones, including a saved next round. If the branch is gone, the round does not start and the lead asks whether to create it again or pick another. Work merged in earlier rounds does not come along to a different branch. Files that only the old branch ignored, such as a `.env`, stay in the checkout, and agents never publish them; if one is meant to be shared, the lead posts a command for you to run, which names the file and warns who can see it. The same holds when a round moves because the project's default branch changed.

Source: `protocol/app/lead.md:105-107`, `protocol/app/cards-lead.md:81`, `machine/lib/thread-round.js:118-140`, `viewer/app/round-start.js:122-126`, `protocol/app/lead.md:127`

### How do I report a problem?

Open the thread header’s **⋯** menu and choose **Report a problem**. For an app-wide report, use **Settings → You → Help**. Add what went wrong and preview the report. It includes app and machine logs, browser errors, version and thread details when applicable. Recent chat is off by default; you can add it to a thread report. Code blocks are left out of the chat, so put any error output that matters in your note.

Passwords, keys, Linear sign-in tokens, names, email addresses and folder paths are filtered. The filter can miss things, so read the preview before sharing. Download or copy the report; it is not sent anywhere automatically.

Source: `viewer/pages/thread/head.js:193`, `viewer/pages/settings.js:3973`, `viewer/pages/problem-report.js:3-4`, `viewer/pages/problem-report.js:257-269`, `viewer/pages/problem-report.js:69-70`, `viewer/pages/problem-report.js:284-308`, `viewer/app/problem-report.js:254`, `viewer/app/problem-report.js:178-180`

### Can my lead run the full test suite or open a pull request?

In a trusted project [running without terminals](agents-and-models.md#do-agents-need-terminals), the lead and its ordinary helpers can run tests, Git and other commands in **Bypass**, with unrestricted Codex where applicable. A Pi reviewer has reading tools only. Commands have your local user permissions, including access outside the checkout. Eligible agents also get the project and shared tools described in [Projects and tools](projects-and-tools.md#which-agents-get-project-tools). Changes take effect the next time an agent starts.

The same setup works for a project with several repositories. Agents can use project script tools; leads, sub-leads, workers, verifiers and researchers can also run scripts that need keys. Agents can read images from their checkout, temporary folder and thread uploads.

Source: `machine/lib/native/lead.js:372-390`, `machine/lib/native/selection.js:25-33`, `machine/lib/native/selection.js:116-131`, `machine/lib/native/shell.js:11-48`, `machine/lib/project-mcp.js:9`, `machine/lib/service/uploads.js:210-219`, `machine/lib/native/attachments.js:127-141`

### How can I tell if an agent is still working?

Check the working indicator or expand the agent list in the thread. The Agents page shows the same activity when you select the agent. A Wheelchair shell command shows elapsed time and when it last produced output. A quiet command can still be running. Projects that [report progress](../../machine/API.md) also show counts, such as **3/9 suites**. These counts track completion, including suites that failed.

### Where do built screen comparisons appear?

They appear in the thread's chat as grouped Built and Mockup screens. Select a screen to inspect the pair; see [how to compare a built screen with its mockup](asides-diagrams-mockups.md#how-do-i-compare-a-built-screen-with-its-mockup) for availability and older builds.

Source: `viewer/app/chat-comparisons.js:40-60`, `viewer/pages/thread/gallery.js:142-162`

### How do I read older messages in a long thread?

A long thread opens with its recent messages. Press **Load older messages** to bring earlier messages into view, and repeat to read further back. Browser Find searches the messages currently loaded on the page. Use **Jump to the latest message** to return to recent activity.

Source: `viewer/pages/thread.html:130`, `viewer/pages/thread/chat-view.js:121`, `viewer/app/compact.js:185`, `viewer/pages/thread.html:145`

### How do I search a thread's history?

On a phone, open the thread header’s **⋯** menu and choose **Search this thread**. In the Assistant’s or project lead’s own thread, tap the magnifying glass in the header instead. On desktop, choose **Search this thread** above the message box. Enter a phrase and press **Search**. Select a result to open its message, including messages outside the currently loaded window. Search covers user and lead messages, including card answers when they appear as chat messages. Card bodies and tool output are outside search, and messages containing recognized credentials are skipped. If the thread changes, search again before opening a stale result.

Source: `viewer/pages/thread.html:123-129`, `viewer/pages/thread/navigation.js:26-27`, `viewer/pages/thread/navigation.js:216`, `viewer/pages/thread/navigation.js:28-72`, `viewer/pages/thread/head.js:104-116`, `viewer/app/compact.js:165-183`, `viewer/app/chat-search.js:24`

### What happens when I type a long message?

The message box grows upward as you type. On desktop, a regular thread's box grows to seven lines and then scrolls inside; on a phone, and in the Assistant and project lead's own threads, it stops a little sooner. If you are at the latest message, it stays in view above the box. The box shrinks back once you send or clear the message.

Source: `viewer/pages/thread/layout.js:8`, `viewer/pages/thread/composer.js:47-59`, `viewer/pages/thread.css:270-271`

### How can I see what the thread’s helpers are doing?

The strip above the message box shows how many helpers are working, whether any are waiting for an account, and the latest step from a working helper when available. Press the strip to see each helper’s title and current step. Press a helper’s row to open it in **Agents**.

An amber **may be stuck** count means the app has flagged a helper. Open the strip to see its state. Wheelchair reports a stuck helper privately to its supervisors and can stop it when it has evidence of inactivity so its supervisor can replace it.

If a native Antigravity agent tries a blocked built-in tool (such as `run_command`), Antigravity ends that turn at once. Wheelchair automatically sends up to two short follow-up turns so the agent can carry on with its allowed Wheelchair tools; after a third refusal in a row (or immediately for a comparison verifier, a restarted lead's first setup turn, or a restricted project follow-update), Wheelchair treats the turn as failed instead of letting the agent look idle. A lead or helper whose turn failed is asked once to carry on; if that fails too, a helper is reported to its supervisors and a lead gets a **Restart lead** card.

Each helper disappears when its session finishes or stops. The strip goes away when there are no helpers left to show.

Source: `viewer/pages/thread/lead-status.js:120-142`, `viewer/pages/thread/lead-status.js:143-147`, `viewer/app/agents.js:286-312`, `viewer/app/quiet.js:76-87`, `connectors/native-acp.js:121-156`, `viewer/app/sessions/event-turns.js:149-153`, `viewer/app/sessions/event-turns.js:205-244`

## How do I try a thread in my own copy?

In the thread's **Your copy** panel, press **Try it in my copy** to switch your copy to the thread's merged work so far. Close apps using the folder first. **Get newest** updates it when more work has been merged, and **Switch back** returns to what you had before. Anything changed while trying is backed up automatically as a saved commit before switching.

If a switch is interrupted or stops partway, press **Finish** to recover your copy. It backs up leftovers if needed, finishes switching back if **Switch back** already moved partway to your branch, or clears the interruption where your copy still sits (leaving an active trial in place if **Switch back** had not moved off it).

If **Finish** is hidden, fix the problem at your computer first: for example, a broken Git filter, a deleted return branch, a merge or rebase in progress, or an `index.lock` file. You can restore files from the shown backup ref if needed, then press **Done**. If **Switch back** stopped, restore or switch to your branch at your computer if needed, or press **Switch back** again after **Done**.

**Saved commits** shows each saved ref, its label and date, and a file list and count when present. **Delete** removes a saved backup or commit pin.

To restore backed-up files at your computer, use the shown ref in place of `<ref>`:

- `git stash apply <ref>` applies the backed-up leftover changes without overwriting unrelated files on your branch. Use `git stash apply --index <ref>` to also restore staged changes.
- `git restore --source=<ref> -- <path>` restores one working-copy file. If a file was staged and then edited, `git restore --source=<ref>^2 -- <path>` restores its staged version.
- If a required Git filter is broken or would transform the bytes, extract raw bytes with `out=$(mktemp) && git show <ref>:<path> > "$out"`. Verify that `git show` succeeded and inspect `"$out"` before replacing `<path>`.

Never run `git checkout <ref> -- .`: it would overwrite unrelated tracked files on your branch.

Source: `viewer/pages/thread/page.js:80`, `viewer/pages/thread/files.js:24`, `viewer/pages/thread/files.js:38`, `viewer/pages/thread/files.js:54`, `viewer/pages/thread/files.js:135`, `viewer/pages/thread/files.js:136`, `viewer/pages/thread/files.js:137`, `viewer/pages/thread/files.js:139`, `viewer/pages/thread/files.js:140`, `viewer/pages/thread/files.js:146`, `viewer/pages/thread/files.js:147`, `viewer/pages/thread/files.js:151`, `viewer/pages/thread/files.js:160`, `viewer/pages/thread/files.js:166`, `viewer/pages/thread/files.js:167`, `viewer/pages/thread/files.js:169`, `viewer/pages/thread/files.js:174`, `viewer/app/routes.js:1411`, `viewer/app/routes.js:1435`, `machine/lib/try.js:373`, `machine/lib/try.js:379`, `machine/lib/try.js:389`, `machine/lib/try.js:407`, `machine/lib/try.js:409`, `machine/lib/try.js:431`, `machine/lib/try.js:453`, `machine/lib/try.js:481`, `machine/lib/try.js:487`, `machine/lib/try.js:560`, `machine/lib/try.js:570`, `machine/lib/try.js:574`, `machine/lib/try.js:549`, `machine/lib/try.js:571`, `machine/lib/try.js:629`, `machine/lib/try.js:632`, `machine/lib/try.js:652`, `machine/lib/try.js:256`

### What does Send now do?

While a Claude, Codex, or Antigravity lead is working, tap **Send now** to try sending a queued message during the current turn. Claude can take the message during that turn or queue it for the next one. The other messages keep their place in the queue. **Send now** is unavailable while a live lead restart is in progress, until the replacement lead receives its restart context, or when an earlier unresolved delivery already owns the next dispatch. If the intended turn ends before **Send now** is sent, or if the machine cannot confirm a shared turn boundary, the message keeps its priority behind any required restart context (and ahead of automatic `Continue.`) and waits for ordinary delivery once turn completion and usage holds settle.

Claude leads answer within about a minute while waiting on something, then carry on with what they were doing. An answer written in the middle of work may appear in a shortened form. GPT leads are told to answer too, but their answer may not show until they finish what they are doing. Antigravity leads answer when they finish. To cut the lead off instead, open the thread header's **⋯** menu and choose **Stop the lead** (**Stop** in the Assistant's or project lead's own thread). It shows only while a lead that supports it is working. Messages still marked **queued** go next. If the lead had already received your message, send another to get it going again.

Wheelchair starts Antigravity sessions with `queuedMessages: 'send-immediately'`; sessions started before that setting need a restart to pick it up. Terminal **Typing** sends keys directly to the live session and pauses queued chat. If taking control affects an in-progress delivery, the original text stays in chat as **may already be sent** for review, without **Send now**, **Retry delivery** or **Take back** for that entry. After Typing ends, Wheelchair can retry its own proven draft; it leaves different text alone and resumes other messages in order when it is safe.

Source: `viewer/pages/thread/head-menu.js:26-32`, `viewer/app/follow-through-publication.js:74-75`, `connectors/claude/hub.js:60-71`, `machine/lib/native/reply-due.js:3-4`, `machine/lib/native/lead.js:5`, `machine/test/lead-send-now-evidence.test.js:252-272`, `viewer/app/sessions/send-now.js:68-86`, `viewer/app/sessions/send-now.js:106-121`, `viewer/app/sessions/deliver-enrolled.js:65-77`, `viewer/app/sessions/send-now.js:16-19`, `connectors/agy/machine.js:468`, `viewer/pages/term-view.js:440-447`, `viewer/app/typing-transfers.js:92-107`, `viewer/pages/thread/waiting-bubbles.js:35-48`, `machine/lib/lead-input.js:388-400`

### What does the queue delivery status mean?

The queue note shows **N queued**. When **Retry delivery** is available, select it to ask Wheelchair to recheck the current delivery. Eligible queued messages can also be taken back; a message whose delivery is uncertain stays marked **may already be sent** until it is settled.

Source: `viewer/pages/thread/waiting-bubbles.js:200-205`, `viewer/pages/thread/waiting-bubbles.js:59-61`, `viewer/app/sessions/queue.js:194-205`

### Can I take back a queued message?

Tap **Take back** on a queued message to remove it from the queue and put its text back in the input box. Attached files return as removable chips on the thread page and in the project-lead pop-up. In the personal assistant pop-up, attached-file lines stay as text in the input box.

If the message was already delivered, the app tells you. If delivery already started and its outcome is still uncertain, it shows **may already be sent** instead and **Take back** stays unavailable until the machine confirms whether the lead received it (timeouts do not clear ownership). For ordinary deliveries, once the machine confirms the message was not sent—or rejects a provider-local command such as a Claude slash command or shell-mode prefix before input—**Take back** becomes available again. A message retained for review after terminal takeover remains available as **may already be sent** without **Take back**, **Send now** or **Retry delivery**. Confirmed sent messages appear in thread chat even if the provider transcript is temporarily unavailable, and merge once when the transcript returns.

While a live lead restart is in progress (including when no live lead is running yet), you can still write messages and upload attachments into the held queue. Card actions that require a live lead stay unavailable until one is running. If sending a message fails after attachments have uploaded, your thread draft keeps both the text and the uploaded attachment chips across a reload or retry.

Source: `viewer/pages/thread/waiting-bubbles.js:35-48`, `viewer/app/sessions/queue.js:219-241`, `viewer/app/sessions/queue.js:251-255`, `viewer/pages/thread/messages.js:188`, `viewer/pages/thread/messages.js:191-193`, `viewer/pages/thread/messages.js:198`, `viewer/pages/thread/messages.js:200`, `viewer/pages/thread/refresh.js:204-213`, `viewer/pages/thread/refresh.js:339-346`, `viewer/pages/thread/composer.js:172-186`, `viewer/pages/assistant-popup.js:1381`, `viewer/pages/assistant-popup.js:1383`, `viewer/pages/thread/messages.js:270`, `viewer/pages/assistant-popup.js:1470`, `viewer/pages/thread/waiting-bubbles.js:39`, `viewer/pages/assistant-popup.js:942`

### What if a quiet agent does not get my queued messages?

Wheelchair checks a quiet agent and retries delivery. It can close a recognised Codex model picker itself; it leaves unrecognised screens alone. Permission requests still need your answer.

If a helper stays stuck, Wheelchair tells the agent that started it and the lead. Five minutes after the report, Wheelchair stops the helper only if it can see that it has been inactive for five minutes, nobody is typing, and no step is running. Activity starts the inactive period again. If observation is unavailable, it does not stop the helper and tells the supervisors again every 30 minutes. The helper's checkout stays in place for its replacement. You do not get a card for a stuck helper.

A helper working without progress for 30 minutes is also reported. The lead and its supervisor can decide what to do when a step is still running. After an update, Wheelchair closes old stuck-agent cards once and continues handling any remaining hold.

Without a terminal, a busy agent can get a helper's report during its current turn. A lead, or an agent whose provider cannot steer a report, gets a notice and receives the report when its turn ends. Kimi can receive the report during its turn when it advertises support. An agent in a terminal gets the report when its turn ends.

A Wheelchair command wait can return early while the command keeps running. The wait ends within about a second after Wheelchair sends or announces the report. Other Wheelchair tools can take up to 95 seconds. The agent's current step and commands run through its own tools can add time.

Source: `machine/lib/service/turn-activity.js:143-148`, `viewer/app/quiet.js:76-87`, `viewer/app/quiet.js:132-151`, `viewer/app/quiet.js:153-199`, `viewer/app/quiet.js:472-488`, `viewer/app/quiet.js:554-582`, `viewer/app/turn-input.js:16-24`, `viewer/app/turn-input.js:32-62`, `machine/lib/native/reply-due.js:5`, `viewer/app/sessions/delivery-gates.js:72-76`, `machine/API.md:527`

### What happens to messages when a helper stops?

Once Wheelchair confirms that a helper has stopped, it refuses new messages from other agents in the thread. It keeps queued messages and any draft found in the helper's box in private recovery for the agent supervising the replacement. The supervisor checks whether an uncertain message already took effect before acting on it. The helper's checkout stays available to the replacement.

In **Agents**, select the stopped helper to see the number of pending recovery items; use **Show finished agents** if it is hidden. The contents stay private. If no supervisor is available, recovery waits for the lead.

Source: `viewer/pages/agents.js:764-769`, `viewer/app/helper-recovery.js:58-81`, `viewer/app/quiet.js:180-183`, `viewer/app/helper-recovery.js:88-108`, `viewer/app/agents.js:205-207`, `viewer/pages/agents.js:314-319`

### What if an agent may have missed a message?

Wheelchair sends queued messages itself and checks whether the agent started them. If its own text remains in the box, it retries Enter every five seconds for the first minute, every 30 seconds for the next ten minutes, then every 30 minutes. This also applies to buffered lead messages. A missing transcript boundary does not prevent a safe Enter retry on text proven to be Wheelchair's.

Wheelchair never presses Enter while someone is typing. It leaves different text in the box alone. If a message still cannot start, it reports the stall for recovery; do not resend it yourself.

Source: `viewer/app/message-start.js:24-29`, `viewer/app/message-start.js:88-100`, `machine/lib/own-paste.js:92-113`, `machine/lib/own-paste.js:139-156`, `machine/lib/message-start.js:470-480`

### How do I copy a code block from chat?

Tap **Copy** at the top of the code block. **Copied** confirms that the block's text is on your clipboard, with its line breaks and indentation intact. The button appears when your browser offers clipboard access.

Source: `viewer/pages/md.js:191`

### How does the lead choose between a small fix and a planned feature?

The lead chooses based on the size and nature of the work. A small fix usually touches a couple of files and has nothing to divide among agents; the lead makes it without plan documents and checks it at the chosen verification level. Bigger work gets a card, a box with buttons, offering **Take it into planning** or **Keep talking first**.

Source: `protocol/app/lead.md:376`, `protocol/app/lead.md:399-402`

Before a small fix, the lead writes a cause note in the fix commit. Done includes **Why it broke:**. If the cause needs its own plan, the lead asks you to take it into planning or ship a labelled stopgap.

Source: `protocol/app/lead.md:376-379`, `protocol/app/lead.md:418-430`, `protocol/app/lead.md:1338-1341`

### What happens when a feature goes into planning?

You agree on the idea, answer design questions, review the plan and decide when to start building. A mapper, an agent that examines the project, investigates while you discuss the idea; the lead confirms the goal before design questions. Independent reviewers examine the plan, and you can discuss objections before pressing **Start building**. A sub-lead, an agent coordinating the build, directs workers, agents that implement tasks; the result is checked and the lead opens a pull request. See [plan modes](plan-modes.md), [review and verification](review-and-verification.md), and [pull requests](pull-requests.md).

Source: `protocol/app/lead.md:505`, `protocol/app/lead.md:520`, `protocol/app/lead.md:530`, `protocol/app/lead.md:733`, `protocol/app/lead.md:972-978`, `protocol/app/lead.md:985`, `protocol/app/lead.md:1009`, `protocol/app/lead.md:1060`

If a cause found during the build needs its own plan, the lead asks whether to ship a labelled stopgap or open a follow-up. Opening a follow-up ends the build and asks you to archive the thread.

Source: `protocol/app/lead.md:421-441`

### Can I keep talking while the plan is being drafted?

Yes. For a long piece of planning, such as comparing options or writing a first draft, the lead can hand the work to a sub-lead, which appears on **Agents** under a title saying what it is doing. The lead can then answer your questions and take corrections while the draft is underway. The draft goes to the lead and stays out of your chat; the lead checks it, updates the plan and tells you the resulting proposal or choice in its own words. Decisions about the design stay between you and the lead.

If you change direction, the lead records it and sets aside a draft written for the old direction, asking for a new one if needed. A restarted lead picks up from the recorded decisions and handles your waiting messages before using a returned draft. A new sub-lead starts the build after you press **Start building** for the saved plan. If the plan changes before that sub-lead starts, the lead needs a fresh approval.

Source: `protocol/app/lead.md:561-566`, `protocol/app/lead.md:594-595`, `protocol/app/lead.md:597-604`, `protocol/app/lead.md:621-636`, `protocol/app/lead.md:961-962`, `protocol/app/lead.md:1012-1013`, `protocol/app/lead.md:1781-1788`

### How do I find my way around the app?

The top bar's **Needs you** gathers open questions, needs, approvals, reach and permit cards, waiting root commands, and waiting or unconfirmed-start **Run a command** cards across threads. Reach and permit cards ask for permission to contact another lead or push to another person's pull request. Merged notices do not appear there; the planning offer appears only in its thread; see [cards](cards.md) and [sudo](sudo.md).

Select text in a lead's message and choose **Ask about this**, **Say it simpler**, or **Draw it**, or use **Ask about this message**, to open an aside, a side conversation. **This changes my answer** drafts what you settled for you to edit and press **Send**; **Done, back to …** closes it without sending. The Files list includes pictures and mockups. Select a mockup in Files, or choose **Open full size** on a mockup card, to open the Mockups popup. An ordinary picture opens on its own page. See [asides and pictures](asides-diagrams-mockups.md).

The thread header's **⋯** menu holds **Stop the lead** while it is working, **Group**, **Pull request**, **Open in terminal**, **Verification**, **Agents**, **Export**, **Archive** and **Spoken replies** when available. In the Assistant’s or project lead’s own thread it holds **Stop** while it is working and **Spoken replies**. An amber dot marks the menu when Verification is Quick or Skip. The **Mockups** button appears in the header when the thread has mockups and opens the full current set over the thread. On phones (narrower than 900px), the **Files** button in the header opens the files sheet and shows an amber dot when Your copy needs attention. On desktop, Files is in the right-hand sidebar. Hover a vertical divider edge to reveal a tab you can click to hide the thread list or Files panel. Once hidden, hover the outer edge of the screen to reveal the tab and show it again.

The **Group** picker sits near the top of the **⋯** menu for open, non-special threads when the project has groups. It shows **Auto (ungrouped)** while auto-placement is still eligible. Choosing a group or **Ungrouped** turns off auto-placement. Deleting the chosen group clears the pin so the thread is eligible again.

A project's **Work** tab lists features by stage; **Settings** holds its Linear workspace, verification default and Tools, and the project page lists machines. **Agents** lists sessions and opens the browser terminal of those that have one. See [projects and tools](projects-and-tools.md) and [agents](agents-and-models.md).

Source: `viewer/pages/thread/head.js:118-145`, `viewer/pages/thread/head-menu.js:94`, `viewer/app/boards.js:135`, `viewer/pages/thread.html:86`, `viewer/pages/thread.html:165`, `viewer/pages/thread.css:653`, `viewer/pages/thread.css:660`, `viewer/pages/app.css:152`, `viewer/pages/thread.css:661`, `viewer/pages/thread.css:662`, `viewer/pages/app.css:164`, `viewer/pages/thread/layout.js:126`, `viewer/pages/thread/layout.js:135`, `viewer/pages/thread/layout.js:144`, `viewer/pages/thread/layout.js:145`, `viewer/pages/nav.js:210`, `viewer/pages/projects.js:19`, `viewer/app/status.js:12`, `viewer/app/status.js:13`, `viewer/app/status.js:14`, `viewer/pages/thread/head-menu.js:138-150`, `viewer/pages/thread/head-menu.js:169-172`, `viewer/pages/thread/head.js:90-102`, `viewer/pages/thread/head.js:148-221`, `viewer/pages/thread/files.js:79-96`, `viewer/pages/thread/files.js:374-391`, `viewer/pages/thread.css:284-300`, `viewer/pages/thread.css:318-323`, `viewer/pages/thread.css:369-386`, `viewer/pages/aside.js:91`, `viewer/pages/aside.js:96`, `viewer/pages/aside.js:112`, `viewer/pages/aside.js:124`, `viewer/pages/thread/files.js:284`, `viewer/pages/projects.html:70`, `viewer/pages/projects.html:62`, `viewer/pages/agents.js:296`, `viewer/pages/agents.js:315`, `viewer/pages/agents.js:480`, `viewer/pages/agents.js:90`, `viewer/pages/projects.html:119-122`, `viewer/pages/projects.html:132`, `viewer/pages/projects.js:295`

### How do I collapse projects, search, or sort the thread list?

Select a project header to collapse or expand its group. A collapsed header shows the number of top-level threads and packages, and an amber dot if a hidden thread, project lead, or package member needs you. Your browser remembers collapsed projects and syncs them across its tabs. Searching temporarily expands matching projects without changing your saved choices; clearing the search restores them.

The Threads list and thread sidebar show the priority groups checked on each project’s Board: Active and Up next by default. Project sections with no threads left after filtering are hidden, along with their ordinary Project Lead rows. Needs you threads, including Project Leads, still appear; the currently open sidebar thread also stays visible, subject to saved collapse choices. Search results and Archived view include matching threads from unchecked groups.

Search by project name, thread or package title, or displayed status. Natural terms such as `reviewing`, `verifying`, and `needs you` work too. In Archived view, search matches project names, thread or package titles, `archived`, and each row's displayed status.

Use **Sort by** to choose **Last user turn** (the default), **Creation date**, or **Project name**. Within each project, started threads and packages appear above unopened stubs. With the default sort, the main list and thread sidebar move threads with a pulsing Working dot to the top of their project and bring those projects higher in the list. Search omits the extra priority for working threads, and Archived view sorts by the selected option alone. Threads stay grouped by project in every mode, and your browser remembers your choice.

Source: `viewer/app/boards.js:15-17`, `viewer/app/boards.js:92-104`, `viewer/app/routes.js:1305`, `viewer/pages/threads.js:232-244`, `viewer/pages/threads.js:286-310`, `viewer/pages/threads.html:23`, `viewer/pages/threads.html:27`, `viewer/pages/thread.html:97`, `viewer/pages/thread.html:101`, `viewer/pages/threads.js:17`, `viewer/pages/threads.js:21`, `viewer/pages/threads.js:22`, `viewer/pages/threads.js:35`, `viewer/pages/threads.js:38`, `viewer/pages/threads.js:103`, `viewer/pages/threads.js:139`, `viewer/pages/threads.js:143`, `viewer/pages/threads.js:154`, `viewer/pages/threads.js:158`, `viewer/pages/threads.js:236`, `viewer/pages/threads.js:240-248`, `viewer/pages/threads.js:289`, `viewer/pages/threads.js:327-335`, `viewer/pages/threads.js:333`, `viewer/pages/threads.js:341`, `viewer/pages/threads.js:342`, `viewer/pages/threads.js:345`, `viewer/pages/threads.js:351`, `viewer/pages/threads.js:359`, `viewer/pages/threads.js:368`, `viewer/pages/threads.js:369`, `viewer/pages/threads.js:370`, `viewer/pages/threads.js:373`, `viewer/app/routes.js:1326`, `viewer/pages/app.css:399`

### Does the thread list remember collapsed packages?

Yes. When you collapse a package group in the thread list, it stays collapsed when you reload in that browser. Each browser remembers its own choices.

Source: `viewer/pages/threads.js:54`, `viewer/pages/threads.js:173`

### Can I resize the sidebars on desktop?

Yes. On screens 900px and wider, drag the inner edge of the thread list or the right-hand Files sidebar with the mouse to resize it, or focus the divider and use Left/Right arrows. Double-click the divider (or press Home) to reset it to its default width. Each browser remembers your chosen widths.

Source: `viewer/pages/threads.js:544`, `viewer/pages/thread/layout.js:114`, `viewer/pages/app.css:123`

### What files does a planned feature leave behind?

The feature's records live under `docs/plans/<slug>/` in the project:

| File | What it holds |
|---|---|
| `MAP.md` | How the code works today, with file and line evidence and what was not checked |
| `IDEA.md` | The plain-language goal and non-goals, confirmed before design questions |
| `PLAN.md` | Open questions, decisions, specification, review rounds and implementation tasks |
| `artifacts/` | Pictures drawn during planning |
| `COMPLETION.md`, `REMEDIATION-N.md` | What was built with evidence, and each verification repair loop |

The `status:` in `PLAN.md` tracks `planning → ready-for-review → approved → implementing → verifying → done`. With verification set to skip, it goes directly from `implementing` to `done`.

Source: `protocol/app/mapper.md:45`, `protocol/app/mapper.md:64`, `protocol/app/mapper.md:65`, `protocol/templates/IDEA.md:10`, `protocol/templates/IDEA.md:31`, `protocol/app/lead.md:520`, `protocol/templates/PLAN.md:16`, `protocol/templates/PLAN.md:38`, `protocol/templates/PLAN.md:51`, `protocol/templates/PLAN.md:86`, `protocol/templates/PLAN.md:135`, `protocol/app/lead.md:1999-2003`, `protocol/app/sub-lead.md:335`, `protocol/app/sub-lead.md:341`, `protocol/app/sub-lead.md:462`, `protocol/app/lead.md:522-526`, `protocol/app/lead.md:542-553`, `protocol/app/lead.md:964-967`, `protocol/app/sub-lead.md:63-64`, `protocol/app/sub-lead.md:316`, `protocol/app/lead.md:1060-1061`, `protocol/app/lead.md:348`, `protocol/app/sub-lead.md:312-316`

### How do I open a plan document from chat?

Select a link to `IDEA.md`, `MAP.md` or `PLAN.md` in chat to open the full document for its thread in Wheelchair. If Wheelchair cannot identify the thread or open the document, the document page explains that it is unavailable. If Wheelchair is still finding the plan, select **Retry** on the document page.

To find the same documents on the thread, look under **Project documents** in **Files**. On a phone, tap **Files** in the thread header.

Source: `viewer/pages/thread/files.js:257`, `viewer/pages/thread/files.js:294-339`, `viewer/pages/thread/files.js:10`, `viewer/pages/thread/head.js:98-99`, `viewer/pages/thread/files.js:424`, `viewer/pages/thread.html:194-206`, `viewer/pages/md.js:33-43`, `viewer/pages/doc.js:62-71`, `viewer/pages/doc.js:86-95`, `viewer/pages/doc.js:103-107`

### How do diagrams show in documents?

Diagrams written in Mermaid, a text format for flowcharts, are drawn as pictures in plan documents and in Markdown files opened from **Files**. They follow your theme, and a wide one scrolls sideways. If a diagram cannot be drawn, its source text stays in place. Chat messages show the source text.

Source: `viewer/pages/markdown.js:378-480`

### What if the lead stops or I am finished with a thread?

If the lead stops responding, Wheelchair first tries its existing recovery. If that cannot resolve the stall, a **Restart lead** card offers a replacement that keeps your messages and work so far. It appears immediately if the lead has ended, failed to start or finish starting, or a request to carry on did not help; it also appears immediately when the lead hits a usage limit and another eligible account has room. With a queued message and an idle or blocked lead it appears after five minutes, held back while activity is seen. A lead stuck mid-turn with no running step and no activity gets it five minutes after a 30-minute progress report; a running step or moving spinner gets it after two hours without progress.

Press **Restart lead** to start the replacement. The button is disabled while a restart is underway. If it fails, the card says **That restart did not work: <reason>. Try again.** The card closes when the lead moves again or the restart succeeds. You can dismiss it if the lead has ended. A thread's first start keeps the New thread screen and its message if starting fails.

If an earlier delivery remains unsettled, the replacement waits for the original machine to settle it before sending later messages.

Source: `viewer/app/quiet.js:28-35`, `viewer/app/quiet.js:205-220`, `viewer/app/quiet.js:270-329`, `viewer/app/quiet.js:348-373`, `viewer/app/threads.js:1413-1433`, `viewer/app/threads.js:1655-1662`

Open **Archive** in the thread header or on its merged card to see what may need to stop or be preserved. **Confirm archive** moves the thread to Archive immediately. The app stops sending queued messages and keeps their text and available attachments in the archived conversation, with uncertain deliveries marked separately.

Open the archived thread to see what cleanup has confirmed. If the machine is offline, the app keeps trying. If work needs attention, the thread shows what is waiting and where retained work lives. The app can commit ordinary local changes before removing a clean checkout. A file protected after a change of base is not committed: it is copied to a private folder in Wheelchair's own state, and the archived thread names the file and the folder. Reopening the thread does not put it back by itself. A rebase, an unsafe Git state, or an unresolved handoff can keep the checkout in place. The conversation stays readable while cleanup continues.

On an older machine, a lost reply can leave a queued message held. The hub waits for evidence from the original legacy receipt before deciding whether the message was delivered, even after the machine upgrades. If the original message was already acknowledged, a confirmed stop can release its remaining turn hold and allow the replacement to continue.

If **Permission needed** is still open after an update, Wheelchair may be waiting for proof that the dismissal belongs to that card. This can happen even when the prompt has disappeared from the terminal. If the card stays open, use **Restart lead** in **Agents** for an eligible live lead, or use **Restart lead** in the thread once the original lead is confirmed stopped. The waiting messages stay in order and resume on the replacement, subject to any earlier unresolved delivery.

On a package coordinator, the confirmation warns about unfinished members and a missing closing summary. The coordinator stops opening new parts. Members already admitted continue independently. A member whose handoff is unresolved can appear in Archive while its outcome is still pending for the package.

Source: `viewer/pages/thread/lead-status.js:24`, `viewer/app/threads.js:998`, `viewer/app/threads.js:1000`, `protocol/app/coordinator.md:80-84`, `viewer/app/routes.js:1861`, `viewer/pages/thread/archive.js:69`, `viewer/pages/thread/archive.js:35`, `viewer/pages/thread/waiting-bubbles.js:58`

### Can I keep going in the same thread after a merge?

Yes. On the merged card, press **Keep going here** and describe the work. You can also ask in chat and choose whether to keep going here, open a new thread, or leave it. Before merge you can save one next round; it starts when the pull request merges and the lead is ready. The card shows its status and lets you remove it before it starts. You can change your mind until a round begins: the newest choice replaces the earlier one. If you stop a saved round or choose another first, it waits for the next merge. If the pull request closes without merging, the lead asks what to do.

Each round has its own branch, and its own plan when the work needs one. The thread's header, its pinned bar and the thread list name the current round. Chat keeps earlier rounds, and Files groups their documents separately. A new round can include a fix or planning; planning still has its usual approvals. Package parts use follow-up threads instead. Archive tells you about a saved list or next round; neither starts while archived.

Source: `protocol/app/lead.md:76-112`, `protocol/app/cards-lead.md:290-301`, `protocol/app/cards-lead.md:55-62`, `viewer/pages/thread/head.js:82`, `viewer/pages/thread/pins.js:67`, `viewer/pages/threads.js:133`

### What if the lead ends a turn before finishing my request?

If the lead ends a turn with unfinished work, nothing running and no card waiting for you, Wheelchair gives it one private reminder after three minutes. It sends no further reminder until a turn started by something else has completed.

Source: `viewer/app/quiet.js:406-437`

In an ordinary thread, when Wheelchair can confirm the lead received your message or card answer and the lead's turn ends with that work still due, it gives the lead one chance to pick it up. Your queued messages go first, so a stop or a correction wins. An answered question, a decision or agent the lead is waiting on, and work you stopped are left alone. A restarted lead gets the same unfinished requests as background, with the same single chance.

If the app cannot tell whether a saved idea reached the previous lead, the replacement keeps the idea in view and checks what already happened. It can ask whether to continue when those checks leave the next step unclear.

From chat, the lead can answer questions and investigate without making changes.
Before it starts a fix, plan, round or follow-up you asked for in chat, it asks you on a card.
Press **Fix it**, **Plan the fix** or **Open a follow-up**, or type a clear yes in that
card’s text box. A go-ahead in chat prompts the lead to point you to the card or ask which
offer you mean. **Leave it** closes the offer. The lead asks again if the pull request has
since merged or closed.

Source: `protocol/app/lead.md:133`, `protocol/app/lead.md:138`, `protocol/app/lead.md:156`, `protocol/app/lead.md:172`, `protocol/app/lead.md:198`

### How does Wheelchair finish and recover Codex turns?

Supported managed Codex panes use a Stop hook to tell Wheelchair a turn may have ended. Wheelchair saves the notice locally and waits for Codex’s session record to confirm the outcome. If Codex continues working after an initial Stop, the spinner stays on until the turn finishes. A fresh pane can establish its session record from its first verified Stop. Later Stops on the same log can reuse the verified position so earlier turns do not slow down the check.

Queued messages, card answers, saved reviewer reports, **Send now**, and restart context use durable receipts on enrolled Claude, Codex, Antigravity, and Kimi Code leads. OpenRouter/Pi uses its existing delivery path.

In a regular project thread with a live, ready Codex lead and a bound session record, a retained turn can recover a missed ending even if the queue is empty or a receipt owns a buffered draft. On structured Stop panes, Wheelchair can recover success, an ordinary usage limit, or an interruption tied to an accepted delivery receipt. Other terminal failures require the Stop notice. Already-running legacy panes keep their existing notification path.

When a successful turn uses the last of the ordinary quota, waiting messages resume in order after reset or an independent account switch. If an ordinary limit interrupted the turn, Wheelchair queues one `Continue.` ahead of waiting work. A limit recovered from the session record waits for reset. This recovery does not start a live account switch.

Scanner recovery requires an enrolled turn with an existing session record. If a pre-upgrade lead is already stuck, let it exit cleanly and press **Restart lead** to move its waiting queue to a replacement.

Source: `connectors/codex/machine.js:607`, `machine/lib/structured-turns.js:194`, `connectors/codex/stop-evidence.js:94`, `viewer/app/sessions/delivery-gates.js:56-78`, `viewer/app/sessions/queue-retries.js:41-71`, `machine/lib/managed-turns.js:293`, `viewer/pages/thread/lead-status.js:24`

### What if the new lead cannot finish starting?

The **Restart lead** card remains available if a restart fails. It shows the reason and lets you try again. While the restart is underway, the button is disabled.

Source: `viewer/app/quiet.js:270-329`

### Can I take control of a native agent?

Native sessions use the provider’s CLI directly and have no terminal to open. Account login terminals still work as usual. Messages can reach Claude and GPT leads while they are busy; Claude leads can answer while waiting, and GPT answers may show when their work finishes. Antigravity and Kimi queue messages until the current request ends. A saved message can still be waiting for the provider.

You can inspect a running native agent even when the viewer is down. Run this on the agent machine from the Wheelchair checkout. Replace SESSION with the agent session name.

```sh
node machine/native-control.js inspect SESSION
```

Look at `activity.lastEvent` for the last event type and time. `activity.waits` lists current holds. A pending provider receipt means the CLI has yet to confirm an input. Sending another copy can duplicate it. Unacknowledged events are waiting for the machine to collect them. This count excludes messages still queued in the hub. Older runners can return `activity: null`.

On Linux, eligible Codex sessions support a local terminal. If `activity.takeoverSupported` is true, wait for idle or settled work with no pending input, then run the following command.

```sh
node machine/native-control.js takeover SESSION
```

Wheelchair pauses delivery and closes its Codex process before opening the terminal on the same conversation. The terminal uses the original account and a read-only sandbox. Wheelchair tools may be unavailable during manual work. If Codex asks about project trust, decide in the terminal. After leaving the terminal, check the history and queued messages. Use the printed return command to resume. Codex can keep its writer lock for about a minute after exit. If the terminal closes unexpectedly, run inspect and use the current event number with `node machine/native-control.js return SESSION EVENT` only when the state is `manual_ended`.

Source: `viewer/app/follow-through-publication.js:74-75`, `connectors/claude/hub.js:60-71`, `machine/lib/native/reply-due.js:3-4`, `machine/lib/native/runner.js:276-296`, [Local control](../../machine/native-control.js), [runner](../../machine/lib/native/runner.js)

### What if the first lead cannot start?

Your first message stays saved in the thread. The thread shows why it is waiting and says your message will be sent when a lead starts. Follow the card’s instructions, then press **Try again**. If the lead failed to start, use **Restart lead** after fixing the problem. You can keep writing while the lead is waiting.

Source: `viewer/pages/thread/lead-status.js:98`, `viewer/pages/thread/lead-status.js:32-34`, `viewer/app/start-problems.js:140-148`, `viewer/app/threads.js:876-885`
