---
slug: mockup-gallery
date: 2026-12-08
implemented-by: "standard (gpt-6.1-terra): T1–T5, T7–T13; standard at xhigh effort (gpt-6.1-terra): T12 attempt 2; heavy (gpt-6.2-sol): T6 attempt 3; light (gpt-6-luna): T14; sub-lead (claude-opus-5-5): integration fixes listed under Deviations"
verified-by:
  - round: 1
    lane: claude-opus-5-5
    checks: gpt-6.1-terra, gpt-6.2-sol, gpt-6-luna
  - round: 2
    lane: claude-opus-5-5
    checks: gpt-6.1-terra, gpt-6.2-sol, gpt-6-luna
  - round: 3
    lane: gpt-6.2-sol (hub fallback from --not-provider gpt, accepted by the lead)
    checks: gpt-6.1-terra, gpt-6.2-sol, gpt-6-luna
  - round: 4
    lane: claude-opus-5-5
    checks: gpt-6.1-terra, gpt-6.2-sol, gpt-6-luna
  - round: 5
    lane: claude-opus-5-5
    checks: gpt-6.1-terra, gpt-6.2-sol, gpt-6-luna
---

# Completion Report — Mockup gallery

Written for a hostile reviewer: every claim checkable, no claim without evidence. Line
numbers are at commit `7ae3ca3fd`. All code is `this run`; Prior Work was empty.

```yaml
verified-by:
```

## Spec coverage

