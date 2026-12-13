---
slug: thread-history-search
status: ready-for-review
created: 2026-12-12
---

# Search inside a thread

**Idea:** [IDEA.md](IDEA.md)

## Open Questions

None.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---|---|---|---|

## Decision Log

| # | Decision | Rationale | Source |
|---|---|---|---|
| 1 | Plan the full search flow in Thorough mode. | Collin chose Thorough and confirmed the idea. | user |
| 2 | Run the engineering pilot and save its result with this plan. | Collin requested a trial for this feature. | user |
| 3 | Search published user and lead message bodies with a literal phrase and show the newest matches first. | This is the message search shown in the earlier mockups and gives each result one exact message to open. | defaulted |
| 4 | Reuse the compact chat timeline and row jump and give matching and excerpts one server module. | This keeps the fixed case-sensitive exercise out of paging and row identity, with a named owner the worker can discover. | adopted |
| 5 | Approve the phone and desktop search mockups in the order recorded below. | Collin approved the exact pair shown on the mockup card. | user |
| 6 | Match displayed lead message text. | Raw Markdown matching is simpler, but it can miss phrases split by formatting and can match hidden link destinations. Share the renderer’s parsing rules for the displayed text. | review-round-1 |

Decision 5 agreement evidence. Question `8bd10056-8f74-40f6-9315-b005b2288859`, group `ga-0a11d885-a2bf-4f6a-a38f-02ad5182591a`. Ordered files:

1. `8cd98bda-c210-4ed6-8335-a6d096df1f0e` — `docs/plans/thread-history-search/artifacts/mockup-phone-search.html`, Phone · search results, 390 × 844.
2. `3d670e51-840d-4c05-a43b-e9796fd9ea20` — `docs/plans/thread-history-search/artifacts/mockup-desktop-search.html`, Desktop · search results, 1440 × 900.

## Spec

### Search and open a match

- Offer Search this thread on phone and desktop in the thread conversation. Open a panel above history with a labeled field and an explicit Search submit. Support keyboard submission, dismissal and returning focus to the opener. Preserve the query and results through ordinary header redraw and polling. Show loading, no matches, retryable errors, and a clear indication when more results exist than can be displayed.
- Search published human and lead message bodies across the entire current import window, including visible text of human card-answer messages. Exclude attachment trailers and contents, pending messages, structured card contents, notices, peer/tool/context rows, and before-import material retained only for mockup/gallery context. Keep related historical entries navigable through their current controls.
- Match a trimmed literal phrase using Unicode simple case folding, as in an escaped JavaScript Unicode-aware case-insensitive regular expression. Match spans retain their original text length in code points. Accept one query of 1–120 Unicode code points after trimming. Show at most 30 results, newest first in compact timeline order, one result per matching row. Provide the opaque row key, display author and time, and a bounded excerpt of at most 200 code points with the first match marked in its original casing. Include the full match in the excerpt, mark truncation and return whether more rows matched. Reject invalid queries, including duplicate query parameters.
- Match the displayed text. For user bubbles use the existing attachment/body split where the renderer uses it. For lead messages share the chat Markdown lexer/traversal for a text extraction path. Search visible prose, labels and code. Omit formatting syntax, link destinations that are hidden from the reader, fence metadata and renderer controls. Preserve visible literal text and whitespace inside code, and retain separators between block, line and table cell contents. Apply publication rules before text extraction. Run the existing credential detector on the published body before Markdown extraction and on the extracted display text. Carry source-detected redactions through extraction, and redact any additional recognized span formed by adjacent formatted text. Treat redactions as boundaries for matching and excerpting. Use only redacted text to build the response. Render results with text nodes.
- A result opens and focuses its exact message using the existing compact row navigation, including when no intervening pages are loaded. Preserve distinct occurrences of identical text. Verify the search revision and import identity before using a loaded row or installing a fetched window. On a newer search snapshot, reconcile against the current timeline first. On a deleted or changed target, invalidated search, or failed jump, provide a search-specific retry. Discard superseded search responses after query changes, panel close, thread changes or import reset. Let ordinary deep links, older-page loading and browser find follow their current behavior.

