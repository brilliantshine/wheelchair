---
slug: graphs-to-artifacts
status: verifying
created: 2026-11-28
---

# Rename graphs to artifacts

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Use `thorough` plan mode | Chosen by Collin at ideation | user |
| 2 | Rename everywhere: UI, plan folders, protocol rules, and card/API names, keeping older threads readable | Chosen by Collin at ideation | user |
| 3 | Skip mockups (no designer session) | Visible UI changes are text-label renames only (`graphs/` -> `artifacts/`), with no layout or screen redesign | defaulted |
| 4 | Keep `format: "graph"` and the box-and-arrow JSON schema's child `graph` link field | A box-and-arrow diagram is still a graph — one kind of artifact (per IDEA.md) | defaulted |
| 5 | New plans write to `docs/plans/<slug>/artifacts/`; readers, live routes, archived git lookups, and `test-support/test-map.json` check `artifacts/` and fall back to `graphs/` for older plans | Preserves existing live and archived threads without rewriting historical plans | defaulted |
| 6 | Emit new artifact API routes and fields while keeping legacy `graph` routes and stored card fields accepted and readable | Prevents breaking existing threads, stored cards, or sessions during rollout | defaulted |
| 7 | Rename `protocol/graphs.md` to `protocol/artifacts.md` and update `protocol/sensitivity.md`, `sensitivity/test/run.sh`, `protocol/AGENTS.md`, `protocol/diagrams.md`, and `protocol/app/*.md` | Matches full protocol rename scope | defaulted |
| 8 | Keep aside fenced block tag `wc-graph` | Aside fenced blocks specifically emit box-and-arrow graphs, not general artifacts | defaulted |
| 9 | Leave `graphify` and `graphify-out/` untouched | Unrelated code-navigation tool (per IDEA.md) | defaulted |
| 10 | Rename both the `diagram` card kind and its `graph` field (plus `image.mockup.graph`) to `artifact`, while keeping legacy `diagram` cards and `graph` fields accepted and rendered | Matches the full rename cleanly since the card holds mockups, forms, HTML, and graphs | user |
| 11 | Keep the internal viewer cache folder at `~/.cache/agent-graphs` | Invisible internal cache path; keeping it avoids upgrade/migration risk for running services and saved credentials | user |
| 12 | Keep a short redirect stub at `protocol/graphs.md` pointing to `protocol/artifacts.md` | Running sessions and un-refreshed `sensitivity/set.sh` blocks still point at `protocol/graphs.md` until restarted/re-run | review-round-1 |
| 13 | Keep full-size page title `"Picture · wheelchair"` while renaming artifact-specific UI strings (sidebar `artifacts/ · N artifact(s)`, branch note, error messages, aside iframe title) | The picture page also shows uploaded images and screenshots, not only plan artifacts | review-round-1 |
| 14 | Preserve source directory (`dir=artifacts|graphs`) on archived URLs and in sidebar deduplication keys, and add ENOENT `graphs/` -> `artifacts/` fallback for legacy `diagram` cards during rolling upgrade | Prevents cross-directory shadowing when a plan has both `graphs/` and `artifacts/`, while letting an already-running lead post a mockup created by a post-upgrade designer | review-round-1 |
| 15 | Supersedes D14's live-read fallback: when the hub's rolling-upgrade fallback finds a legacy `diagram` or `image.mockup.graph` file under `artifacts/`, canonicalize the card before storing (`kind: 'artifact'`, `artifact`, or `mockup.artifact`) and drop the `server.js` ENOENT live-read fallback | Fixes post-archive 404s, spot-comment paths, and live `/view` edits in one place | review-round-2 |
| 16 | Directory-less archived URLs (no `dir` param) default to `'graphs'` only, with no fallback to `artifacts/` and no `X-Wheelchair-Artifact-Dir` header | All new URLs include `&dir=artifacts` or `&dir=graphs`; omitted `dir` only occurs on pre-upgrade bookmarks, which always meant `graphs/` | review-round-3 |

## Spec

```mermaid
flowchart LR
  A[Agent writes plan file<br/>artifacts/ or legacy graphs/] --> B[card.js validates<br/>artifact or legacy diagram]
  B --> C[Hub cards.js accepts<br/>canonicalizes fallback to artifact]
  C --> D[Live view: server.js<br/>artifact-form / artifact-html / graph]
  C --> E[Archived view: routes.js + threads.js<br/>git show with dir=artifacts or graphs]
  D --> F[Thread & Picture UI<br/>artifacts/ sidebar, spot comments]
  E --> F
```

### Non-goals & boundaries
- Do **not** rename `~/.cache/agent-graphs` or its internal state files (`.server`, `.token`, `.serving`, `.registered`, `.plans`).
- Do **not** rename `format: "graph"` on artifact/diagram cards or the box-and-arrow JSON schema's internal child `graph` link field.
- Do **not** rename the aside `wc-graph` fenced block tag, aside history keys (`graph`, `graph_error`), or aside chat payload `graphs`.
- Do **not** rename `graphify` or `graphify-out/`, `diagram-sensitivity` (the dial/setting name), or historical plan folders already committed under `docs/plans/`.
- Do **not** rename the standalone `/wheelchair/graph` endpoint (it specifically serves the box-and-arrow graph JSON format; it continues to work for files under both `artifacts/` and `graphs/`).
- Mixing `graphs/` (older cards) and `artifacts/` (new cards) inside an in-progress plan is supported: each card records its own kind/field (`artifact` vs legacy `diagram`/`graph`), and both directories are served live and archived without shadowing.

---

### 1. Plan directory & viewer server (`viewer/server.js`, `viewer/index.html`)
1. **Plan artifact directory recognition (`viewer/server.js`)**:
   - Accept **both** `artifacts` and `graphs` as valid plan artifact subdirectories under `docs/plans/<slug>/` wherever `server.js` currently checks `path.basename(...) === 'graphs'`:
     - Plan path check (`server.js:1184`): accept `directory` basename `'artifacts'` or `'graphs'`.
     - Parent directory creation on `--open` / `--show` / write (`server.js:1202-1203`): create/resolve the requested subdirectory (`artifacts` or `graphs`) rather than hardcoding `'graphs'`.
     - Error text (`server.js:1216`): `'The artifact path is outside a plan artifacts directory or the cache root.'` (keep HTTP 400 and error code `'bad-path'`).
     - Reserved run-picture check (`server.js:1401`): apply to `run.json` and `run-*.json` in either `artifacts/` or `graphs/`.
     - Plan run-picture lookup (`server.js:1637`): check `path.join(planPath, 'artifacts', 'run.json')` first; if absent, fall back to `path.join(planPath, 'graphs', 'run.json')`.
     - Registered file containment check (`server.js:1678, 1682`): accept `path.basename(path.dirname(value))` in `['artifacts', 'graphs']`, and verify `path.dirname(actual)` equals `path.join(plan, dir)` for that same `dir` (`'artifacts'` or `'graphs'`). Keep HTTP 403 and error code `'not-registered'`.
