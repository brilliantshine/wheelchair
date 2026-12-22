---
slug: working-plan-links
status: verifying
created: 2026-12-18
---

# Open plan links from chat

**Idea:** `IDEA.md`

## Open Questions

None.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Cover new replies and recognizable older links in one change. | The reported link is already in a conversation. | user |
| 2 | Keep the existing thread document page and explicitly match legacy targets to thread metadata. | The document page already handles access and availability. A guessed target can show the wrong work. | defaulted |
| 3 | Interpret repository-relative plan paths within the conversation they appear in. | The path supplies a plan slug but no other thread identity. | defaulted |
| 4 | Include legacy paths into the primary checkout of multi-repository threads. | These threads already have the same plan documents, with a different checkout layout. | review-round-1 |

## Spec

```mermaid
flowchart TD
  A[Reader opens a document link in chat] --> B{Does the link already name the thread and document?}
  B -- Yes --> D[Open the thread document page]
  B -- Legacy path --> C{Can Wheelchair match it to one thread?}
  C -- Yes --> D
  C -- No --> E[Show that the document is unavailable]
  C -- Discovery pending --> F[Offer Retry]
  F --> C
  D --> G{Is the document available?}
  G -- Yes --> H[Show the document]
  G -- Missing --> E
  G -- Discovery pending --> I[Offer Retry]
  I --> D
```

### 1. Give agents a stable chat link

- In agent instructions for user-facing chat, use `/wheelchair/app/doc?thread=<thread-id>&file=<name>` for links to a known thread's IDEA.md, MAP.md or PLAN.md. Encode both query values. Document where the agent can obtain the thread ID from its Wheelchair context. When the intended thread is unknown, refer to its Documents panel in prose.
- Update the relevant user guide page and its index as required by CONTRIBUTING.md. Explain what opens from chat and where the same documents can be found on the thread.

### 2. Open recognizable links that agents have already sent

- Preserve canonical document URLs. In main thread chat and the assistant or project lead popups, handle links to the three supported files in either `docs/plans/<slug>/<name>` (with optional leading `./`) or an absolute Wheelchair worktree path in the single-repository layout `/wc/<thread-id>/docs/plans/<slug>/<name>` or multi-repository layout `/workspaces/<thread-id>/<primary-alias>/docs/plans/<slug>/<name>`. Support the corresponding locally rendered Codex file link when it includes a numeric line suffix. Open the named document as a whole. For the absolute form, recognize the complete structure and validate the worktree prefix and slug against the target thread's trusted metadata before navigating.
- Resolve repository-relative links against the conversation that owns the message, including in the popup. Require an exact slug match. For absolute worktree links, use the embedded thread ID only as a candidate, then require an exact match against that thread's recorded primary worktree and plan slug. Use verified retained original worktree identity for archived or moved threads where it exists. A secondary checkout alias cannot bind even when its contents use the same slug. Insufficient or mismatched identity produces an unavailable result. Never search for a slug across other threads or switch to the currently displayed thread as a fallback.
- Route legacy links through an authenticated app path. Resolve from existing hub thread records and then navigate to the canonical document page. Use its existing read path for local, remote and archived contents and its existing missing-document state when a bound document is unavailable. If the target thread exists but its slug has yet to be discovered, show the unavailable state with a retry action on the link's destination. Retry rechecks fresh thread metadata and reruns the same binding and read without requiring the conversation to be reopened. For a canonical link use the existing chat lookup to trigger normal remote discovery. For an absolute legacy link with a verified candidate worktree but no slug, use the same discovery path. For a repository-relative link, use the authenticated conversation owner to trigger that discovery. Keep the exact slug check in both cases. Treat the supplied path solely as text for matching, never as a filesystem path, Git argument, or machine-service instruction. Keep the normal thread and document access checks on both resolution and read.
- A recognizable legacy link that cannot be confidently bound opens a page showing that the document is unavailable. Keep the message wording and link label intact. Leave ordinary web and app links working. Keep the renderer's existing unsafe URL handling. Require exact path segments with the existing slug and document allowlists, reject traversal and ambiguous path encodings for resolution, and preserve visible-text extraction and stored chat Markdown. Generic file links, attachments and links inside an open document keep their existing behavior.
- The reported path shape is `/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc/6797facb6cb2/docs/plans/thread-6797facb6cb2/PLAN.md`. Reproduce it in a fixture with its own corresponding thread record and saved draft plus a different current thread. Clicking “draft plan” must show that draft.