### Ownership and API

- Add an explicit authenticated compact chat search read to `viewer/app/routes.js`, using `compact=1&search=<phrase>`. Reject page, row, notice, or pending parameter combinations. Reuse the thread authorization/publication and handoff-safe read paths. Return a bounded JSON result with revision, import identity, hits and has-more indicator. Use no-store and keep search out of the conditional page response cache, including its ETag responses and variant capacity. Ordinary polling requests do no text extraction or matching for search.
- Use the same compact assembly settings, `RevisionIndex` instance and sequence allocator as compact page reads. Keep revision bookkeeping active for search while bypassing conditional response lookup and storage. In `viewer/app/compact.js`, share the ordered keyed timeline and revision operation between compact pages and search. Search candidates come from that timeline with explicit cutoff eligibility. Keep identity, visibility and ordering in that shared operation. Apply the chat JSON publication policy to eligible item rows before extracting any searchable text, so text removed at publication can never enter a match or excerpt. Avoid a separate transcript gatherer or history index.
- Use `viewer/app/chat-search.js` for literal matching and excerpt creation. Pass keyed public text and display metadata in. Use one matcher that returns an original-text span and a snippet builder that consumes it. Traverse in display order from newest to oldest and stop once a further match proves the cap was exceeded. Text extraction and candidate eligibility live at the public history boundary, while route validation and thread-page request state stay with their existing owners.
- Keep the panel mounted outside the rebuilt thread header and chat rows. The thread page owns navigation and its race guards. Keep search response handling out of the compact view and pending-message poll state. Put any extra revision expectation on search-originated jumps so callers of the normal row navigator retain their contract.

### Validation and guide

- Run `npm --prefix viewer test -- test/app-chat.test.js` and targeted Node tests for any new matcher or shared Markdown text path. Cover authentication, invalid combinations, publication and import exclusions, text parity including nested Markdown and visible code, credential exclusion, original offsets for Unicode text, order and cap, duplicate identities, and ordinary conditional chat responses after searches.
- Run `npm --prefix viewer run test:browser -- test/app-chat-stability.spec.js test/app-handoff.spec.js test/app-thread-header-menu.spec.js` and any new search spec through the same wrapper. Use the isolated server helper. Cover narrow and desktop layouts, keyboard and focus, pending requests across import, same-text matches, stale jumps, and opening an off-window match without fetching intervening pages. Put any new spec that tests scrolling in `viewer/test/firefox-specs.js`.
- Run the commands selected by `node test-support/pick-tests.js --base <comparison-commit>` for the actual resulting paths. For the planned route, hub and thread-page edits, this includes `npm --prefix viewer test -- test/app-comparison-fallback.test.js test/app-comparison-launch-integration.test.js test/app-comparison-publication-integration.test.js test/app-comparison-verifier-delivery.test.js`, `npm --prefix viewer run test:browser -- test/app-mockups.spec.js test/app-screenshot-view.spec.js test/app-spot-comment.spec.js`, and the picker's supervised `machine/test/name-guard.test.js` command.
- Test revision agreement between search and page reads in regular and assistant conversations. Use synthetic credentials to test a source-detected value next to formatting, a value formed across inline formatting, and a nearby prose hit. Verify the response contains no credential material.
- Update `viewer/app/API.md`, the affected file ownership entries in `viewer/AGENTS.md`, and the thread guide and index. State that search covers user and lead messages, with cards and tool output outside the search. Follow the repo's focused and full verification rules for the chosen thread verification level.

### Report-only pilot task

After integration of the normal implementation, a fresh worker gets the fixed exercise below and normal project rules, without the design notes or owner hints. The build sub-lead follows the discovery, scratch patch, review and reporting steps in `protocol/app/engineering-pilot.md`. The branch deliverable is only the task report under `docs/plans/thread-history-search/reports/`. The sub-lead inspects the scratch evidence and reruns available focused checks, records the three scores and their evidence in `COMPLETION.md`, and closes the evaluation regardless of score. The normal feature verification still runs. Summarize the pilot before merge.