2. **Live artifact file routes (`viewer/server.js:2136-2137`)**:
   - Serve `GET /wheelchair/artifact-form` and `GET /wheelchair/artifact-html` using the existing form/HTML handler.
   - Keep `GET /wheelchair/diagram-form` and `GET /wheelchair/diagram-html` as aliases to the same handler so existing clients/sessions keep working.
3. **Standalone viewer archived fetch & child navigation (`viewer/index.html`)**:
   - Parse optional `dir` query parameter (`'artifacts'` or `'graphs'`, defaulting to `'graphs'` when omitted) into `ARCHIVE` (`index.html:307`).
   - Fetch archived box-and-arrow graphs from `/wheelchair/api/threads/<id>/artifact?file=<name>.json&dir=<ARCHIVE.dir>` (`index.html:456`).
   - Preserve `ARCHIVE.dir` on child-graph navigation (`index.html:452, 872`) so a graph in `graphs/` (or `artifacts/`) always opens its child graphs from that same directory.
   - Update comments referencing `protocol/graphs.md` or plan `graphs/` (`viewer/server.js:509`, `viewer/index.html:273, 298, 1100`) to `protocol/artifacts.md` and `artifacts/` (or legacy `graphs/`).

**Targeted validation:**
- `node --test viewer/test/server.test.js viewer/test/registration.test.js`

---

### 2. Card schema, CLI validation, hub handling, handoff & protocol contract (`viewer/app/card.js`, `viewer/app/cards.js`, `viewer/app/handoff.js`, `viewer/test/protocol-rules.test.js`)
1. **New canonical `artifact` card kind (`viewer/app/card.js`)**:
   - Add `'artifact'` to the allowed shown card kinds list (`card.js:25`) alongside legacy `'diagram'`.
   - Add `artifact: ['lead']` to the `roles` table (`card.js:32`) alongside legacy `diagram: ['lead']`.
   - Export `legacyKinds = new Set(['diagram'])` so contract tests know `'diagram'` is a compatibility alias rather than a second documented section.
   - Shared canonical basename validator: `artifactName = (v) => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(v) && !v.includes('..') && !v.endsWith('.')` (matching the archived git reader in `viewer/app/threads.js:308, 323` when `.json`/`.html` is appended).
   - Schema for `kind: 'artifact'`:
     - Required: `plan` (non-empty string), `artifact` (`artifactName`), `title` (non-empty string).
     - Optional: `format` (`'graph' | 'form' | 'html' | 'mockup'`, defaults to `'graph'`), `width` and `height` (integers 200–2560, required if and only if `format === 'mockup'`).
     - Reject unknown fields (e.g. `graph` is not valid on `kind: 'artifact'`).
   - Legacy `kind: 'diagram'`:
     - Keep accepted with its existing schema (`plan`, `graph`, `title`, optional `format`, `width`, `height` for mockup) and existing string validation so running sessions started before upgrade continue to work.
   - `image` card `mockup` field:
     - Accept `{ artifact, width, height }` (canonical, validating `artifact` with `artifactName`) **or** legacy `{ graph, width, height }` (keeping existing non-empty string validation), with `width`/`height` integers 200–2560.
     - Refuse if both `artifact` and `graph` are present, or if neither is present.
   - CLI pre-post file checks (`card.js:314-351`):
     - For `kind: 'artifact'`: check under `docs/plans/<plan>/artifacts/<artifact>.json` (when `format` is absent or `'graph'`, validating graph schema and referencing `protocol/artifacts.md` in the error message) and `docs/plans/<plan>/artifacts/<artifact>.html` (when `format === 'mockup'`, checking existence and <= 2 MiB).
     - For legacy `kind: 'diagram'`: check `docs/plans/<plan>/graphs/<graph>.<ext>` first; if not found (`ENOENT`), fall back to `docs/plans/<plan>/artifacts/<graph>.<ext>` (so an already-running lead can post a mockup created by a post-upgrade designer).
2. **Hub card acceptance & registration (`viewer/app/cards.js`)**:
   - Add `'artifact'` to `ASSISTANT_REFUSED_CARDS` (`cards.js:14`) alongside `'diagram'`.
   - On accepting `kind: 'artifact'`:
     - Register the plan (`hub.registerPlan(plan)`).
     - When `!format || format === 'graph'`, call `hub.registerGraph(path.join(plan, 'artifacts', `${card.artifact}.json`))`.
   - On accepting legacy `kind: 'diagram'`:
     - Register the plan (`hub.registerPlan(plan)`).
     - Determine `ext = (format === 'html' || format === 'mockup') ? '.html' : '.json'`. If `path.join(plan, 'graphs', `${card.graph}${ext}`)` does not exist (`ENOENT`) and `path.join(plan, 'artifacts', `${card.graph}${ext}`)` exists, **canonicalize the card before storing** (`kind: 'artifact'`, `artifact: card.graph`, deleting `graph`) so live URLs, `/view` edits, spot comments, and archived `&dir=artifacts` all point at the real file.
     - When `!format || format === 'graph'`, call `hub.registerGraph` on the resolved directory (`artifacts/` if canonicalized, else `graphs/`).
   - On accepting `kind: 'image'` with `mockup`:
     - If `mockup.artifact` is set, validate existence, <= 2 MiB, and realpath containment inside `path.join(plan, 'artifacts')` (error: `'mockup file must be inside the artifacts directory'`).
     - If legacy `mockup.graph` is set, check `path.join(plan, 'graphs', `${mockup.graph}.html`)` first; if `ENOENT` and `path.join(plan, 'artifacts', `${mockup.graph}.html`)` exists, **canonicalize `mockup` before storing** to `{ artifact: mockup.graph, width: mockup.width, height: mockup.height }`, and enforce <= 2 MiB and realpath containment inside whichever directory (`graphs/` or `artifacts/`) holds the file.
