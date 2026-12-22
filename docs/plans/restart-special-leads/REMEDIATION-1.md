# Verification attempt 1 remediation

## R1. A successful stopped restart leaves the stopped banner visible

The required command `npm --prefix viewer run test:browser -- app-project-lead.spec.js --project chromium --grep 'recovery start error shows'` fails on `be46da5a68aae30bc14c146e11a47049c429b5f1` and passes on comparison commit `7eca611c3bcbddebe0944bc399a0f09647589c06`.

```text
Error: expect(locator).toBeHidden() failed
Locator: locator('.wc-asst-panel').locator('.wc-asst-stopped')
Expected: hidden
Received: visible
viewer/test/app-project-lead.spec.js:590
```

The live restart control uses the stopped banner's container after the replacement is running. Keep stopped recovery and the live restart controls in distinct UI regions. Preserve the existing stopped-recovery assertion and the approved live confirmation, pending status, retry and independent polling behavior.

Worker boundary: the chat popup markup/styles and any narrowly needed regression test. Runtime validation runs in the trusted checkout. Independent verification and the lead's whole-suite run still apply to the final code.