### Mockups

| Path | Screen and state | Size |
|---|---|---|
| `docs/plans/thread-history-search/artifacts/mockup-phone-search.html` | Phone · search results | 390 × 844 |
| `docs/plans/thread-history-search/artifacts/mockup-desktop-search.html` | Desktop · search results | 1440 × 900 |

### Prior mockups

The starting references are the phone and desktop search mockups in `docs/plans/long-thread-chat/artifacts/` at `4836c75ed`. The prior scope is in `docs/plans/long-thread-chat/PLAN.md` at `891d9aa50`.

## Engineering pilot

### Initial approach (estimate)

Add a mutually exclusive search mode to the authenticated compact chat route in `viewer/app/routes.js`. In `viewer/app/compact.js`, match eligible visible conversation rows after applying the import cutoff and assigning row keys, immediately before page selection. Return a bounded list of snippets and row keys in a search-specific response. Keep the first-pass match and snippet rule in that compact module so it has the same visibility and identity inputs as row lookup. The route owns validation and response dispatch. The thread page controller and styles own the search panel and request lifecycle, and use the existing row-focus operation for navigation. Expect changes in compact chat, its route, the thread page assets and their API/browser checks. This is an estimate to compare with the specialist's design.

### Specialist comparison and adopted design

The specialist compared the estimated compact-module implementation with a local split and a standalone history service. The direct implementation is credible if it has one matcher and bypasses the ordinary response cache. A persistent index or new history service would add synchronization and invalidation obligations without a demonstrated need.

Adopt the local split in the Spec. The compact timeline owns visibility, revision and row identity. One named server module owns literal matching and excerpts. The search route bypasses page caching, and ordinary poll, page and jump requests never run the search rule. A case option should reach the matcher through request validation and the UI, with excerpts consuming the same original-text span and no case-specific changes in timeline assembly or navigation. Verify that prediction in the scratch task before claiming improvement over the estimate.

Evidence checked on the pilot input: compact projection assembles and keys rows before page selection (`viewer/app/compact.js:83–192`), response serialization still applies publication rules after assembly (`viewer/app/chat-cache.js:22–35,456–461`), conditional responses publish to the shared cache (`viewer/app/chat-cache.js:499–508`), the hub wraps reads across handoff transitions (`viewer/app/hub.js:721–729,758–768`), and row focus uses the compact page and revision checks (`viewer/pages/thread.js:284–318`). The comparison is source-based. It leaves runtime costs and ease of the follow-up for the built evidence.

### Fixed follow-up for the scratch exercise

Add an optional case-sensitive search control, off by default. With the control on, searching `Alpha` must find text containing the exact sequence `Alpha` and omit rows whose only occurrence is `alpha` or `ALPHA`. Keep current case-insensitive behavior when it is off. Preserve visible-history and import boundaries, result order and limits, snippet accuracy, and the ability to open a match that was outside the loaded window. Exercise both settings against the same mixed-case fixture with an older match. The case-sensitive control is only for the scratch exercise.

## Accepted Risks

| Risk | Why accepted | Round |
|---|---|---|

## Check Once Built

| # | What to check | Round |
|---|---|---|
| 1 | Hold a search-originated row response, then close the panel or edit the query. Deliver the response and verify the reading position, focus and window remain as the user left them. | review-round-1 |
| 2 | With text selected in chat, poll a change to a loaded message under the same row key. Open a search hit for its updated text and verify the updated bubble receives focus. | review-round-1 |

## Review Rounds

### Round 1 — 2026-12-12

**Lanes:** Claude claude-opus-5-5 (intent); GPT gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `a1301f898da130c4cc63cc34fb2bfb6ee3a73f1a`. **Outcome:** unclean.

