# Handoffs

A handoff lets you pick up a thread on another machine or account using a file and its GitHub branch, the line of saved changes for the work.

### When can I export a thread?

You can export when the thread is idle at a stopping point after the idea is confirmed and mapping is finished, after the plan is approved, or when work is done. A package coordinator can be exported whenever it is quiet and on its branch, even without plan documents. A thread in a package can be handed off on its own. Changes must be committed, meaning saved in Git, and the repository's origin, its source address, must be on GitHub. Multi-repo threads, archived threads, the assistant and project leads cannot be exported. The lead is the agent guiding the thread; other agents include a sub-lead coordinating the build and a mapper examining the project. An aside is a side conversation. Wait if agents or the lead are busy, an aside is open, a root command or cross-project request is waiting, a Run a command card is waiting, starting or running, a file is uploading, a live lead restart or exact-session cleanup is still pending, or a receipt-linked delivery, buffered draft, or turn completion is still unsettled (which can keep export waiting even with a stopped lead and an empty queue). Handoff import advance also waits for the restart to settle. A finished thread's pull request must still be open. Start, move or leave an open saved list, and remove or start a saved next round, before export. Earlier rounds travel as chat history; their merged plans stay in the repository.

Source: `protocol/app/lead.md:74-76`, `viewer/app/handoff-ops.js:29`, `viewer/app/handoff.js:322`, `viewer/app/handoff.js:353`, `viewer/app/handoff.js:381`, `viewer/app/handoff.js:192`, `viewer/app/handoff.js:318`, `viewer/app/handoff.js:319`, `viewer/app/handoff.js:323`, `viewer/app/handoff.js:327`, `viewer/app/handoff.js:328`, `viewer/app/handoff.js:357`, `viewer/app/handoff.js:365`, `viewer/app/handoff.js:374`, `viewer/app/handoff.js:376`, `viewer/app/handoff.js:381`, `viewer/app/handoff.js:395`, `viewer/app/lead-input.js:292-306`

### What travels in a handoff?

The file holds the thread's stage, its point in the workflow, and readable history, along with branch details, lessons saved from the thread and its package links, if any. Export pushes the branch to GitHub; committed code and plan documents travel there. The handoff carries the mockup gallery, designer replies and approval questions. Imported approval questions are read-only and show their recorded status, including pending, withdrawn and replaced questions. If you agreed to a set, the question shows the agreed version. Replies link back to your messages only when those messages travel in the file. If a file from an older wheelchair has agreed mockups that could not be restored, the thread shows a short notice. The file does not contain code, live cards or sessions.

If Archive confirms before an export push starts, the push is skipped. When the push has
already started, Archive keeps the checkout until handoff ownership settles. The archived
thread shows the retained checkout while recovery is pending. A verified export stays
available through Download after Archive.

Source: `viewer/app/handoff.js:161`, `viewer/app/handoff.js:170`, `viewer/app/handoff.js:116`, `viewer/app/handoff.js:131`, `viewer/app/handoff.js:132`, `viewer/app/handoff.js:434-447`, `viewer/app/handoff.js:151-155`, `viewer/app/handoff-ops.js:133-142`, `viewer/app/handoff-ops.js:187`, `viewer/app/chat.js:770`, `viewer/app/handoff-ops.js:150-151`, `viewer/pages/thread.js:1932-1935`, `viewer/app/handoff-groups.js:97`, `viewer/app/handoff-groups.js:110-118`, `viewer/app/handoff.js:412`, `viewer/app/handoff-ops.js:351`, `viewer/app/handoff.js:565`

### How do I import a handoff?

Import a handoff from the New thread screen. Choose **Import a handoff** there, then choose a machine, project and file. The project's GitHub origin must match the file, and the branch must contain the exported work and agree with the file's stage; for a package coordinator, the stopping point is `package` rather than a plan stage.

Source: `viewer/pages/new.js:1006`, `viewer/pages/new.js:1012`, `viewer/pages/new.html:53`, `viewer/app/handoff-import.js:43`, `viewer/app/handoff-import.js:44`, `viewer/app/handoff-import.js:45`

### What does “On another machine” mean in a package?

It means that part is not owned by this app on this machine. Its package link stays visible, but the coordinator cannot act on it here. The hub checks GitHub and counts the part as finished once its pull request merges. Parts on another machine do not prevent you from archiving the coordinator.

Source: `viewer/app/packages.js:48-67`, `viewer/app/packages.js:580-583`, `viewer/pages/threads.js:143-153`, `viewer/app/threads.js:835-856`, `viewer/app/threads.js:1623-1632`, `viewer/app/threads.js:1637-1645`

### What if I already have the thread?

Import never creates a duplicate: it opens the existing thread if it is as new or newer, advances it if the file is newer, and leaves it unchanged if both have moved on separately. Bring diverged branches together yourself before trying again.

Source: `viewer/app/handoff-import.js:54`, `viewer/app/handoff-import.js:60`, `viewer/app/handoff-import.js:68`

### Can I undo a handoff?

Yes, if nobody has picked it up. The handed-off original is frozen. You can download its
file again or press **Undo hand-off** to continue. If you archived the original, Undo
waits for earlier stops and any cleanup that shares the checkout or other resources
needed to reopen it.

Source: `viewer/app/handoff.js:194`, `viewer/app/handoff.js:197`, `viewer/app/handoff.js:568`, `viewer/app/handoff-ops.js:127`, `viewer/pages/thread.js:1929`, `viewer/app/handoff-ops.js:384`

### What is the claim commit?

A claim commit is an empty Git save that Import or Undo pushes to the branch to show who holds the work. If you take the branch by hand without wheelchair, push an empty commit named `handoff: picked up <time>` too.

Source: `viewer/app/handoff-ops.js:115`, `viewer/app/handoff-ops.js:121`, `machine/service.js:7958`, `machine/service.js:7967-7978`
