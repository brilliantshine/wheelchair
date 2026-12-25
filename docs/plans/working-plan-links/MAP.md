# Map: plan links in agent chat

Checked against c790a1b456e3250c418f1e6053ce748a0f80d122.

```
agent Markdown -> chat renderer -> browser link
                                  |
                                  v
                      thread document page -> authenticated thread lookup -> document read
```

- Chat Markdown builds DOM nodes from untrusted text; it accepts HTTP(S) and scheme-less links, rejects controls, backslashes, schemes and protocol-relative URLs, and assigns the accepted href directly (viewer/pages/md.js:3, viewer/pages/md.js:18, viewer/pages/md.js:59). Thus the reported absolute filesystem path becomes a root-relative browser URL, not a document lookup. The thread page and assistant popup both use this renderer, including inline card consequences (viewer/pages/thread.js:1153, viewer/pages/thread.js:3120, viewer/pages/thread.js:5337, viewer/pages/assistant-popup.js:805, viewer/pages/assistant-popup.js:1010). Its visible-text extraction also traverses the renderer (viewer/pages/md.js:350).
- The in-app document URL carries an explicit thread ID and filename; the document page accepts only MAP.md, IDEA.md and PLAN.md, loads thread chat then the document API, and displays missing or failed states (viewer/pages/doc.js:3, viewer/pages/doc.js:44). Within a document, only those same relative filenames resolve to that thread; HTTP(S) stays external, absolute and other relative paths are inert (viewer/pages/doc.js:25). Thread sidebar and question cards already construct document links with the thread ID (viewer/pages/thread.js:2196, viewer/pages/thread.js:5302); the popup uses its conversation's thread (viewer/pages/assistant-popup.js:1006).
- The API first resolves the requested thread, validates its slug and filename, then selects remote, archived or live reads (viewer/app/routes.js:1485). Live reads use the primary worktree and thread slug, check regular file, size and realpath containment (viewer/app/documents.js:14); archived listing uses retained checkout or saved branch, and remote listing uses a cache (viewer/app/documents.js:54). Browser pages and API are behind the existing remember-cookie boundary (viewer/AGENTS.md, Boundaries). Preserve that boundary; a link must not become an arbitrary machine-file read.
- A worktree contains earlier plans too; the thread's own slug is determined from a newly created plan directory, not simply any path inside its checkout (viewer/app/views.js:100). A path's slug alone or the current chat alone cannot prove a cross-thread target: duplicate slugs, shared checkout contents, archived or remote threads and missing targets need an explicit safe binding and a clear ambiguous/unavailable outcome. The reported `docs/plans/thread-6797facb6cb2/PLAN.md` suffix is evidence of a requested document, not proof of an ID-to-thread mapping. Avoid silently opening the current thread's similarly named document.
- Existing legacy forms include filesystem absolute paths and relative Markdown links accepted by chat (viewer/pages/md.js:18); the older separate document viewer uses /wheelchair/docs and /wheelchair/doc (viewer/server.js:5, viewer/server.js:2238). The lead protocol says the three plan documents are one click from the thread and need not be pasted (protocol/app/lead.md:396); it does not establish a chat link format there. Repo law requires updating user guidance when behavior changes (CONTRIBUTING.md:42).

## Focused verification

- `npm --prefix viewer test -- app-hub.test.js` and `npm --prefix viewer test -- app-remote-plan.test.js`: document API, allowlist and remote behavior (viewer/test/app-hub.test.js:1017, viewer/test/app-remote-plan.test.js:24).
- `npm --prefix viewer run test:browser -- app-doc.spec.js app-threads.spec.js`: document links, missing states and thread surfaces (viewer/test/app-doc.spec.js:66, viewer/test/app-doc.spec.js:96, viewer/test/app-threads.spec.js:1008). Add focused cases for old and new chat links, both chat surfaces, correct and ambiguous thread binding, unavailable documents, external links and unsafe paths.
- `npm --prefix viewer test -- protocol-rules.test.js` if protocol guidance changes (protocol/AGENTS.md, Tests).

Not checked: all historic transcript link spellings, exact authentication implementation, remote transport internals, other chat consumers, and uniqueness or lookup guarantees across projects and archived threads. The reported message itself was not available; its path suffix comes from the brief. No tests were run for this mapping.
