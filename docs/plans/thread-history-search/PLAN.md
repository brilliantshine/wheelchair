---
slug: thread-history-search
status: verifying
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
| 7 | Skip a message entirely if its published body or displayed text contains a recognized credential. | It keeps overlapping spans out of results without mapping redactions through Markdown. Nearby text in the same message is also skipped. | review-round-2 |

Decision 5 agreement evidence. Question `8bd10056-8f74-40f6-9315-b005b2288859`, group `ga-0a11d885-a2bf-4f6a-a38f-02ad5182591a`. Ordered files:

1. `8cd98bda-c210-4ed6-8335-a6d096df1f0e` — `docs/plans/thread-history-search/artifacts/mockup-phone-search.html`, Phone · search results, 390 × 844.
2. `3d670e51-840d-4c05-a43b-e9796fd9ea20` — `docs/plans/thread-history-search/artifacts/mockup-desktop-search.html`, Desktop · search results, 1440 × 900.

## Spec

### Search and open a match

- Offer Search this thread on phone and desktop in the thread conversation. Open a panel above history with a labeled field and an explicit Search submit. Support keyboard submission, dismissal and returning focus to the opener. Preserve the query and results through ordinary header redraw and polling. Show loading, no matches, retryable errors, and a clear indication when more results exist than can be displayed.
- Search published human and lead message bodies across the entire current import window, including visible text of human card-answer messages. Exclude attachment trailers and contents, pending messages, structured card contents, notices, peer/tool/context rows, and before-import material retained only for mockup/gallery context. Keep related historical entries navigable through their current controls.
- Match a trimmed literal phrase using Unicode simple case folding, as in an escaped JavaScript Unicode-aware case-insensitive regular expression. Match spans retain their original text length in code points. Accept one query of 1–120 Unicode code points after trimming. Show at most 30 results, newest first in compact timeline order, one result per matching row. Provide the opaque row key, display author and time, and a bounded excerpt of at most 200 code points with the first match marked in its original casing. Include the full match in the excerpt, mark truncation and return whether more rows matched. Reject invalid queries, including duplicate query parameters.
- Match the displayed text. For user bubbles use the existing attachment/body split where the renderer uses it. For lead messages share the chat Markdown lexer/traversal for a text extraction path. Search visible prose, labels and code. Omit formatting syntax, link destinations that are hidden from the reader, fence metadata and renderer controls. Preserve visible literal text and whitespace inside code, and retain separators between block, line and table cell contents. Apply publication rules before text extraction. Use the existing credential guard on the published message body and independently on its unmodified extracted display text. Exclude the whole message from search if either scan recognizes a credential. Only messages that pass both scans can contribute hits or excerpts. Render results with text nodes.
- A result opens and focuses its exact message using the existing compact row navigation, including when no intervening pages are loaded. Preserve distinct occurrences of identical text. Verify the search revision and import identity before using a loaded row or installing a fetched window. On a newer search snapshot, reconcile against the current timeline first. On a deleted or changed target, invalidated search, or failed jump, provide a search-specific retry. Discard superseded search responses after query changes, panel close, thread changes or import reset. Let ordinary deep links, older-page loading and browser find follow their current behavior.

### Search flow

The search reads eligible messages, returns a short list of matches and opens the selected message through the existing history jump. A stale result leaves the reader’s place intact and offers a retry.

```mermaid
flowchart TD
  A[Submit a phrase] --> B[Read eligible messages in this thread]
  B --> C[Show matching excerpts or an empty result]
  C --> D[Select a match]
  D --> E{Does the result still match this history?}
  E -- Yes --> F[Open the message in context]
  E -- No --> G[Keep the reading position and offer a retry]
```

### Ownership and API

- Add an explicit authenticated compact chat search read to `viewer/app/routes.js`, using `compact=1&search=<phrase>`. Reject page, row, notice, or pending parameter combinations. Reuse the thread authorization/publication and handoff-safe read paths. Return a bounded JSON result with revision, import identity, hits and has-more indicator. Use no-store and keep search out of the conditional page response cache, including its ETag responses and variant capacity. Ordinary polling requests do no text extraction or matching for search.
- Use the same compact assembly settings, `RevisionIndex` instance and sequence allocator as compact page reads. Keep revision bookkeeping active for search while bypassing conditional response lookup and storage. In `viewer/app/compact.js`, share the ordered keyed timeline and revision operation between compact pages and search. Search candidates come from that timeline with explicit cutoff eligibility. Keep identity, visibility and ordering in that shared operation. Apply the chat JSON publication policy to eligible item rows before extracting any searchable text, so text removed at publication can never enter a match or excerpt. Avoid a separate transcript gatherer or history index.
- Use `viewer/app/chat-search.js` for literal matching and excerpt creation. Pass keyed public text and display metadata in. Use one matcher that returns an original-text span and a snippet builder that consumes it. Traverse in display order from newest to oldest and stop once a further match proves the cap was exceeded. Text extraction and candidate eligibility live at the public history boundary, while route validation and thread-page request state stay with their existing owners.
- Keep the panel mounted outside the rebuilt thread header and chat rows. The thread page owns navigation and its race guards. Keep search response handling out of the compact view and pending-message poll state. Put any extra revision expectation on search-originated jumps so callers of the normal row navigator retain their contract.