### 3. Validate through the supported entry points

- `npm --prefix viewer test -- test/app-hub.test.js test/app-remote-plan.test.js`. Cover positive bindings, unknown targets, path/slug mismatches, duplicate slugs on distinct threads, missing documents, multi-repository primary and secondary links, and archived or remote reads using the existing fixtures. Exercise a remote thread with an initially missing slug, then retry after discovery. Verify unauthorized requests cannot resolve or read and arbitrary file paths cannot be opened.
- `npm --prefix viewer run test:browser -- app-doc.spec.js app-threads.spec.js`. Cover clicking the reported link, a same-conversation repository-relative link, a canonical link, a Codex path with a line suffix opening the intended document, an unavailable link, and a normal external link. Exercise the main chat and popup with different thread identities.
- `npm --prefix viewer test -- test/protocol-rules.test.js` for the updated agent instructions.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| 1 | Hold remote discovery pending, open a repository-relative link in a standalone tab, and see Retry. Release discovery and click Retry there. The intended document opens without reopening the conversation. | 2 |

## Review Rounds

### Round 1 — 2026-12-18

**Lanes:** One reviewer, intent and mechanics. Cross-family: no.

**Input:** `1a7022d9587bc262d25f2e33c125a35aea4a245f`. **Outcome:** unclean.

**Changed since prior round:** n/a (initial whole-Spec review).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | Multi-repository absolute links are excluded. | upheld | Bind the primary checkout path and test rejection of secondary checkout. |
| Mechanics | blocking | Node test arguments omit the test directory. | upheld | Use paths relative to viewer as required by the runner. |
| Mechanics | minor | Remote discovery can leave a first click in a missing state. | upheld | Offer retry and cover a remote thread without a saved slug. |
| Mechanics | minor | The browser matrix omits the supported line suffix. | upheld | Click a suffixed link and verify the named document. |

### Round 2 — 2026-12-18

**Lanes:** One reviewer, intent and mechanics. Cross-family: no.

**Input:** `ff3274879b6b8a3aeb89dbfe74625157d3bc3a1a`. **Outcome:** clean.

**Changed since Round 1:** Primary multi-repo path binding, missing remote slug retry, suffixed link coverage, and corrected Node test paths.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

| Mechanics | minor | Repository-relative retries lacked a discovery trigger. | upheld | Trigger discovery through the authenticated conversation owner. |
| Mechanics | minor | Browser behavior for pending discovery needs an interaction check. | check-once-built | Check the standalone tab and successful Retry. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|
| T1 | tricky: Resolve legacy links from trusted thread metadata | viewer/app/documents.js, routes.js, API.md, viewer/test/app-documents.test.js and app-remote-plan.test.js | Heavy GPT (gpt-6.2-sol) | wc-3e12c44cc214-worker-2 | Document and remote Node suites | done |
| T2 | tricky: Wire main chat, popups and standalone Retry | viewer/pages/md.js, thread.js, assistant-popup.js, doc.js/html/css; viewer/test/markdown.test.js, app-doc.spec.js, app-threads.spec.js, app-assistant-popup.spec.js | Heavy GPT (gpt-6.2-sol) | wc-3e12c44cc214-worker-3 | Markdown and three browser specs, Check Once Built #1 | done |
| T3 | tricky: Update agent instructions and user guide | protocol/app/{lead,assistant,project-lead}.md, docs/guide, viewer/test/protocol-rules.test.js | Heavy GPT (gpt-6.2-sol) | wc-3e12c44cc214-worker | Protocol rules Node suite | done |
| T4 | tricky: Expose pending remote discovery in authenticated chat and invalidate it when the slug is saved | viewer/app/chat-cache.js, any necessary chat projection entry and viewer/app/API.md; viewer/test/app-remote-plan.test.js and existing chat-cache fixture if needed | Heavy GPT (gpt-6.2-sol) | wc-3e12c44cc214-worker-5 | Remote and chat-cache Node checks | done |
| T5 | tricky: Reuse resettable hubs for document-link and remote-discovery tests | viewer/test/app-documents.test.js, viewer/test/app-remote-plan.test.js, T1 report whitespace | Heavy GPT (gpt-6.2-sol) | wc-3e12c44cc214-worker-6 | Document, remote-plan, and hub Node suites | done |

