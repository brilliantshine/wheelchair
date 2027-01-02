# Handoffs

A handoff lets you pick up a thread on another machine or account using a file and its GitHub branch, the line of saved changes for the work. For a linked issue, you can also [share the handoff through Linear](linear.md#how-do-i-send-a-thread-when-its-linear-issue-is-reassigned).

### When can I export a thread?

You can export when the thread is idle at a stopping point after the idea is confirmed and mapping is finished, after the plan is approved and before you start building, or when work is done and its pull request is still open. A package coordinator can be exported whenever it is quiet and on its branch, even without plan documents. A thread in a package can be handed off on its own. Changes must be committed, meaning saved in Git, and the repository's origin, its source address, must be on GitHub. Multi-repo threads, archived threads, the assistant and project leads cannot be exported. The lead is the agent guiding the thread; other agents include a sub-lead coordinating the build and a mapper examining the project. An aside is a side conversation. Wait if agents or the lead are busy, an aside is open, a root command or cross-project request is waiting, a Run a command card is waiting, starting or running, a file is uploading, a live lead restart or exact-session cleanup is still pending, or a receipt-linked delivery, buffered draft, or turn completion is still unsettled (which can keep export waiting even with a stopped lead and an empty queue). Handoff import advance also waits for the restart to settle. Start, move or leave an open saved list, and remove or start a saved next round, before export. Earlier rounds travel as chat history; their merged plans stay in the repository.

Source: `protocol/app/lead.md:76-78`, `viewer/app/handoff.js:337-352`, `viewer/app/handoff.js:376-383`, `viewer/app/handoff.js:387-407`, `viewer/app/handoff.js:610-621`, `viewer/app/handoff-ops.js:41-59`, `viewer/app/lead-input.js:290-304`

### What travels in a handoff?

The file holds the thread's stage, its point in the workflow, and readable history, along with branch details, lessons saved from the thread and its package links, if any. Export pushes the branch to GitHub; committed code and plan documents travel there. The handoff carries the mockup gallery, designer replies and approval questions. Imported approval questions are read-only and show their recorded status, including pending, withdrawn and replaced questions. If you agreed to a set, the question shows the agreed version. Replies link back to your messages only when those messages travel in the file. If a file from an older wheelchair has agreed mockups that could not be restored, the thread shows a short notice. The file does not contain code, live cards or sessions.

If Archive confirms before an export push starts, the push is skipped. When the push has
already started, Archive keeps the checkout until handoff ownership settles. The archived
thread shows the retained checkout while recovery is pending. A verified export stays
available through Download after Archive.

Source: `viewer/app/handoff.js:181`, `viewer/app/handoff.js:190`, `viewer/app/handoff.js:127`, `viewer/app/handoff.js:142`, `viewer/app/handoff.js:143`, `viewer/app/handoff.js:464-490`, `viewer/app/handoff.js:162-166`, `viewer/app/handoff-ops.js:174-183`, `viewer/app/handoff-ops.js:283`, `viewer/app/chat.js:775`, `viewer/app/handoff-ops.js:191-192`, `viewer/pages/thread/head.js:243-246`, `viewer/app/handoff-groups.js:97`, `viewer/app/handoff-groups.js:110-118`, `viewer/app/handoff.js:427-435`, `viewer/app/handoff-ops.js:466`, `viewer/app/handoff.js:901`

### How do I import a handoff?

Import a handoff from the New thread screen. Choose **Import a handoff** there, then choose a machine, project and file. The project's GitHub origin must match the file, and the branch must contain the exported work and agree with the file's stage; for a package coordinator, the stopping point is `package` rather than a plan stage.

Source: `viewer/pages/new.js:768`, `viewer/pages/new.js:786-808`, `viewer/pages/new.html:63`, `viewer/app/handoff-import.js:61-69`

If you downloaded the attachment from Linear, use the same import screen. Choose the project with the matching GitHub repository and Linear workspace. Sign in as the current assignee. Wheelchair checks the issue and the attachment before claiming the branch. If Wheelchair asks you to connect the workspace, it keeps the file selected for that machine and project on the New thread screen. Choose **Open project Linear settings**, connect the matching workspace, then return and press **Retry import**.

Source: `viewer/pages/new.js:769-803`, `viewer/app/handoff-import.js:11-17`, `viewer/app/handoff-import.js:61-69`, `viewer/app/handoff-import.js:111-117`, `viewer/app/linear-board/actions.js:45-94`, `docs/plans/linear-reassignment-handoff/PLAN.md:112`

### What does “On another machine” mean in a package?

It means that part is not owned by this app on this machine. Its package link stays visible, but the coordinator cannot act on it here. The hub checks GitHub and counts the part as finished once its pull request merges. Parts on another machine do not prevent you from archiving the coordinator.

Source: `viewer/app/packages.js:50-69`, `viewer/app/packages.js:582-585`, `viewer/pages/threads.js:143-153`, `viewer/app/threads.js:1053-1074`, `viewer/app/threads.js:1813-1822`, `viewer/app/threads.js:1827-1835`

### What if I already have the thread?

A manual import opens the existing thread if it is as new as the file. A newer file advances the thread when its branch can fast-forward. Bring diverged branches together before trying again.

Importing the same completed Linear pickup reopens that thread. A newer return can advance the original handed-off thread for the same issue. Wheelchair refuses a stale file or a pickup that conflicts with active local work.

Source: `viewer/app/handoff-import.js:77`, `viewer/app/handoff-import.js:84`, `viewer/app/handoff-import.js:92`

### Can I undo a handoff?

Yes, if nobody has picked it up. The handed-off original is frozen. You can download its
file again or press **Undo hand-off** to continue. If you archived the original, Undo
waits for earlier stops and any cleanup that shares the checkout or other resources
needed to reopen it.

Source: `viewer/app/handoff.js:217-221`, `viewer/app/handoff.js:902`, `viewer/app/handoff-ops.js:150-152`, `viewer/pages/thread/head.js:240`, `viewer/app/handoff-ops.js:480-504`

For a Linear handoff, **Undo hand-off** is available once the source is frozen and the branch can still be taken back. Undo resumes the original thread and makes the old attachment unavailable for pickup while Wheelchair removes it from the issue. You can review a fresh handoff if the issue is still assigned to a teammate. After pickup, the new holder can [send a newer handoff back to your original thread](linear.md#how-do-i-pick-up-a-linear-handoff). A downloaded copy stays with whoever saved it. Workspace members who already have the link may still be able to open it after removal.

Source: `viewer/pages/thread/linear-handoff.js:11`, `viewer/pages/thread/linear-handoff.js:183-196`, `viewer/app/linear-handoffs.js:62-68`, `viewer/app/linear-handoffs.js:198-214`, `viewer/app/linear-handoffs.js:242-249`, `viewer/app/linear-handoff-publication.js:100-132`, `docs/plans/linear-reassignment-handoff/PLAN.md:106-108`, `docs/plans/linear-reassignment-handoff/PLAN.md:115`

### What is the claim commit?

A claim commit leaves the files unchanged and records who holds the work on the Git branch. Import claims it for the recipient, and Undo claims it back for the sender. When taking over a manual handoff by hand, push an empty commit named `handoff: picked up <time>`. Wheelchair confirms a Linear pickup when it verifies the applied-import receipt and the matching Git claim.

Source: `viewer/app/handoff-ops.js:141`, `viewer/app/handoff-ops.js:148`, `machine/lib/service/handoff.js:209`, `machine/lib/service/handoff.js:220-231`
