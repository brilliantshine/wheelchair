# R3c — Guide provider wording and Source line remap

## Changes

- `docs/guide/agents-and-models.md`: remapped the restart eligibility citation, updated the model-choice wording for cross-provider account handoff, and cited the ladder fallback call.
- `docs/guide/threads.md`: accepted the remapped agent-tree citation.

## Remap flags

| Old reference | New reference | Current cited line text |
|---|---|---|
| `viewer/pages/agents.js:459` | `viewer/pages/agents.js:486` | `if (selected.name === lead.session.name && selected.live && !lead.archived && lead.restart_eligible === true) {` |
| `viewer/pages/agents.js:312` | `viewer/pages/agents.js:312` | `const shown = new Set(allNodes.filter(n => !isInternal(n)).filter(n => n.name === lead.session.name || showFinished || keeps(n)).map(n => n.name));` |

The old lines were checked in commit `e878f73c9e67f877cf34c941e672cb94e66b79bf`: line 459 gates the restart control to the selected eligible live lead; line 312 includes the lead in the shown tree. Current line 312 still states that tree behavior, using the lead's name for the comparison.

## Validation

Dry run before writing:

```text
$ python3 -I /tmp/wc-1000/4ee9f620c8db/succ/remap.py . e878f73c9e67f877cf34c941e672cb94e66b79bf
{'checked': 68, 'moved': 8, 'unchanged': 58, 'flagged': 2}
FLAG docs/guide/agents-and-models.md:19 `viewer/pages/agents.js:459`
FLAG docs/guide/threads.md:80 `viewer/pages/agents.js:312`
```

Write run and guide diff stat:

```text
$ python3 -I /tmp/wc-1000/4ee9f620c8db/succ/remap.py . e878f73c9e67f877cf34c941e672cb94e66b79bf --write
{'checked': 68, 'moved': 8, 'unchanged': 58, 'flagged': 2}
FLAG docs/guide/agents-and-models.md:19 `viewer/pages/agents.js:459`
FLAG docs/guide/threads.md:80 `viewer/pages/agents.js:312`
$ git diff --stat docs/guide
docs/guide/agents-and-models.md | 8 ++++----
docs/guide/threads.md           | 2 +-
2 files changed, 5 insertions(+), 5 deletions(-)
```

Dry run after writing:

```text
$ python3 -I /tmp/wc-1000/4ee9f620c8db/succ/remap.py . e878f73c9e67f877cf34c941e672cb94e66b79bf
{'checked': 48, 'moved': 0, 'unchanged': 48, 'flagged': 0}
```

Non-Source guide diff check:

```text
$ git diff docs/guide | grep '^[-+]' | grep -v 'Source:' | grep -v '^[-+][-+]'
-The app chooses a model using the job's tier, provider order and available accounts on the thread's machine. A tier is a model level: **Light**, **Standard**, **Heavy** or **Critical**. Settings maps models to tiers and sets role preferences; the thread lead stays with its chosen provider.
+The app chooses a model using the job's tier, provider order and available accounts on the thread's machine. A tier is a model level: **Light**, **Standard**, **Heavy** or **Critical**. Settings maps models to tiers and sets role preferences; the thread lead stays with its chosen provider, except when an account handoff moves the lead to another provider because no account for the current one has room (see the handoff answer above).
```

| Numbered test in brief | Test name | File:line |
|---|---|---|
| None specified | Not applicable | Not applicable |

## Implemented behavior references

- Guide handoff exception wording: `docs/guide/agents-and-models.md:55`.
- Ladder fallback call: `viewer/app/succession-policy.js:59`.
- Restart eligibility reference: `docs/guide/agents-and-models.md:19`.
- Agent tree reference: `docs/guide/threads.md:80`.

## Choices

none
