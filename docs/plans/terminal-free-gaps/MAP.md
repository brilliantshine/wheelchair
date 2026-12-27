# Map: terminal-free gaps

Checked against worktree `67e9d155ef18c1473734953baa72fa16e867e0b7`. The existing [native-by-default map](../native-by-default/MAP.md) supplies a detailed earlier trace; its line references require rechecking. PR #445 merged as `d805f11ea`. The earlier design at `7e37c6802` was not reviewed. This is an incomplete working map, not a design approval.

```text
machine.json enrollment -> hub launch -> native preflight -> checkout and role selection
                                           | refusal
                                         409/422
  -> native runner and scoped tools -> provider -> receipt and queued reports
```

## Enrollment and multi-repo

The service reads `native_runtime` at initialization (`machine/service.js:1214`). If absent, `configured` returns the existing options unchanged; if present it requires protocol 1, a nonempty absolute projects list, and typed recognized flags, sets nativeRequired, and translates the members, sandbox, documents and provider options (`machine/lib/native/selection.js:308-335,340-395`). Adding one project path enrolls it on the next service initialization; it does not independently enable children, providers, documents, writes, sandbox, or groups. Existing single-string legacy identity fallback behaves differently from a list (`selection.js:11-29`). A required native parent also keeps descendants pinned after enrollment changes (`selection.js:240-253`).

An authenticated hub launch carries the project and group; the machine still makes and validates the checkouts. `sameRepositories` compares ordered alias/path lists, and whole groups additionally by ID and primary, deliberately omitting starting branches (`machine/lib/native/selection.js:51-78`). Selection requires planning and the one configured member list, an enrolled primary, matching inherited group and exact per-alias worktree bindings (`selection.js:138-180`). `canCheck` independently checks that same list (`selection.js:81-92`); `documents.workspace` rechecks the configured list, parent identity, primary, per-alias source and checkout (`machine/lib/native/documents.js:20-38,218-232`); `edit` rechecks the list and matching parent (`machine/lib/native/edit.js:38-53`). `check.prepare` validates each alias, path, Git common directory and pinned revision (`machine/lib/native/check.js:71-105`); it does not itself authorize a configured group. Loosening selection alone therefore still rejects document and edit calls, and dropping identity checks would allow a differently bound group. Group identity and member worktrees must stay bound independently of starting branches.

PR #445 already made document bindings omit base-branch metadata (`machine/lib/native/documents.js:13-24`), so the old design's blanket claim that these digests still include the whole based object is stale. Its ideas of using ordered repository identity and retaining checkout binding remain relevant, but its proposed global default and ignored existing opt-in policy are round 3, and its explicit no-terminal-fallback decision contradicts this round's IDEA. Its shell and MCP proposals need a fresh access comparison before adoption.

## Role admission and isolation

Selection is conditional on enrollment, native parent, instance identity, capability flags, checkout and provider; the table gives the additional role/provider/platform gate, not an unconditional promise. “Other” means Claude, Kimi, Antigravity or Pi/OpenRouter, explicitly selected in `additional_clis`. Codex is the `pilotLead` connector. Platform L+ is Linux with a configured working absolute bwrap; L− is Linux without it; M is macOS; W is WSL, subject to the same Linux bwrap test. The code tests platform and binary configuration first and probes bwrap on preparation (`machine/lib/native/check.js:14-16,71-106`).

| Role | Codex: L+/L−/M/W | Other: L+/L−/M/W | Exact additional gate |
|---|---|---|---|
| Lead | eligible all | eligible all | Enrolled; direct Codex or selected provider; ordinary new lead or permitted restart (`selection.js:138-158,223-235`) |
| Planning sub-lead | eligible all | eligible all | planning, children, selected/direct, created checkout, lead parent and purpose planning (`selection.js:202-206`) |
| Build sub-lead | eligible all | eligible all | guarded build, children/builds; other providers also documents, worker writes and build merges, comparison mode (`selection.js:94-100,182-200`) |
| Worker, guarded | eligible all | L+/W with bwrap only; L−/M no | comparison mode, writes, created checkout, accepted task and matching started builder; other providers use `canCheck` (`selection.js:81-92,182-198`) |
| Verifier, guarded, including quick | eligible all | L+/W with bwrap only; L−/M no | comparison mode, revision and matching started builder; other providers use `canCheck` (`selection.js:81-92,188-192`) |
| Reviewer / researcher / mapper / designer | eligible all | eligible all subject to reader profile | children and lead binding; selected non-Codex reader needs planning, pinned shared checkout, and documents for docs-reader modes (`selection.js:151-158,181,223-235`) |
| Assistant / project lead / project-lead researcher | eligible all | eligible all | special flag and correct role/parent; group is refused (`selection.js:159-175,208-221`) |
| Unguarded ordinary worker / verifier and steps-only | conditional, not equivalent to guarded comparison | conditional, not equivalent to guarded comparison | Unguarded selection falls through to role; standalone sandbox verifier preparation has separate conditions. Do not infer full execution parity from selection alone (`selection.js:223-235`, `machine/lib/native/lead.js:456-466`). |

