# Terminal-free everywhere: partial map

Checked against source `5be96fbacafc02554f2138aabf981dcd5ab6fe58`; fetched `origin/main` is `4384026babd846c35c8d629c48318363d6d7ff58`. This is an incomplete map, not a design or a claim that all briefed paths were checked.

```text
machine configuration -> startup validation -> status advertises native starts
  -> hub placement -> machine preflight -> checkout and parent checks -> native runner
                         | refusal                           | failure
                     wait or skip                        start problem
```

## Admission and status

The machine reads `native_runtime` at service construction (`machine/service.js:1231`). If absent, the startup options remain unchanged; if present it cannot be combined with native startup options and must have protocol 1 and an array of projects. Unknown or ill-typed fields fail startup, and the common parser requires nonempty, distinct absolute projects and known providers (`machine/lib/native/selection.js:405-481`). Configuration makes native required in enrolled projects, but does not turn on omitted role flags. `children`, `planning`, `special`, `builds`, `worker_writes` and `build_merges` are explicit booleans; `additional_clis` selects providers, `documents` selects a slug or `@thread`, and `sandbox` is accepted only as a Linux sandbox option. The legacy `coordinator_shell_projects` is parsed but no longer grants access; configured projects are copied to the shell-project grant (`machine/lib/native/selection.js:414-430`). Planning, builds and documents require children; merges require builds and worker writes; sandbox requires builds and an explicit provider list (`machine/lib/native/selection.js:482-490`).

Discovery advertises per-project `native_starts`, assistant capability, protocol and restartable session identities only when a project is enrolled (`machine/lib/native/selection.js:342-400`). The hub treats absent availability as unknown, and also inherits a native-required policy from the parent or latest lead (`viewer/app/start-problems.js:19-35`). A required native child of a terminal lead is refused with “This thread's lead still runs in a terminal. Restart the lead first.” (`viewer/app/balancer.js:215`); machine preflight independently rejects a required child of a terminal parent and a protocol mismatch (`machine/lib/native/selection.js:358-373`). The version and login checks skip a definitely unavailable provider or wait, but an unknown observation is not evidence of a problem (`viewer/app/start-problems.js:8-16,37-77`).

## Switch details

Enrollment compares the input project string exactly with a normalized configured absolute path; it does not resolve symlinks at enrollment. Checkout verification separately resolves real paths and Git common directories (`machine/lib/native/selection.js:9-14,135-143,456-468`). An array enrolls separate projects, not a combined workspace. A multi-repo launch requires the primary path enrolled, planning enabled, matching ordered aliases and paths and matching parent workspace; configured `members` is validated then discarded, while direct startup options may retain it (`machine/lib/native/selection.js:88-112,209-227,423-430`).

`nativeRequired` defaults off in direct startup options; machine.json sets it true. It restricts but does not grant eligibility; the native parent's saved required bit and restart attempt persist the restriction after removal (`machine/lib/native/selection.js:289-304,403-431`). `nativePilotProviders` defaults empty: Codex is the direct pilot, the other adapters need selection; `nativeHistoryProvider`, `nativeMessagingProvider` and `nativeReadOnlyTools` are separate startup-only experimental profiles (`machine/lib/native/selection.js:177-189,200-208,271-286,436-478`, `connectors/codex/native.js:204`). `nativeShellProjects` grants bypass-mode command access only for enrolled exact paths, subject to role and provider sandbox; configured policy populates it from projects (`machine/lib/native/selection.js:16-25,428-430`). Documents and edits revalidate grants during use; build merge checks the live flags (`machine/lib/native/documents.js:169-181,200-237`, `machine/lib/native/edit.js:38-53`, `machine/lib/native/integration.js:17-18`). `members` and the other validated startup options are not live-reloaded: service reads configuration during initialization (`machine/service.js:1231`; `machine/lib/native/selection.js:403-431`).

Status includes per-kind available CLI lists and required bits, protocol 1 and eligible native restart identities; absent enrollment advertises none (`machine/lib/native/selection.js:342-400`, `machine/service.js:7868`). A newer hub pins required launches to `/v1/native/sessions`: an older machine's 404 becomes a 409 instead of a terminal start; malformed success remains unconfirmed (`viewer/app/machine-client.js:73-102`). An older hub using the ordinary endpoint cannot use this protection, but the newer machine applies its local preflight and final selection there too (`machine/service.js:2666-2667,2831-2838`).

## Start matrix

For each row the five columns mean Codex, Claude, Antigravity, Kimi, Pi in that order. **D** means eligible as direct Codex pilot; **S** means eligible only when explicitly selected in `additional_clis` (or direct startup provider list); **N** means this is not a native session. Eligibility is not a guarantee: installed config makes an enrolled launch required, so failure of any condition is a refusal, whereas without required policy a failed selection falls through to tmux (`machine/lib/native/selection.js:177-189,289-330`, `machine/service.js:2831-2852`). All S adapters must be installed and pass their own version/profile checks. All grouped rows additionally require the primary enrolled, planning enabled, exact workspace/group and parent bindings (`selection.js:97-112,209-227`).

