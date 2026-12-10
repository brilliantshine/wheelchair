# Remediation 6 — Antigravity usage split

GPT checked `d8985752f0460f6fb9ee509fbd40c4bdeb54903a`. Claude started on this commit but did not return a report. The lead authorized stopping the stalled verifier and restarting independent verification on the repaired commit. The previous named-model, overlap and explicit-model fixture checks passed except where the cold cache exposed the launch-log assumption. The repo-law cache path finding and that cold failure use one repair.

## GPT findings

GAP: Spec 3, saved Gemini aside recovery — Major. Drop the first POST for `preview-custom-27`, remove its catalog row, save a different Gemini pin, and reload the hub. The original input stays in `dispatching` with zero retirement requests and no Retry button. — `viewer/app/asides.js:298`, `viewer/app/agy-admission.js:73`, `viewer/pages/aside.js:74`. [Reproducer](/tmp/wc-1000/bd53dc3be8ea/wc-scratch-S5V0A1/aside-named-omission.cjs) · [Log](/tmp/wc-1000/bd53dc3be8ea/wc-scratch-S5V0A1/aside-named-omission.log)
GAP: Spec 3, aside cancellation — Major. Stop a GPT aside while its initial save is held. The candidate replies `running` and spawns one process before applying the stop. The comparison commit replies `failed` with zero spawns. — `machine/lib/aside-turns.js:124`, `machine/lib/aside-turns.js:131`, `machine/test/commands.test.js:275`. [Process trace](/tmp/wc-1000/bd53dc3be8ea/wc-scratch-S5V0A1/aside-stop-spawn.log)
GAP: Spec 6, cold-cache project-key fixture — Minor. The requested isolated test exits 1 with `5 !== 4` because the shim records `agy models` alongside four launches. The comparison commit and the candidate with a warmed fixture cache each pass. — `machine/test/project-keys.test.js:53`, `machine/test/project-keys.test.js:68`, `codex/model.sh:480`. [Cold-cache log](/tmp/wc-1000/bd53dc3be8ea/wc-scratch-S5V0A1/cold-isolated.log)
GAP: Spec 6, board-relay fixture — Minor. The picked test now fails with `EACCES` creating `/unused` and leaves its HTTP listener open. It passes on the comparison commit. The candidate also passes when the fixture uses a scratch state directory. — `machine/test/board-relay.test.js:11`, `machine/service.js:462`, `machine/lib/agy-sign-in.js:15`. [Failure log](/tmp/wc-1000/bd53dc3be8ea/wc-scratch-S5V0A1/board-candidate.log)
GAP: Spec 6, Kimi status fixtures — Minor. Two picked tests construct `MachineService` through its prototype. Both now throw when status calls `observe` on their missing sign-in state. Both pass on the comparison commit. — `machine/test/kimi.test.js:257`, `machine/test/kimi.test.js:387`, `machine/service.js:4347`. [Rerun log](/tmp/wc-1000/bd53dc3be8ea/wc-scratch-S5V0A1/picker-rerun.log)
GAP: Spec 6, project-tool warning fixtures — Minor. Two more picked fixtures launch Antigravity without a model and get `409 model pool unavailable` before reaching their original assertions. Both pass on the comparison commit. — `machine/test/char-lib-project-tools.test.js:53`, `machine/test/project-mcp.test.js:71`, `machine/service.js:1440`. [Rerun log](/tmp/wc-1000/bd53dc3be8ea/wc-scratch-S5V0A1/picker-rerun.log)
GAP: repo law CONTRIBUTING.md:63 — Minor. The project-key fixture inherits the user’s model catalog path, so a cold run can write the default discovery cache with shim output — `machine/test/project-keys.test.js:54`, `codex/model.sh:53`, `codex/model.sh:487`.

## Claude findings

No verdict. The lead authorized stopping this verifier after repeated bounded reruns on the superseded commit. This was a failed verifier start, not a completed check.

## Tasks

### T47

Keep the catalog executable and its state under the project-key fixture directory. Handle the discovery command separately from launching a provider. Recheck the existing four-launch and key-isolation assertions on a cold cache.

### T48

Build MachineService with a scratch path before opening the HTTP listener. Preserve the existing board relay assertions and close both servers.

### T49

Antigravity usage split remediation 6, T49. Own viewer/app/asides.js and isolated saved-aside/retirement fixtures. Read REMEDIATION-6.md and aside-named-omission.cjs in /tmp/wc-1000/bd53dc3be8ea/wc-scratch-S5V0A1. The existing T33 check handles confirmed omission for the selected third-party variant. The new case is a saved Gemini aside with an opaque ID proven by its prior catalog row (`preview-custom-27`). Its first POST is lost and a fresh known target catalog omits the frozen model after a different Gemini pin is saved. Use the shared requireModelAvailable option for the saved exact admission recheck. Only a confirmed omission is a retirement candidate; unknown catalog keeps the saved ID and the admitted original always wins. On durable retirement expose Retry and keep the original message once, then re-read and launch one new model within the saved Gemini pool. Keep existing new-render recognizable Gemini compatibility, result-first lookup and untouched live sign-in. Include isolated tests for reload and Retry, and run the saved-aside and machine retirement integration fixtures. Report exact commit and results. Stop if the exact gate fails twice.

### T50

Antigravity usage split remediation 6, T50. Own machine/lib/aside-turns.js and the focused machine aside/command fixtures. Read REMEDIATION-6.md and aside-stop-spawn.cjs in /tmp/wc-1000/bd53dc3be8ea/wc-scratch-S5V0A1. Preserve the comparison commit's existing behavior when user stops an aside during its first durable save: expose stop intent before serialization lets start spawn, then safely persist the stopped result and return without any process. It applies to ordinary GPT aside and the new split path. Retain ledger serialization/authenticated admission, reject changed identity after cancellation/retirement, and keep retire-if-unadmitted semantics: it may only return admitted state or safely retire an unadmitted ID, never terminate a running process. Add an isolated delayed-initial-write test with actual spawn count and response state. Run machine commands and aside-turns plus related integrated fixture. No live sign-in. Report exact commit and tests. Stop if the exact gate fails twice.

### T51

Initialize the required sign-in state on the two prototype-created Kimi status fixtures under their scratch directory. Preserve the Kimi auth and version checks.

### T52

Send an explicit Gemini model for the two picked warnings tests. Use an isolated catalog fixture and preserve their original provider-specific tool and warning assertions.