**Changed since the previous round:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Intent | minor | Readers could expect cards and tool rows to be searchable. | upheld | The guide must state which messages search covers. |
| Intent | minor | No recorded comparison with matching raw Markdown. | upheld | Decision 6 records why displayed text is worth the shared parsing work. |
| Mechanics | blocking | Search could produce revisions incompatible with compact row pages. | upheld | Use the same compact assembly mode, revision index and sequencing. |
| Mechanics | blocking | Markdown can hide the boundary that made a credential recognizable in the source. | upheld | Preserve source redactions through extraction and scan extracted text before matching. |
| Mechanics | minor | Full Unicode folding can produce a span too long for the excerpt cap. | upheld | Specify Unicode simple folding. |
| Mechanics | minor | Planned edits select extra focused checks. | upheld | Name the additional commands and require the picker for final paths. |
| Mechanics | minor | A delayed row response could move focus after the search is dismissed or changed. | check-once-built | Check 1. |
| Mechanics | minor | A newer revision in page state can coexist with a stale rendered bubble during text selection. | check-once-built | Check 2. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|---|---|---|---|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|---|---|---|---|---|---|

## Log

### Round 2 — 2026-12-12

**Lanes:** intent and mechanics pending dispatch.

**Input:** . **State:** reserved.

**Changed since Round 1:** shared compact revision and sequence state, source and display credential redaction, Unicode simple folding, guide scope and additional focused tests. See diff --git a/docs/plans/thread-history-search/PLAN.md b/docs/plans/thread-history-search/PLAN.md
index c7afd1269..e6583b694 100644
--- a/docs/plans/thread-history-search/PLAN.md
+++ b/docs/plans/thread-history-search/PLAN.md
@@ -26,6 +26,7 @@ None.
 | 3 | Search published user and lead message bodies with a literal phrase and show the newest matches first. | This is the message search shown in the earlier mockups and gives each result one exact message to open. | defaulted |
 | 4 | Reuse the compact chat timeline and row jump and give matching and excerpts one server module. | This keeps the fixed case-sensitive exercise out of paging and row identity, with a named owner the worker can discover. | adopted |
 | 5 | Approve the phone and desktop search mockups in the order recorded below. | Collin approved the exact pair shown on the mockup card. | user |
+| 6 | Match displayed lead message text. | Raw Markdown matching is simpler, but it can miss phrases split by formatting and can match hidden link destinations. Share the renderer’s parsing rules for the displayed text. | review-round-1 |
 
 Decision 5 agreement evidence. Question `8bd10056-8f74-40f6-9315-b005b2288859`, group `ga-0a11d885-a2bf-4f6a-a38f-02ad5182591a`. Ordered files:
 
@@ -38,14 +39,14 @@ Decision 5 agreement evidence. Question `8bd10056-8f74-40f6-9315-b005b2288859`,
 
 - Offer Search this thread on phone and desktop in the thread conversation. Open a panel above history with a labeled field and an explicit Search submit. Support keyboard submission, dismissal and returning focus to the opener. Preserve the query and results through ordinary header redraw and polling. Show loading, no matches, retryable errors, and a clear indication when more results exist than can be displayed.
 - Search published human and lead message bodies across the entire current import window, including visible text of human card-answer messages. Exclude attachment trailers and contents, pending messages, structured card contents, notices, peer/tool/context rows, and before-import material retained only for mockup/gallery context. Keep related historical entries navigable through their current controls.
