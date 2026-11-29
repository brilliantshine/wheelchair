---
slug: graphs-to-artifacts
status: ready-for-review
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

## Spec

### Non-goals & boundaries
- Do **not** rename `~/.cache/agent-graphs` or its internal state files (`.server`, `.token`, `.serving`, `.registered`, `.plans`).
- Do **not** rename `format: "graph"` on artifact/diagram cards or the box-and-arrow JSON schema's internal child `graph` link field.
- Do **not** rename the aside `wc-graph` fenced block tag, aside history keys (`graph`, `graph_error`), or aside chat payload `graphs`.
- Do **not** rename `graphify` or `graphify-out/`, `diagram-sensitivity` (the dial/setting name), or historical plan folders already committed under `docs/plans/`.
- Do **not** rename the standalone `/wheelchair/graph` endpoint (it specifically serves the box-and-arrow graph JSON format; it continues to work for files under both `artifacts/` and `graphs/`).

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
3. **Standalone viewer archived fetch (`viewer/index.html:456`)**:
   - Fetch archived box-and-arrow graphs from `/wheelchair/api/threads/<id>/artifact?file=<name>.json` (the hub serves both `/artifact` and `/graph`).
   - Update comments referencing `protocol/graphs.md` (`viewer/server.js:509`, `viewer/index.html:273, 298`) to `protocol/artifacts.md`.

**Targeted validation:**
- `node --test viewer/test/server.test.js viewer/test/registration.test.js`

---

### 2. Card schema, CLI validation, hub handling & handoff (`viewer/app/card.js`, `viewer/app/cards.js`, `viewer/app/handoff.js`)
1. **New canonical `artifact` card kind (`viewer/app/card.js`)**:
   - Add `'artifact'` to the allowed card kinds list (`card.js:25`) alongside legacy `'diagram'`.
   - Schema for `kind: 'artifact'`:
     - Required: `plan` (non-empty string), `artifact` (non-empty string), `title` (non-empty string).
     - Optional: `format` (`'graph' | 'form' | 'html' | 'mockup'`, defaults to `'graph'`), `width` and `height` (integers 200–2560, required if and only if `format === 'mockup'`).
     - Reject unknown fields (e.g. `graph` is not valid on `kind: 'artifact'`).
   - Legacy `kind: 'diagram'`:
     - Keep accepted with its existing schema (`plan`, `graph`, `title`, optional `format`, `width`, `height` for mockup) so running sessions started before upgrade continue to work.
   - `image` card `mockup` field:
     - Accept `{ artifact, width, height }` (canonical) **or** legacy `{ graph, width, height }`, with `width`/`height` integers 200–2560.
     - Refuse if both `artifact` and `graph` are present, or if neither is a non-empty string.
   - CLI pre-post file checks (`card.js:314-351`):
     - For `kind: 'artifact'`: check under `docs/plans/<plan>/artifacts/<artifact>.json` (when `format` is absent or `'graph'`, validating graph schema and referencing `protocol/artifacts.md` in the error message) and `docs/plans/<plan>/artifacts/<artifact>.html` (when `format === 'mockup'`, checking existence and <= 2 MiB).
     - For legacy `kind: 'diagram'`: keep checking under `docs/plans/<plan>/graphs/<graph>.json` (or `.html` for mockup).
2. **Hub card acceptance & registration (`viewer/app/cards.js`)**:
   - Add `'artifact'` to `ASSISTANT_REFUSED_CARDS` (`cards.js:14`) alongside `'diagram'`.
   - On accepting `kind: 'artifact'`:
     - Register the plan (`hub.registerPlan(plan)`).
     - When `!format || format === 'graph'`, call `hub.registerGraph(path.join(plan, 'artifacts', `${card.artifact}.json`))`.
   - On accepting legacy `kind: 'diagram'`:
     - Preserve existing registration under `path.join(plan, 'graphs', `${card.graph}.json`)`.
   - On accepting `kind: 'image'` with `mockup`:
     - If `mockup.artifact` is set, validate existence, <= 2 MiB, and realpath containment inside `path.join(plan, 'artifacts')` (error: `'mockup file must be inside the artifacts directory'`).
     - If legacy `mockup.graph` is set, validate inside `path.join(plan, 'graphs')` as before.
3. **Handoff / export (`viewer/app/handoff.js`)**:
   - Add `'artifact'` to `KINDS` (`handoff.js:6`) and include `case 'artifact':` alongside `case 'diagram':` (`handoff.js:49`) returning `card.title || ''`.

**Targeted validation:**
- `node --test viewer/test/app-mockup-cards.test.js viewer/test/app-chat.test.js`

---

### 3. Hub API routes & archived branch lookups (`viewer/app/routes.js`, `viewer/app/threads.js`, `viewer/app/API.md`)
1. **Archived thread routes (`viewer/app/routes.js:747, 792`)**:
   - Add `GET /threads/:id/artifact?file=...` (same handler as `GET /threads/:id/graph?file=...`).
   - Add `GET /threads/:id/artifact-html?file=...` (same handler as `GET /threads/:id/diagram-html?file=...`).
   - Keep `GET /threads/:id/graph` and `GET /threads/:id/diagram-html` working as aliases.