### Compatibility and publication

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| C1 Designer result carries an ordered manifest (new artifact or reused card id); only eligible members of this thread may be reused | this run | `viewer/app/card.js:258` (manifest shape); `viewer/app/gallery.js:71-90` (`accept`: source checks, `{card}` reuse); `protocol/app/designer.md:42` | `app-gallery.test.js` "manifest validation accepts new and reused members and rejects invalid shapes", "designer result is stored with manifest and lead receives its card marker" |
| C2 Revisions keep order; publication id in live notice and restart context; restart publishes an unaccepted result | this run | `viewer/app/cards.js:698` (`[result-card <id>]` tag); `viewer/app/threads.js:339-341` (`gallery`, `accepted_publications`, `unpublished_mockup_results` in restart context); `viewer/app/gallery.js:41` (receipt replay); `protocol/app/lead.md:1395` (lead publishes, retries the same id, republishes on restart) | `app-gallery.test.js` "restart context records accepted and unpublished results", "lost receipt survives a fresh hub and restart context"; `app-gallery-recovery.test.js` "restart retains recovered baseline before publishing a revision" |
| C3 Recover a known agreed legacy set as "Agreed mockups"; reuse ids, create missing members after checks; one update; replay by set key | this run | `viewer/app/gallery.js:42` (`recover`), `:45-70` (`recoveryEntries`, `recoverAt`); `viewer/app/card.js:509-517` (`recover-mockups`); `protocol/app/lead.md:1391-1393` | `app-gallery-recovery.test.js` "old export recovers ordered agreed mockups at claim", "standalone cards are reused and replay does not duplicate"; `app-gallery.test.js` "recovery selects latest card and sets current only on first version" |
| C4 Older import without payload: read claimed commit's plan; skip when slugless; current choice against the agreement at the machine-inspected pre-advance head | this run | `viewer/app/handoff-ops.js:77-78` (skip rules); `:87-93` (comparison; inconclusive keeps current); `:32` and `:208` (inspected `local_head` saved as `pre_advance_sha`, checkout as fallback) | `app-gallery-recovery.test.js` "slugless export performs no plan reads", "unchanged agreement…", "new agreement chooses the correct current version", "advance compares against the machine-inspected local head, not the recorded checkout"; `app-handoff.spec.js` "returning older export selects unchanged/new agreement in gallery and shortcut" |
| C5 Agreement parsing: Mockups section or Decision Log, tables and bullets, path forms, brace and pair expansion with a bound, no guessing | this run | `viewer/app/agreed-mockups.js` (`parseAgreed`, `normalizeSet`) | `app-agreed-mockups.test.js` (all, including the five named plans in the Spec) |
| C6 Validate the whole list before writing; on bad or ambiguous agreement finish the import, save a warning shown after redirect or Retry; clear it on recovery, local publication or a structured advance with a current version; transient errors retry | this run | `viewer/app/handoff-ops.js:84` (warning `{ text, at }`), `:81-95`; `viewer/app/gallery.js:38,68,131` (clearing); `viewer/app/chat.js:469`, `viewer/app/compact.js` (`gallery_warning`); `viewer/pages/thread.js:1038-1041` (notice) | `app-gallery-recovery.test.js` "invalid file leaves no partial version and warns", "transient recovery failure retries once without partial cards", "successful recovery and publication clear warnings"; `app-handoff-ops.test.js` "gallery advance with current clears warning"; `app-handoff.spec.js` "legacy import shows recovery warning after automatic redirect", "…after Retry", "warning clears by poll after local publication", "warning clears after advance with a published current version" |
| C7 Synchronous lead-only publication; no spool; "could not confirm acceptance"; replay returns the original receipt after restart; one update; invalid request changes nothing | this run | `machine/service.js:4781-4796` (relay); `viewer/app/card.js:509-517`; `viewer/app/gallery.js:71-108`; `viewer/app/hub.js:342`; `viewer/app/routes.js:912` | `machine/test/service.test.js` "gallery relay is synchronous, lead-only and never spooled"; `app-gallery.test.js` "CLI sends publication synchronously and reports each response", "hub refusals leave gallery and cards untouched", "hub replay preserves receipt and counts after restart" |
| C8 File checks in the real primary worktree before any write: containment, direct child, regular file, 2 MiB, dimensions, duplicate paths, metadata conflicts | this run | `machine/service.js:13-32` (worktree checks), `:56-66` (committed blob), `:100-104` (name shape); `viewer/app/gallery.js:88-106` | `machine/test/plan-files.test.js` "mockup checks and reads enforce worktree, commit and branch boundaries"; `app-gallery.test.js` "file checks use primary worktree and skip reused members before writing"; `app-mockup-access.test.js` "3 escaping symlink is unavailable" |
| C9 Standalone `artifact` and `diagram` mockups form "Earlier mockups"; files already agreed become aliases; cards stay addressable | this run | `viewer/app/gallery.js:5-18` | `app-gallery.test.js` "earlier mockups label follows version presence", "projection selects newest version and aliases recovered files"; `app-chat.test.js` "gallery projection 6: late standalone joins earlier without another row"; `app-mockups.spec.js` "legacy picture and Files links open standalone and aliased mockups" |
| C10 One gallery row before paging, anchored at the first mockup; member targets select the newest containing version; compact and fallback rendering | this run | `viewer/app/compact.js:98-112`; `viewer/app/gallery.js:20-25`; `viewer/pages/thread.js:1857-1860` (compact row), `:1621-1630` (fallback rendering) | `app-chat.test.js` "gallery projection 2/3/4"; `app-mockups.spec.js` "Mockups shortcut loads the old gallery and focuses its heading", "fallback chat without compact rows shows one gallery row" |
| C11 Optional structured handoff payload, validated as untrusted input; old exports still readable | this run | `viewer/app/handoff.js:49-63` (validation), `:118-126` (export) | `app-handoff.test.js` "gallery export includes published and standalone members only when eligible", "malformed gallery payloads are refused", "handoff validator checks schema, limits and unknown fields" |
| C12 Fresh import installs; advance merges (dedupe, conflicts refused before advancing, destination-only first, incoming current); retry without duplicates; row rebased to the handoff boundary | this run | `viewer/app/handoff-ops.js:150-154`, `:159` (`gallery_at`); `viewer/app/gallery.js:114-132`; `viewer/app/compact.js:102` (`gallery_at || at`); `viewer/pages/thread.js:1831` (gallery exempt from the import cutoff) | `app-handoff-ops.test.js` "fresh gallery install preserves ids and current view", "gallery advance merges equal and new versions once", "gallery advance orders destination-only versions first", "gallery conflict refuses advance before claim without mutation", "gallery merge retry does not duplicate cards or versions"; `app-chat.test.js` restored-gallery boundary check (T11); `app-handoff.spec.js` row 3 cases |
| C13 Member preview, full size and download by thread and card; live worktree, claimed commit, archive branch; remote via the plan-files bridge; missing shows unavailable | this run | `viewer/app/routes.js:1040-1044`; `viewer/app/mockup-files.js:11-58`; `machine/service.js:13-66`; `viewer/pages/diagram.js:18` | `app-mockup-access.test.js` "1 local HTML and inert download", "4 remote worktree uses machine metadata", "6 imported checkout reads its exact commit", "7 archive reads branch"; `app-spot-comment.spec.js` archived legacy case |