3. **Handoff / export (`viewer/app/handoff.js`)**:
   - Add `'artifact'` to `KINDS` (`handoff.js:6`) and include `case 'artifact':` alongside `case 'diagram':` (`handoff.js:49`) returning `card.title || ''`.
4. **Protocol contract test (`viewer/test/protocol-rules.test.js:33-46`)**:
   - Update `leadKinds` (`protocol-rules.test.js:34`) to replace `'diagram'` with `'artifact'`.
   - In the section-per-kind assertion (`protocol-rules.test.js:41-43`), skip kinds in `card.js.legacyKinds` (keeping canonical field definitions in one place per `CONTRIBUTING.md:42`), and add an assertion that every kind in `card.js.legacyKinds` exists in both `card.js.fields` and `card.js.roles`.

**Targeted validation:**
- `node --test viewer/test/app-mockup-cards.test.js viewer/test/app-chat.test.js viewer/test/app-handoff.test.js viewer/test/protocol-rules.test.js`

---

### 3. Hub API routes & archived branch lookups (`viewer/app/routes.js`, `viewer/app/threads.js`, `viewer/app/API.md`)
1. **Archived thread routes (`viewer/app/routes.js:747, 792`)**:
   - Add `GET /threads/:id/artifact?file=...[&dir=artifacts|graphs]` and `GET /threads/:id/artifact-html?file=...[&dir=artifacts|graphs]`.
   - Keep `GET /threads/:id/graph` and `GET /threads/:id/diagram-html` working as aliases to the same handlers, also accepting optional `dir`.
2. **Archived git lookups (`viewer/app/threads.js:304-327`)**:
   - Update comment at `threads.js:305` to reference `artifacts/` (and legacy `graphs/`).
   - Both the JSON lookup (`.json`) and HTML lookup (`.html`) accept optional `dir` (defaulting to `'graphs'` when omitted, since every new URL passes `&dir=` and omitted `dir` only occurs on legacy pre-upgrade bookmarks) and keep their existing return shape (parsed JSON object / HTML string):
     - If `dir` is provided and is not `'artifacts'` or `'graphs'`, throw 404.
     - Read **only** `${thread.branch}:docs/plans/${thread.slug}/${dir}/${file}` (no cross-directory fallback; throw 404 if absent).
   - Preserve existing filename validation (`/^[A-Za-z0-9][A-Za-z0-9._-]*\.(json|html)$/`, no `..`) and 2 MiB buffer limit.
3. **API documentation (`viewer/app/API.md`)**:
   - Document the canonical `artifact` card kind, `artifact` field, `image.mockup.artifact`, `GET /threads/:id/artifact`, `GET /threads/:id/artifact-html` (including optional `dir` parameter), `GET /wheelchair/artifact-form`, and `GET /wheelchair/artifact-html`, noting the legacy `diagram`/`graph` aliases kept for compatibility. Update `API.md:185` and any remaining `graphs/` / `protocol/graphs.md` references.

**Targeted validation:**
- `node --test viewer/test/routes.test.js viewer/test/app-asides.test.js`

---

### 4. Browser UI, styles & picture rendering (`viewer/pages/diagram.js`, `viewer/pages/thread.js`, `viewer/pages/picture.js`, `viewer/pages/picture-export.js`, `viewer/pages/aside.js`, `viewer/pages/thread.css`)
1. **Shared card helper (`viewer/pages/diagram.js`)**:
   - Helper `artifactName(card)`: returns `card.artifact || card.graph`.
   - Helper `artifactDir(card)`: returns `'artifacts'` when `card.artifact` is present or `card.kind === 'artifact'`, else `'graphs'` (for legacy `diagram` cards and legacy `image.mockup.graph`).
   - `source(card, ctx)`:
     - Uses `name = artifactName(card)` and `dir = artifactDir(card)`.
     - For `form`, `html`, `mockup`:
       - Archived: `T + (html ? '/artifact-html?file=' : '/artifact?file=') + encodeURIComponent(file) + '&dir=' + encodeURIComponent(dir)`.
       - Live: `'/wheelchair/artifact-' + (html ? 'html' : 'form') + '?path=' + encodeURIComponent(ctx.worktree + '/docs/plans/' + card.plan + '/' + dir + '/' + file)`.
     - For default box-and-arrow `graph` format:
       - Archived: `'/wheelchair/?archive=' + encodeURIComponent(ctx.id) + '&file=' + encodeURIComponent(name + '.json') + '&dir=' + encodeURIComponent(dir)`.
       - Live: `'/wheelchair/?path=' + encodeURIComponent(ctx.worktree + '/docs/plans/' + card.plan + '/' + dir + '/' + name + '.json')`.
   - `fileKey(card)`: `card.plan + '/' + artifactDir(card) + '/' + artifactName(card) + (card.format === 'html' || card.format === 'mockup' ? '.html' : '.json')` so `graphs/flow.json` and `artifacts/flow.json` do not collide in sidebar deduplication.
   - `WCDiagram.draw` (`diagram.js:160`) forwards `{ plan: card.plan, artifact: card.artifact, graph: card.graph, width: card.width, height: card.height, title: card.title }` to `mockup()`.
   - `mockup(spec, box, ctx)` (`diagram.js:72`) and `spotText(spec, x, y, comment)` (`diagram.js:91`):
     - Accept `{ plan, artifact, graph, width, height, title }`.
     - `spotText` writes `(docs/plans/<plan>/<dir>/<name>.html, <width>x<height>)` where `<dir>` is `'artifacts'` for `spec.artifact` and `'graphs'` for legacy `spec.graph`.
   - Error fallback message (`diagram.js:67`): `'This artifact could not be drawn'`.
2. **Thread page (`viewer/pages/thread.js`)**:
   - Add `'artifact'` to `CARD_KINDS` (`thread.js:712`) alongside `'diagram'`.
   - Treat `c.kind === 'artifact' || c.kind === 'diagram'` identically everywhere cards are checked, synced, rendered, deduplicated, or exempted from freeze (`thread.js:215, 533, 717, 1414, 1547, 1686`).
   - For `image` cards with `mockup`, read `c.mockup.artifact || c.mockup.graph`, forward original `artifact`/`graph` fields to `WCDiagram.mockup` and `spotButton`, and use the resolved name in the spot draft key `card.id + '|' + name` (`thread.js:175-178, 1424`).
   - User-facing string renames:
     - Sidebar label (`thread.js:579`): `'artifacts/ · ' + pictures.length + (pictures.length === 1 ? ' artifact' : ' artifacts')`. This is intentionally the uniform section label for all threads (including older or archived threads whose files live in `graphs/`), matching IDEA.md.
     - Archived branch note (`thread.js:1420`): `'Artifact kept on branch …'` (replacing `'Diagram kept on branch …'`).
