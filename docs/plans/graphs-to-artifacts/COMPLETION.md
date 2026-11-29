---
slug: graphs-to-artifacts
date: 2026-11-28
implemented-by: standard / gpt-6.1-terra (T1-T4), standard / claude-sonnet-5-5 (T5)
verified-by:
  - round: 1
    lane: claude / claude-opus-5-5
    checks: standard / gpt-6.1-terra (T1-T4), standard / claude-sonnet-5-5 (T5)
  - round: 1
    lane: gpt / gpt-6.2-sol
    checks: standard / gpt-6.1-terra (T1-T4), standard / claude-sonnet-5-5 (T5)
  - round: 2
    lane: claude / claude-opus-5-5
    checks: standard / gpt-6.1-terra (T1-T4), standard / claude-sonnet-5-5 (T5), light / gpt-6-luna (R1-1), standard / claude-sonnet-5-5 (R1-2), light / claude-haiku-5-5 (R1-3)
  - round: 2
    lane: gpt / gpt-6.2-sol
    checks: standard / gpt-6.1-terra (T1-T4), standard / claude-sonnet-5-5 (T5), light / gpt-6-luna (R1-1), standard / claude-sonnet-5-5 (R1-2), light / claude-haiku-5-5 (R1-3)
  - round: 3
    lane: claude / claude-opus-5-5
    checks: standard / gpt-6.1-terra (T1-T4), standard / claude-sonnet-5-5 (T5), light / gpt-6-luna (R1-1, R2-1, R2-2), standard / claude-sonnet-5-5 (R1-2), light / claude-haiku-5-5 (R1-3, R2-3)
  - round: 3
    lane: gpt / gpt-6.2-sol
    checks: standard / gpt-6.1-terra (T1-T4), standard / claude-sonnet-5-5 (T5), light / gpt-6-luna (R1-1, R2-1, R2-2), standard / claude-sonnet-5-5 (R1-2), light / claude-haiku-5-5 (R1-3, R2-3)
---