| Role / launch | Codex | Claude | Antigravity | Kimi | Pi | Conditions, single and grouped |
|---|---|---|---|---|---|---|
| Lead; package coordinator | D | S | S | S | S | Enrolled project; new checkout or validated stopped restart. Package coordinator is still role lead (`selection.js:209-227,271-286`, `machine/service.js:2519-2520`, `viewer/app/sessions.js:1054`). |
| Sub-lead, planning | D | S | S | S | S | Native lead parent, children and planning, newly created checkout and planning purpose (`selection.js:250-254`). |
| Sub-lead, build | D | S | S | S | S | Native lead parent, children and builds; bound build, checkout and instance; selected non-Codex needs coordinator conditions or command grant (`selection.js:127-132,229-249`). |
| Worker | D | S | S | S | S | Native parent and children; writes need worker_writes and own checkout; build worker also needs builds and bound build/report (`selection.js:229-245,281-285`). |
| Reviewer, researcher | D | S | S | S | S | Native parent and children; selected non-Codex reader profile needs planning and matching lead checkout, unless command grant (`selection.js:194-208`, `machine/lib/native/snapshot.js:10-13`). |
| Mapper, designer | D | S | S | S | S | As reviewer plus documents for non-Codex reader; same lead instance and checkout (`selection.js:194-208`). |
| Verifier, including steps-only | D | S | S | S | S | Native parent and children; own checkout with command grant for selected providers; role selection does not distinguish steps-only (`selection.js:229-245,281-286`). |
| Comparison verifier | D | S | S | S | S | Bound comparison, parent and separate checkout; selected provider requires command grant or isolated check profile and revision (`selection.js:117-125,229-239`). |
| Assistant; project lead | D | S | S | S | S | `special` enabled; assistant independent of enrolled path, project lead requires it. Grouped special starts are refused (`selection.js:209-227,256-269`). |
| Aside | N | N | N | N | N | Separate fork/resume process with pipes, not native-session selection or tmux; availability and provider model rules apply (`viewer/app/asides.js:87-105,223-237`, `machine/lib/aside-turns.js:217`). |
| Account sign-in | N | N | N | N | N | Separate login terminal and tmux keys (`machine/service.js:7719-7733,8602-8613`). |

The machine rejects a required native child of a terminal parent before checkout; the hub presents “Restart the lead first” (`machine/lib/native/selection.js:358-373`, `viewer/app/balancer.js:215`). Native selection also refuses changed project, unsupported adapter/profile, stale parent instance, wrong workspace, invalid build or disabled feature; required final selection returns 409 instead of terminal fallback (`selection.js:182-227,229-286`, `machine/service.js:2831-2838`). Sign-in uses a terminal; ordinary sessions that do not select a native profile use tmux (`machine/service.js:2842-2852,7719-7733`).

## Platform and providers

The legacy isolated check is Linux-only, requires an absolute executable named `bwrap`, and validates a real namespace probe. It unshares user and network namespaces, clears the environment and exposes a pinned Git tree rather than the host checkout (`machine/lib/native/check.js:14-16,39-50,71-106`). This is not a general description of every native agent: the installed shell grant does not require this legacy sandbox (`machine/API.md:533,540`). The terminal launcher tries a user systemd scope on Linux and falls back on failure; Darwin skips it (`machine/service.js:2805-2806,2869`).

Native minimums in connector manifests are Codex 0.178.0, Claude 2.1.348, Kimi 2.10.1, Antigravity 1.5.31 and Pi 1.10.0 (`connectors/codex/manifest.js:3`, `connectors/claude/manifest.js:3`, `connectors/kimi/manifest.js:3`, `connectors/agy/manifest.js:3`, `connectors/pi/manifest.js:3`). Claude native passes `--strict-mcp-config` and explicit tools (`connectors/claude/native.js:17-20`); Pi native passes `--no-extensions` and `--no-skills` (`connectors/pi/native.js:13-14`).

## Mac CI evidence

The workflow runs portable suites and the native runner/provider tests on both Mac architectures; pull requests run Intel only and main pushes also run Apple Silicon (`.github/workflows/ci.yml:21-29,56-62`). Before PR 449, [main run 52109647493](https://github.com/brilliantshine/wheelchair/actions/runs/52109647493) records Intel and Linux success and Apple Silicon cancelled after 15 minutes. The [PR 449 merge run 52248608142](https://github.com/brilliantshine/wheelchair/actions/runs/52248608142) records success on Linux, Intel Mac and Apple Silicon. The job record alone does not establish which step, if any, had begun in the cancelled job.

## Diagnostic boundaries

Native owner journals are read from `events.jsonl` (`machine/lib/native/owners.js:151`); runner faults and stopped events are distinct records (`machine/lib/native/runner.js:237,381`). Report collection and filtering are implemented separately in `viewer/app/problem-report.js`, `viewer/app/report-filter.js` and `machine/lib/report-logs.js`; their exact coverage of native journals is not established here.

## Not checked

The full switch reader/writer and environment inventory, old-version compatibility, all roles and restart paths including live helpers and resumed conversations, installer/bootstrap/update and sandbox provenance or platform limits, installer versions and one-provider failure behavior, scripted Mac build fixtures and cancelled-job step evidence, Settings and Projects controls, report fields/redaction and all native failure records, complete per-provider terminal/native capability comparison, terminal UI parity, non-Wheelchair projects and WSL access, and affected protocol and guide documents. Existing maps have not been refreshed against their full covered file sets. No live service or session was started or changed.