3. **Full-size picture page (`viewer/pages/picture.js`), export (`viewer/pages/picture-export.js`) & aside (`viewer/pages/aside.js`)**:
   - `picture.js:107`: match `(c.kind === 'artifact' || c.kind === 'diagram' || (c.kind === 'image' && c.mockup))`.
   - `picture.js:79, 114-125`: read `card.artifact || card.graph` (and `card.mockup.artifact || card.mockup.graph`), forward original `artifact`/`graph` fields to `mockup()`/`spot()`, and use the resolved name in the spot draft key.
   - `picture.js:56`: error copy `'Could not load this artifact'`.
   - `picture.js:14`: keep page title `'Picture · wheelchair'` on purpose (the picture page also displays uploaded images and screenshots, not only plan artifacts).
   - `picture.js:140-149`: full-size aside iframe title `'Aside artifact'` (replacing `'Aside diagram'`).
   - `picture-export.js:84`: error copy `'The artifact could not be drawn to an image'`.
   - `aside.js:57`: inline aside iframe title `'Aside artifact'`.
4. **Stylesheet (`viewer/pages/thread.css`)**:
   - Add `.card-artifact` alongside every `.card-diagram` selector (`thread.css:203, 332, 475` and any other `.card-diagram` rules) so canonical `artifact` cards keep identical styling.

**Targeted validation:**
- `npm --prefix viewer run test:browser -- app-mockups.spec.js app-diagrams-uploads.spec.js app-picture-download.spec.js app-threads.spec.js app-chat-stability.spec.js app-pictures.spec.js app-spot-comment.spec.js browser.spec.js`

---

### 5. Protocol, sensitivity, routers, docs & test-map (`protocol/`, `sensitivity/`, `test-support/`, `README.md`, `viewer/AGENTS.md`, `viewer/test/`)
1. **Rename `protocol/graphs.md` -> `protocol/artifacts.md` with redirect stub**:
   - Move the full content of `protocol/graphs.md` to `protocol/artifacts.md`.
   - Leave a short redirect stub at `protocol/graphs.md` (`This file moved to protocol/artifacts.md. Read protocol/artifacts.md instead.`) so already-running sessions and un-refreshed `sensitivity/set.sh` blocks do not break on upgrade.
   - Update internal references inside `protocol/artifacts.md`: `docs/plans/<slug>/artifacts/`, `artifact` card, `<root>/protocol/artifacts.md`, `artifacts/run.json`, and `artifacts/run-*.json`. Keep `~/.cache/agent-graphs`, `/wheelchair/graph`, and box-and-arrow graph JSON schema (`nodes`, `edges`, `groups`, child `graph` link) accurate to what the server runs.
2. **Update protocol documents**:
   - `protocol/AGENTS.md`: list `artifacts.md` as the canonical document and note `graphs.md` as a redirect stub for running sessions.
   - `protocol/sensitivity.md`: update `{{WHEELCHAIR_ROOT}}/protocol/graphs.md` -> `{{WHEELCHAIR_ROOT}}/protocol/artifacts.md`.
   - `protocol/diagrams.md`: update `docs/plans/<slug>/graphs/<name>.json` -> `docs/plans/<slug>/artifacts/<name>.json` (noting older plans use `graphs/`), clarify that box-and-arrow graph files in `artifacts/` are JSON files without a top-level `form` field, and note that if an in-progress plan has an older flow in `graphs/`, prefer the current copy in `artifacts/` when both exist.
   - `protocol/app/cards.md`: replace `diagram` with `artifact` in the card kinds table (`cards.md:56`); update `image` card's `mockup` field (`cards.md:121`) from `{graph, width, height}` to `{artifact, width, height}`.
   - `protocol/app/cards-lead.md`: rename `### \`diagram\`` (`cards-lead.md:180-197`) to `### \`artifact\``, rename field `graph` -> `artifact`, update paths to `docs/plans/<plan>/artifacts/`, `artifacts/<artifact>.json`, `artifacts/<artifact>.html`, reference `protocol/artifacts.md`, and add a one-line compatibility note that legacy `diagram` cards remain accepted.
   - `protocol/app/lead.md`: update references to `diagram` card -> `artifact` card, `docs/plans/<slug>/graphs/` -> `docs/plans/<slug>/artifacts/`, `protocol/graphs.md` -> `protocol/artifacts.md`, and "the plan's graphs" -> "the plan's artifacts" (keeping `diagram-sensitivity` dial name and Mermaid Spec diagram prose untouched). Add a one-line note that when revising an existing flow on a pre-upgrade plan that already lives under `graphs/`, update it in place or move it to `artifacts/` rather than leaving a stale duplicate.
   - `protocol/app/designer.md`: update ownership boundary (`designer.md:27`) from `docs/plans/<slug>/graphs/mockup-*.html` to `docs/plans/<slug>/artifacts/mockup-*.html`.
   - `protocol/app/aside.md`: update `<root>/protocol/graphs.md` (`aside.md:31`) to `<root>/protocol/artifacts.md` (keep `wc-graph` fenced block tag unchanged).
   - `protocol/app/assistant.md`: update refused card list (`assistant.md:66`) to name `artifact` alongside `diagram` (matching `viewer/app/cards.js:14`).
   - `protocol/app/sub-lead.md`, `protocol/app/worker.md`, `protocol/app/verifier.md`, `protocol/app/reviewer.md`: update any references to `docs/plans/<slug>/graphs/` or `diagram` card to `artifacts/` and `artifact` card (leaving `diagram-sensitivity` and Mermaid Spec diagrams untouched).
3. **Sensitivity test (`sensitivity/test/run.sh`)**:
   - Update assertion referencing `protocol/graphs.md` (`sensitivity/test/run.sh:296`) to `protocol/artifacts.md`.
4. **Test picker & browser guard (`test-support/pick-tests.js`, `test-support/test-map.json`, `test-support/test/pick-tests.test.js`, `viewer/test/browser.spec.js`)**:
   - Add `{a,b}` brace-alternative support to `glob()` in `test-support/pick-tests.js:16-25` and add a unit test in `test-support/test/pick-tests.test.js`.
   - Update `test-support/test-map.json:31` from `"docs/plans/*/graphs/**"` to `"docs/plans/*/{artifacts,graphs}/**"` so `staleEntries` stays green and both directories trigger `viewer/test/browser.spec.js`.
   - Update `viewer/test/browser.spec.js:2164` to pass both `'docs/plans/*/artifacts/*.json'` and `'docs/plans/*/graphs/*.json'` to `git ls-files`.
