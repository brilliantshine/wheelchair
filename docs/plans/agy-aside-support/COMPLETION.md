---
slug: agy-aside-support
date: 2026-11-29
implemented-by: "T1: standard / gpt-6.1-terra; T2: light / gpt-6-luna; T3: standard / gpt-6.1-terra"
verified-by:
  - round: 1
    lane: "claude / claude-opus-5-5"
    checks: "gpt / gpt-6.1-terra, gpt-6-luna"
  - round: 2
    lane: "claude / claude-opus-5-5"
    checks: "gpt / gpt-6.1-terra, gpt-6-luna"
  - round: 3
    lane: "claude / claude-opus-5-5"
    checks: "gpt / gpt-6.1-terra, gpt-6-luna"
---

# Completion Report — Antigravity aside support

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| 1.1 Manifest flags `asideRequiresFullAccess` and `asideSeedContext` in `connectors/contract.js` and documented in `connectors/README.md` (including `asidePrepare` 3rd `input` arg and `asideArgv` `context.prepared`) | this run | `connectors/contract.js:14,54`, `connectors/README.md:134-141,290-292` | `node --test machine/test/connectors-contract.test.js` |
| 1.2 `connectors/agy/manifest.js`: `capabilities.aside: true`, `asideParentField: "agy_conversation_id"`, `asideRequiresFullAccess: true`, `asideSeedContext: true` | this run | `connectors/agy/manifest.js:20,119-121` | `node --test machine/test/connectors-contract.test.js` |
| 1.3 Regenerate `connectors/registry.json` via `node connectors/export.js` | this run | `connectors/registry.json` | `node connectors/export.js --check` |
| 1.4 `viewer/app/providers.js` shape unchanged (`PROVIDERS.gemini.asideFork` derived from `m.capabilities.aside`) | pre-existing | `viewer/app/providers.js:4` | `node --test machine/test/connectors-contract.test.js` |
| 1.5 Update `protocol/app/aside.md` and `protocol/app/AGENTS.md` for seeded excerpts | this run | `protocol/app/aside.md:7-10,21-29`, `protocol/app/AGENTS.md:21` | Diff inspection against Spec §1.5 |
| 1.6 Update `viewer/app/API.md` and `machine/API.md` for Antigravity aside support and Full-access requirement | this run | `viewer/app/API.md:14`, `machine/API.md:24` | Diff inspection against Spec §1.6 |
| 2.1 Require Full access at aside creation (`create` in `viewer/app/asides.js`) | this run | `viewer/app/asides.js:60` | `node --test viewer/test/char-hub-dispatch.test.js viewer/test/app-asides.test.js` |
| 2.2 Require Full access before dispatching new turns (`claim` and `call` 404 branch + `item.body.access = 'full'` refresh while preserving polling of existing `aside.turn`) | this run | `viewer/app/asides.js:117-122,154-160` | `node --test viewer/test/app-asides.test.js` |
| 2.3 Bounded chronological `buildSeedContext`, storing `seed_context` on `create`, prepending delimited block on first turn only (`prompt`) | this run | `viewer/app/asides.js:29-49,67` | `node --test viewer/test/app-asides.test.js` |
| 2.4 Strip `seed_context` from `brief()`, `GET /asides/:id`, `GET /threads` (full and `?view=list`), and `POST /threads/:id/open` | this run | `viewer/app/asides.js:11-14`, `viewer/app/routes.js:779,891,896,1003` | `node --test viewer/test/app-asides.test.js` |
| 3.1 Enforce `asideRequiresFullAccess` in machine `validate(i)` | this run | `machine/lib/aside-turns.js:66` | `node --test machine/test/char-lib-basics.test.js machine/test/aside-turns.test.js` |
| 3.2 Pass `input` to `asidePrepare` and `{ prompt, servers, prepared }` to `asideArgv` | this run | `machine/lib/aside-turns.js:119-124` | `node --test machine/test/aside-turns.test.js` |
| 4.1 Shared `resolveAgyLaunch` helper for `launchContext` and `asidePrepare` | this run | `connectors/agy/machine.js:44-54,90,93` | `node --test machine/test/aside-turns.test.js` |
| 4.2–4.6 `asideModel`, `asidePrepare`, `asideArgv`, `asideMessage`, `asideResult` (with `parseAgyJson`, `LIMIT_RE`, `denied_actions`, no `asideNewId`) | this run | `connectors/agy/machine.js:55-64,92-112` | `node --test machine/test/connectors-contract.test.js machine/test/char-lib-basics.test.js machine/test/aside-turns.test.js` |
| 6.1–6.5 Updated and added unit/characterization/browser tests | this run | `machine/test/connectors-contract.test.js`, `machine/test/char-lib-basics.test.js`, `machine/test/aside-turns.test.js`, `viewer/test/char-hub-dispatch.test.js`, `viewer/test/app-asides.test.js` | Targeted validation commands below |

