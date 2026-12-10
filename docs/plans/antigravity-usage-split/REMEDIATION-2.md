# Remediation 2 — Antigravity usage split

Both verifiers checked commit `6143e97125c8a40cb11624eee812752e2efd4f0e`. The prior six scenarios and the five required rows passed. The six distinct findings below cover normal use or required verification.

## GPT findings

GAP: Spec 3 and 4, quota at first admission — Major. Drop the first POST before it reaches the machine, then exhaust the selected pool without changing the sign-in generation. A retry can launch the saved dispatch even though fresh placement says to wait. The fixtures reproduced this for ordinary starts, planning, normal and gated lead restarts, and asides. — `viewer/app/sessions.js:415`, `viewer/app/planning.js:555`, `viewer/app/live-restart.js:821`, `viewer/app/succession.js:1310`, `viewer/app/asides.js:282`.
GAP: Spec 3, gated lead restart after retirement — Major. After the source stops, drop the replacement POST and change the pin to another usable model in the same pool. The hub safely retires the old dispatch, then marks the restart failed and requires another user action. The fixture observed a durable retirement, zero replacement POSTs, and `request.state: failed`. — `viewer/app/succession.js:1327`, `viewer/app/succession.js:1053`.
GAP: Spec 4, unknown reset — Minor. With a measured 100% Gemini window and no reset time, the thread page displays “Waiting for Antigravity to refill, about …” using the next retry time. The isolated renderer reproduced this with `blocked_until: null`. — `viewer/app/balancer.js:425`, `viewer/app/sessions.js:749`, `viewer/pages/thread.js:4467`.
GAP: Spec 6, placement fixtures — Minor. Two picker-selected tests throw `Cannot read properties of undefined (reading 'dir')` before checking catalog absence or independent quota. The remediation routes their Gemini check through the real usage store with an empty mock hub. Both failures reproduced in a focused rerun. The file is absent at the comparison commit. — `viewer/app/agy-admission.js:20`, `viewer/test/app-agy-placement.test.js:181`, `viewer/test/app-agy-placement.test.js:217`.
GAP: Spec 6, model validation fixtures — Minor. Two picker-selected tests still expect HTTP 200 when saving unclassifiable Gemini IDs (`model-1` and `model`). The approved family validation returns 400, so the tests abort before their later assertions. Both failures reproduced here, and the same file passed 16 of 16 at the comparison commit. — `viewer/test/char-hub-dispatch.test.js:104`, `viewer/test/char-hub-dispatch.test.js:195`.
GAP: repo law CONTRIBUTING.md:43 — The remediation moved the per-machine Usage projection, but its guide citation now points to spend, ranking, and summary setup. The cited range ends at line 920, while the projection is at lines 927–971. — `docs/guide/agents-and-models.md:37`.

## Claude findings