5. **Root README & viewer router (`README.md`, `viewer/AGENTS.md`)**:
   - `README.md:163, 245`: update `graphs/` -> `artifacts/` and `protocol/graphs.md` -> `protocol/artifacts.md`.
   - `viewer/AGENTS.md:4, 75` (and any other `graphs/` or `diagram` card mentions): update to `protocol/artifacts.md`, `artifacts/`, and `artifact` card without reformatting the router.
6. **Tests (`viewer/test/`)**:
   - Update existing browser assertions/interceptors affected by the rename (`app-threads.spec.js:314, 351`, `app-diagrams-uploads.spec.js:36`, `app-picture-download.spec.js:133`, `app-chat-stability.spec.js:86`, `app-pictures.spec.js:38`, `app-spot-comment.spec.js:13`).
   - Add unit and browser test coverage for:
     - Canonical `kind: 'artifact'` cards (`graph`, `form`, `html`, `mockup` formats) under `docs/plans/<slug>/artifacts/`, including basename validation rejection (e.g., spaces, `..`, trailing `.`) and `.card-artifact` styling.
     - `image` cards with `mockup: { artifact, width, height }` under `artifacts/` (and refusing both `artifact` and `graph` or neither).
     - Handoff export/validation with both `artifact` and legacy `diagram` cards (`viewer/test/app-handoff.test.js`).
     - Backwards compatibility & no-shadowing: legacy `kind: 'diagram'` cards, legacy `graph` fields, legacy `image.mockup.graph`, hub canonicalization when a legacy `diagram` or `image.mockup.graph` resolves to `artifacts/` (verifying live URLs, spot-comment paths, and archived `&dir=artifacts` all use `artifacts/`), archived `dir` isolation when both `artifacts/foo` and `graphs/foo` exist, directory-less archive URLs defaulting strictly to `graphs/` (with child-graph navigation staying in `graphs/`), sidebar deduplication keeping `graphs/flow.json` and `artifacts/flow.json` separate, and legacy route aliases (`/threads/:id/graph`, `/threads/:id/diagram-html`, `/wheelchair/diagram-form`, `/wheelchair/diagram-html`).
     - `server.js` accepting `artifacts/` and `graphs/` for plan paths, `run.json` lookup (`artifacts/run.json` preferred over `graphs/run.json`), and registered file containment.

**Targeted validation:**
- `bash sensitivity/test/run.sh`
- `node --test test-support/test/*.test.js`

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| Pre-upgrade running lead + post-upgrade designer reusing the exact same versioned mockup basename in `artifacts/` as an existing file in `graphs/` | Rare path (`realism.md`): requires a mid-upgrade split between a pre-upgrade lead and post-upgrade designer AND the designer reusing an already-existing versioned basename instead of bumping the version | review-round-3 |
| Explicit invalid `dir` query parameter (e.g. `?dir=typo`) on standalone viewer archive URL falling back to `graphs/` (`viewer/index.html:307`) | Rare path (`realism.md`): malformed URL input the app never writes; app only emits `dir=artifacts` or `dir=graphs` (or omits `dir` on pre-upgrade bookmarks) | verification-1 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-11-28

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Moving `protocol/graphs.md` with no stub breaks running sessions and un-refreshed sensitivity blocks | upheld | Added short redirect stub at `protocol/graphs.md` (Spec §5.1, D12) |
| intent | major | Missing user-facing string renames (`Diagram kept on branch`, `Could not load this diagram`, `picture-export.js`, `Aside diagram`, sidebar `N picture(s)`) and `Picture · wheelchair` clarity | upheld | Enumerated every visible string rename and explicitly kept `Picture · wheelchair` (Spec §4.2–4.3, D13) |
| intent | minor | `README.md:163, 245` still references `graphs/` and `protocol/graphs.md` | upheld | Added `README.md` update (Spec §5.5) |
| intent | minor | `viewer/AGENTS.md:4, 75`, `API.md:185`, `threads.js:305` still reference `protocol/graphs.md` / `graphs/` | upheld | Expanded router, API.md, and threads.js comment updates (Spec §3.2–3.3, §5.5) |
| intent | minor | In-progress plans mixing `graphs/` and `artifacts/` not explicitly addressed | upheld | Documented mixed-folder support, sidebar grouping, and no-shadowing rules (Spec Non-goals, §4.1–4.2) |
| intent | minor | `assistant.md` wording left "instead of or alongside `diagram`" ambiguous | upheld | Specified "alongside `diagram`" matching `cards.js:14` (Spec §5.2) |
| mechanics | blocking | Missing `artifact: ['lead']` in `card.js` roles table (`card.js:32`) | upheld | Added `artifact: ['lead']` to `roles` in `card.js` (Spec §2.1) |
| mechanics | blocking | Unconditional `artifacts/` archive precedence shadows legacy `graphs/` files and child-graph navigation | upheld | Added `dir=artifacts|graphs` query param on archive routes and `ARCHIVE.dir` preservation in `index.html` (Spec §1.3, §3.1–3.2, §4.1, D14) |
| mechanics | blocking | `docs/plans/*/artifacts/**` fails `pick-tests.test.js` stale-map check; `browser.spec.js:2164` only scans `graphs/*.json` | upheld | Added `{a,b}` brace support in `pick-tests.js`, updated `test-map.json:31` to `docs/plans/*/{artifacts,graphs}/**`, and scanned both dirs in `browser.spec.js` (Spec §5.4) |
| mechanics | blocking | `viewer/test/protocol-rules.test.js:33-46` fails on legacy `diagram` alias without contract update | upheld | Exported `legacyKinds` from `card.js`, updated `protocol-rules.test.js`, and added it to §2 validation (Spec §2.1, §2.4) |
| mechanics | major | `fileKey` collapses `graphs/flow.json` and `artifacts/flow.json` | upheld | Included `artifactDir(card)` in `fileKey` (Spec §4.1) |
| mechanics | major | Rolling-upgrade gap: `protocol/graphs.md` missing + running lead posting legacy `diagram` for new designer's `artifacts/` mockup | upheld | Kept `protocol/graphs.md` stub and added `ENOENT` `graphs/` -> `artifacts/` fallback in `card.js`, `cards.js`, and `server.js` (Spec §1.1, §2.1–2.2, §5.1, D12, D14) |
| mechanics | major | Canonical `artifact` field lacked basename validation matching archived git reader | upheld | Added shared `artifactName` regex validator for canonical `artifact` and `image.mockup.artifact` (Spec §2.1) |
| mechanics | minor | `WCDiagram.draw` forwarding and spot-comment draft keys read only `.graph` | upheld | Specified forwarding and resolved-name draft keys in `diagram.js`, `thread.js`, `picture.js` (Spec §4.1–4.3) |
| mechanics | minor | Missing `.card-artifact` CSS rules in `viewer/pages/thread.css` | upheld | Added `.card-artifact` alongside every `.card-diagram` rule (Spec §4.4) |
| mechanics | minor | Wrong Playwright invocation (`npx --prefix viewer`) misses `viewer/playwright.config.js` | upheld | Switched §4 validation to `npm --prefix viewer run test:browser -- <specs>` (Spec §4) |
| mechanics | minor | Affected browser specs/interceptors not listed in targeted validation | upheld | Added `app-chat-stability.spec.js`, `app-pictures.spec.js`, `app-spot-comment.spec.js`, `browser.spec.js` to §4 and §5.6 |
| mechanics | minor | `viewer/test/app-handoff.test.js` missing from §2 validation | upheld | Added `app-handoff.test.js` to §2 validation and §5.6 test coverage |
| mechanics | minor | `protocol/diagrams.md` rule for finding box-and-arrow JSON vs `form` JSON and legacy `graphs/` unclear | upheld | Specified `artifacts/*.json` (and legacy `graphs/*.json`) excluding JSON with top-level `form` (Spec §5.2) |
| mechanics | minor | `README.md`, `viewer/AGENTS.md` protocol pointers, and `'Diagram kept on branch'` missing | upheld | Resolved with Intent #2, #3, #4 (Spec §4.2, §5.5) |