### Validation and guide

- Run `npm --prefix viewer test -- test/app-chat.test.js` and targeted Node tests for any new matcher or shared Markdown text path. Cover authentication, invalid combinations, publication and import exclusions, text parity including nested Markdown and visible code, credential exclusion, original offsets for Unicode text, order and cap, duplicate identities, and ordinary conditional chat responses after searches.
- Run `npm --prefix viewer run test:browser -- test/app-chat-stability.spec.js test/app-handoff.spec.js test/app-thread-header-menu.spec.js` and any new search spec through the same wrapper. Use the isolated server helper. Cover narrow and desktop layouts, keyboard and focus, pending requests across import, same-text matches, stale jumps, and opening an off-window match without fetching intervening pages. Put any new spec that tests scrolling in `viewer/test/firefox-specs.js`.
- Run the commands selected by `node test-support/pick-tests.js --base <comparison-commit>` for the actual resulting paths. For the planned route, hub and thread-page edits, this includes `npm --prefix viewer test -- test/app-comparison-fallback.test.js test/app-comparison-launch-integration.test.js test/app-comparison-publication-integration.test.js test/app-comparison-verifier-delivery.test.js`, `npm --prefix viewer run test:browser -- test/app-mockups.spec.js test/app-screenshot-view.spec.js test/app-spot-comment.spec.js`, and the picker's supervised `machine/test/name-guard.test.js` command.
- Test revision agreement between search and page reads in regular and assistant conversations. Use synthetic credentials to test a source-detected value next to formatting, a value formed across inline formatting, and a value recognized at different lengths in the published body and display text. A query for nearby prose must omit each of those messages. Verify the response contains no credential material and that records without credentials still match.
- Update `viewer/app/API.md`, the affected file ownership entries in `viewer/AGENTS.md`, and the thread guide and index. State that search covers user and lead messages, including answers to cards when those answers appear as chat messages. Explain that card bodies and tool output are outside search and that messages with recognized credentials are skipped. Follow the repo's focused and full verification rules for the chosen thread verification level.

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
| A cached chat page can temporarily use an older revision after its thread is evicted from the revision index. | Requires enough other compact reads to evict this thread while its cached page stays valid. The stale-result path preserves the current view and offers a retry. | review-round-2 |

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

### Round 2 — 2026-12-12

**Lanes:** Claude claude-opus-5-5 (intent); GPT gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `03be93f634bd8a524d4dcb82b7b2df00f1fc3fd0`. **Outcome:** unclean.

**Changed since Round 1:** shared compact revision and sequence state, source and display credential redaction, Unicode simple folding, guide scope and additional focused tests. See `git diff a1301f898 03be93f63 -- docs/plans/thread-history-search/PLAN.md`.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Intent | minor | Redaction wording could imply tracking source offsets through the Markdown parser. | upheld | Use the guard independently on both views. Decision 7 supersedes the replacement-marker approach. |
| Mechanics | blocking | Replacing a shorter source match can hide a longer display credential from detection. | upheld | Skip the whole message if either original view is flagged. Add an overlapping-span fixture. |
| Mechanics | minor | Rare path: an evicted revision index entry can leave cached pages on the previous revision. | accepted-risk | The bounded index must evict this thread while the tab’s cached page remains valid. Use the normal stale-result recovery and record the case under Accepted Risks. |
| Mechanics | minor | The guide could imply that visible card answers are excluded. | upheld | Explicitly list them as searchable messages. |

### Round 3 — 2026-12-12

**Lanes:** Claude claude-opus-5-5 (intent); GPT gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `9cee00fcdad2ff182cad29451a54c93db776eda9`. **Outcome:** clean.

**Changed since Round 2:** skip a message when either published or rendered text contains a recognized credential, test overlapping detections, and clarify visible card answers and credential exclusions in the guide. See `git diff 03be93f63 9cee00fcdad2ff182cad29451a54c93db776eda9 -- docs/plans/thread-history-search/PLAN.md`.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Intent | minor | The rare revision-eviction case was missing from Accepted Risks. | upheld | Recorded under Accepted Risks. |
| Mechanics | minor | Guide wording could include card answers shown only on a card. | upheld | Specify that an answer is searchable when it appears as a chat message. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|---|---|---|---|
| Existing history pagination, row keys and historical links | pre-existing | viewer/app/compact.js:46,175 and viewer/pages/thread.js:252,284 (starting checkout 5d35a8364) | high |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|---|---|---|---|---|---|
| T1 | tricky — Build authenticated thread search and validate the server contract | viewer/app/{routes,hub,compact,chat-cache,chat-search}.js, shared Markdown and attachment reader helpers, Node tests, API.md | Standard · GPT gpt-6.1-terra (high) | wc-abdea5204873-worker-2 | Spec Node commands and server cases | done |
| T3 | tricky — Build the phone and desktop search panel and result navigation | viewer/pages/thread.{js,html,css}, search browser spec and Firefox list, viewer router and thread guide | Standard · GPT gpt-6.1-terra (xhigh) | wc-abdea5204873-worker-5 | Spec browser commands, comparison captures and Check Once Built 1 and 2 | done |
| T2 | Evaluate the case-sensitive follow-up and report findings | docs/plans/thread-history-search/reports/T2.md only | Standard · GPT gpt-6.1-terra | wc-abdea5204873-worker-6 | Source-only discovery, isolated trial and starter rerun | done |

