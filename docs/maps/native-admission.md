# Native launch admission

Checked against `a1edda905a2a4cf05b848901ad6df5d0df3fdece` (fetched `origin/main` `4384026babd846c35c8d629c48318363d6d7ff58`). Files covered: `machine/lib/native/{selection,documents,edit,integration,lead,check}.js`, `machine/service.js`, `viewer/app/{machine-client,start-problems}.js`, `connectors/codex/native.js`.

```text
machine configuration -> validate and enroll projects -> advertise start capabilities
 -> hub placement -> machine preflight -> checkout and parent checks -> profile -> runner
                         | refusal                    | no profile, required
                        wait / error                           409
```

The service reads `native_runtime` at initialization. An absent block leaves startup options alone; a present block requires protocol 1 and nonempty distinct absolute projects, sets `nativeRequired`, validates typed optional flags and their dependencies, and grants the configured projects shell access. The accepted legacy `coordinator_shell_projects` grants nothing; configured `members` is validated then removed (`machine/service.js:1225-1231`, `machine/lib/native/selection.js:403-490`). Enrollment compares exact normalized path strings, not realpaths; checkout validation separately uses realpath and Git common directory (`selection.js:9-14,135-143,456-468`). Multi-repo needs the primary enrolled, planning enabled and a matching ordered group and workspace (`selection.js:88-112,209-227`).

Codex has the direct pilot; other native adapters need explicit provider selection. A native child needs enabled children, a same-thread native parent and further role, checkout and instance checks. Planning, builds, writes, merges and documents have separate gates (`connectors/codex/native.js:204`, `machine/lib/native/selection.js:177-286,307-330`). Document and edit operations recheck current grants, and merges check their flags (`machine/lib/native/documents.js:200-237`, `machine/lib/native/edit.js:38-53`, `machine/lib/native/integration.js:17-18`). A required native parent and a native restart remain pinned even after its enrollment disappears, but the pin does not itself grant admission (`selection.js:289-304`).

Discovery exposes required bits and available CLIs by project and role plus native and restart protocols and eligible session identities. With no enrollment it exposes no native fields (`selection.js:342-400`, `machine/service.js:7868`). The hub treats missing observation as unknown and also inherits a required bit from saved native leads (`viewer/app/start-problems.js:19-50`). The hub routes explicitly pinned starts to `/v1/native/sessions`; an old machine's 404 becomes a 409, and a malformed success is unconfirmed (`viewer/app/machine-client.js:73-102`). The newer machine also enforces local policy on ordinary starts (`machine/service.js:2664-2667,2831-2840`).

The isolated comparison profile checks the configured Bubblewrap executable and creates a pinned, isolated Git tree; it is one possible grant, not a requirement for every native build (`machine/lib/native/selection.js:117-132,229-245`, `machine/lib/native/check.js:14-16,39-50,110-143`).

## Not checked

Provider tool loading, platform support, Settings, and detailed terminal parity are covered by separate research. Restart, delivery and role-specific consequences are mapped in [terminal-free-everywhere](../plans/terminal-free-everywhere/MAP.md).
