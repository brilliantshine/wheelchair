# Map: project-lead attachments

Checked against worktree `2653ffcb46a0c1eec1bad5438229a1516372837a`. Detailed flow, evidence, limits and tests: [project-lead attachment runtime](../../maps/project-lead-attachments-runtime.md).

```text
ordinary thread: browser file -> thread-machine upload -> path in queued message -> transcript
project lead:    browser text -> durable queue -> lead start or restart -> transcript
handoff today:   project-scoped action -> attributed text in target lead queue
```

The ordinary upload, ordered draft retry, attachment trailer and rendering are reusable building blocks, but the project-lead composers exclude uploads and upload admission requires a live lead even though a text message can start one (`viewer/pages/thread.js:5920`, `viewer/pages/assistant-popup.js:715`, `viewer/app/routes.js:292`, `viewer/app/project-lead.js:160`). The popup can already display attachment trailers; the full thread page has special-conversation exclusions that must also be considered (`viewer/pages/assistant-popup.js:247`, `viewer/pages/thread.js:2757`).

Queued user messages survive lead replacement; delivered text is recorded in history, but a project-lead restart gives fresh context rather than previous message contents (`viewer/app/sessions.js:1426`, `viewer/app/sessions.js:2740`, `viewer/test/project-lead.test.js:227`). Persisting bytes alone does not make their association discoverable to the replacement lead. Machine files are owned by thread-specific directories and archive controls their lifetime; a path in one conversation is not a file in the target thread (`machine/service.js:864`, `viewer/app/routes.js:1278`, `machine/lib/archive-confirmed.js:552`).

Project-lead actions require a live authorized source and the same canonical machine plus project identity; another machine is not a normal allowed handoff target (`viewer/app/project-lead-actions.js:48`, `viewer/app/project-lead.js:11`). Existing message action moves attributed text only, requires a live target, is rate limited and has uncertain-write retry guidance; file cards instead copy sources from the lead's own clone to its own thread (`viewer/app/assistant-actions.js:122`, `protocol/app/project-lead.md:54`, `machine/service.js:937`). A handoff must account for authorization, byte custody and delivery separately; these facts leave the mechanism to the lead.

Not checked: provider-specific sandbox details beyond Codex, export/import portability, every accessibility state and every archive/retry race. No tests run; relevant existing tests are listed in the runtime map.
