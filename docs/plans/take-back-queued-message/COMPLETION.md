---
slug: take-back-queued-message
date: 2026-12-04
implemented-by: standard / gpt-6.1-terra (T1, T2, T3, T4, T5)
verified-by:
  - round: 1
    lane: claude / claude-opus-5-5
    checks: standard / gpt-6.1-terra
---

# Completion Report — Take back a queued message

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|---|---|---|---|
| §1.1 Queue entry UUID `id`, `onEnqueued` callback, `POST /messages` & `project-lead.js` returning `202 { queued: true, id, at }` (retaining `start_error`) | this run | `viewer/app/sessions.js:592-598`, `viewer/app/routes.js:1154-1156`, `viewer/app/project-lead.js:129-141` | `viewer/test/app-hub.test.js:2691`, `viewer/test/project-lead.test.js:332-360` |
| §1.2 Shared eligibility helper `isTakeBackableUserEntry` (`source === 'user'`, excluding `[wc:assistant]`, keeping aside suffixes intact) | this run | `viewer/app/sessions.js:691-693`, `viewer/pages/thread.js:1337`, `viewer/pages/assistant-popup.js:242` | `viewer/test/app-hub.test.js:2691,2719,2748`, `viewer/test/app-take-back.spec.js:90,142` |
| §1.3 Delivery uncertainty `hadSubmitId` before UUID generation; clear `submit_id` on 409 `session is compacting` or `ECONNREFUSED` (no HTTP status) only when `!hadSubmitId`; retain on other errors | this run | `viewer/app/sessions.js:650-664` | `viewer/test/app-compaction.test.js:136`, `viewer/test/app-hub.test.js:2733` |
| §1.4 `sessions.takeBack`: 409 archived, 400 missing id/at, search live leads first then ended leads, 404 not found, 409 `submit_id`, splice & sync `thread.queues`, text-free `thread.taken_back` capped at 50, leave `user_at` & `sent` untouched | this run | `viewer/app/sessions.js:695-716` | `viewer/test/app-hub.test.js:2691,2719,2748`, `viewer/test/project-lead.test.js:332-360` |
| §1.5 `hub.takeBack` (`withThread` + `handoff.refuseFrozen`), `POST /threads/:id/take-back`, `chat.js` `taken_back`, `API.md` updates | this run | `viewer/app/hub.js:244`, `viewer/app/routes.js:1159-1161`, `viewer/app/chat.js:181`, `viewer/app/API.md:19,27-28` | `viewer/test/app-hub.test.js:2691,2748`, `viewer/test/app-chat.test.js:611` |
| §2.1 HTTP status propagation (`err.status = res.status`) in `thread.js` `post()` | this run | `viewer/pages/thread.js:146-148` | `viewer/test/app-take-back.spec.js:69,107` |
| §2.2 All-lead `waiting` collection (`fromLiveLead`), `chatSig` watching all lead queues & `takingBack`, `pending` storing `id`/`at`, `taken_back` id reconciliation, `id`-first pairing in `renderChat` and `sendNow` | this run | `viewer/pages/thread.js:121-123,308-311,1315-1348,2484,2565-2578` | `viewer/test/app-take-back.spec.js:28,90`, `viewer/test/app-send-now.spec.js:27-95` |
| §2.3 Queued bubble `.bubble-actions`, `.take-back`, `<span class="tag">may already be sent</span>`, `Send now` gated to `fromLiveLead && canSendNow`, in-flight disable states & `add()` signature | this run | `viewer/pages/thread.js:1337-1348`, `viewer/pages/thread.css:93-95` | `viewer/test/app-take-back.spec.js:90,209`, `viewer/test/app-send-now.spec.js:27-36` |
| §2.4 Inline `#take-back-note` above `#composer`, `restoredTakeBacks`, `pendingRecoveries`, `restoreTakenBack` (skipping `splitAttached` on `special` threads), lost-response recovery & exact inline notices | this run | `viewer/pages/thread.html:62`, `viewer/pages/thread.css:359-363`, `viewer/pages/thread.js:1415-1467,2565-2574` | `viewer/test/app-take-back.spec.js:28,69,107` |
| §2.5 Composer submit preserving `msgEl.value` when modified mid-submit; persisting restored uploaded chips in `wc-draft-files:thread:<id>`; rendering thumbnails & reusing uploaded paths without `POST /uploads` | this run | `viewer/pages/thread.js:2593-2645,2660-2680` | `viewer/test/app-take-back.spec.js:40,58,125` |
| §3.1–3.4 Pop-up `err.status`, `poll(which, force)`, reading `d.thread.sessions`, all-lead queues, `.wc-asst-pending`/`.wc-asst-queued-tag`/`.wc-asst-take-back`/`.wc-asst-take-back-note`, `render()` signature, `restoreTakenBack`, `pendingRecoveries`, CSS | this run | `viewer/pages/assistant-popup.js:75-85,220-260,350-470`, `viewer/pages/assistant-popup.css:54-60` | `viewer/test/app-take-back.spec.js:142,159,182,196`, `viewer/test/app-assistant-popup.spec.js` (23/23) |
| §4 User guide `### Can I take back a queued message?` in `docs/guide/threads.md`, index link in `docs/guide/README.md`, script-driven remap of shifted `Source:` lines across `docs/guide/*.md` | this run | `docs/guide/threads.md`, `docs/guide/README.md`, and remapped `docs/guide/*.md` | `verify.py` (715/715 references exist; new behavior lines verified; anchor resolves) |

