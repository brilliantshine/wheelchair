# Remediation 3 — Antigravity usage split

Both verifiers checked `e3f2a4ef2ced868d9bf33a05c423a9ed5d102422`. The previous fixes and the five required scenarios passed in isolated fixtures.

## GPT findings

GAP: Spec 3, restart after a lost retirement reply — Major. Drop the first replacement POST, change the pin within the saved pool, then drop the reply after the target durably retires the old dispatch. The next inspection returns `retired`. Both normal and gated restarts mark the request failed and send zero replacement POSTs. Reproduced with the `app-live-restart.test.js` and `app-agy-succession.test.js` fixtures. — `machine/service.js:3315`, `viewer/app/live-restart.js:1031`, `viewer/app/succession.js:1259`
GAP: Spec 3, gated restart after an admission refusal — Major. After the source stops, have the machine refuse the replacement because its model is unavailable. Retirement succeeds, but the request goes to `failed`. Restoring model availability and refreshing quota leaves the same-pool restart stuck in recovery until the user acts again. Reproduced with `app-agy-succession.test.js`. — `viewer/app/succession.js:1050`, `viewer/app/succession.js:1063`, `viewer/app/succession.js:1290`
GAP: Spec 3, gated restart conversation continuity — Major. Give the live lead a recent assistant reply, drop the first replacement POST, then change the pin and let retirement succeed. The next lead starts in the correct pool, but its initialization names the never-started replacement as its predecessor and omits the stopped lead’s recent reply. Reproduced with `app-agy-succession.test.js`. — `viewer/app/succession.js:1060`, `viewer/app/succession.js:1124`, `viewer/app/succession.js:374`
GAP: Spec 3, saved aside model recovery — Major. Drop a third-party aside’s first POST, then return a successful catalog that omits the frozen model. Even after saving another available model in the same pool and restarting the hub, the original input stays in `dispatching` with no retirement or Retry control. Reproduced with `app-agy-admission-aside-integration.test.js`. — `viewer/app/asides.js:298`, `viewer/app/asides.js:444`, `viewer/pages/aside.js:74`
GAP: Spec 3 and 4, gated quota wait status — Minor. Exhaust the saved pool while a gated dispatch is unadmitted. The hub correctly sends zero launch POSTs and saves the quota reason, but the public restart response drops it and Agents shows only “Restarting lead…”. Reproduced with `app-agy-succession.test.js`. — `viewer/app/succession.js:1348`, `viewer/app/live-restart.js:40`, `viewer/pages/agents.js:596`
GAP: Spec 4, retry time shown as refill — Minor. Record a generic quota failure without a reset. Both pools publish the retry deadline as `blocked_until` and `retry_at`. The thread renderer checks `blocked_until` first and says “Waiting for Antigravity to refill.” The browser fixture passes with separately seeded timestamps, while the real quota projection reproduces the mismatch. — `viewer/app/usage.js:708`, `viewer/app/agy-usage.js:116`, `viewer/pages/thread.js:4470`
GAP: repo law CONTRIBUTING.md:43 — Minor. The live-restart guide’s Agents API citation now lands on image-preview caching. The Agents restart response is documented at `viewer/app/API.md:218`. — `docs/guide/agents-and-models.md:21`, `viewer/app/API.md:230`

## Claude findings

No gaps.

## Tasks

### T31

Plan antigravity-usage-split remediation 3, task T31. Lead wc-7cbb5fd6db18-lead. Own viewer/app/live-restart.js and its dedicated tests. Work in isolated worker checkout. Use only fake machine and model fixtures. Read REMEDIATION-3.md and /tmp/wc-1000/b68551332b38/wc-scratch-C2t7vf/verify-normal.cjs. Stop if same gate fails twice.

Normal live restart lost retirement receipt: if the changed-pool-tuple or definite first-admission-refusal path requests safe retirement, persist enough exact intent to recover that receipt after a lost response and after hub restart. On confirmed retired inspection, recover the exact retirement receipt and continue the same logical restart in its saved pool, allocating a new replacement only after fence. Keep admitted original and preserve explicit cancellation and standalone terminal exit behavior. Validate lost response plus target persistence and no additional dispatch before recovery. Focused suite test/app-live-restart.test.js and machine name guard. Prepare publicOutcome to carry optional waiting_reason for pending gated restart (T32 will populate op.request.waiting_reason; preserve privacy of saved bodies/tokens). Report docs/plans/antigravity-usage-split/reports/T31.md. List brief-independent decisions or none.

### T32

Plan antigravity-usage-split remediation 3, task T32. Lead wc-7cbb5fd6db18-lead. Own viewer/app/succession.js and its gated/automatic succession fixtures. Work isolated. No live accounts. Stop if same gate fails twice. Read all applicable findings in REMEDIATION-3.md and /tmp/wc-1000/b68551332b38/wc-scratch-C2t7vf/verify-gated.cjs.

