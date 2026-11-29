# T1b report

## Changes and claimed file state

- `viewer/app/settings.js`: detect the settings function directly for project admission.
- `viewer/app/project-lead.js`: return the updated existing lead from the thread lock.
- `viewer/test/app-remove-project.test.js`: retain unit coverage and add isolated server and real Hub coverage for removal, persistence, leads, filtering, reconnection and admission gates.
- `docs/plans/remove-project/reports/T1b.md`: this report.

The concurrent removal lock is exercised directly against a real Hub, rather than over HTTP, because the isolated server runs in a separate process. The existing `ensure` contract returns 404 for a disconnected project; the test asserts that existing behavior.

## Validation

`node --test viewer/test/app-remove-project.test.js`

```text
exit 0
✔ canonical identity and normalized disconnected settings (2.57773ms)
✔ removal validates and checks freshness without changing state (1.117756ms)
✔ removal archives matching threads and preserves other machines (1.745931ms)
✔ archive failures leave settings untouched (0.38883ms)
✔ live count excludes hidden leads and includes them when enabled (0.636185ms)
✔ pending and rebase archives report conflicts without disconnecting (0.779768ms)
✔ in-flight removal and disconnected project gates refuse admission (0.39996ms)
✔ assistant visibility hides only disconnected project leads (0.310858ms)
✔ HTTP removal validates, checks freshness, archives and preserves project data (587.416477ms)
✔ HTTP filtering and saved directory reconnect are scoped to a machine (405.370145ms)
✔ real Hub admission gates and existing lead return updated state (88.102451ms)
✔ settings admission accepts minimal state and HTTP normalizes disconnected projects (118.773057ms)
✔ removal stops every matching lead and retries pending stops after reconnect (558.213858ms)
✔ real Hub removal lock and archive failures leave settings intact (318.189498ms)
ℹ tests 14
ℹ suites 0
ℹ pass 14
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 2153.551934
```

`node --test viewer/test/app-remove-project.test.js viewer/test/app-new-thread.test.js viewer/test/project-lead.test.js viewer/test/app-settings.test.js viewer/test/app-handoff-import.test.js viewer/test/app-handoff-ops.test.js machine/test/name-guard.test.js`