### Round 2 — 2026-11-28

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 1:**
- Added `protocol/graphs.md` redirect stub (D12, §5.1) and rolling-upgrade `ENOENT` `graphs/` -> `artifacts/` fallback in `card.js`, `cards.js`, and `server.js` (D14, §1.1, §2.1–2.2).
- Added `artifact: ['lead']` to `card.js` `roles`, exported `legacyKinds`, added canonical `artifactName` basename validation, and updated `viewer/test/protocol-rules.test.js` (§2.1, §2.4).
- Preserved `dir=artifacts|graphs` across archived routes, `threads.js`, `diagram.js`, and `viewer/index.html` child-graph navigation, and added `artifactDir(card)` to `fileKey` (§1.3, §3.1–3.2, §4.1).
- Specified all visible string renames (and explicit retention of `'Picture · wheelchair'`), `WCDiagram.draw` forwarding, spot-comment draft keys, and `.card-artifact` CSS rules (§4.1–4.4, D13).
- Added `{a,b}` brace support in `test-support/pick-tests.js`, updated `test-support/test-map.json:31` and `viewer/test/browser.spec.js:2164` (§5.4).
- Added `README.md`, `viewer/AGENTS.md` protocol pointers, `protocol/diagrams.md` box-and-arrow filter, `assistant.md` wording, and corrected targeted browser/handoff validation commands (§2, §4, §5.2, §5.5–5.6).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Rolling-upgrade fallback stored legacy card unchanged, causing archive 404, wrong spot-comment path, and live registration mismatch | upheld | Canonicalize legacy `diagram` / `image.mockup.graph` cards in `cards.js` when resolved under `artifacts/`, and removed `server.js` live ENOENT fallback (D15, §1.1, §2.2) |
| intent | minor | Uniform `'artifacts/ · N artifact(s)'` sidebar label on legacy `graphs/` threads not explicitly justified | upheld | Stated explicitly in §4.2 that `'artifacts/ · N artifact(s)'` is the uniform sidebar section label for all threads |
| intent | minor | `viewer/index.html:1100` reserved run-name comment still says `graphs/` | upheld | Added `viewer/index.html:1100` to §1.3 comment updates |
| mechanics | blocking | Legacy card accepted via fallback breaks after archive with strict `dir=graphs` | upheld | Resolved by canonicalizing fallback cards in `cards.js` before storing (D15, §2.2) |
| mechanics | blocking | Directory-less archive bookmarks originally meant `graphs/`, and child navigation could cross to `artifacts/` | upheld | Changed directory-less archive lookup to prefer `graphs/` first (then `artifacts/`), returning `X-Wheelchair-Artifact-Dir` so `index.html` pins `ARCHIVE.dir` for child navigation (D15, §1.3, §3.1–3.2) |
| mechanics | major | Spot comment on legacy mockup served from `artifacts/` names missing `graphs/` path | upheld | Resolved by canonicalizing fallback cards in `cards.js` before storing (D15, §2.2) |
| mechanics | major | Live graph fallback breaks `PUT /view` edits targeting the missing `graphs/` path | upheld | Resolved by canonicalizing fallback cards in `cards.js` and dropping `server.js` live fallback (D15, §1.1, §2.2) |
| mechanics | minor | Full-size aside iframe (`picture.js:140-149`) retains `'Aside diagram'` title | upheld | Added `picture.js:140-149` `'Aside artifact'` rename (§4.3) |