All rows additionally have the group restrictions above. The exact distinction between selection and a working runtime matters: selected non-Codex comparison workers and verifiers are switched to sandbox tools and `check.prepare` before launch (`machine/lib/native/lead.js:400-421`). Bubblewrap unshares user/network namespaces, drops capabilities and environment, mounts system directories read-only, creates temporary home/work, and reconstructs only pinned Git objects, with resource and output limits (`machine/lib/native/check.js:3-16,39-50,110-143,156-180`). It excludes credentials, host checkout, history, network and installed project dependencies. This is narrower than an unrestricted terminal; sandboxed Codex has its own different permissions, so no blanket equivalence is safe (`connectors/codex/native.js:9-32`, `connectors/codex/machine.js:456-458,578-584`). The older design's claim that all ordinary workers are comparison-only is too broad: Codex has an unguarded `worker-write` branch (`selection.js:233-235`).

## Tools and documents

Terminal launch discovers project and shared folder tools, determines key stores, filters missing keys and collisions, builds script bridges/server entries and adds machine tools (`machine/service.js:3134-3193`). Secondary repository tools are explicitly reported as unloaded (`machine/service.js:3138-3140`). Native lead and sub-lead profiles expose project-tool inspection and keyed script runs, screen and Windows bridge; sandbox worker/verifier have edit/check plus their scoped role tools, not this project-tool interface (`machine/lib/native/tools.js:57-64,71-84,217,247`). In particular `wheelchair_check` does not run against the live checkout or its host dependencies.

With `documents: @thread`, the first IDEA must be committed through the document operation to create the native assignment. A helper checks that assignment and emits 409 “lead must create the plan first” if missing (`machine/lib/native/documents.js:173-185,201-213`). A plain Git commit does not perform assignment. The lead prompt already instructs using `wheelchair_document` for the first IDEA (`machine/lib/native/lead.js:392-398`), but the refusal should identify the missing assignment and the corrective path at the assignment check, and the start caller must preserve that message. Existing-plan adoption is a separate checked resume path requiring both IDEA and PLAN (`documents.js:150-170`).

## Refusals and versions

Preflight rejects an unsupported required provider, missing enrollment, child/planning/build grant or sandbox profile with 409; final selection can reject again after checkout (`machine/lib/native/selection.js:259-278`, `machine/service.js:2542,2664-2674`). A protocol pin uses a dedicated endpoint so an old machine cannot silently launch a terminal; missing route becomes 409, and malformed success is treated as unconfirmed, not proof no process started (`viewer/app/machine-client.js:73-100`). A fallback therefore must preserve attempt identity and distinguish confirmed refusal from uncertain start.

Codex native requires 0.178.0 (`connectors/codex/native.js:7-9`); native stream floors are Claude 2.1.348, Kimi 2.10.1, Antigravity 1.5.31 and Pi 1.10.0 (`connectors/claude/native.js:6`, `connectors/kimi/native.js:3`, `connectors/agy/native.js:14`, `connectors/pi/native.js:4`, `connectors/native-stream.js:9`). Launch extracts the status version and wraps factory failure in 422 “Unsupported native configuration for [cli] [version]”, without naming the floor or update action (`machine/lib/native/lead.js:341,483-490`). Ready check uses provider status and Codex login preflight (`viewer/app/ready.js:18-22,48-79`); Codex preflight checks authentication rather than this native floor (`codex/preflight.sh:51-74`). Separately Kimi terminal status requires 2.6.3 and Pi terminal status 1.5.2 (`connectors/kimi/machine.js:521-527`, `connectors/pi/machine.js:129-135`).

## Reports

Round 1 deliberately left Kimi as a nudge (D12, `docs/plans/prompt-helper-reports/PLAN.md:40-42`). Kimi 2.11.0 in `/home/collin/.kimi-code/bin/kimi` returned `_meta.steering.supported: true` in an initialize handshake, with no model turn. The common ACP adapter advertises submit/interrupt, rejects an overlapping request as “session busy”, and sends `session/prompt` (`connectors/native-acp.js:29-39,45-63`); it does not currently use that advertised capability. Codex sends `turn/steer` with an expected turn ID (`connectors/codex/native.js:60-64`); Claude correlates echoed input UUIDs (`connectors/claude/native.js:10-24`); Pi uses `prompt` with `streamingBehavior: steer` and distinguishes started, queued and handled (`connectors/pi/native.js:10-25,42-52`). Runner capability promotion and hub join eligibility are at `machine/lib/native/runner.js:321` and `viewer/app/turn-input.js:18-42`. Receipts prove submission disposition, not that a model acted exactly once.

## Size and overlap

Preliminary only: multi-repo 4–8 production files plus tests; admission and access 5–10 plus tests; tools 5–10 plus tests; fallback spans machine, hub, lifecycle and tests and is not independent of admission; version messages 3–6 and could stand alone; Kimi steering 3–6 and could stand alone. These ranges exclude guides and API contracts. The live thread `fe85c7628f70` overlaps `viewer/app/sessions.js`; round 1 recorded that overlap (`docs/plans/prompt-helper-reports/PLAN.md:33`).

## Not checked

This is incomplete: exact Kimi steering RPC and acknowledgment; full platform/provider terminal permission and MCP matrix; all refusal callers and user/starter presentation, retry, succession, account switch and mixed-transport queue behavior; exact test coverage and focused commands; all old-plan claims; complete map refresh and exact covered-file diffs; detailed hub multi-repo launch and version update feature. The prescribed fetch failed because this native mapper has no `WHEELCHAIR_SESSION_TOKEN`; `origin/main` is the locally available ref, not a freshly fetched one. No tests were run.