# Completion Report — Rename graphs to artifacts

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| Non-goals preserved (`~/.cache/agent-graphs`, `format: "graph"`, `wc-graph`, `graphify`/`graphify-out/`, `diagram-sensitivity`, `/wheelchair/graph`, historical `docs/plans/`) | this run | `viewer/server.js:983-987`, `viewer/app/card.js:177-178`, `protocol/app/aside.md:31-32`, `protocol/artifacts.md:402-406`, `viewer/pages/diagram.js:17-32` | `viewer/test/registration.test.js`, `viewer/test/app-asides.test.js`, `sensitivity/test/run.sh`, `viewer/test/browser.spec.js` |
| §1.1 Plan artifact directory recognition (`artifacts/` + `graphs/`), `--open`/`--show`/write parent dir creation, error text, reserved `run.json`/`run-*.json`, `artifacts/run.json` preference over `graphs/run.json`, registered containment check, no live ENOENT fallback | this run | `viewer/server.js:1184-1216`, `viewer/server.js:1401`, `viewer/server.js:1637-1640`, `viewer/server.js:1681-1685` | `node --test viewer/test/server.test.js viewer/test/registration.test.js` (71/71) |
| §1.2 Live artifact file routes (`/wheelchair/artifact-form`, `/wheelchair/artifact-html`) + legacy aliases (`/wheelchair/diagram-form`, `/wheelchair/diagram-html`) | this run | `viewer/server.js:2139-2140` | `node --test viewer/test/server.test.js viewer/test/registration.test.js` (71/71) |
| §1.3 Standalone viewer archived `dir` param (`ARCHIVE.dir`, default `'graphs'`), `/artifact?file=...&dir=...`, child-graph `dir` preservation, comments updated | this run | `viewer/index.html:273, 298, 307, 452-456, 872, 1100`, `viewer/server.js:509` | `viewer/test/app-pictures.spec.js`, `viewer/test/browser.spec.js` |
| §2.1 Canonical `artifact` card kind, `roles.artifact`, `legacyKinds`, `artifactName` regex, legacy `diagram` schema, `image.mockup` (`artifact` XOR `graph`), CLI pre-post file checks + legacy ENOENT fallback | this run | `viewer/app/card.js:25, 32-48, 62, 177-179, 227, 324-363` | `node --test viewer/test/app-mockup-cards.test.js viewer/test/app-chat.test.js viewer/test/app-handoff.test.js` (63/63) |
| §2.2 Hub card acceptance & registration (`ASSISTANT_REFUSED_CARDS`, `artifact` registration, legacy `diagram` & `image.mockup.graph` canonicalization on ENOENT fallback to `artifacts/`, containment & 2 MiB checks) | this run | `viewer/app/cards.js:14, 101-106, 140-169` | `node --test viewer/test/app-mockup-cards.test.js` (63/63 suite) |
| §2.3 Handoff / export (`artifact` in `KINDS` and `case 'artifact':`) | this run | `viewer/app/handoff.js:6, 49` | `node --test viewer/test/app-handoff.test.js` (63/63 suite) |
| §2.4 Protocol contract test (`leadKinds` updated to `artifact`, `legacyKinds` skipped in section check and checked in `fields`/`roles`) | this run | `viewer/test/protocol-rules.test.js:34-46` | `node --test viewer/test/protocol-rules.test.js` (47/47) |
| §3.1 Archived thread routes (`GET /threads/:id/artifact`, `GET /threads/:id/artifact-html` + legacy `graph`/`diagram-html` aliases with `dir`) | this run | `viewer/app/routes.js:747-752, 792-797` | `node --test viewer/test/routes.test.js viewer/test/app-asides.test.js` (42/42) |
| §3.2 Archived git lookups (`dir` defaulting strictly to `'graphs'`, invalid `dir` -> 404, no cross-directory fallback, preserved return shape and 2 MiB/filename checks) | this run | `viewer/app/threads.js:305-327` | `node --test viewer/test/routes.test.js viewer/test/app-asides.test.js` (42/42) |
| §3.3 API documentation (`viewer/app/API.md` updated for `artifact` cards, routes, `dir`, and legacy aliases) | this run | `viewer/app/API.md` | `node --test viewer/test/routes.test.js viewer/test/app-asides.test.js` |
| §4.1 Shared card helper (`artifactName`, `artifactDir`, `source`, `fileKey`, `WCDiagram.draw`, `mockup`, `spotText`, error fallback) | this run | `viewer/pages/diagram.js:14-32, 72-97, 169-176` | Targeted Playwright browser suite (384/384) |
| §4.2 Thread page (`CARD_KINDS`, `isArtifact`, `image.mockup` forwarding & spot draft keys, `'artifacts/ · N artifact(s)'` sidebar label, `'Artifact kept on branch …'`) | this run | `viewer/pages/thread.js:176-179, 213, 536, 581, 714, 1416-1447` | Targeted Playwright browser suite (384/384) |
| §4.3 Full-size picture page, export & aside (`picture.js`, `picture-export.js`, `aside.js`; `'Picture · wheelchair'` preserved; `'Aside artifact'`, error copy) | this run | `viewer/pages/picture.js:14, 56, 84, 107-150`, `viewer/pages/picture-export.js:84`, `viewer/pages/aside.js:57` | Targeted Playwright browser suite (384/384) |
| §4.4 Stylesheet (`.card-artifact` alongside every `.card-diagram` selector) | this run | `viewer/pages/thread.css:203-204, 332, 475` | `viewer/test/app-pictures.spec.js` (`toHaveCSS`) |
| §5.1 `protocol/graphs.md` -> `protocol/artifacts.md` with redirect stub | this run | `protocol/artifacts.md:1-830`, `protocol/graphs.md:1-3` | `bash sensitivity/test/run.sh` (67/67) |
| §5.2 Protocol docs updated (`protocol/AGENTS.md`, `sensitivity.md`, `diagrams.md`, `app/cards.md`, `cards-lead.md`, `lead.md`, `designer.md`, `aside.md`, `assistant.md`) | this run | `protocol/AGENTS.md:16-17`, `protocol/sensitivity.md:41`, `protocol/diagrams.md:75-82`, `protocol/app/cards.md:56, 121`, `protocol/app/cards-lead.md:180-198`, `protocol/app/lead.md`, `protocol/app/designer.md:27`, `protocol/app/aside.md:31`, `protocol/app/assistant.md:66` | `bash sensitivity/test/run.sh` (67/67), `node --test viewer/test/protocol-rules.test.js` (47/47) |
| §5.3 Sensitivity test updated (`protocol/artifacts.md`) | this run | `sensitivity/test/run.sh:296, 307` | `bash sensitivity/test/run.sh` (67/67) |
| §5.4 Test picker `{a,b}` brace support, `test-map.json:31`, `pick-tests.test.js`, `browser.spec.js:2165` | this run | `test-support/pick-tests.js:22-26`, `test-support/test-map.json:31`, `test-support/test/pick-tests.test.js:103-108`, `viewer/test/browser.spec.js:2165` | `node --test test-support/test/*.test.js` (41/41), `viewer/test/browser.spec.js` |
| §5.5 `README.md` and `viewer/AGENTS.md` updated without reformatting routers | this run | `README.md:163, 245`, `viewer/AGENTS.md:4, 68, 75` | Manual inspection + `node --test test-support/test/*.test.js` |
| §5.6 Existing browser test updates & new unit/browser coverage (canonical, legacy, canonicalization, `dir` isolation, dedup, routes) | this run | `viewer/test/registration.test.js`, `viewer/test/app-mockup-cards.test.js`, `viewer/test/app-handoff.test.js`, `viewer/test/app-asides.test.js`, `viewer/test/app-pictures.spec.js`, `viewer/test/app-spot-comment.spec.js`, `viewer/test/app-threads.spec.js`, `viewer/test/app-diagrams-uploads.spec.js`, `viewer/test/app-picture-download.spec.js`, `viewer/test/app-chat-stability.spec.js`, `viewer/test/browser.spec.js` | All targeted suites passing |