## Deviations from plan

None.

## Routers

- `protocol/app/AGENTS.md`: updated line 21 (`aside.md` row) to describe an aside as a copy or seeded excerpt of the lead's conversation (read-only by default, full access when enabled). No other routers needed updates; no ownership moved between directories.

## Validation evidence

All targeted validation commands passed:

1. `node connectors/export.js --check` — exit 0.
2. `node --test machine/test/connectors-contract.test.js machine/test/char-lib-basics.test.js machine/test/name-guard.test.js machine/test/aside-turns.test.js machine/test/adapters-loaded.test.js` — 22/22 passed:
   ```text
   ℹ tests 22
   ℹ suites 0
   ℹ pass 22
   ℹ fail 0
   ```
3. `node --test machine/test/name-guard.test.js` (post-T3) — 2/2 passed.
4. `node --test viewer/test/char-hub-dispatch.test.js viewer/test/app-asides.test.js viewer/test/minimal-manifest.test.js` — 35/35 passed:
   ```text
   ℹ tests 35
   ℹ suites 0
   ℹ pass 35
   ℹ fail 0
   ```
5. `npm --prefix viewer run test:browser -- test/app-asides.spec.js` — 4/4 passed (15.2s):
   ```text
   ✓ 1 [chromium] › test/app-asides.spec.js:10:1 › selection, aside links, rebuilding and finishing (8.9s)
   ✓ 2 [chromium] › test/app-asides.spec.js:51:1 › archiving makes all aside controls read-only and hides creation controls (2.6s)
   ✓ 3 [chromium] › test/app-asides.spec.js:90:1 › a selection in the chat survives a card update and the chat catches up once it clears (2.6s)
   ✓ 4 [chromium] › test/app-asides.spec.js:109:1 › one copy of a pinned card holds its ids when the pins fold or open with chat text selected (342ms)
   4 passed (15.2s)
   ```

## Known gaps / residual risks

- See `PLAN.md` `## Accepted Risks` (global/workspace MCP servers remain reachable in full-access Antigravity asides; hub/machine version skew rare path; `maxChars <= OMISSION.length` rare path).
- See `PLAN.md` `## Check Once Built` #1 (live `agy -p` stdin fork + `--conversation` stdin resume check to be verified during Stage 4).
- Pre-push full test suite (`bash test-support/full-run.sh`) will run after verifier pass per `AGENTS.md` `Test picker and full run`.

## Remediation rounds

### Remediation 1

- **Gap from verification attempt 1 (`9428cd6f`, `claude / claude-opus-5-5`)**: Installed `agy` 1.5.20 requires the prompt as the value of `-p` (`-p=<text>`) and ignores stdin; sending `['agy', '-p', '--output-format', 'json', ...]` exited 2 (`Error: -p took "--output-format" as its prompt`).
- **Fix (R1, `standard / gpt-6.1-terra`, commit `a5928345`)**:
  - Updated `PLAN.md` Decision 9 and Spec §§3.2, 4.4–4.5 to pass `context.message` to `asideArgv`, pass `-p=<text>` in `connectors/agy/machine.js`, and close stdin empty from `asideMessage`.
  - Updated `machine/lib/aside-turns.js:124`, `connectors/agy/machine.js:94-100`, `connectors/README.md:134-141`, and `machine/test/aside-turns.test.js` (stub now enforces real `-p=<text>` rule, rejects bare `-p` followed by another flag, asserts empty stdin, and tests leading-hyphen prompts).
