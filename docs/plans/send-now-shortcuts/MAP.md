# Map: Send now shortcuts

Checked against: `36d36010fa707ba6c8a6d412af6474cf1663c595` (origin/main and worktree HEAD). Current code flow and tests: [send-now-delivery](../../maps/send-now-delivery.md). Older overlapping maps changed since their checked commits; the focused map rechecks the paths relevant here.

```text
queued user message -> Send now -> hub skips idle gate -> same submit payload
  -> machine paste + Enter -> CLI input -> hub marks sent and starts turn record
```

The hub does not tell the machine that this is a mid-turn submission (`viewer/app/sessions.js:615`, `viewer/app/sessions.js:632`, `machine/service.js:2902`). The machine uses Enter for every connector (`machine/service.js:1639`). Agy's busy baseline counts as accepted even if the CLI only queued the input (`connectors/agy/machine.js:210`); Claude and Codex lack acceptance checks (`machine/service.js:1656`, `connectors/claude/machine.js:92`, `connectors/codex/machine.js:194`). Success also replaces the hub's current turn start timestamp (`viewer/app/sessions.js:653`). These are material boundaries for a true mid-turn delivery and for its confirmation.

## Shortcut evidence

- Claude: [official Claude Code documentation](https://code.claude.com/docs/en/how-claude-code-works) says typing and Enter during tool calls queues input for the next step within the turn; Esc interrupts. It does not establish immediate delivery during every kind of work.
- Codex: [OpenAI's Codex issue](https://github.com/openai/codex/issues/10027) records Enter as steer and Tab as queue when steer is enabled, but documents an older version and a historical feature flag. The installed `codex --version` reports 0.172.0; its actual mode and behavior have not been established. Confirm against that version and its configuration before relying on Enter.
- Antigravity: [official keybinding documentation](https://antigravity.google/docs/cli/using) says Enter submits and bindings are customizable, but does not establish mid-turn semantics. A [third-party reference](https://mauv.is/agent/) reports default queue on Enter and Alt+M for immediate steering in 1.5.18; installed `agy --version` reports 1.5.22. Treat Alt+M and its configuration dependency as unverified until confirmed on the installed CLI or authoritative source. Existing fixtures distinguish idle, working and pasted input (`machine/test/agy-submit-recovery.test.js:10`).

Installed Claude reports 2.1.335. Version commands and documentation are read-only evidence, not a live terminal test. No user confirmation of effective custom bindings or behavior was obtained. In particular, neither a successful tmux command nor the existing agy busy verdict proves the model received a steer.

Not checked: live interactive CLI behavior, effective user keybindings, other CLI versions, or all race and transcript cases.