2. **Archived git lookups (`viewer/app/threads.js:304-326`)**:
   - Both the JSON lookup (`.json`) and HTML lookup (`.html`) try `git show ${thread.branch}:docs/plans/${thread.slug}/artifacts/${file}` first.
   - If that git object does not exist (non-zero exit from `git show`), fall back to `git show ${thread.branch}:docs/plans/${thread.slug}/graphs/${file}`.
   - Preserve existing filename validation (plain basename, no path separators, no `..`, extension check) and 2 MiB buffer limit.
3. **API documentation (`viewer/app/API.md`)**:
   - Document the canonical `artifact` card kind, `artifact` field, `image.mockup.artifact`, `GET /threads/:id/artifact`, `GET /threads/:id/artifact-html`, `GET /wheelchair/artifact-form`, and `GET /wheelchair/artifact-html`, noting the legacy `diagram`/`graph` aliases kept for compatibility.

**Targeted validation:**
- `node --test viewer/test/routes.test.js viewer/test/app-asides.test.js`

---

### 4. Browser UI & picture rendering (`viewer/pages/diagram.js`, `viewer/pages/thread.js`, `viewer/pages/picture.js`, `viewer/pages/picture-export.js`)
1. **Shared card helper (`viewer/pages/diagram.js`)**:
   - Helper `artifactName(card)`: returns `card.artifact || card.graph`.
   - Helper `artifactDir(card)`: returns `'artifacts'` when `card.artifact` is present (or `card.kind === 'artifact'`), else `'graphs'` (for legacy `diagram` cards and legacy `image.mockup.graph`).
   - `source(card, ctx)`:
     - Uses `name = artifactName(card)` and `dir = artifactDir(card)`.
     - For `form`, `html`, `mockup`:
       - Archived: `T + (html ? '/artifact-html?file=' : '/artifact?file=') + encodeURIComponent(file)`.
       - Live: `'/wheelchair/artifact-' + (html ? 'html' : 'form') + '?path=' + encodeURIComponent(ctx.worktree + '/docs/plans/' + card.plan + '/' + dir + '/' + file)`.
     - For default box-and-arrow `graph` format:
       - Archived: `'/wheelchair/?archive=' + encodeURIComponent(ctx.id) + '&file=' + encodeURIComponent(name + '.json')`.
       - Live: `'/wheelchair/?path=' + encodeURIComponent(ctx.worktree + '/docs/plans/' + card.plan + '/' + dir + '/' + name + '.json')`.
   - `fileKey(card)`: `card.plan + '/' + artifactName(card) + (card.format === 'html' || card.format === 'mockup' ? '.html' : '.json')`.
   - `mockup(spec, box, ctx)` and `spotText(spec, x, y, comment)`:
     - Accept `{ plan, artifact, graph, width, height, title }`.
     - `spotText` writes `(docs/plans/<plan>/<dir>/<name>.html, <width>x<height>)` where `<dir>` is `artifacts` for `spec.artifact` and `graphs` for legacy `spec.graph`.
   - Error fallback message (`diagram.js:67`): `'This artifact could not be drawn'`.
2. **Thread page (`viewer/pages/thread.js`)**:
   - Add `'artifact'` to `CARD_KINDS` (`thread.js:712`) alongside `'diagram'`.
   - Treat `c.kind === 'artifact' || c.kind === 'diagram'` identically everywhere cards are checked, synced, rendered, deduplicated, or exempted from freeze (`thread.js:215, 533, 717, 1414, 1547, 1686`).
   - For `image` cards with `mockup`, read `c.mockup.artifact || c.mockup.graph` and pass both `artifact` and `graph` through to `WCDiagram.mockup` and `spotButton` (`thread.js:175-178` and image card rendering).
   - Rename the sidebar label (`thread.js:579`) from `'graphs/ · N picture(s)'` to `'artifacts/ · N picture(s)'`.
3. **Full-size picture page (`viewer/pages/picture.js`)**:
   - Match `(c.kind === 'artifact' || c.kind === 'diagram' || (c.kind === 'image' && c.mockup))` (`picture.js:107`).
   - Read `card.artifact || card.graph` (and `card.mockup.artifact || card.mockup.graph`) for rendering, title fallback, download filename, and spot comment key (`picture.js:114-125`).

**Targeted validation:**
- `npx --prefix viewer playwright test viewer/test/app-mockups.spec.js viewer/test/app-diagrams-uploads.spec.js viewer/test/app-picture-download.spec.js viewer/test/app-threads.spec.js`

---