### Round 3 — 2026-11-28

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 2:**
- Replaced the `server.js` live `ENOENT` fallback with hub-side canonicalization in `cards.js`: when a legacy `diagram` card or `image.mockup.graph` resolves under `artifacts/`, it is stored in canonical `artifact` form so live URLs, `/view` edits, spot comments, and archived `&dir=artifacts` all match (D15, §1.1, §2.2, §5.6).
- Changed directory-less archived lookups in `threads.js` to try `graphs/` first (then `artifacts/`), added `X-Wheelchair-Artifact-Dir` response header in `routes.js`, and pinned `ARCHIVE.dir` from that header in `viewer/index.html` for child-graph navigation (D15, §1.3, §3.1–3.2).
- Explicitly documented the uniform `'artifacts/ · N artifact(s)'` sidebar label for all threads (§4.2), added `picture.js:140-149` `'Aside artifact'` iframe title (§4.3), and added `viewer/index.html:1100` to comment updates (§1.3).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Directory-less archive URLs are always pre-upgrade bookmarks; defaulting missing `dir` to `'graphs'` only removes fallback, `X-Wheelchair-Artifact-Dir` header, and `index.html` header reading | upheld | Simplified §1.3, §3.1–3.2, and §5.6: missing `dir` defaults strictly to `'graphs'` (D16) |
| intent | minor | D14 row still mentions `server.js` live fallback | declined | Decision Log is append-only; D15 explicitly supersedes D14's live-read fallback and Spec §1.1 has no live fallback |
| mechanics | major | Rolling-upgrade bridge could show previous mockup if post-upgrade designer reuses an existing `graphs/` versioned basename in `artifacts/` | accepted-risk | Rare path (`realism.md`): requires mid-upgrade split plus designer reusing an already-existing versioned filename instead of bumping version. Recorded in Accepted Risks |
| mechanics | major | Directory-less archive lookup falling through on non-ENOENT errors could pin unrelated same-name artifact | downgraded (minor) | Requires a corrupt/oversized legacy `graphs/` file colliding with a same-named `artifacts/` file via a directory-less URL; fixed completely by removing the fallback per D16 (§3.2) |
| mechanics | major | Canonical basename regex allows trailing dot (`flow.`), producing `flow..json` rejected by archive reader | downgraded (minor) | Trailing-dot basenames do not occur in normal agent use (`realism.md`); fixed by adding `&& !v.endsWith('.')` to `artifactName` (§2.1) |
| mechanics | major | Resumed lead revising an existing `graphs/` flow could write a second copy in `artifacts/` | downgraded (minor) | Worst outcome is a duplicate sidebar entry on a mid-planning upgrade restart, and a careful lead reconciles it; fixed with a one-line note in `lead.md` and `diagrams.md` (§5.2) |
| mechanics | minor | `viewer/test/app-hub.test.js:2084` stub breaks if `threads.js` returns `{ content, dir }` | declined | Moot once D16 keeps `threads.js` returning its existing plain JSON/HTML shape |
| mechanics | minor | Missing `app-threads.spec.js:314` and `app-diagrams-uploads.spec.js:36` in browser fixture update list | upheld | Added both line references to §5.6 |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Plan directory & viewer server (`artifacts/` + `graphs/`, live routes, archived `dir`) | `viewer/server.js`, `viewer/index.html`, `viewer/test/server.test.js`, `viewer/test/registration.test.js` | standard / gpt-6.1-terra | wc-a581ac34788a-worker | `node --test viewer/test/server.test.js viewer/test/registration.test.js` | done |
| T2 | Card schema, CLI validation, hub canonicalization & handoff | `viewer/app/card.js`, `viewer/app/cards.js`, `viewer/app/handoff.js`, `viewer/test/app-mockup-cards.test.js`, `viewer/test/app-chat.test.js`, `viewer/test/app-handoff.test.js` | standard / gpt-6.1-terra | wc-a581ac34788a-worker-2 | `node --test viewer/test/app-mockup-cards.test.js viewer/test/app-chat.test.js viewer/test/app-handoff.test.js` | done |
| T3 | Hub archived routes, git lookups & API docs | `viewer/app/routes.js`, `viewer/app/threads.js`, `viewer/app/API.md`, `viewer/test/routes.test.js`, `viewer/test/app-asides.test.js` | standard / gpt-6.1-terra | wc-a581ac34788a-worker-3 | `node --test viewer/test/routes.test.js viewer/test/app-asides.test.js` | done |
| T4 | Protocol docs, sensitivity, test-support, README & viewer router | `protocol/`, `sensitivity/test/run.sh`, `test-support/pick-tests.js`, `test-support/test-map.json`, `test-support/test/pick-tests.test.js`, `README.md`, `viewer/AGENTS.md` | standard / gpt-6.1-terra | wc-a581ac34788a-worker-4 | `bash sensitivity/test/run.sh && node --test test-support/test/*.test.js` | done |
| T5 | Browser UI, styles, picture rendering, protocol contract test & browser specs | `viewer/pages/diagram.js`, `viewer/pages/thread.js`, `viewer/pages/picture.js`, `viewer/pages/picture-export.js`, `viewer/pages/aside.js`, `viewer/pages/thread.css`, `viewer/test/protocol-rules.test.js`, `viewer/test/app-mockups.spec.js`, `viewer/test/app-diagrams-uploads.spec.js`, `viewer/test/app-picture-download.spec.js`, `viewer/test/app-threads.spec.js`, `viewer/test/app-chat-stability.spec.js`, `viewer/test/app-pictures.spec.js`, `viewer/test/app-spot-comment.spec.js`, `viewer/test/browser.spec.js` | standard / claude-sonnet-5-5 | wc-a581ac34788a-worker-5 | `node --test viewer/test/protocol-rules.test.js` and `npm --prefix viewer run test:browser -- app-mockups.spec.js app-diagrams-uploads.spec.js app-picture-download.spec.js app-threads.spec.js app-chat-stability.spec.js app-pictures.spec.js app-spot-comment.spec.js browser.spec.js` | done |

## Log