## Log

- 2026-12-22 — Build started from merged main `fd96b8c54e579f173beafb1e165298f0e75d5bf4`. The document integration cases now belong to `app-documents.test.js`. The popup cases use the existing popup spec.

- 2026-12-22 — T1 accepted (band: self). Resolution, authentication, and remote tests passed on the worker revision (86 tests).
- 2026-12-22 — Choice: T1, resolver: use read-only thread snapshots, reject repeated path parameters and ambiguous literal path shapes, and reuse local discovery with exact identity checks. The archived fixture checks binding after restoring trusted original checkout metadata.
- 2026-12-22 — T3 accepted (band: self). Protocol rules suite passed on the worker revision (80 tests).
- 2026-12-22 — Choice: T3, guidance: use the lead branch and peers lookup or each special conversation's scoped lookup. Describe document links in the Threads guide, its index and the root README. Keep the protocol regression in one table-driven test.
- 2026-12-22 — After viewer integration, remap all shifted guide source citations before independent verification.

- 2026-12-22 — The lead confirmed an explicit authenticated chat flag for canonical Retry. T4 owns the server contract and cache transition. T2 retains browser ownership.

- 2026-12-22 — T4 returned blocked after the HTTP fixture answered `200` with an unchanged ETag during pending discovery. The focused cache unit proved actual cache hits. The replacement separates real HTTP post-save validation from cache-hit proof and checks the exact snapshot transition in the cache unit.

- 2026-12-22 — T4 accepted (band: self). Reran 202 targeted tests on `45cb9a3b7bf85840b8061cb6843eccc9aec72ce4`. Both authenticated HTTP variants returned fresh ETags, the saved slug, and no pending flag when sent the pending validators after discovery. The cache unit separately proved a genuine pending `304` cache hit and a fresh response after the snapshot changed.
- 2026-12-22 — Choice: T4, projection and proof: remove any stored copy of the derived field, skip the search projection, recheck machine alias classification and cache tokens, and test alias changes and the saved slug with the same frozen-snapshot fixture.

- 2026-12-22 — T2 accepted (band: self). Integrated checks passed 297 Node tests and 238 browser tests, including Check Once Built #1 through the real hub and a held machine reply.
- 2026-12-22 — Choice: T2, navigation and rendering: keep the legacy href and conversation ID in document-page query parameters, recognize malformed lookalikes for safe rejection by the server, replace the history entry on binding, and scope popup rendering signatures by conversation. The test opens both Retry entry points under the same held discovery and checks the original chat tab can close. The archived reported-path fixture uses the exact source checkout spelling and the branch read path.
- 2026-12-22 — Remapped 12 shifted viewer citations across six guide pages. The five requested Threads guide references in thread.js still point to the same source. Added the implemented Retry entry point to the guide.

- 2026-12-22 — Independent verification round 1 was blocked by the isolated runner with no Playwright or comparison history. Round 2 on the managed checkout passed 297 Node and 238 browser tests and found one repo-law gap: use shared resettable fixtures for the added document and remote discovery integrations. T5 addresses it without changing application behavior.

- 2026-12-22 — T5 accepted (band: self). Reran all 87 targeted tests and confirmed the branch-wide whitespace check was clean. The shared reset harness preserves all assertions, with dedicated hubs for the Git shim and lock probe.
- 2026-12-22 — Choice: T5, fixtures: include the compatible file-card and ZIP cases in the existing shared hub, and seed the lock-probe thread after setup within its cleanup scope.
