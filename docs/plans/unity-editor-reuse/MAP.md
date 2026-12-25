# Unity Editor reuse: current behavior

See [Unity Editor session lifecycle](../../maps/unity-editor-lifecycle.md) for the checked flow and evidence.

```text
copy reconciled -> CLI starts MCP -> agent opens Editor -> agent selects copy
                                             |
                                  session stop -> tracked app termination
```

The present order does not guarantee an Editor exists before MCP connects: Unity bypasses the ready-file proxy, and opening and selection are instructions to the agent after launch (`machine/lib/win-tool-wrap.js:11`, `machine/service.js:3178`, `machine/lib/win-prompt.js:12`). Exact-copy selection is also a prompt requirement, rather than a machine-enforced match (`machine/lib/win-prompt.js:14`). The optional live test normalizes slashes, trailing separators and case when checking instance paths, but does not select an instance (`machine/test/windows-live.js:104`).

Cleanup is scoped to tracked apps belonging to the session; a stop response reports termination requests, while app closure is recorded separately on wrapper close (`machine/lib/win-apps.js:293`, `machine/lib/win-apps.js:365`). Any reuse across sessions therefore needs explicit ownership and closure evidence beyond that response. Copy cleanup and final reconciliation have separate session, worktree and archive paths (`machine/lib/win.js:313`, `machine/lib/win.js:331`, `machine/lib/win.js:355`).

Related older maps [project tools](../../maps/project-tools.md) and [Windows stdio go-between](../../maps/windows-stdio-gobetween.md) have changes in their covered files since their checked commits; their old line references should not be treated as current without rechecking. This map traces the Unity-specific portions at the current commit.

Not checked: Unity package or external server internals, live Unity, and provider-specific MCP connection timing.