## Deviations from plan

None.

## Routers

- `protocol/AGENTS.md`: listed `artifacts.md` as the canonical document and noted `graphs.md` as a redirect stub for running sessions (without reformatting).
- `viewer/AGENTS.md`: updated pointers from `protocol/graphs.md` to `protocol/artifacts.md` and documented that plan paths accept `artifacts/` or legacy `graphs/` (without reformatting).

## Validation evidence

All Spec targeted validation commands were re-run by the sub-lead and passed:

1. `node --test viewer/test/server.test.js viewer/test/registration.test.js`
```text
ℹ tests 71
ℹ suites 0
ℹ pass 71
ℹ fail 0
```

2. `node --test viewer/test/app-mockup-cards.test.js viewer/test/app-chat.test.js viewer/test/app-handoff.test.js`
```text
ℹ tests 63
ℹ suites 0
ℹ pass 63
ℹ fail 0
```

3. `node --test viewer/test/protocol-rules.test.js`
```text
ℹ tests 47
ℹ suites 0
ℹ pass 47
ℹ fail 0
```

4. `node --test viewer/test/routes.test.js viewer/test/app-asides.test.js`
```text
ℹ tests 42
ℹ suites 0
ℹ pass 42
ℹ fail 0
```

5. `bash sensitivity/test/run.sh`
```text
RESULT 67 passed, 0 failed
```

6. `node --test test-support/test/*.test.js`
```text
ℹ tests 41
ℹ suites 0
ℹ pass 41
ℹ fail 0
```

