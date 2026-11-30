# Remediation 1

Verification attempt 1 (`wc-494e1f67881f-verifier`, `claude / claude-opus-5-5`) checked commit `9428cd6f4b14cbd328302895d736f372f14553b4` and returned `VERDICT: FAIL` with 1 gap.

## Gaps (verbatim)

- GAP: Check once built #1 / Spec §4.4–4.5 / IDEA "Starting a side conversation … works" — The installed `agy` (1.5.20) rejects the argv the connector builds, so every Antigravity aside turn fails before it runs. `agy -p` needs the prompt as the flag's own value and never reads it from stdin. The connector sends `['agy','-p','--output-format','json',…]` and puts the prompt on stdin. — Evidence:
  - `connectors/agy/machine.js:94-99` builds that argv and sends the prompt through `asideMessage` on stdin.
  - Running that exact argv with the prompt on stdin exits 2 with: `Error: -p took "--output-format" as its prompt … Attach the prompt to the flag (-p='your prompt') and move --output-format elsewhere`.
  - An end-to-end run through the real `AsideTurns.start` (provider `gemini`, mode `fork`, access `full`, all `WHEELCHAIR_*` variables removed) ended in `state:"failed"` after 136 ms, with error `Attach the prompt to the flag (-p='your prompt') …`. Script: `/tmp/claude-1000/-home-collin--local-state-wheelchair-worktrees-wheelchair-wc-494e1f67881f-verifier/6f2d3dd0-fd29-40f4-9718-cdc85bf11754/scratchpad/e2e.js`. Log: `/tmp/claude-1000/-home-collin--local-state-wheelchair-worktrees-wheelchair-wc-494e1f67881f-verifier/6f2d3dd0-fd29-40f4-9718-cdc85bf11754/scratchpad/e2e.log`.
  - Putting `-p` last with no value gives `flag needs an argument: -p`.
  - `-p -` runs the literal prompt "-" and ignores stdin: the reply was "How can I help you today?".
  - The unit test passes only because its stub `agy` reads stdin and ignores how `-p` works (`machine/test/aside-turns.test.js:222`).
  - What does work: passing the prompt as the `-p` value. `agy -p "<text>" --output-format json --disable-slash-commands --settings … --dangerously-skip-permissions` returned a new `conversation_id` (`94c7132f-…`, status SUCCESS). A follow-up with `--conversation 94c7132f-…` answered `PELICAN-42`, a word set in the first turn, so resume keeps context once the prompt goes in the argv.
  - The spec itself prescribed stdin delivery, so the fix touches the Spec and `asideArgv`/`asideMessage`. It also needs a stub that enforces the real `-p` rule.
  - The largest seeded prompt (16 000 characters plus the role pointer) stays under Linux's 128 KiB per-argument limit, so passing it as an argument is feasible.

## Task R1

- **Objective**: Pass the Antigravity aside prompt as the value of `-p=<text>` in `asideArgv` instead of via stdin, pass `message` in `asideArgv`'s `context` from `machine/lib/aside-turns.js`, document `context.message` in `connectors/README.md`, return `''` from `asideMessage` in `connectors/agy/machine.js`, and update `machine/test/aside-turns.test.js` so the `agy` stub enforces real `-p=<text>` delivery (rejecting bare `-p` followed by another flag and verifying stdin is empty and the prompt arrives in `-p=<text>`, including a prompt starting with `-`).
- **Ownership boundary**: `machine/lib/aside-turns.js`, `connectors/agy/machine.js`, `connectors/README.md`, `machine/test/aside-turns.test.js`, `docs/plans/agy-aside-support/reports/R1.md`.
- **Lane**: `standard` / `--provider gpt`.
- **Validation**:
  - `node --test machine/test/connectors-contract.test.js machine/test/char-lib-basics.test.js machine/test/name-guard.test.js machine/test/aside-turns.test.js machine/test/adapters-loaded.test.js`
  - Live `agy` verification via `AsideTurns.start` (or `connectors/agy/machine.js` argv) is re-run by the verifier in attempt 2.
