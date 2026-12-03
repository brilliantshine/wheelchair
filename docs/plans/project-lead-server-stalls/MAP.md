# Map: Project Lead server stalls

Checked against `36d36010fa707ba6c8a6d412af6474cf1663c595` (origin/main and this checkout). The detailed flow and file coverage are in [Project Lead server runtime](../../maps/project-lead-server-runtime.md).

```text
Project Lead read -> build outside-data policy -> list every visible thread under its lock
  -> filter and clean project rows -> optional locked chat -> response
user message -> Project Lead lock -> enqueue -> machine start or restart -> response
chat poll -> same lock -> sequential transcript reads for every lead session
```

- A scoped `threads` or `thread` action waits for `listThreads` to acquire every visible thread's lock before filtering by project. One busy unrelated thread can delay it (`viewer/app/assistant-actions.js:46`, `viewer/app/routes.js:875`, `viewer/app/hub.js:167`). This is an inferred wait path, not a measured production stall.
- Redaction recursively scans strings and keys against identifiers and URLs assembled from other threads, and is applied to full thread records, summaries and chat; needs and status consume the cleaned record (`viewer/app/project-lead-actions.js:20`, `viewer/app/project-lead-actions.js:47`, `viewer/app/assistant-actions.js:48`). Board actions share the policy construction (`viewer/app/project-lead-actions.js:75`).
- A first or restart message holds the Project Lead thread lock across enqueue and session startup; machine events, chat and other operations need the same lock (`viewer/app/routes.js:1089`, `viewer/app/project-lead.js:118`, `viewer/app/hub.js:167`, `viewer/app/hub.js:226`). Dead-session polling visits thread locks sequentially; queue retry uses concurrent per-thread locks (`viewer/app/sessions.js:1029`, `viewer/app/sessions.js:1114`).
- Secondary scope: chat reads every lead transcript sequentially while holding that lock, even ended sessions; Project Lead threads cannot be archived. Cache hits still contact the machine, while failed reads can use cached parsed items (`viewer/app/chat.js:45`, `viewer/app/chat.js:129`, `viewer/app/hub.js:403`, `viewer/app/threads.js:357`).
- Existing tests cover isolation and redaction, first sends and restart, assistant reads, transcript cache and status locking (`viewer/test/project-lead.test.js:332`, `viewer/test/project-lead.test.js:403`, `viewer/test/assistant.test.js:343`, `viewer/test/app-chat.test.js:371`, `viewer/test/app-thread-list.test.js:88`).

Not checked: live latency or production thread counts, all machine timeouts and connector parsers, board internals, or tests outside the four requested suites.
