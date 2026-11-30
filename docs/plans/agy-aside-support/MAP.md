# Map: Antigravity aside support

Checked against `6350ecf14d5b58e701cfa31144840ce57ad739b4` (origin/main and worktree HEAD); installed `agy` 1.5.20 help inspected. Detailed source pointers and test locations: [aside turn flow](../../maps/aside-turn-flow.md).

```text
select lead text -> capture Antigravity parent -> isolated aside turn -> save aside id
  -> resume aside for follow-ups -> close or send a line to the lead
```

Today Antigravity is rejected because its manifest declares aside false; capability also drives the hub's `asideFork` flag (`connectors/agy/manifest.js:20`, `viewer/app/providers.js:4`, `viewer/app/asides.js:41`). The lead's ID and source transcript are bound by the Stop hook, but only the ID propagates to the hub's aside request (`connectors/agy/machine.js:198`, `viewer/app/sessions.js:736`, `viewer/app/asides.js:112`).

Installed CLI help exposes resume but no fork or clone. The captured headless invocation uses the interactive conversation's same ID, so resuming that parent would not provide the existing aside isolation; a separate conversation needs context supplied explicitly (`machine/test/fixtures/agy/aside.json:1`, `machine/test/fixtures/agy/stop.json:4`). The existing request carries the selected quote, not the parent transcript (`viewer/app/asides.js:28`, `viewer/app/asides.js:112`). Help does not establish read-only filesystem enforcement: sandbox is described as terminal restrictions, and a plan-mode capture returned success despite a denied command and empty response (`machine/test/fixtures/agy/help.txt:26`, `machine/test/fixtures/agy/plan-output.json.txt:1`).

Not checked: undocumented CLI or ACP interfaces, live model execution on 1.5.20, OS sandbox guarantees, or all browser interactions. Existing general maps have changed since their checked commits; only the aside-related paths rechecked in the linked map are current.