GAP: Spec 3 (T21 Gemini quota admission) — Major. Two tests in a picker-selected file fail on this branch. `resolveAntigravityAdmission` now calls `usage.poolPlacement` for the Gemini pool, and that reads the usage store through `hub.state.dir`. The placement fixture passes a bare `{}` hub, so `target catalog absence and wait evidence preservation` and `third-party quota dry while Gemini available preserves wait evidence and keeps Gemini eligible` both throw `TypeError: Cannot read properties of undefined (reading 'dir')`. The stack runs `usage.js:260` ← `usage.js:551` ← `usage.js:679` ← `agy-admission.js:20/85` ← `agy-placement.js:156`. Both tests passed at `aea2a3d6e`, and the file doesn't exist on main, so this is the branch's failure. Real hubs do have `state.dir`, so this looks like a stale fixture rather than a production bug, but it will fail the full run — `viewer/test/app-agy-placement.test.js:181`, `viewer/test/app-agy-placement.test.js:217`
GAP: Spec 2 (classification at write) — Major. Two tests in `viewer/test/char-hub-dispatch.test.js` fail on this branch and pass on the comparison commit (16/16 there). `model routes validate each provider, aliases, efforts and review choices` (`:97`) and `worker effort ceilings apply to every provider with effort` (`:188`) PUT the Gemini model `model-1` / `model` and now get 400 `{"detail":"model does not belong to this Antigravity entry"}`. That refusal is the intended Spec 2 behaviour, but the characterization test was never updated. It already failed at `aea2a3d6e`. Evidence: `char-hub-dispatch.test.js:105` and `:195`, `400 !== 200`.
GAP: repo law CONTRIBUTING.md:43 — the remediation shifted code under guide `Source:` references that were correct at `aea2a3d6e`, and none were updated. Examples:
- `docs/guide/threads.md:185` cites `viewer/app/sessions.js:1164` for `recoverManagedTurn`, which is now at `sessions.js:1199`.
- `docs/guide/settings.md:39` cites `viewer/app/usage.js:226-227` for `belowMargin`, now at `usage.js:257`.
- `docs/guide/agents-and-models.md:37` cites `viewer/app/agy-admission.js:20-81` and `viewer/app/usage.js:876-920`, both shifted.
- `docs/guide/threads.md:54` and `:192` cite `sessions.js:1013-1022`, `1073-1115`, `1203-1226`, `1910-1965` and `succession.js:945-961`.
- Also shifted: `docs/guide/assistant-and-project-lead.md` (`sessions.js:556`, `1852`, `2944`), `docs/guide/projects-and-tools.md` (`sessions.js:2579`, `2581`) and `docs/guide/asides-diagrams-mockups.md` (`agy-admission.js:51`).


## Tasks

### T24

Plan antigravity-usage-split remediation 2 task T24. Lead wc-7cbb5fd6db18-lead. Own viewer/app/sessions.js, planning.js, live-restart.js and their start/restart fixtures. Do not edit succession.js, asides.js, pages, or usage. Use isolated stubs only. No new live sign-in. Both verifier reports and REMEDIATION-2.md describe the scenarios. Stop if the same gate fails twice.

On a frozen ordinary, planning or normal live replacement whose original POST never reached the target, do not issue any POST if fresh checked placement or fixed admission says wait, especially when the pool became exhausted in the same generation. No placement answer is evidence to replace the old identity; keep the original request, wait visibly, and reconcile an already-admitted exact receipt via the existing safe read-only route without launching. Once the pool has room again an unchanged attempt sends the identical request; a changed admissible tuple still fences old with exact retire-if-unadmitted before reranking. Preserve the same-commit and retirement fences and all standalone launch behavior. The exact reproductions are /tmp/wc-1000/d44b03f6ef92/wc-scratch-LJo8AR/saved-quota.cjs and /tmp/wc-1000/d44b03f6ef92/wc-scratch-LJo8AR/live-quota.cjs. For T27 UI integration, propagate a split wait's selection pool and both blocked_until and retry_at onto the public waiting session as waiting_quota_pool, waiting_blocked_until and waiting_retry_at. Preserve explicit null and clear these fields when the wait ends. The generic waiting_until still schedules retries.

Run npm --prefix viewer test -- test/app-live-restart.test.js test/app-planning-split.test.js test/app-planning-remote-multi.test.js test/app-planning-remote-single.test.js test/app-balancer.test.js and machine guard. Record exact passage in docs/plans/antigravity-usage-split/reports/T24.md. List each decision the brief did not settle, separately with affected file/design, or 'none'.

### T25

Plan antigravity-usage-split remediation 2 task T25. Lead wc-7cbb5fd6db18-lead. Own viewer/app/succession.js, succession-policy.js if necessary, and its isolated gated restart fixtures. No other launch files or live accounts. Stop if same gate fails twice. Verifier reproducer /tmp/wc-1000/d44b03f6ef92/wc-scratch-LJo8AR/gated-quota.cjs and the changed-pin test in the same scratch folder.