### Browsing and access

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| B1 No gallery or Mockups button with zero mockups; both appear together on the first; same eligibility | this run | `viewer/app/gallery.js:5-9`; `viewer/app/chat.js:470`; `viewer/pages/thread.js:949` (phone), `:955` (desktop) | `app-chat.test.js` "gallery projection 1: empty thread has no gallery"; `app-mockups.spec.js` "gallery appears by polling after the first mockup is posted", "Mockups shortcut follows eligible mockup cards" |
| B2 Shortcut opens the gallery off-page and focuses its heading; first screen of the current version; polling keeps selection and focus | this run | `viewer/pages/thread.js:2906` (`galleryDefault`), `:2920` (`galleryShortcut`), `:210-252` (`focusChatTarget`, heading focus at 252) | `app-mockups.spec.js` "Mockups shortcut loads the old gallery and focuses its heading", "a new version by poll preserves selection focus and iframe", "old member link survives publication and shortcut opens the new version" |
| B3 One preview; title and N of M; Previous/Next stop at the ends; history in reverse order with Return to latest; a switch starts on screen 1 | this run | `viewer/pages/thread.js:2932-3009` (gallery box; controls row with actions slot at 2944; `aria-disabled` at 2964; dated history rows with tags and inline Return to latest at 2970-2993; card actions moved into the controls row at 2999-3005) | `app-mockups.spec.js` "gallery navigates one preview through three screens", "version history opens an earlier set and returns to latest", "gallery keeps one iframe during screen and version switches" |
| B4 Named native buttons, visible focus, 44 px targets, announced screen changes, controls outside the iframe, narrow phones | this run | `viewer/pages/thread.js:2942-2947` (buttons, live region), `:2995`; `viewer/pages/thread.css:897-910` (controls, focus outline) | `app-mockups.spec.js` "gallery keyboard navigation announces screens and exposes focus", "gallery controls have phone touch targets and fit 320 pixels" |
| B5 Open full size and Comment on a spot act on the screen shown; drafts survive switches with file, size and point; full-size zoom, pan, download; archive restriction | this run | `viewer/pages/thread.js:674-677` (drafts by card and file); `viewer/pages/diagram.js:111-112`; `viewer/pages/picture.js:90-98` (spot on the full-size page), `:142` (HTML download) | `app-mockups.spec.js` "spot draft survives screen and version switches and sends its original point", "gallery member opens full size with download and archived comments hidden" |

### Mockups and validation items

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| Mockups `artifacts/mockup-phone.html` (390 × 844), `artifacts/mockup-desktop.html` (1280 × 900) | this run | `viewer/pages/thread.js` gallery, `viewer/pages/thread.css:889-900` | Screenshots posted to the thread beside both mockups (T6), plus the publication end state (T12) |
| Protocol, card contract and guide updated together | this run | `protocol/app/designer.md`, `protocol/app/lead.md:1385-1398`, `protocol/app/cards.md`, `protocol/app/cards-lead.md`; `docs/guide/asides-diagrams-mockups.md`, `docs/guide/handoffs.md`, `docs/guide/README.md` | `test/protocol-rules.test.js` (65 pass); every unchanged guide `Source:` citation re-checked against merge-base text (1093 checked) |

## Check Once Built

