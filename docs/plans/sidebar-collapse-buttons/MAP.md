# Map: sidebar collapse buttons

Checked against: `1954d23b63506510e9392cb692b10ad3dae3c185` (origin/main and worktree HEAD). Files covered: see [thread sidebar collapse](../../maps/thread-sidebar-collapse.md).

```text
load thread -> restore collapse preferences -> draw desktop sidebars
            -> toggle -> update shell class, button state and browser storage
            -> aside / special thread / narrow viewport changes the layout
```

The buttons live inside the panels they collapse and control shell classes, accessible names, expanded state and browser-local preferences (`viewer/pages/thread.html:23`, `viewer/pages/thread.html:66`, `viewer/pages/thread.js:69`). Their 44px rails hide the list resize handle and panel contents; restoring the list retains its separately saved width (`viewer/pages/thread.css:525`, `viewer/pages/threads.js:366`).

An aside temporarily overrides right collapse and hides its button; assistant and project-lead threads hide the right sidebar entirely. The floating assistant control also depends on the collapse class, aside and special-thread state (`viewer/pages/thread.css:531`, `viewer/pages/thread.css:567`, `viewer/pages/assistant-popup.css:7`). Below 900px both sidebars disappear and Files uses a header sheet; 900–1099px has a distinct grid and list-width clamp (`viewer/pages/app.css:173`, `viewer/pages/app.css:204`, `viewer/pages/thread.js:866`).

Existing layout tests exercise left collapse and resize, narrow layout and 1099px width; no direct right-collapse or collapse-preference assertions were found in the browser spec search (`viewer/test/app-ui.spec.js:43`, `viewer/test/app-ui.spec.js:182`). More detail and related tests are in the linked map.

Not checked: server-side thread data and file discovery, other pages' layout, and browser test execution.