- 2026-11-28: IDEA.md confirmed; PLAN.md created. Checked `session leads`: no overlapping active threads.
- 2026-11-28: All Open Questions settled; checked `session leads` again (no overlaps). Finalized Spec and set `status: ready-for-review`.
- 2026-11-28: Round 1 triaged (20 findings, all upheld and folded into Spec). Starting Round 2.
- 2026-11-28: Round 2 triaged (8 findings, all upheld and folded into Spec; simplified rolling-upgrade bridge via hub canonicalization). Starting Round 3.
- 2026-11-28: Round 3 clean (0 blocking, 0 major upheld; 5 minor/downgraded findings resolved, 1 rare-path accepted risk, 2 declined). Added Spec Mermaid diagram and set `status: approved`.
- 2026-11-28 — Choice: T3, `viewer/test/app-asides.test.js`: placed all archived route coverage in one git-backed integration test to exercise actual lookups and route dispatch together.
- 2026-11-28 — T3 accepted (band: scout): archived artifact routes, strict `dir` git reads, legacy aliases, API docs, and 42/42 passing tests merged from `wc-a581ac34788a-w3`.
- 2026-11-28 — T1 accepted (band: scout): viewer server dual-directory support, live artifact routes + legacy aliases, archived `dir` preservation in `index.html`, and 71/71 passing tests merged from `wc-a581ac34788a-w1`.
- 2026-11-28 — Choice: T4, `test-support/pick-tests.js`: brace alternatives compile through the existing glob parser, so wildcard characters within alternatives retain glob semantics.
- 2026-11-28 — T4 accepted (band: self): protocol docs moved to `protocol/artifacts.md` with `protocol/graphs.md` stub, sensitivity/routers/README/test-map updated, and `sensitivity/test/run.sh` (67/67) + `test-support/test/*.test.js` (41/41) passing, merged from `wc-a581ac34788a-w4`.
- 2026-11-28 — T2 accepted (band: scout): canonical `artifact` card schema, `legacyKinds` export, `image.mockup.artifact`, hub canonicalization on `ENOENT` fallback, handoff support, and 63/63 passing tests merged from `wc-a581ac34788a-w2`.
- 2026-11-28 — Choice: T5, `viewer/pages/picture-export.js`: kept the trailing period on the new export error (`'The artifact could not be drawn to an image.'`), matching its neighbours.
- 2026-11-28 — Choice: T5, `viewer/pages/diagram.js`: exported `artifactName` and `artifactDir` on `WCDiagram` so thread and picture pages share them, and updated `mockup()` iframe fallback title to `spec.title || artifactName(spec)`.
- 2026-11-28 — Choice: T5, `viewer/pages/thread.js`: `spotButton` takes the object holding `artifact`/`graph` instead of a name string; extracted `isArtifact` helper; updated untitled-card sidebar fallback to `c.title || window.WCDiagram.artifactName(c)`.
- 2026-11-28 — Choice: T5, `viewer/pages/picture.js`: kept `' (' + e.message + ').'` suffix in `'Could not load this artifact (' + e.message + ').'`.
- 2026-11-28 — Choice: T5, browser tests: added new artifact coverage to `app-pictures.spec.js` and `app-spot-comment.spec.js` rather than a new spec file.
- 2026-11-28 — T5 accepted (band: bigger-scout): browser UI, styles, picture rendering, `protocol-rules.test.js` (47/47), and targeted Playwright suite (384/384) merged from `wc-a581ac34788a-w5`; followed up by replacing `os.tmpdir()` in `app-pictures.spec.js` with `makeTemp` from `test-support/run-dir.js` per `viewer/AGENTS.md:104`.
- 2026-11-28 — Wrote `COMPLETION.md`, set `status: verifying`, and starting Attempt 1 verification (Claude + GPT verifiers) plus background full run.
- 2026-11-28 — Verification Attempt 1: Claude verifier (`claude-opus-5-5`) PASS; GPT verifier (`gpt-6.2-sol`) FAIL (1 rare path accepted into Accepted Risks; 2 Firefox parallel-load flakes passed on Claude's run, sub-lead's run, full-run-1, and GPT's isolated retry; 3 real gaps sent to Remediation 1: `protocol/app/lead.md:1078`, rolling-upgrade browser test in `app-spot-comment.spec.js`, and adding `app-pictures.spec.js` to `firefox-specs.js`).
- 2026-11-28 — Choice: R1-3, `viewer/test/firefox-specs.js`: placed `'app-pictures.spec.js'` last in the exported array with comment `// Artifact graph drawing.`.
- 2026-11-28 — R1-3 accepted (band: scout): added `app-pictures.spec.js` to `viewer/test/firefox-specs.js`, verified `playwright-projects.test.js` (2/2) and `app-pictures.spec.js` (18/18 Chromium+Firefox), merged from `wc-a581ac34788a-w8`.
- 2026-11-28 — R1-1 accepted (band: scout): updated `protocol/app/lead.md:1078` to instruct updating pre-upgrade `graphs/` flows in place so saved `diagram` cards keep loading, verified `protocol-rules.test.js` (47/47), merged from `wc-a581ac34788a-w6`.
- 2026-11-28 — Choice: R1-2, `viewer/test/app-spot-comment.spec.js`: parametrized one test per legacy card kind (`diagram` mockup and `image.mockup.graph`) on `mockup-home` in plan `dark`, using `makeTemp` for the git repo, deleting the worktree copy before archive, and retrying archive reload via `toPass` to avoid racing an in-flight hub write.
- 2026-11-28 — R1-2 accepted (band: scout): added end-to-end rolling-upgrade mockup browser tests (live URL, spot comment path, archived `&dir=artifacts`), verified `app-spot-comment.spec.js` (48/48 Chromium+Firefox), merged from `wc-a581ac34788a-w7`.
- 2026-11-28 — Remediation 1 complete; starting Attempt 2 verification (Claude + GPT verifiers) and full run.
- 2026-11-28 — Verification Attempt 2: Claude verifier (`claude-opus-5-5`) PASS; GPT verifier (`gpt-6.2-sol`) FAIL on 3 new gaps (all Remediation 1 gaps verified fixed): `protocol/app/lead.md:1078` legacy `diagram` card note, `protocol/app/cards.md:121` legacy `image.mockup.graph` note, and `viewer/test/app-pictures.spec.js:12` Firefox `unrouteAll` `.catch(() => {})` guard. Dispatched Remediation 2 (R2-1, R2-2, R2-3).
- 2026-11-28 — R2-3 accepted (band: scout): guarded `page.unrouteAll` teardown with `.catch(() => {})` in `viewer/test/app-pictures.spec.js:12`, verified 18/18 Chromium+Firefox, merged from `wc-a581ac34788a-w11`.
- 2026-11-28 — R2-1 accepted (band: scout): clarified `protocol/app/lead.md:1078` to keep existing `diagram` card (or post legacy `diagram` card) when updating pre-upgrade `graphs/` flows in place, verified `protocol-rules.test.js` (47/47), merged from `wc-a581ac34788a-w9`.
- 2026-11-28 — R2-2 accepted (band: scout): documented `{graph, width, height}` for pre-upgrade `graphs/` mockups in `protocol/app/cards.md:126`, verified `protocol-rules.test.js` (47/47), merged from `wc-a581ac34788a-w10`.
- 2026-11-28 — Remediation 2 complete; starting Attempt 3 verification (Claude + GPT verifiers) and full run.
- 2026-11-28 — Verification Attempt 3 PASS: both Claude (`claude-opus-5-5`) and GPT (`gpt-6.2-sol`) verifiers returned PASS with 0 gaps on `391d34447579d4a9f1a7e71cf092a79daa716fbe`; clean `full-run.sh` passed all 8 suites (exit 0) on `391d34447579d4a9f1a7e71cf092a79daa716fbe`. Pasted `summary.txt` into `COMPLETION.md` and sending `build` `result` to lead.
