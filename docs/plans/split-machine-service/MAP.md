# Machine service split: working map

Checked against `6f25a05755ea52d8dfaad79ad7d024495d552aef` (origin/main). This is incomplete and is not yet a complete basis for planning.

```text
service entry -> constructor -> init and recovery -> listen -> authenticated requests
                                   |                  |
                                   -> periodic work   -> spool retries and archive tick
```

The entrypoint parses arguments and constructs the service; `listen` awaits durable-state loading and recovery before binding HTTP, starts further timers, and drains event and card spools (`machine/service.js:1224-1352`, `machine/service.js:9328-9374`). The [startup map](../../maps/machine-service-startup.md) gives the order. Managers receive either the service or callbacks to its state; the [extraction survey](../../maps/machine-service-extraction.md) gives examples.

The parsed [responsibility inventory](../../maps/machine-service-inventory.md) identifies 275 methods and 44 top-level functions, with project own-line sizes and candidate groups. The method count matches an independent source count. The [direct state inventory](../../maps/machine-service-state.md) finds 157 non-method `this.*` names; an independent text count finds 412 distinct names, of which 255 are declared methods. These numbers exclude state accessed only by external modules, such as structured-hook polling state (`machine/lib/structured-turns.js:194-201`). The [external state candidates](../../maps/machine-service-external-state.md) show additional dependencies but do not trace aliases completely.

The [direct call graph](../../maps/machine-service-dependencies.md) finds 89 cross-group edges and one strongly connected component. It is limited to direct `this.method()` calls. Callback receivers, external mutations and prototype compatibility are important: production compares `emitEvent` with the prototype at `machine/service.js:4058` and `machine/service.js:7092`; tests create prototype-only objects and replace methods. The [outside-reference candidates](../../maps/machine-service-outside.md) collect direct imports, prototype construction and likely replacements, but are not an exhaustive consumer inventory.

The [large-function map](../../maps/machine-service-large-functions.md) gives own-line sizes, preliminary seams and ordered route-related conditions. In particular the planning Git gate can consume the request body before the later Git handler, which reuses it (`machine/service.js:8954-8961`, `machine/service.js:9215`). A small own-line size can conceal a large nested callback. The size law subtracts directly nested multiline function spans; moved named functions have a one-to-one allowance but a new file over 1,000 lines does not (`CONTRIBUTING.md:79-85`, `docs/plans/lint-and-size-limits/PLAN.md:78-123`).

The [test and tooling map](../../maps/machine-service-testing.md) lists the explicit service test-map entries, picker fallback, cache, lint and update path. The [churn map](../../maps/machine-service-churn.md) gives approximate historical positional counts and describes open [PR #437](https://github.com/brilliantshine/wheelchair/pull/437), which changes both temporary cleanup and HTTP dispatch.

## Not checked

These numbered areas are still incomplete:

1. Responsibility classification is location-based and needs a semantic check of every assignment, including top-level functions.
2. Shared state needs alias-aware tracing of external readers and writers, all initialization sites and all coordination objects; the tables are syntactic candidates.
3. Cross-group dependencies need external and indirect calls, and confirmation of module-level names and cycles.
4. The extraction survey lacks a complete classification and quantitative comparison.
5. Outside users need exhaustive field and method use, alias, source-text and line-reference tracing; candidate stubs need confirmation and three files in the candidate scan did not parse.
6. The long-function seam analysis needs complete shared-local and ordering checks, including every overlapping route match and the extracted structured-hook implementation.
7. The internals of called recovery and shutdown routines remain untraced.
8. Per-group test coverage and restart detection outside the mapped auto-update and installer paths remain untraced.
9. Churn is approximate positional mapping; historical line shifts can misclassify commits. Existing historical maps have not all been revalidated against current source.
