# Remediation 1 — remove-project

Verification attempt 1 (`8c8bdd96ec476cdb1a8dffa99064404469605f7b`):
- `wc-f13730ee60ce-verifier-2` (`claude / claude-opus-5-5`): `VERDICT: PASS`
- `wc-f13730ee60ce-verifier-3` (`gpt / gpt-6.2-sol`): `VERDICT: FAIL`

## Gap list (verbatim from verifier-3)

- `GAP: §3 Project serialization — Rare path: A stub card and a handoff import for the same thread can deadlock. The card holds the parent thread lock while waiting for the project lock, and the import holds the project lock while waiting for the parent thread lock. In an isolated Hub reproduction, the card, import, and subsequent project removal all stayed pending after the test released its barrier.` → **Accepted Risk** (`verification-1` in `PLAN.md` per `realism.md`: sub-second race between two actors on the exact same thread).
- `GAP: §3 Archive failure status — Removing a project with an active thread on an unregistered machine returns a generic 409. The plan calls for 502 with a machine-reachability message when every archive failure is due to the machine being unavailable. The isolated request returned failed[0].reason: "unknown machine: remote" and failed[0].status: 404.` → **R1-1** (must-fix).
- `GAP: §7 Archive failure feedback — The confirmation tells the user to resolve the problems but omits the affected thread and the reason. I reproduced a 409 where the API identified “Fix the import” and “rebase in progress” while the inline alert showed only the generic message.` → **R1-2** (must-fix).
- `GAP: §7 Desktop Settings mockup / Desktop confirmation mockup / Phone confirmation mockup` — Project tools (`#project-tools`) is an existing out-of-scope component taller than the mockup's compact placeholder; Spec §7 places Remove project below `#project-tools` without changing `#project-tools`. Documented explicitly in `COMPLETION.md` Deviations; no code change to `#project-tools`.

## Tasks

### R1-1 — Treat unregistered/unknown machine archive failures as 502 unreachable (GPT, standard)
- **Ownership boundary:** `viewer/app/routes.js`, `viewer/test/app-remove-project.test.js`
- **Objective:** In `viewer/app/routes.js:230` (`removeProject`), classify `item.status === 404 && /^unknown machine:/i.test(item.reason || '')` as machine unreachability alongside `502`/`504`, so removing a project whose active threads live on a removed/unregistered machine returns HTTP `502` with the machine-reachability message and leaves `disconnected_projects` / `saved_dirs` untouched. Add a test in `viewer/test/app-remove-project.test.js` covering an active thread on an unregistered machine returning `502`.
- **Validation:** `node --test viewer/test/app-remove-project.test.js viewer/test/app-new-thread.test.js viewer/test/project-lead.test.js viewer/test/app-settings.test.js viewer/test/app-handoff-import.test.js viewer/test/app-handoff-ops.test.js machine/test/name-guard.test.js`

### R1-2 — Show failed thread titles and reasons in inline Remove error alert (Claude, standard)
- **Ownership boundary:** `viewer/pages/projects.js`, `viewer/test/app-remove-project.spec.js`
- **Objective:** In `viewer/pages/projects.js` (`removeProject`), when `POST /projects/remove` returns a non-OK response whose JSON body includes a non-empty `failed` array (`[{ id, title, reason }]`), include each affected thread's title (or id) and reason in the inline `role="alert"` error message alongside `body.error` (for example: `"${base} ${details}"` where `details` lists `"Fix the import: rebase in progress"`). Add a Playwright test in `viewer/test/app-remove-project.spec.js` verifying that a `409` archive conflict shows both the server's message and the affected thread title and reason in the `role="alert"` element.
- **Validation:** `npm --prefix viewer run test:browser -- test/app-remove-project.spec.js`