| # | Owner | Evidence |
|---|-------|----------|
| 1 | T12 | `viewer/test/app-mockups.spec.js` "old member link survives publication and shortcut opens the new version": member opened from its card link outside the newest page, Next focused, a new version published during polling; selection, focus and the same iframe remain; Mockups then selects Screen 5 of the new version with the heading focused. Passes in both browsers (run below). |
| 2 | T1 | `viewer/test/app-gallery.test.js` "lost receipt survives a fresh hub and restart context": the hub commits, the receipt is lost, a fresh hub's restart context lists the result as accepted, the gallery holds one version with the original member ids, and replay returns the same receipt. |
| 3 | T10 (server), T7 (browser) | `viewer/test/app-gallery-recovery.test.js` "unchanged agreement…" and "new agreement chooses the correct current version" (saved current id and next revision baseline). `viewer/test/app-handoff.spec.js` "returning older export selects unchanged agreement…" / "…new agreement…": first view, the Mockups button and `thread.gallery.current` agree, and an earlier member's picture link still loads. |

## Deviations from plan

- **Fallback rendering (C10)** and **the pre-advance baseline (C4)** were found missing in the
  sub-lead's final coverage check. The fallback chat drew each mockup card separately, and the
  advance compared against the recorded `checkout_sha` rather than the machine's inspected local
  head. The sub-lead fixed both (`521702999`, `1e4fdf6d2`), with tests that fail against the old
  code (`7ae3ca3fd`, `24a3ed9b9`).
- **Other integration fixes by the sub-lead**:
  - Member routes read `hub.thread`, not the cached snapshot, so an archived legacy read stays correct.
  - The recovery warning is stored as the contract's `{ text, at }` (`241908647`).
  - The gallery is exempt from the page's import cutoff, so it shows after a returning handoff (`0b2a87eea`).
  - Test-mechanics fixes in `app-mockups.spec.js`: click clear of the comment box, fetch the download inside the page, and check Tab order between adjacent controls.
- **Recovery warning wording**: "Some earlier mockups could not be restored from the plan."
- **Previous/Next at the ends** use `aria-disabled="true"` and stay focusable, rather than
  native `disabled`, so keyboard focus is not lost at the last screen. The Spec asks for controls
  that stop at either end and for visible keyboard focus; this meets both.

## Routers

- `viewer/AGENTS.md`: added rows for the new `app/agreed-mockups.js`, `app/gallery.js` and
  `app/mockup-files.js`.
- `machine/AGENTS.md`: the `service.js` row now names the lead-only gallery relay and the
  plan-files mockup checks and reads.

## Validation evidence

All at `7ae3ca3fd` unless noted.

```
$ npm --prefix viewer test -- test/app-mockup-cards.test.js test/app-chat.test.js test/protocol-rules.test.js test/app-gallery.test.js test/app-gallery-recovery.test.js test/app-agreed-mockups.test.js test/app-mockup-access.test.js
# tests 214 # pass 214 # fail 0
$ npm --prefix viewer test -- test/app-handoff.test.js test/app-handoff-import.test.js test/app-handoff-ops.test.js test/app-handoff-restart.test.js
# tests 120 # pass 120 # fail 0
$ node --test machine/test/service.test.js machine/test/name-guard.test.js machine/test/plan-files.test.js
# tests 184 # pass 184 # fail 0
$ npm --prefix viewer run test:browser -- app-mockups.spec.js app-chat-stability.spec.js app-files.spec.js app-pictures.spec.js app-spot-comment.spec.js app-picture-zoom.spec.js app-handoff.spec.js
  2 skipped
  281 passed (3.7m)
```

Repetition checks:
- `app-mockups.spec.js` ran twice over in both browsers: 88 passed (at T12 acceptance).
- The keyboard test ran 10 times per browser: 20 passed.

Break checks (each test fails with the behaviour removed, then passes when restored):
- Native `disabled` on Previous/Next: the keyboard test fails.
- Recovery notice hidden: both warning cases fail.
- Warning not cleared on advance: the advance case fails.
- Gallery subject to the import cutoff: both row 3 cases fail.
- Advance baseline read from `checkout_sha`: the local-head test fails.
- Fallback without the gallery row: the fallback test fails.