-- Match a trimmed literal phrase case-insensitively. Accept one query of 1–120 Unicode code points after trimming. Show at most 30 results, newest first in compact timeline order, one result per matching row. Provide the opaque row key, display author and time, and a bounded excerpt of at most 200 code points with the first match marked in its original casing. Include the full match in the excerpt, mark truncation and return whether more rows matched. Reject invalid queries, including duplicate query parameters.
-- Match the displayed text. For user bubbles use the existing attachment/body split where the renderer uses it. For lead messages share the chat Markdown lexer/traversal for a text extraction path. Search visible prose, labels and code. Omit formatting syntax, link destinations that are hidden from the reader, fence metadata and renderer controls. Preserve visible literal text and whitespace inside code, and retain separators between block, line and table cell contents. Apply publication rules and omit recognized credential spans before matching or excerpting. Keep removed spans as a text boundary so their removal cannot create a new phrase match. Render results with text nodes.
+- Match a trimmed literal phrase using Unicode simple case folding, as in an escaped JavaScript Unicode-aware case-insensitive regular expression. Match spans retain their original text length in code points. Accept one query of 1–120 Unicode code points after trimming. Show at most 30 results, newest first in compact timeline order, one result per matching row. Provide the opaque row key, display author and time, and a bounded excerpt of at most 200 code points with the first match marked in its original casing. Include the full match in the excerpt, mark truncation and return whether more rows matched. Reject invalid queries, including duplicate query parameters.
+- Match the displayed text. For user bubbles use the existing attachment/body split where the renderer uses it. For lead messages share the chat Markdown lexer/traversal for a text extraction path. Search visible prose, labels and code. Omit formatting syntax, link destinations that are hidden from the reader, fence metadata and renderer controls. Preserve visible literal text and whitespace inside code, and retain separators between block, line and table cell contents. Apply publication rules before text extraction. Run the existing credential detector on the published body before Markdown extraction and on the extracted display text. Carry source-detected redactions through extraction, and redact any additional recognized span formed by adjacent formatted text. Treat redactions as boundaries for matching and excerpting. Use only redacted text to build the response. Render results with text nodes.
 - A result opens and focuses its exact message using the existing compact row navigation, including when no intervening pages are loaded. Preserve distinct occurrences of identical text. Verify the search revision and import identity before using a loaded row or installing a fetched window. On a newer search snapshot, reconcile against the current timeline first. On a deleted or changed target, invalidated search, or failed jump, provide a search-specific retry. Discard superseded search responses after query changes, panel close, thread changes or import reset. Let ordinary deep links, older-page loading and browser find follow their current behavior.
 
 ### Ownership and API
 
 - Add an explicit authenticated compact chat search read to `viewer/app/routes.js`, using `compact=1&search=<phrase>`. Reject page, row, notice, or pending parameter combinations. Reuse the thread authorization/publication and handoff-safe read paths. Return a bounded JSON result with revision, import identity, hits and has-more indicator. Use no-store and keep search out of the conditional page response cache, including its ETag responses and variant capacity. Ordinary polling requests do no text extraction or matching for search.
-- In `viewer/app/compact.js`, share the existing ordered keyed timeline and revision operation between compact pages and search. Search candidates come from that timeline with explicit cutoff eligibility. Keep identity, visibility and ordering in that shared operation. Apply the chat JSON publication policy to eligible item rows before extracting any searchable text, so text removed at publication can never enter a match or excerpt. Avoid a separate transcript gatherer or history index.
+- Use the same compact assembly settings, `RevisionIndex` instance and sequence allocator as compact page reads. Keep revision bookkeeping active for search while bypassing conditional response lookup and storage. In `viewer/app/compact.js`, share the ordered keyed timeline and revision operation between compact pages and search. Search candidates come from that timeline with explicit cutoff eligibility. Keep identity, visibility and ordering in that shared operation. Apply the chat JSON publication policy to eligible item rows before extracting any searchable text, so text removed at publication can never enter a match or excerpt. Avoid a separate transcript gatherer or history index.
 - Use `viewer/app/chat-search.js` for literal matching and excerpt creation. Pass keyed public text and display metadata in. Use one matcher that returns an original-text span and a snippet builder that consumes it. Traverse in display order from newest to oldest and stop once a further match proves the cap was exceeded. Text extraction and candidate eligibility live at the public history boundary, while route validation and thread-page request state stay with their existing owners.
 - Keep the panel mounted outside the rebuilt thread header and chat rows. The thread page owns navigation and its race guards. Keep search response handling out of the compact view and pending-message poll state. Put any extra revision expectation on search-originated jumps so callers of the normal row navigator retain their contract.
 
