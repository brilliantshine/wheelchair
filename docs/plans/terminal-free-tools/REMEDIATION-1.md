# Remediation 1

Verification attempt 1 checked `84f6c47e0e7257a33e26e7f58f6072f6570d4bdb` and returned FAIL with two gaps, both in tests. The verifier found no fault in the product code.

## Gaps, verbatim

- **G1** GAP: Spec test 7 (Antigravity refuses an unknown server) — The code refuses it correctly, but the test still passes when that rule is removed. The test records a call to `demo`, then asks permission for a call to `unknown`. The request is refused because its arguments differ from the recorded call, so the server name is never what decides it. A call recorded and requested for the same unknown server is never tried. — `machine/test/native-providers.test.js:1523-1540`; the rule is at `connectors/native-acp.js:22`. In a scratch copy I replaced `(config.projectServerNames || []).includes(args.ServerName)` with `args.ServerName !== 'wheelchair'`. A direct probe then showed an unknown server's call being approved (`"outcome":"selected"`). `native-providers`, `native-runner`, `project-mcp-agy`, `comparison-launch` and `app-native-pilot` still gave `pass 266, fail 0`.
- **G2** GAP: Spec test 15 (one refused project server call) — The test's `sample` server never loads, because the fixture commits `.mcp.json` but does not push it to the scratch origin the thread starts from. The call is refused because the server is missing, not because of the changed `rawInput` the test sets up. `call_mcp_tool` is offered only because Wheelchair's own Linux private server loaded. — `viewer/test/app-native-pilot.test.js:1268`; the test at the end of that file does push.
  - The servers sent were `["wheelchair","wheelchair-private-tools"]`. After adding a push they were `["wheelchair","sample","wheelchair-private-tools"]`, and the test still passed.
  - With the private server turned off, as on a Mac, the test fails.
  - Removing the `args` equals `rawInput` rule (`connectors/native-acp.js:24`) also leaves all 266 tests passing.

Neither is a rare path: the Spec names both tests. G1 is T9 and G2 is T10.

The verifier also noted, not as gaps, that no test covers "exactly one `allow_once` option" (added to T9) and that `machine/service.js:9,20,21` imports three names it no longer uses.

## T9 — Make the Antigravity approval test prove each rule

**Gap G1 (from the verifier):** Spec test 7 says Antigravity refuses an unknown server, changed arguments and a second use. `machine/test/native-providers.test.js`, test `Antigravity delivers and approves only recorded project server calls` (about line 1510), records one call to `demo`, then asks permission for a different call. The request is refused because it differs from the recorded call, so the rule named is never what decides. Replacing `(config.projectServerNames || []).includes(args.ServerName)` with `args.ServerName !== 'wheelchair'` in `connectors/native-acp.js:22` approves an unknown server, and every test still passes.

**Ownership boundary:** `machine/test/native-providers.test.js` and your report. The product code is correct: do not change it. If you find a real product fault, stop and report it.

**Required.** Each case below records a call (`session/update`, `sessionUpdate: 'tool_call'`) and then asks permission for **exactly the same call**, unless the case says otherwise, with its own `toolCallId`. In each, only the named rule can cause the refusal. Assert the outcome is `cancelled` and that no `permission` event was emitted. Keep the existing start and resume loop.

1. Unknown server: recorded and requested call both name server `unknown`. Refused.
2. Empty tool name: recorded and requested call both have `ToolName: ''` on `demo`. Refused.
3. `args` differs from `rawInput`: recorded and requested call are the same object pair, with `rawInput` changed. Refused.
4. Changed arguments: recorded with one set of arguments, requested with another in both `args` and `rawInput`. Refused (this case exists; keep it).
5. Second use: the same call asked twice. First selected, second refused (exists; keep it).
6. Options: a valid recorded call whose request offers no `allow_once` option, and one that offers two. Both refused.
7. Control: the same valid call as in 1-3, with nothing wrong, is `selected`. Place it so that a fault in the test's own setup would fail it.

**Proof required.** In a scratch copy or by editing and restoring `connectors/native-acp.js`, break each rule on its own and paste the failing assertion for each: (a) the server name rule, as quoted above; (b) `args.ToolName.length > 0`; (c) the `args` equals `rawInput` comparison in the project branch (line 24); (d) the recorded-call fingerprint comparison; (e) single use; (f) exactly one `allow_once`. If two rules overlap so that breaking one alone changes nothing, say which and why. Confirm `git diff connectors/` is empty at the end.

**Validation**

```bash
node --test machine/test/native-providers.test.js machine/test/project-mcp-agy.test.js
git diff --check
```

Report: `docs/plans/terminal-free-tools/reports/T9.md`, with a **Cause** section. Write the cause note first and put it in the commit body after `Cause:`. Commit subject in plain words.

## T10 — Make the refused project server call test use a loaded server

**Gap G2 (from the verifier):** Spec test 15 says that after one refused Antigravity server call, the hub's follow-up names that call and still offers `call_mcp_tool`. In `viewer/test/app-native-pilot.test.js`, test `native Antigravity server refusal names the call and keeps call_mcp_tool` (about line 1257), the fixture commits `.mcp.json` but does not push it to the scratch origin the thread starts from. The `sample` server therefore never loads. The call is refused because the server is missing, not because of the changed `rawInput` the test sets up, and `call_mcp_tool` is offered only because Wheelchair's own Linux private server loaded. With the private server off, as on a Mac, the test fails. Removing the `args` equals `rawInput` rule (`connectors/native-acp.js:24`) leaves it passing.

**Ownership boundary:** `viewer/test/app-native-pilot.test.js` and your report. The product code is correct: do not change it. If you find a real product fault, stop and report it.

**Required**

1. The fixture pushes its commit to the scratch origin, as the test at the end of the same file does (`git push origin main`).
2. The fake `agy` logs the names in `session/new`'s `mcpServers`, and the test asserts that `sample` is among them. This assertion must not depend on Wheelchair's private server being there.
3. The call to `sample` is refused only because `rawInput` differs from `args`. Assert the outcome is `cancelled`, the follow-up names `sample.lookup`, and `call_mcp_tool` is offered.
4. In the same test, or a small addition to its fake program, show that a well-formed call to `sample` is approved (`selected`), so the refusal cannot come from the server or the setup. Do not add a second machine and hub for this.
5. Look at every other test in this file that commits files into the scratch project and expects a thread to see them. Say in the report whether each pushes. Fix any with the same fault.

**Proof required.** Paste the failing assertion for each: (a) the push removed; (b) the `args` equals `rawInput` comparison in the project branch (`connectors/native-acp.js:24`) removed; (c) `call_mcp_tool` no longer offered (`machine/lib/native/runner.js:89`). Then show the test **passes** with Wheelchair's private server turned off, as on a Mac; say how you turned it off. Restore everything and confirm `git diff connectors/ machine/` is empty at the end.

**Validation**

```bash
npm --prefix viewer test -- test/app-native-pilot.test.js
git diff --check
```

Report: `docs/plans/terminal-free-tools/reports/T10.md`, with a **Cause** section. Write the cause note first and put it in the commit body after `Cause:`. Commit subject in plain words.