The verifier runs the repository's full suite on the verified commit (`Full run: by the starter`).

## Known gaps / residual risks

- `app-handoff-restart.test.js` "failed pending start retains non-context queue…" failed once
  ("thread not found") in a four-file run. That file is unchanged on this branch. It passed alone three
  times, and the next four-file run passed 120/120. It is treated as a timing flake outside this change.
- Republishing an unaccepted designer result after a lead restart is a lead protocol step
  (`protocol/app/lead.md:1395`), fed by `unpublished_mockup_results` in restart context. The hub
  does not republish by itself, which matches the Spec's lead-driven design.
- The "warning clears after local publication" browser case sets the cleared state directly.
  The producer's clearing on publication is covered by the node test named under C6.

## Remediation rounds

### Remediation 1 (verification attempt 1 → 2)

Verifier `wc-790005cdb228-verifier` (claude-opus-5-5) at `6754f85f7` found two gaps against the
agreed mockups (`REMEDIATION-1.md`). Task R1-1 (standard, gpt-6.1-terra, `75c300659`) fixed both:

- **Order and grouping**: the gallery still renders the member through `renderCard`, which keeps
  the preview, sizing, sandbox, spot layer and drafts. It then moves the card's Open full size
  link and Comment on a spot button into the controls row after Previous/Next and a spacer, and
  removes the card's title bar (`viewer/pages/thread.js:2999-3005`). The title now appears once.
- **Version history rows**: bold name, a `Latest` tag, a date line from `created_at` through
  `clock()`, a `Viewing` tag on the viewed row, and an inline Return to latest on the Latest row
  (`viewer/pages/thread.js:2974-2993`, `viewer/pages/thread.css:906-910`).

Sub-lead follow-ups:
- The keyboard test's Tab order now passes the Latest row's Return to latest button (`77f468df4`).
- Two spot-comment specs now press the gallery's controls-row button instead of looking inside the card (`daec7018a`).
- The guide's `Source:` references were remapped by script from `c129a62ea` (67 moved, two re-cited by hand).

Evidence:

```
$ npx playwright test app-mockups.spec.js --repeat-each=3        (viewer/)
  150 passed (2.9m)
$ npm --prefix viewer run test:browser -- app-mockups.spec.js app-chat-stability.spec.js app-files.spec.js app-pictures.spec.js app-spot-comment.spec.js app-picture-zoom.spec.js app-handoff.spec.js
  2 skipped
  285 passed (3.7m)
$ npm --prefix viewer test -- test/protocol-rules.test.js
# pass 65
# fail 0
```

Break checks:
- Keeping the card's title bar fails "gallery controls row holds navigation then the screen's actions".
- Dropping the date line fails "history rows show dates, tags and return to latest".

Screenshots, posted beside the mockups: `/tmp/wc-1000/e049e309223d/mg/shots-r1/gallery-desktop.png`
(desktop mockup) and `/tmp/wc-1000/e049e309223d/mg/shots-r1/gallery-phone.png` (phone mockup).
At 390 px, Comment on a spot wraps to a second line so every control keeps its 44 px target.

### Remediation 2 (verification attempt 2 → 3)

Verifier `wc-790005cdb228-verifier-2` (claude-opus-5-5) at `8f06a9200` confirmed both attempt-1 gaps
were fixed. It found one new gap (`REMEDIATION-2.md`): the closed Version history control showed as plain
text, where the phone mockup has a bordered button with a ▾ caret. Task R2-1 (light, gpt-6-luna,
`ced411861`) styled the summary like the app's buttons and added CSS carets (▾ closed, ▴ open)
(`viewer/pages/thread.css:904-909`). The text and accessible name are unchanged, and the 44 px
minimum still comes from `thread.css:900`.

```
$ npm --prefix viewer run test:browser -- app-mockups.spec.js        (after merge)
  52 passed (34.5s)
```

Break check: removing the `::after` rules fails "closed version history looks like a button with a
caret". Screenshot: `/tmp/wc-1000/0b7a45a5d0fe/wc-scratch-47eRtw/version-history-closed.png` (phone
mockup).