Gated continuation must survive a lost safe-retirement reply and durable retired inspection, and must wait/resume automatically in its stored pool after a definite first-admission refusal due to unavailable model. Persist the exact safe-retirement intent before the call, use the same process to accept successful and recovered receipts, and distinguish the reason from explicit cancellation or unrelated exit. After retiring an unadmitted candidate, preserve the original stopped lead as predecessor for initialization and recent conversation, plus original queued inputs and context. Never set the never-started candidate as the conversational source. When quota/pin is unavailable while retrying, save public-safe text on op.request.waiting_reason and clear it on recovery or terminal result, with private fields still hidden; T31 exposes it and sub-lead owns Agents wording. Preserve existing compatible standalone behavior and don't launch until fresh correct pool has room. Run npm --prefix viewer test -- test/app-agy-succession.test.js test/app-lead-succession.test.js test/app-lead-succession-init.test.js test/app-lead-succession-routing.test.js test/app-live-restart.test.js and machine name guard. Report docs/plans/antigravity-usage-split/reports/T32.md. List decisions not settled by brief, or none.

### T33

Plan antigravity-usage-split remediation 3, task T33. Lead wc-7cbb5fd6db18-lead. Own viewer/app/asides.js and viewer/app/agy-admission.js and focused aside/admission fixtures. No live Google use. Read REMEDIATION-3.md and /tmp/wc-1000/b68551332b38/wc-scratch-C2t7vf/verify-aside.cjs. Stop if same gate fails twice.

A saved third-party aside whose POST has not reached the machine must recover when a successful target catalog confirms its frozen model missing. Distinguish confirmed missing from failed/unknown catalog and exhausted quota with explicit evidence, not matching error text. No waiting forever on an unavailable frozen pin after the user saves another same-entry model. Ask safe retire-if-unadmitted on confirmed absence and preserve an admitted result if the original POST won. On durable retirement preserve the pending input and existing bound pool, make the existing Retry path available, and a Retry goes through fresh model admission; unknown or quota wait keeps the original identity. Preserve original generation and existing same-commit/cancellation/acknowledgment. Add fixture matching missing catalog after first lost POST, subsequent pin repair and same-pool Retry, plus existing admitted receipt/no duplicate. Run npm --prefix viewer test -- test/app-asides.test.js test/app-aside-retirement-integration.test.js test/app-agy-admission-aside-integration.test.js test/app-agy-admission.test.js and machine aside/name guard. Report docs/plans/antigravity-usage-split/reports/T33.md; list decisions not settled by the brief or none.

### T34

Plan antigravity-usage-split remediation 3, task T34. Lead wc-7cbb5fd6db18-lead. Own viewer/app/usage.js and viewer/app/agy-usage.js and folded tests. No live accounts. Read REMEDIATION-3.md and verifier log /tmp/wc-1000/b68551332b38/wc-scratch-C2t7vf/holds.log. Stop if same gate fails twice.

Generic no-reset failures yield a bounded retry, not an observed refill. Correct both Antigravity projections so a pure retry hold supplies retry_at without publishing it as a measured blocked_until. If genuinely measured windows also block, preserve their truthful reset or null independently; when any measured blocker has unknown reset do not invent a refill ETA. Ensure eligibility remains false until the existing clear/expiry conditions and maintain legacy migration, per-machine scope, standalone behavior and reserve semantics. Include a regression where the exact real usage projection that feeds the waiting UI is checked for pure retry and for measured/unknown windows. Do not edit pages/thread.js (sub-lead will own any boundary rendering). Run npm --prefix viewer test -- test/app-usage.test.js test/app-agy-admission.test.js test/app-agy-balancer.test.js and machine name guard. Report docs/plans/antigravity-usage-split/reports/T34.md and list decisions not settled by the brief or none.

### T35

Plan antigravity-usage-split remediation 3 task T35. Sub-lead owns viewer/pages/agents.js, public API documentation, and the existing isolated Agents restart browser fixture. Display the pending attempt's public waiting_reason when available and refresh it as the matching restart progresses. Never show a different attempt's reason. Keep generic status for a pending attempt without a reason and clear the status when the attempt ends. T31 exposes the public field and T32 sets it during pending placement. Prove the reason survives a normal reload without a duplicate restart POST in Chromium and Firefox.

### T36

Plan antigravity-usage-split remediation 3 task T36. Sub-lead owns guide references. Correct the Agents live restart source citation; map other moved citations from the checked commit and inspect changed ranges in source. Run the exact citation audit and git diff --check before recording acceptance.

### T37

Plan antigravity-usage-split remediation 3 task T37. Same gated succession worker and files as T32. Prove that when the machine refuses first admission after the old lead stops, the hub fences that request and the original logical restart waits for the saved pool and starts without another user action. Validate restored model/pool and no wrong-pool POST.

### T38

Plan antigravity-usage-split remediation 3 task T38. Same gated succession worker and files as T32. After retiring an unadmitted candidate, preserve the original stopped lead as predecessor, including recent assistant reply, original queued inputs and restart initialization. Validate with recent conversational context, exact retirement, one replacement POST, and the same restart ID/pool.