7. `npm --prefix viewer run test:browser -- app-mockups.spec.js app-diagrams-uploads.spec.js app-picture-download.spec.js app-threads.spec.js app-chat-stability.spec.js app-pictures.spec.js app-spot-comment.spec.js browser.spec.js`
```text
  384 passed (5.0m)
```

8. Follow-up `makeTemp` fix in `viewer/test/app-pictures.spec.js`: `npm --prefix viewer run test:browser -- app-pictures.spec.js`
```text
  9 passed (10.4s)
```

9. Full run (`bash test-support/full-run.sh` on verified commit `391d34447579d4a9f1a7e71cf092a79daa716fbe` — `summary.txt`):
```text
commit 391d34447579d4a9f1a7e71cf092a79daa716fbe
suite viewer-browser exit 0 seconds 1493
suite viewer-node exit 0 seconds 144
suite machine exit 0 seconds 135
suite test-support exit 0 seconds 28
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 23
suite install exit 0 seconds 45
suite sudo-helper exit 0 seconds 9
```

## Known gaps / residual risks

- Accepted risk from `PLAN.md` (review-round-3): pre-upgrade running lead + post-upgrade designer reusing the exact same versioned mockup basename in `artifacts/` as an existing file in `graphs/` (rare path per `realism.md`).

## Remediation rounds

### Remediation 1 (after Attempt 1 on `405a3970fd6793307909563d95c7d5ebc02eec4e`)

- **R1-1** (`gpt / gpt-6-luna`): updated `protocol/app/lead.md:1078` so revising a pre-upgrade flow in `graphs/` updates it in place (keeping existing saved `diagram` cards working) rather than moving it to `artifacts/`. Validated: `node --test viewer/test/protocol-rules.test.js` (`47/47`).
- **R1-2** (`claude / claude-sonnet-5-5`): added two end-to-end rolling-upgrade tests in `viewer/test/app-spot-comment.spec.js:488-544` covering legacy `diagram` mockup and legacy `image.mockup.graph` resolving under `artifacts/` through hub canonicalization, live iframe URL, spot-comment path, and archived `&dir=artifacts` render (using `makeTemp`). Validated: `npm --prefix viewer run test:browser -- app-spot-comment.spec.js` (`48/48` Chromium + Firefox).
- **R1-3** (`claude / claude-haiku-5-5`): added `'app-pictures.spec.js'` to `viewer/test/firefox-specs.js:27` per `CONTRIBUTING.md:93`. Validated: `node --test viewer/test/playwright-projects.test.js` (`2/2`) and `npm --prefix viewer run test:browser -- app-pictures.spec.js` (`18/18` Chromium + Firefox).
- Rare path accepted into `PLAN.md` Accepted Risks (`verification-1`): explicit invalid `?dir=` query param on standalone viewer archive URL (`viewer/index.html:307`).

### Remediation 2 (after Attempt 2 on `c396cf0b74d27154198327686f13b03820fa061e`)

- **R2-1** (`gpt / gpt-6-luna`): clarified `protocol/app/lead.md:1078` so revising a pre-upgrade flow in `graphs/` keeps its existing `diagram` card (or posts a legacy `diagram` card rather than an `artifact` card). Validated: `node --test viewer/test/protocol-rules.test.js` (`47/47`).
- **R2-2** (`gpt / gpt-6-luna`): added compatibility note under `### image` in `protocol/app/cards.md:126` (`For a pre-upgrade mockup stored under graphs/, use {graph, width, height}.`). Validated: `node --test viewer/test/protocol-rules.test.js` (`47/47`).
- **R2-3** (`claude / claude-haiku-5-5`): guarded `page.unrouteAll({ behavior: 'ignoreErrors' })` with `.catch(() => {})` in `viewer/test/app-pictures.spec.js:12` (matching `viewer/test/theme-rendering.spec.js:26`). Validated: `npm --prefix viewer run test:browser -- app-pictures.spec.js` (`18/18` Chromium + Firefox).