### Remediation 3 (verification attempt 3 → 4)

Attempt 3's verifier `wc-790005cdb228-verifier-4` ran on gpt-6.2-sol: the hub fell back from the
`--not-provider gpt` request, and the lead accepted it. Attempts 1 and 2 ran on claude-opus-5-5.
At `6a723d53b` it found five gaps (`REMEDIATION-3.md`). Two parallel tasks fixed them (standard,
gpt-6.1-terra):

- **R3-1** (`b4f6fc80a`), `viewer/app/gallery.js` (`recoverAt`, `matchingVersion`):
  - with a claimed commit, every agreed file is checked in one call before any write, including files that already have cards;
  - the newest saved version whose ordered cards match the set's file keys, titles and dimensions is reused, not duplicated.
  - Tests: `app-gallery-recovery.test.js` "existing card does not skip the claimed-commit file check", "matching published version is reused, not duplicated", "published version with a different order is not reused".
- **R3-2** (`f692ea905`), `viewer/pages/thread.js` and `thread.css`:
  - Return to latest keeps focus when a new version arrives (Check Once Built row 1);
  - the preview has equal 14 px side insets;
  - the open history shows the compact heading `Version history · <screen>`;
  - row dates read `Updated today, …` / `Today, …`.
  - Tests: `app-mockups.spec.js` "Return to latest keeps focus when a new version arrives", "open history shows a compact heading naming the screen", and the extended history-rows test.

The workers' break checks failed each new test.

```
$ npm --prefix viewer test -- test/protocol-rules.test.js test/app-gallery.test.js test/app-gallery-recovery.test.js test/app-handoff-ops.test.js test/app-handoff-import.test.js test/app-chat.test.js
# pass 243
# fail 0
$ npm --prefix viewer run test:browser -- app-mockups.spec.js app-chat-stability.spec.js app-files.spec.js app-pictures.spec.js app-spot-comment.spec.js app-picture-zoom.spec.js app-handoff.spec.js
  2 skipped
  293 passed (3.6m)
```

Screenshots, posted beside the mockups: `/tmp/wc-r3-2-shots/gallery-desktop.png` and `/tmp/wc-r3-2-shots/gallery-phone.png`.

### Remediation 4 (pre-push full run → verification attempt 5)

Verification attempt 4 (`wc-790005cdb228-verifier-5`, claude-opus-5-5) passed at `74ebf5e59`. The
full run on `a494f159a`, a PLAN.md-only descendant, failed viewer-node with 2 of 2239 tests; every
other suite exited 0. Both failing tests pass at the comparison commit (`REMEDIATION-4.md`). Task R4-1
(light, gpt-6-luna, `f3ebe2cd7`) updated them for intended behaviour:
- `app-restart-routing.test.js` now expects the `[result-card <id>]` tag;
- `app-project-tools-card.test.js` stubs the plan read on import with a 404.

```
$ npm --prefix viewer test -- test/app-restart-routing.test.js test/app-project-tools-card.test.js
# tests 28 # pass 28 # fail 0
```

### Verification attempt 5 and the full run

Verifier `wc-790005cdb228-verifier-6` (claude-opus-5-5) returned PASS at `5bd2ed660`:
- the retry commands passed 28/28;
- every Spec validation command and the picker's commands passed;
- all three Check Once Built rows passed;
- both mockups matched.

The full run ran on `fe381a8fa`, which differs from the verified commit only by a PLAN.md log line; `node test-support/pick-tests.js --base 5bd2ed660 --head HEAD` selects nothing.

```
$ bash test-support/full-run.sh <log-dir>
commit fe381a8fa2595edaf47d32d3f00addc49a2b39e2
suite viewer-browser exit 0 seconds 1047
suite viewer-node exit 0 seconds 292
suite machine exit 0 seconds 702
suite test-support exit 0 seconds 78
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 15
suite install exit 0 seconds 37
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 34
viewer-node: # tests 2239 # pass 2239 # fail 0
```

No failures needed comparison with main. No rare paths were accepted (Accepted Risks is empty).