### 5. Protocol, sensitivity, routers & test-map (`protocol/`, `sensitivity/`, `test-support/`)
1. **Rename `protocol/graphs.md` -> `protocol/artifacts.md`**:
   - Move `protocol/graphs.md` to `protocol/artifacts.md`.
   - Update internal references inside `protocol/artifacts.md`: `docs/plans/<slug>/artifacts/`, `artifact` card, `<root>/protocol/artifacts.md`, `artifacts/run.json`, and `artifacts/run-*.json`. Keep `~/.cache/agent-graphs`, `/wheelchair/graph`, and box-and-arrow graph JSON schema (`nodes`, `edges`, `groups`, child `graph` link) accurate to what the server runs.
2. **Update protocol documents**:
   - `protocol/AGENTS.md`: replace `graphs.md` entry with `artifacts.md`.
   - `protocol/sensitivity.md`: update `{{WHEELCHAIR_ROOT}}/protocol/graphs.md` -> `{{WHEELCHAIR_ROOT}}/protocol/artifacts.md`.
   - `protocol/diagrams.md`: update `docs/plans/<slug>/graphs/<name>.json` and `graphs/` -> `docs/plans/<slug>/artifacts/<name>.json` and `artifacts/`.
   - `protocol/app/cards.md`: replace `diagram` with `artifact` in the card kinds table (`cards.md:56`); update `image` card's `mockup` field documentation (`cards.md:121`) from `{graph, width, height}` to `{artifact, width, height}`.
   - `protocol/app/cards-lead.md`: rename `### diagram` section (`cards-lead.md:180-197`) to `### artifact`, rename field `graph` -> `artifact`, update paths to `docs/plans/<plan>/artifacts/`, `artifacts/<artifact>.json`, `artifacts/<artifact>.html`, and reference `protocol/artifacts.md`.
   - `protocol/app/lead.md`: update all references to `diagram` card -> `artifact` card, `docs/plans/<slug>/graphs/` -> `docs/plans/<slug>/artifacts/`, `protocol/graphs.md` -> `protocol/artifacts.md`, and "the plan's graphs" -> "the plan's artifacts" (keeping `diagram-sensitivity` dial name and Mermaid Spec diagram prose untouched).
   - `protocol/app/designer.md`: update ownership boundary (`designer.md:27`) from `docs/plans/<slug>/graphs/mockup-*.html` to `docs/plans/<slug>/artifacts/mockup-*.html`.
   - `protocol/app/aside.md`: update `<root>/protocol/graphs.md` (`aside.md:31`) to `<root>/protocol/artifacts.md` (keep `wc-graph` fenced block tag unchanged).
   - `protocol/app/assistant.md`: update refused card list (`assistant.md:66`) to name `artifact` (instead of or alongside `diagram`).
   - `protocol/app/sub-lead.md`, `protocol/app/worker.md`, `protocol/app/verifier.md`, `protocol/app/reviewer.md`: update any references to `docs/plans/<slug>/graphs/` or `diagram` card to `artifacts/` and `artifact` card (leaving `diagram-sensitivity` and Mermaid Spec diagrams untouched).
3. **Sensitivity test (`sensitivity/test/run.sh`)**:
   - Update assertion referencing `protocol/graphs.md` (`sensitivity/test/run.sh:296`) to `protocol/artifacts.md`.
4. **Test picker map (`test-support/test-map.json`)**:
   - Update `"glob": "docs/plans/*/graphs/**"` (`test-map.json:31`) so both `docs/plans/*/artifacts/**` and `docs/plans/*/graphs/**` trigger the viewer browser spec.
5. **Viewer router (`viewer/AGENTS.md`)**:
   - Update any file/role descriptions that say `graphs/` or `diagram` card to reflect `artifacts/` and `artifact` card (without reformatting the router).
6. **Tests (`viewer/test/`)**:
   - Add/update unit and browser tests covering:
     - Posting and validating canonical `kind: 'artifact'` cards (`graph`, `form`, `html`, `mockup` formats) under `docs/plans/<slug>/artifacts/`.
     - Posting and validating `image` cards with `mockup: { artifact, width, height }` under `artifacts/` (and refusing both `artifact` and `graph` or neither).
     - Backwards compatibility: legacy `kind: 'diagram'` cards, legacy `graph` fields, legacy `image.mockup.graph`, legacy `docs/plans/<slug>/graphs/` directories (both live and archived `git show` fallback), and legacy `/threads/:id/graph`, `/threads/:id/diagram-html`, `/wheelchair/diagram-form`, `/wheelchair/diagram-html` aliases.
     - Sidebar label displaying `artifacts/ · N picture(s)` and spot comment text using `docs/plans/<plan>/artifacts/<name>.html` for `artifact` cards (and `graphs/` for legacy `diagram` cards).
     - `server.js` accepting `artifacts/` and `graphs/` for plan paths, `run.json` lookup (`artifacts/run.json` preferred over `graphs/run.json`), and registered file containment.

**Targeted validation:**
- `bash sensitivity/test/run.sh`
- `node --test test-support/test/*.test.js`

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- 2026-11-28: IDEA.md confirmed; PLAN.md created. Checked `session leads`: no overlapping active threads.
- 2026-11-28: All Open Questions settled; checked `session leads` again (no overlaps). Finalized Spec and set `status: ready-for-review`.
