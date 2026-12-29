# Machines and Windows

A machine is a computer that runs agents, the AI sessions working on your request. You can use multiple machines and choose one for a thread, the conversation and work for a request.

### How do I choose a machine for a thread?

Choose a machine and project on **New thread**. On that screen, choose the machine and a project available on it. The project choices refresh for the selected machine. See [first time setup](../../README.md#first-time) and [installation](../../README.md#install).

Source: `viewer/pages/new.js:581`, `viewer/pages/new.js:588`, `viewer/pages/new.js:646`

### What does the Ready check check?

The Ready check tests whether the thread's provider, the AI service, is left out, the machine service is reachable and current, and the thread's agent program is installed and signed in. The approval card's **Re-check** runs it again; **Start building** also rechecks it.

Source: `viewer/app/ready.js:32`, `viewer/app/ready.js:35`, `viewer/app/ready.js:40`, `viewer/app/ready.js:57`, `viewer/app/ready.js:64`, `viewer/app/ready.js:72`, `protocol/app/cards-lead.md:142`, `protocol/app/cards-lead.md:143`

### Can I use a Mac?

Yes. The installer sets up macOS LaunchAgents for the viewer and machine services. See [macOS setup](../../README.md#on-macos).

Source: `install.sh:41`, `install.sh:377`, `install.sh:411`

### Can I use Windows?

Partly. Wheelchair runs through WSL, a Linux environment on Windows, with Windows interoperation enabled. See [Windows setup](../../README.md#on-windows) for the requirements.

Source: `machine/lib/win-env.js:28`, `machine/lib/win-env.js:91`

### Can agents use Windows apps and project tools?

Partly. The Windows bridge lets an agent run and inspect supported Windows apps and keeps a separate Windows copy of its working project, synchronized with its working copy. Some apps installed through the Microsoft Store hand windows to processes the bridge cannot control. A Windows-side project tool is a tool running on Windows against that copy; it waits for the copy to be ready. See [Windows bridge setup](../../README.md#windows-bridge).

Source: `machine/lib/win-sync.js:84`, `machine/lib/win-apps.js:505`, `protocol/app/worker.md:75`, `protocol/app/worker.md:79`, `machine/lib/win-tool-proxy.js:17`

### Can agents use Docker Desktop on Windows?

Yes, through WSL2 (untested; macOS Docker Desktop is not covered here). Turn on **Docker Desktop → Settings → Resources → WSL Integration** for your WSL2 distribution so `docker` and `docker compose` work natively inside WSL2, and keep repositories under your Linux home folder (`~/...`). Because each thread gets its own separate working copy (a git worktree), two threads running at once can collide on hardcoded ports or container names unless your Compose setup isolates them. You do not need the Windows bridge just for Docker Desktop. See [Docker Desktop on Windows](../../README.md#docker-desktop-on-windows).

Source: `README.md:125`, `README.md:127`, `README.md:128`, `README.md:129`, `README.md:131`, `machine/lib/service/worktrees.js:230`

### How does wheelchair clean up temporary files?

Each session gets its own temporary folder. Wheelchair checks for ended sessions at startup and periodically, then removes their folders after a grace period; files in live sessions are kept except for stale Claude temporary output. It also sweeps stale (24 hours by default) `/tmp/claude-<uid>`, `wc-*`, `*-verifier*`, and `playwright*` leftovers. `WHEELCHAIR_TMP_ROOT`, `WHEELCHAIR_TMP_SWEEP_MS`, and `WHEELCHAIR_TMP_STALE_MS` configure the root and timing; `WHEELCHAIR_BROWSER_WORKERS_DIR` sets the shared browser worker coordination directory.

Source: `machine/service.js:98-102`, `machine/service.js:114`, `machine/lib/service/startup.js:90`, `machine/lib/service/cleanup.js:39`, `machine/lib/service/launch.js:252`, `machine/lib/tmp-cleanup.js:25`, `machine/lib/tmp-cleanup.js:31`, `machine/lib/tmp-cleanup.js:363`, `machine/lib/tmp-cleanup.js:372`, `machine/lib/tmp-cleanup.js:431`, `machine/lib/tmp-cleanup.js:450`, `test-support/browser-workers.js:49`

### What happens to a reusable editor?

A reusable Unity or Godot editor stays open when its session ends, so another agent can reuse it on the same project copy. Before a worker merge or copy retirement, Wheelchair asks the editor it opened to quit normally. A save prompt pauses the merge or cleanup and keeps the files until you answer it. If a Godot game is running, stop it and retry; Wheelchair keeps the copy and does not stop the game. Wheelchair never force-quits a reusable editor, and it doesn't ask one you opened yourself to quit; close that one by hand.

Source: `machine/lib/win-apps.js:441`, `machine/lib/win-apps.js:529`, `machine/lib/win.js:468`, `machine/lib/win.js:523`, `machine/lib/win.js:594`, `protocol/app/worker.md:77`
