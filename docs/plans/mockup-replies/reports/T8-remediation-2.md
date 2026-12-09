# T8 remediation 2 (workflow items 1–3)

## Changes
- `viewer/app/gallery-approval.js`: the newer-proposal fence now runs for every new agreement (press, typed, chat) before evidence is read; replays of a recorded agreement return earlier and stay idempotent. New `restoreBaseline` (op `restore-baseline {version_id, group_id?}`): lead-only, version must have a recorded (native or imported) agreement, optional group must belong to it, every member must be a live mockup card; touches no question, agreement or reply. Receipts now carry ordered `files [{id, path, title, width, height}]` (no proof fields).
- `viewer/app/gallery.js`: routes `restore-baseline`. `machine/service.js`: relays `version_id`, `group_id`. `viewer/app/card.js`: new `card.js restore-baseline <agreed-version-id> [--group <group-id>]`; existing commands unchanged.
- Docs: `protocol/app/{lead,cards-lead,designer}.md`, `machine/API.md`, `viewer/app/API.md`.
- Tests: `viewer/test/app-gallery.test.js` (fence with racing Approve press and newer pending question; exact files; v5 imported B + later C restore, new one-screen publish uses B for reply delta and labels, imported card rejects press/agree/restore-agreed, refused/ambiguous keeps current; CLI), `viewer/test/protocol-rules.test.js`, `machine/test/service.test.js`. Mutation check: removing the fence fails two tests.

## Validation
- Viewer gate (8 files): exit 0, 334 tests, 334 pass, 0 fail.
- Machine gate (5 files): exit 0, 200 tests, 200 pass, 0 fail.
- `git diff --check`: clean.
- Picker: see the final message.

## Choices
- New command `restore-baseline` keyed by agreed version id (restart context already lists `agreements` with version ids), rather than overloading `restore-mockups`; `--group` is an optional check.
- Fence ignores newer retracted and imported questions, as the old chat fence did; it applies to all evidence.
- Lead flow: agree first (reserving a Decision id), then copy the receipt `files` into Decision and Spec — files live in the receipt, with `path` as `docs/plans/<slug>/...`.
- `group_id` in the baseline receipt is null when several agreements share the version.

## Amendment (sub-lead acceptance review)
- The proposal receipt (first `question` post and exact same-key retry) now carries the frozen ordered `files`; the agreement receipt must equal it. `lead.md` restores the approved order: record the Decision with the files, run `agree-mockups`, confirm the agreement receipt's `files`, then write the Spec.
- Supersession is permanent: any accepted newer local (non-imported) proposal fences the older unpromoted question, even if the newer one is later withdrawn; exact replay of a recorded agreement stays idempotent. Duplicate `read_only` guard removed.
- `restore-baseline` docs say it relies only on the recorded sanitized agreement and validated version membership.
- Tests: proposal/replay files, after-withdrawal fence (mutation: restoring `!retracted_at` fails it). Viewer gate 334/334, machine gate 200/200, `git diff --check` clean.
- Choice: `files` is stored on the question's `mockups` snapshot at admission (replay of older cards recomputes it); the CLI prints `files` only when the hub returns it.
