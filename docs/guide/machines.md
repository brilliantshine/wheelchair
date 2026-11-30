# Machines and Windows

A machine is a computer that runs agents, the AI sessions working on your request. You can use multiple machines and choose one for a thread, the conversation and work for a request.

### How do I choose a machine for a thread?

On **New thread**, choose the machine and a project available on it. The project choices refresh for the selected machine. See [first time setup](../../README.md#first-time) and [installation](../../README.md#install).

Source: `viewer/pages/new.js:511`, `viewer/pages/new.js:518`, `viewer/pages/new.js:560`

### What does the Ready check check?

The Ready check tests whether the thread's provider, the AI service, is left out, the machine service is reachable and current, and the thread's agent program is installed and signed in. The approval card's **Re-check** runs it again; **Start building** also rechecks it.

Source: `viewer/app/ready.js:32`, `viewer/app/ready.js:35`, `viewer/app/ready.js:40`, `viewer/app/ready.js:47`, `viewer/app/ready.js:55`, `viewer/app/ready.js:62`, `protocol/app/cards-lead.md:79`

### Can I use a Mac?

Yes. The installer sets up macOS LaunchAgents for the viewer and machine services. See [macOS setup](../../README.md#on-macos).

Source: `install.sh:40`, `install.sh:375`, `install.sh:409`

### Can I use Windows?

Partly. Wheelchair runs through WSL, a Linux environment on Windows, with Windows interoperation enabled. See [Windows setup](../../README.md#on-windows) for the requirements.

Source: `machine/lib/win-env.js:28`, `machine/lib/win-env.js:91`

### Can agents use Windows apps and project tools?

Partly. The Windows bridge lets an agent run and inspect supported Windows apps and keeps a separate Windows copy of its working project, synchronized with its working copy. Some Store apps hand windows to processes the bridge cannot control. A Windows-side project tool is a tool running on Windows against that copy; it waits for the copy to be ready. See [Windows bridge setup](../../README.md#windows-bridge).

Source: `machine/AGENTS.md:30`, `machine/AGENTS.md:35`, `protocol/app/worker.md:54`, `protocol/app/worker.md:56`, `machine/lib/tool-bridge.js:25`, `machine/lib/win-tool-proxy.js:119`
