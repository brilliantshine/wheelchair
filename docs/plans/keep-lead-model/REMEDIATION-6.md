# Verification attempt 6 remediation

Checked commit `d8a44829dedd9b8a3fad2c20377c530d1822a7c6`. Gemini passed. GPT closed the preceding compatibility and restart findings and reproduced a readiness publication race.

## Finding as reported

> GAP: Spec 5, durable readiness — A same-ID lookup returns `done` while the persisted switch still says `running`. The hub accepts that response, clears the hold, and can deliver the continuation before readiness is durable — `machine/service.js:1238`, `machine/service.js:1770`, `viewer/app/lead-recovery.js:584`. [HTTP reproducer](/tmp/wc-1000/1df7c945199f/wc-scratch-9wsRiG/durable-lookup.test.cjs:114) · [Failure log](/tmp/wc-1000/1df7c945199f/wc-scratch-9wsRiG/durable-lookup.log:4)

— wc-8bab39972da9-verifier-11

## Fix

| Task | Objective | Owned files | Lane | Validation |
|---|---|---|---|---|
| R19 | Publish protected readiness after the state write and retry a rejected write | machine/service.js, machine/test/switch-http.test.js | GPT sub-lead integration | Authenticated GET and same-ID POST, restart fixtures, machine suites |

The HTTP fixture reproduced the premature `done` response while the durable record was still `running`. The machine now returns `running` for lookup and replay until the readiness write succeeds. A rejected write restores the active switch and allows the next readiness check to retry. The fixture verifies one ready event and a durable `done` after retry.