- **Validation**: `node --test machine/test/connectors-contract.test.js machine/test/char-lib-basics.test.js machine/test/name-guard.test.js machine/test/aside-turns.test.js machine/test/adapters-loaded.test.js` — 22/22 passed.

### Remediation 2

- **Gap from full run on commit `25cc69da` (after verification attempt 2 passed)**: `viewer/test/app-snapshot.test.js:76:1` (`list matches the captured response without rereading unchanged files`) failed because `viewer/app/routes.js:779` unconditionally added `asides: []` to threads whose stored record had no `asides` property (`viewer/app/routes.js:1003` had the same pattern).
- **Fix (R2, `standard / gpt-6.1-terra`, commit `6853de8a`)**:
  - Updated `viewer/app/routes.js:779` and `viewer/app/routes.js:1003` to only map `asides` through `publicAside` when `record.asides` / `thread.asides` is present, preserving absent `asides`.
  - Also aligned the three remaining stale "stdin" wording references in `PLAN.md` (Overview diagram, §6.3, Check Once Built #1) with Decision 9 (`-p=<text>`).
- **Validation**:
  - `node --test viewer/test/app-snapshot.test.js viewer/test/app-asides.test.js viewer/test/char-hub-dispatch.test.js viewer/test/minimal-manifest.test.js` — 44/44 passed.
  - `node --test machine/test/name-guard.test.js` — 2/2 passed.

## Full test suite (`full-run.sh`)

Run on verified commit `b7a93279fd9a64efb5c833692bdd55ed58209202` after verification attempt 3 (`VERDICT: PASS`):

```text
commit b7a93279fd9a64efb5c833692bdd55ed58209202
suite viewer-browser exit 1 seconds 559
suite viewer-node exit 0 seconds 132
suite machine exit 0 seconds 173
suite test-support exit 0 seconds 39
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 20
suite install exit 0 seconds 43
suite sudo-helper exit 0 seconds 9
```

### Failures confirmed already on `main` (`6350ecf14d5b58e701cfa31144840ce57ad739b4`)

In `viewer-browser` (2015 passed, 43 skipped, 8 failed), all 8 failures are the same 4 midnight-crossing tests in `viewer/test/app-accounts.spec.js` (lines 617, 625, 632, 640 in both Chromium and Firefox), where `iso(2 * HOUR)` / `iso(3 * HOUR)` near midnight formats with a weekday prefix (`about Mon 01:45 AM` / `about Mon 02:45 AM`) instead of matching `/^Waiting for ..., about \d/`.

Re-running `npm --prefix viewer run test:browser -- test/app-accounts.spec.js -g "lead waiting line"` on comparison commit `6350ecf14d5b58e701cfa31144840ce57ad739b4` reproduced the exact same 8 failures with the exact same error (`8 failed, 2 passed`, exit 1):
- `[chromium]` & `[firefox]` `test/app-accounts.spec.js:617:3` (`Expected pattern: /^Waiting for GPT to refill, about \d/`, `Received string: "Waiting for GPT to refill, about Mon 02:50 AM"`)
- `[chromium]` & `[firefox]` `test/app-accounts.spec.js:625:3` (`Expected pattern: /^Waiting for GPT to refill, about \d/`, `Received string: "Waiting for GPT to refill, about Mon 02:50 AM"`)
- `[chromium]` & `[firefox]` `test/app-accounts.spec.js:632:3` (`Expected pattern: /^Waiting for room, about \d/`, `Received string: "Waiting for room, about Mon 02:50 AM"`)
- `[chromium]` & `[firefox]` `test/app-accounts.spec.js:640:3` (`Expected pattern: /^Waiting for default to refill, about \d/`, `Received string: "Waiting for default to refill, about Mon 01:50 AM"`)