@@ -53,7 +54,9 @@ Decision 5 agreement evidence. Question `8bd10056-8f74-40f6-9315-b005b2288859`,
 
 - Run `npm --prefix viewer test -- test/app-chat.test.js` and targeted Node tests for any new matcher or shared Markdown text path. Cover authentication, invalid combinations, publication and import exclusions, text parity including nested Markdown and visible code, credential exclusion, original offsets for Unicode text, order and cap, duplicate identities, and ordinary conditional chat responses after searches.
 - Run `npm --prefix viewer run test:browser -- test/app-chat-stability.spec.js test/app-handoff.spec.js test/app-thread-header-menu.spec.js` and any new search spec through the same wrapper. Use the isolated server helper. Cover narrow and desktop layouts, keyboard and focus, pending requests across import, same-text matches, stale jumps, and opening an off-window match without fetching intervening pages. Put any new spec that tests scrolling in `viewer/test/firefox-specs.js`.
-- Update `viewer/app/API.md`, the affected file ownership entries in `viewer/AGENTS.md`, and the thread guide and index. Follow the repo's focused and full verification rules for the chosen thread verification level.
+- Run the commands selected by `node test-support/pick-tests.js --base <comparison-commit>` for the actual resulting paths. For the planned route, hub and thread-page edits, this includes `npm --prefix viewer test -- test/app-comparison-fallback.test.js test/app-comparison-launch-integration.test.js test/app-comparison-publication-integration.test.js test/app-comparison-verifier-delivery.test.js`, `npm --prefix viewer run test:browser -- test/app-mockups.spec.js test/app-screenshot-view.spec.js test/app-spot-comment.spec.js`, and the picker's supervised `machine/test/name-guard.test.js` command.
+- Test revision agreement between search and page reads in regular and assistant conversations. Use synthetic credentials to test a source-detected value next to formatting, a value formed across inline formatting, and a nearby prose hit. Verify the response contains no credential material.
+- Update `viewer/app/API.md`, the affected file ownership entries in `viewer/AGENTS.md`, and the thread guide and index. State that search covers user and lead messages, with cards and tool output outside the search. Follow the repo's focused and full verification rules for the chosen thread verification level.
 
 ### Report-only pilot task
 
@@ -97,9 +100,30 @@ Add an optional case-sensitive search control, off by default. With the control
 
 | # | What to check | Round |
 |---|---|---|
+| 1 | Hold a search-originated row response, then close the panel or edit the query. Deliver the response and verify the reading position, focus and window remain as the user left them. | review-round-1 |
+| 2 | With text selected in chat, poll a change to a loaded message under the same row key. Open a search hit for its updated text and verify the updated bubble receives focus. | review-round-1 |
 
 ## Review Rounds
 
+### Round 1 — 2026-12-12
+
+**Lanes:** Claude claude-opus-5-5 (intent); GPT gpt-6.2-sol (mechanics); cross-family: yes.
+
+**Input:** `a1301f898da130c4cc63cc34fb2bfb6ee3a73f1a`. **Outcome:** unclean.
+
+**Changed since the previous round:** n/a (initial whole-Spec review)
+
+| Lane | Reported | Finding | Lead verdict | Resolution |
+|---|---|---|---|---|
+| Intent | minor | Readers could expect cards and tool rows to be searchable. | upheld | The guide must state which messages search covers. |
+| Intent | minor | No recorded comparison with matching raw Markdown. | upheld | Decision 6 records why displayed text is worth the shared parsing work. |
+| Mechanics | blocking | Search could produce revisions incompatible with compact row pages. | upheld | Use the same compact assembly mode, revision index and sequencing. |
+| Mechanics | blocking | Markdown can hide the boundary that made a credential recognizable in the source. | upheld | Preserve source redactions through extraction and scan extracted text before matching. |
+| Mechanics | minor | Full Unicode folding can produce a span too long for the excerpt cap. | upheld | Specify Unicode simple folding. |
+| Mechanics | minor | Planned edits select extra focused checks. | upheld | Name the additional commands and require the picker for final paths. |
+| Mechanics | minor | A delayed row response could move focus after the search is dismissed or changed. | check-once-built | Check 1. |
+| Mechanics | minor | A newer revision in page state can coexist with a stale rendered bubble during text selection. | check-once-built | Check 2. |
+
 ## Prior Work
 
 | Spec item | State | Evidence (file:line) | Confidence |.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