Close both gated restart gaps as one code lane: a fresh placement wait (e.g. measured exhausted pool after a lost first POST) must keep the old frozen request and postpone re-POST; reconcile prior admission by read-only exact receipt with no new session. An admissible changed pin fences original with retire-if-unadmitted and continues the same logical restart in the saved pool automatically after the durable receipt. While the chosen pool remains unavailable, report a wait with that pool and no fallback. Do not require the user to press restart again simply because the old ID was durably retired. Preserve previous exact replay, existing commit gate, accepted/admitted receipt and explicit cancellation behavior, and standalone launches.

Run npm --prefix viewer test -- test/app-agy-succession.test.js test/app-lead-succession.test.js test/app-lead-succession-init.test.js test/app-lead-succession-routing.test.js test/app-succession-policy.test.js test/app-live-restart.test.js and machine name guard. Record evidence in docs/plans/antigravity-usage-split/reports/T25.md, and list decisions brief did not settle or 'none'.

### T26

Plan antigravity-usage-split remediation 2 task T26. Lead wc-7cbb5fd6db18-lead. Own viewer/app/asides.js and its isolated aside fixtures only. No live sign-in or services. Stop if same gate fails twice. Read REMEDIATION-2.md and the verifier reproducer /tmp/wc-1000/d44b03f6ef92/wc-scratch-LJo8AR/aside-quota.cjs.

A saved Antigravity aside whose first POST was dropped must have fresh admission room in its bound pool before attempting the frozen POST again. Keep the saved request/turn ID and pending input on a quota wait; results and admitted receipts keep flowing, even while usage is now exhausted. Use the same exact frozen model/effort/generation and target via shared admission; preserve the existing retirement path when the tuple must change or first admission is refused, same commit, fork/resume, explicit Retry and standalone behavior. Scope the fix to advisor execution; other start paths have their own lanes. Test exhaustion within the same sign-in, no POST while blocked, exact replay when room returns, original admitted result while currently exhausted, and previously approved lost-retirement recovery.

Run npm --prefix viewer test -- test/app-asides.test.js test/app-aside-retirement-integration.test.js test/app-agy-admission-aside-integration.test.js and machine aside/name-guard fixtures. Report docs/plans/antigravity-usage-split/reports/T26.md; list decisions brief did not settle or 'none'.

### T28

Plan antigravity-usage-split remediation 2 tasks T28 and T29. Lead wc-7cbb5fd6db18-lead. Test-only owner of viewer/test/app-agy-placement.test.js and char-hub-dispatch.test.js. Read both verifier reports and REMEDIATION-2.md. Do not change implementation or other fixtures, and stop if the same gate fails twice. No live accounts.

T28: the shared Gemini admission change exposed an empty mock hub in two placement tests. Inject deterministic quota and admission fixture evidence through existing seams (do not turn off validation). Ensure the tests still prove confirmed catalog absence, independent pool selection and reserve logic. If a genuine product issue remains after fixtures match the wire, report it rather than masking it.

T29: two char-hub-dispatch fixtures based on accepting arbitrary model-1/model now conflict with approved family validation. Test a valid Gemini-family ID for the fixture's generic save/route assertion and add an explicit 400 assertion for the unknown/wrong family so later assertions execute; standalone semantics unchanged.

Run npm --prefix viewer test -- test/app-agy-placement.test.js test/char-hub-dispatch.test.js, record scenarios and outcomes for both IDs in docs/plans/antigravity-usage-split/reports/T28.md, and post a result card for each task. List each decision the brief did not settle, or 'none'.

### T27 — Distinguish the reset from retry in the thread page

Sub-lead owns viewer/pages/thread.js and the targeted thread browser fixture. Use the T24 waiting metadata and preserve the sign-in text. Show a refill time only for an observed reset, a retry time as a retry, and a direct reason when reset time is unknown. Validate the targeted fixture in Chromium and Firefox.

### T30 — Update guide source ranges against the remediated tree

Sub-lead maps stable references between verified commits, manually matches changed references against implementation, and runs the guide citation audit and git diff check.