## Deviations from plan

None.

## Routers

None — this change moved no ownership and no router named a file it touched.

## Validation evidence

### Task validation (during build)

- `node --test viewer/test/app-chat.test.js viewer/test/app-compaction.test.js viewer/test/app-handoff-restart.test.js viewer/test/char-hub-dispatch.test.js machine/test/name-guard.test.js`:
  `tests 72, pass 72, fail 0` (exit 0)
- `node --test viewer/test/project-lead.test.js`:
  `tests 61, pass 61, fail 0` (exit 0)
- `node --test viewer/test/app-hub.test.js` (re-run by verifier after `/tmp` was freed):
  `141/141 passed` (exit 0)
- `node --test machine/test/session-compaction.test.js` (named by picker, run by verifier):
  `12/12 passed` (exit 0)
- `npm --prefix viewer run test:browser -- test/app-take-back.spec.js --project=chromium`:
  `12 passed (11.3s)` (exit 0)
- `npm --prefix viewer run test:browser -- test/app-send-now.spec.js --project=chromium`:
  `6 passed (12.5s)` (exit 0)
- `npm --prefix viewer run test:browser -- test/app-assistant-popup.spec.js --project=chromium`:
  `23 passed (52.6s)` (exit 0)
- Guide reference verification (`verify.py`):
  `PASS: 715 source references exist; new behavior lines checked; exact guide anchor resolves` (exit 0)

### Cross-family verification (round 1)

- Verifier `wc-d8bc25122cde-verifier-2` (`claude / claude-opus-5-5`) checked commit `2c19f7fa826430cbd6bce2d6cbc4013b99b98942` against `PLAN.md`, `IDEA.md`, `COMPLETION.md`, and `CONTRIBUTING.md`: **`VERDICT: PASS`**, 0 gaps, 0 new rare paths. Verified live phone layout (390×844) with 3 screenshots posted as `image` cards.

### Pre-push full run (`bash test-support/full-run.sh`)

```
commit 2c19f7fa826430cbd6bce2d6cbc4013b99b98942
suite viewer-browser exit 1 seconds 768
suite viewer-node exit 1 seconds 183
suite machine exit 0 seconds 186
suite test-support exit 0 seconds 39
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 21
suite install exit 0 seconds 53
suite sudo-helper exit 0 seconds 10
```

**Failures confirmed already on main at comparison commit `dfe58d6e24d4f31d145b0ee109cfe22b7337ffa1`** (same test, same error in a clean detached worktree at `dfe58d6e24d4f31d145b0ee109cfe22b7337ffa1`):

- `viewer-node` (1 failure):
  - `viewer/test/app-snapshot.test.js:76` (`list matches the captured response without rereading unchanged files`) — `ERR_ASSERTION` deepStrictEqual diff adding `board_lane: 'active'` and `show_in_threads: true`. Confirmed identical failure at `dfe58d6e24d4f31d145b0ee109cfe22b7337ffa1`.
- `viewer-browser` (2491 passed, 47 skipped, 8 failed):
  - `viewer/test/background-rendering.spec.js:285` (4 cases: chromium 1280px, chromium 390px, firefox 1280px, firefox 390px — `Features groups Needs you and the stages into two panels`) — `expect(page.locator('.v-group')).toHaveCount(8)` received `9`. All 4 confirmed identical failure at `dfe58d6e24d4f31d145b0ee109cfe22b7337ffa1`.
  - `viewer/test/app-asides.spec.js:51` (`archiving makes all aside controls read-only and hides creation controls`) — 30000ms timeout / `page.unrouteAll`. Confirmed identical failure at `dfe58d6e24d4f31d145b0ee109cfe22b7337ffa1`.
  - `viewer/test/app-hidden-tabs.spec.js:79` (`an aside poll pauses while hidden, and a closed aside is not polled on show`) — 30000ms timeout clicking `Aside 1 ·` (`<span class="group-name">project</span>` intercepts pointer events). Confirmed identical failure at `dfe58d6e24d4f31d145b0ee109cfe22b7337ffa1`.
  - `viewer/test/app-threads.spec.js:969` (`phone › S4: a double tap sends one press, and a card answered elsewhere shows answered with no error`) — `.answered-tag` expected `/You picked Not quite/`, received `" Answered"`. Confirmed identical failure at `dfe58d6e24d4f31d145b0ee109cfe22b7337ffa1`.
  - `viewer/test/background-network.spec.js:218` (`failed late save cannot affect a new section visit`) — transient parallel-load failure during the 768s browser run; passed cleanly on immediate rerun at HEAD (`2c19f7fa826430cbd6bce2d6cbc4013b99b98942`) in 580ms.

## Known gaps / residual risks

- All accepted risks are recorded in `docs/plans/take-back-queued-message/PLAN.md` under `## Accepted Risks`.

## Remediation rounds

None.
