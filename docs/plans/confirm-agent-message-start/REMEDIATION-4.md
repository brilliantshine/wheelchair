# Remediation 4 — Scope the staged-clear receiver to its event route

The independent verifier passed at `fcac62ddc6ba7d27eaaed5feadf606ff73c5547b`. Its full run had these raw results with four Node workers and four browser workers.

```text
commit fcac62ddc6ba7d27eaaed5feadf606ff73c5547b
suite viewer-browser exit 1 seconds 1743
suite viewer-node exit 0 seconds 451
suite machine exit 1 seconds 709
suite test-support exit 0 seconds 83
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 21
suite install exit 0 seconds 101
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 36
```

All previous readiness and stop failures cleared. Viewer Node passed all 3,051 checks, including planning experience. The Firefox debounce check passed in the browser run. Exact comparison-commit failures were reproduced for these tests.

- Machine name guard: exact Gemini provider-order assertion at `viewer/pages/settings.js:2801` and `:2803` also fails at `a9281d383c12ca4551baeaab617b7f914c51031a`.
- Chromium model picker: `viewer/test/app-terminal-controls.spec.js:295` times out at `:325` with .tv-guidance empty when “only accepts Back” is expected. Exact case and error reproduced twice in twelve isolated repetitions on `a9281d383c12ca4551baeaab617b7f914c51031a`.

One new failure remains open. The `machine/test/service.test.js:6223` staged-clear fixture raised “Unexpected end of JSON input” in its fake HTTP receiver at line 6228. The complete service fixture file (245 tests) and 36 focused repetitions passed at the comparison commit, so the failure is not accepted as baseline. The fixture currently parses every incoming request as JSON, including unrelated methods and paths.

## T13 narrowly harden the event fixture

Own `machine/test/service.test.js` and `reports/T13.md`. Give the isolated fake the same method and route boundary as the expected machine event API. Keep its event body validation and all existing exact-ID, staged clear and restart assertions. Carry forward the T12 machine checks and both timing retry commands from Remediation 3 to the new verifier.
