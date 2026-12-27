# Map: native launch admission

Checked against: `67e9d155ef18c1473734953baa72fa16e867e0b7` (worktree HEAD before mapping; origin/main was not freshly fetched). Files covered: `machine/lib/native/selection.js`, `machine/lib/native/documents.js`, `machine/lib/native/edit.js`, `machine/lib/native/check.js`, `machine/lib/native/lead.js`, `machine/service.js`, `viewer/app/machine-client.js`.

```text
machine.json -> local native policy -> launch preflight -> checkout and parent checks
                                                          | fail
                                                         409
 -> role profile -> provider version / sandbox setup -> native runner
                       | fail
                      422 or sandbox failure
```

When `native_runtime` is absent the policy parser returns the supplied options unchanged. A configured object turns its listed projects into required native projects, parses capability flags, and validates their dependencies at startup (`machine/lib/native/selection.js:308-335,340-395`). A required native parent retains the pin for its descendants (`selection.js:240-253`). The hub uses a dedicated native endpoint for pinned requests so an old machine returns a refusal instead of interpreting the request as an unpinned terminal launch (`viewer/app/machine-client.js:73-100`).

`select` binds provider and role to the enrolled project, live native parent, parent instance, and checkout; group launches additionally require the one locally configured ordered member list (`machine/lib/native/selection.js:138-180`). Documents and sandbox worker edits recheck the list and workspace separately (`machine/lib/native/documents.js:27-38,218-232`, `machine/lib/native/edit.js:38-53`). Group comparisons intentionally exclude base-branch changes while binding ID, primary, alias and path (`machine/lib/native/selection.js:51-78`, `machine/lib/native/documents.js:13-24`).

Stream/ACP comparison workers and verifiers require the Linux Bubblewrap check profile (`machine/lib/native/selection.js:81-92`, `machine/lib/native/lead.js:400-421`). Its check environment reconstructs the pinned Git tree, isolates network and user namespaces, drops capabilities and clears environment; it is not the host checkout and lacks host credentials and dependencies (`machine/lib/native/check.js:3-16,39-50,110-143`). Codex uses separate native permission profiles (`connectors/codex/native.js:7-32`).

The factory enforces provider version floors; launch currently reports an unsupported native configuration rather than the required version (`connectors/codex/native.js:9`, `connectors/native-stream.js:9`, `machine/lib/native/lead.js:341,483-490`). The plan-specific map has the current floor list and admission matrix: [terminal-free-gaps](../plans/terminal-free-gaps/MAP.md).

## Not checked

The origin ref was not fetched because the mapper's `wc.js git fetch` had no session token. This focused map does not trace all hub retries, transport conversion, terminal permissions, or provider tool loading.
