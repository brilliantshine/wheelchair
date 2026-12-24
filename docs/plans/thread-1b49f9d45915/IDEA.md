---
slug: thread-1b49f9d45915
status: confirmed
mode: thorough
created: 2026-12-23
---

# Catch regressions across Wheelchair components

## What we're building

Tighten Wheelchair's mapping, plan review, and build verification rules so changes are checked where one component's output becomes another's input. Audit the current rules and tests, and add targeted contract tests where they cover a concrete gap.

## Why — the problem

After PR #421 and PR #422, automatic Claude and Kimi upgrades left native launchers rejecting the new versions. Kimi also recorded `version_after: null`. Mapping left version observation and cache behavior unchecked, and validation tests mocked the connection between update and launch.

Recovery exposed two more gaps. Failed single-repo lead starts left new thread branches behind. Large parallel attachment replies triggered normal pipe backpressure that the runner reported as an unavailable CLI.

## What good looks like

- When a change alters shared runtime or external state, mapping identifies the downstream readers and checks that depend on it. The lead closes or explicitly resolves any unchecked item the Spec relies on before proceeding.
- When a change crosses a component or process boundary, plan review expects evidence that the real producer and consumer work together, through a test or a Check Once Built row. Review also catches default-on automation whose compatibility or failure handling is unclear when the environment changes.
- When a path can fail after allocating a resource, tests exercise that failure, verify a clean retry, and check sibling paths for the same cleanup. When a change raises payload limits or adds concurrent calls over a stream, pipe, or socket, tests send at least two concurrent payloads that exceed the buffer (>64 KiB).
- Each rule names the failure it prevents and has one authoritative home in the existing workflow. The audit covers the role protocols, the testing standard, and the protocol regression tests, with focused cross-connector tests where they fill a gap.

## Not doing

Updater-specific compatibility enforcement, rollback D2, and failure backoff D3 belong to “Make agent program updates solid” (stub `1cf1b14f8e3f`).

## Constraints

Extend existing checks and reuse existing fixtures where they exercise the relevant behavior. Follow `protocol/AGENTS.md` on rule ownership and failure-focused wording.