```text
exit 0
✔ detector recognizes name checks across lines (5.870166ms)
✔ tool names do not dispatch outside connectors (200.002191ms)
✔ validates input before inspecting and reports invalid JSON (2.221512ms)
✔ opens an existing thread on its own machine and project (1.245819ms)
✔ rejects a mismatched repository and missing branch (0.545252ms)
✔ saved undo opens without inspecting or running it (0.484422ms)
✔ checks the file stage at the exported head (0.529862ms)
✔ opens older and diverged files without changing the thread (0.948378ms)
✔ refuses advancing a busy thread (0.650845ms)
✔ refuses an advanced remote tip (0.386509ms)
✔ Create claims in order, persists history, and restarts outside the lock (41.974173ms)
✔ imports of one ID serialize into Create then Open (13.568065ms)
✔ Create refuses occupied machine, checked out and divergent branches (19.960314ms)
✔ moved claim abandons the Create record (8.700877ms)
✔ saved Create and Advance validate first and resume without the route inspection (18.295924ms)
✔ raw route rejects oversized bodies before invoking import (1.673779ms)
✔ invalid file shapes fail before any machine handoff call (21.670323ms)
✔ repository and branch failures precede creating a record (27.935033ms)
✔ Advance reopens retained and absent worktrees and retracts prior cards (21.363647ms)
✔ busy Advance preserves imported state, cards and pins; ended worker queue does not block (39.464135ms)
✔ own cancelled tip schedules revoke after releasing the lock and Open shows waiting note (9.600133ms)
✔ handed-off thread with unchanged tip offers Undo and passes retained checkout and fallback (7.058324ms)
✔ dirty Advance refuses before claim and preserves prior imported content (9.65069ms)
✔ HTTP import returns 413 for an oversized file without recording a thread (154.748926ms)
✔ invalid picker project returns the createThread sentence (5.721919ms)
✔ Advance stops an idle live lead before restarting (12.997266ms)
✔ Create starts a real imported lead with import context (295.532773ms)
✔ same-head archived thread opens unchanged and null relation explains missing checkout (14.6072ms)
✔ Undo hint compares the remote tip to the handed-off head (0.475961ms)
✔ repository and containment errors use the specified status and sentence (12.461764ms)
✔ imports both history versions and retries interrupted old history before export (30.681557ms)
✔ v3 imports valid lessons into target scope and ignores malformed entries; v2 imports none (29.356761ms)
✔ opened and pending operation imports do not merge uploaded lessons (16.766435ms)
✔ Retry of a pending operation does not merge lessons (9.137591ms)
✔ Advance merges lessons into the existing thread project (13.347066ms)
✔ exported project lessons are scoped to the destination project (11.628875ms)
✔ startCreate and startAdvance do not merge file lessons (19.135694ms)
✔ claim persists the commit before pushing and retries the same commit (2.941628ms)
✔ preclaim refuses unsafe local branches and worktrees (1.521525ms)
✔ operation applies carried state after reopening, and restarts after completion (49.921838ms)
✔ failed reopen preserves operation and retry uses the original imported cutoff (13.998246ms)
✔ cancelled claim is retained after revoke and dismissed only after failure (11.955169ms)
✔ each kind retries failed steps without creating a second claim (120.741297ms)
✔ own cancelled claim schedules a revoke after releasing the thread lock (9.355552ms)
✔ revocation writes for different threads are serialized and an operation wins (10.380661ms)
✔ stop accepts an unknown managed session and refuses surviving tmux sessions (10.135535ms)
✔ undo and cancel routes enforce saved operation and frozen archive (150.509733ms)
✔ lost push response saves the claim and retries without another commit (12.394006ms)
✔ moved claim abandons each kind and uses re-import wording (21.240224ms)
✔ checkout failure is saved and reopen is called on open threads (8.671892ms)
✔ revoke expiry, machine exceptions, repeated revocation, and dismissal (13.733969ms)
✔ faults at every operation step converge to the uninterrupted record (197.634876ms)
✔ undo retry and cancellation routes report moved claims and enforce claim boundary (664.739635ms)
✔ failed revoke notice uses repository and survives handoff file sweep (112.004214ms)
✔ first preclaim refusals do not save operations; retry retains its error (10.471344ms)
✔ first Undo saves inspect repository before its claim (8.446045ms)
✔ cancelled advance keeps existing verification (7.956496ms)
✔ GET /new-thread returns found repositories for the machine and passes folder_error on (155.242649ms)
✔ GET /new-thread asks for no folder when none is set (99.653154ms)
✔ GET /new-thread says an unreachable machine is not reachable and an old one needs updating (110.806151ms)
✔ GET /new-thread lists hub first and folds the hub hostname entry into it (97.391319ms)
✔ GET /new-thread filters saved directories by machine (107.620188ms)
✔ GET /new-thread previous comes from threads on that machine, newest first, hostname alias included (750.615723ms)
✔ saved directories: add, duplicate 409, remove, remove unknown 404 (204.091967ms)
✔ saving a directory is refused with the check reason, and 502 when the machine does not answer (135.503734ms)
✔ default_project_folder is trimmed, cleared by empty, and must be absolute or start with ~ (224.263365ms)
✔ starting a thread on a path the machine refuses leaves no thread and no projects.json entry (89.819524ms)
✔ starting a thread stores the path the machine expanded (248.745023ms)
✔ a template scope may name a saved directory path, and settings lists it as a project (134.127544ms)
✔ saved directories refuse . and .. as names and treat a malformed escape as unknown (80.335504ms)
✔ trailing slashes on project paths are normalized across threads, projects, saved dirs, and verification (521.323345ms)
✔ canonical identity and normalized disconnected settings (3.981288ms)
✔ removal validates and checks freshness without changing state (1.847583ms)
✔ removal archives matching threads and preserves other machines (2.782384ms)
✔ archive failures leave settings untouched (0.4692ms)
✔ live count excludes hidden leads and includes them when enabled (0.808129ms)
✔ pending and rebase archives report conflicts without disconnecting (1.350436ms)
✔ in-flight removal and disconnected project gates refuse admission (0.613854ms)
✔ assistant visibility hides only disconnected project leads (0.42479ms)
✔ HTTP removal validates, checks freshness, archives and preserves project data (744.579171ms)
✔ HTTP filtering and saved directory reconnect are scoped to a machine (425.492655ms)
✔ real Hub admission gates and existing lead return updated state (98.084098ms)
✔ settings admission accepts minimal state and HTTP normalizes disconnected projects (150.79253ms)
✔ removal stops every matching lead and retries pending stops after reconnect (606.184338ms)
✔ real Hub removal lock and archive failures leave settings intact (338.63039ms)
✔ style rendering uses the plain-words-first sentence and one-line default text (1.420343ms)
✔ settings defaults, templates, prompt composition, counts, and validation (1663.693274ms)
✔ settings prompt preview composes role and card rule placeholders by role (88.480103ms)
✔ style saving, trailer delivery, chat stripping, and preview stay scoped to leads (644.709873ms)
✔ settings updates serialize concurrent saves and report a missing template project (146.230624ms)
✔ the role-layer cap refuses template and style saves without changing settings (83.560719ms)
✔ preview has a 75-second machine timeout while ordinary calls retain five seconds (2.520818ms)
✔ settings model and heads-up routes reject bad input and preserve the settings file mode (868.647801ms)
✔ template scopes must be listed when added or changed, while removed-project templates remain editable (84.621214ms)
✔ escalation settings, sentences, and role layers (134.1343ms)
✔ lead name settings trim and validate names (168.220761ms)
✔ lead name list choice saves, validates and migrates (174.408994ms)
✔ gemini settings migrate and enforce account and model rules (260.777992ms)
✔ removed worker providers stay removed after saving (162.30199ms)
✔ scout preferences and session layers follow the selected provider (1300.711187ms)
✔ model ID limits protect near-limit scout role layers (1049.042395ms)
✔ your name is saved, validated, and told to every agent only when set (205.91804ms)
✔ shared tools project choice saves and clears (163.215748ms)
✔ a Google model save normalizes level suffixes and refuses levels the model lacks (858.272277ms)
✔ a sub-lead is told each Antigravity tier’s levels only when Antigravity can take workers (2236.507489ms)
✔ a sub-lead start refreshes an Antigravity list over an hour old (865.118976ms)
✔ a sub-lead start reuses a recent list even when its first pinned model is unlisted (864.723738ms)
✔ an Antigravity scout is named by its member id only when the list has it (5066.322275ms)
✔ role tiers, ladders and legacy notice normalize and compare cells (0.550413ms)
✔ role preferences round trip and validate before dismissing the notice (202.512371ms)
✔ notice dismissal follows successful model and role saves (499.449329ms)
✔ heads-up switch dismisses only an empty legacy notice (665.630612ms)
✔ legacy lead comparisons include effort and distinct sub-lead cells (0.332518ms)
✔ settings revisions track successful writes by domain and change on hub restart (304.951656ms)
✔ settings snapshot keeps the revision from before describe starts (3.711711ms)
✔ concurrent opens share a record across the hub alias and hostname, with separate projects on a second machine (191.101745ms)
✔ project status is read-only and requires a non-archived ordinary thread in the project (235.01865ms)
✔ project lead start forces the sandbox and includes only the project role layers (456.372821ms)
✔ off stops sessions, hides records, and guards direct thread routes (627.187808ms)
✔ project lead sessions cannot use the machine session relay or receive cross-thread cards (267.235577ms)
✔ features and peer discovery exclude project leads but Needs you keeps their open questions (276.725563ms)
✔ restart drops old card messages and renders the project lead fresh-context line (410.16599ms)
✔ auto-merge ignores an otherwise eligible project lead record (9.772897ms)
✔ the merged-PR poller calls GitHub only for ordinary threads (14.169453ms)
✔ account switching keeps the project lead identity (34.587918ms)
✔ opening a project lead starts it only on the first message (374.022691ms)
✔ failed starts retain queued messages in order and a later start carries them (846.093293ms)
✔ concurrent first sends start only one lead and preserve order (344.529379ms)
✔ a dead lead restarts on a message and turn ends deliver queued messages (355.377861ms)
✔ off refuses messages and failed stops retry on machine contact only while off (725.662561ms)
✔ ordinary threads still reject messages without a live lead (77.530616ms)
✔ project lead actions enforce project scope and redact cross-project content (38.897062ms)
✔ project lead CLI sends files and retries reads only (1149.4419ms)
✔ refresh waits for a slow machine (6088.131834ms)
✔ outside titles do not erase local question text (14.947021ms)
✔ outside pull request URLs are removed from recent chat (11.784858ms)
✔ outside PR URLs match whole URLs without hiding local PR prefixes (12.732719ms)
✔ outside object target PR URLs are removed from thread details (10.182655ms)
✔ the same path on another registered machine is outside the project (13.614813ms)
✔ another project lead is refused as a target of every targeted action (10.324644ms)
✔ closed reach and permit cards are absent from waiting and cards (13.539994ms)
✔ cross-thread messages and recent chat omit other project identifiers but keep titles (10.558324ms)
✔ short other-project titles do not redact same-project text (11.190824ms)
✔ same-project text mentioning its project path remains in recent chat (10.111238ms)
✔ every project lead action is refused when the setting is off (9.324585ms)
✔ project lead CLI retries thread reads and does not retry writes (2179.664033ms)
ℹ tests 146
ℹ suites 0
ℹ pass 146
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 18865.389016
```

## Choices

- `viewer/test/app-remove-project.test.js`: exercise the in-flight removal lock directly against a real Hub because the isolated HTTP server owns a separate Hub process.