## Log

- Approval readiness: both local services are active from the canonical checkout, the hub and machine answered the session query, and Codex preflight passed. The app rechecks readiness at build acceptance.

- 2026-12-12 — Started fresh on the approved plan 5d35a8364 (approval 5965c6d6-63f8-4f29-84f6-74fb7539b296). T1 owns both Check Once Built rows and the integrated build will rerun both. T2 follows T1 acceptance and integration.

- 2026-12-12 — T1 attempt 1 returned blocked at d310442d9 with only its incomplete report. Split the remaining work into disjoint server and page tasks, with a fixed response contract. T3 owns both Check Once Built rows.
- 2026-12-12 — Choice: T1, chat Markdown: reused the renderer traversal with a synchronous minimal text tree and explicit block, line and cell separators.
- 2026-12-12 — Choice: T1, display metadata: used the chat renderer's thread-derived lead name and “You” for human hits.
- 2026-12-12 — Choice: T1, excerpts: centered context around the first span and used spare context on the other side.
- 2026-12-12 — T1 accepted (band: self) at e99f3b7ab. The starter reran 107 chat, search and Markdown tests and 42 comparison tests. Verified the empty-row regression correction, shared revisions, lazy candidate projection, publication/credential boundaries, and that the branch report was its only plan path.
- 2026-12-12 — T3 attempt 1 returned blocked at ec48cd264 after its off-window test failed twice. Retrying with its draft patch after T1 landed, real endpoint assertions, row-key selector correction, a held successful row response, import race checks and fresh visual evidence.
- 2026-12-12 — The comparison service refused the T1 no-image checkpoint because the same worker attempt submitted two results. The worker is stopped and the machine's cleanup safeguard retained its worktree. No T1 capture was expected. T3 still needs approved visual evidence from its fresh attempt.
- 2026-12-12 — T3 attempt 2 supplied real-route browser fixtures and all 16 focused search checks passed, but reported blocked at 751352bce: initial wider commands failed before updates and both retries were terminated. The code still leaves stale open/close search UI after cancellation. Retry at Standard xhigh with the scoped draft, a narrow close/reopen correction and a fresh comparison result. The starter will rerun the named broad browser gates on the resulting tree.
- 2026-12-12 — Choice: T3, opener: reused the jump-control group while closed and moved the same opener inline while open, with focus restored on dismissal.
- 2026-12-12 — Choice: T3, results: limited the result viewport height and used local month/day/time labels matching the reference.
- 2026-12-12 — Choice: T3, retry: stale import identity uses the existing thread-changed text and inline Retry.
- 2026-12-12 — Choice: T3, fixtures: combined close/reopen cases, used a rewritten import identity and stable-row fixture for the race cases, and paired comparable screenshot copy with real-route behavioral fixtures.
- 2026-12-12 — T3 accepted (band: self) at 6219d1fd2. The starter reran all 24 focused browser checks, including both Check Once Built rows, and inspected both exact mockup pairs. The result checkpoint was enrolled. The machine marked the worker image sources unavailable, so the verifier will provide its own captures from its session scratch.
- 2026-12-12 — Dispatched the report-only pilot as one fresh ordinary worker on integrated revision 7f359ccf7b3b82042055caa25a0219a541182f7e, with source-only discovery from a scrubbed scratch export.
- 2026-12-12 — Choice: T2, probe: used an unchecked checkbox and optional 0/1 request parameter, invalidated visible results on toggle, preserved the existing matcher span contract, and used a scratch fixture-only Git shim.
- 2026-12-12 — Choice: T2, checks: added separate mixed-case fixtures at the projection and browser layers and tested the cap in both modes.
- 2026-12-12 — T2 accepted (band: scout, zero code lines) at b2763154f. Verified the branch contained only its report, reproduced the pristine export and scratch diff, and reran 100 Node and 26 browser checks on the patched export. Evidence and final scores are in COMPLETION.md.
- 2026-12-12 — Both Check Once Built rows passed in both engines. The named wider browser suites reported every runnable test passed. Their outer shells were interrupted after the Playwright summaries, so an additional isolated supervisor check remains in progress as independent verification starts. Focused Node checks passed after rerunning one timing failure. The machine name guard reproduced the same failure on the comparison commit.
