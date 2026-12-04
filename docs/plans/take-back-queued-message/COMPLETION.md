---
slug: take-back-queued-message
date: 2026-12-04
implemented-by: standard / gpt-6.1-terra (T1, T2, T3, T4, T5)
verified-by: []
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

All commands below were run with `TMPDIR` on `/` because host `/tmp` (14G tmpfs) is currently 100% full (`ENOSPC`).

- `node --test viewer/test/app-chat.test.js viewer/test/app-compaction.test.js viewer/test/app-handoff-restart.test.js viewer/test/char-hub-dispatch.test.js machine/test/name-guard.test.js`:
  `tests 72, pass 72, fail 0` (exit 0)
- `node --test viewer/test/project-lead.test.js`:
  `tests 61, pass 61, fail 0` (exit 0)
- `node --test --test-name-pattern='take-back|submit failures retain uncertainty' viewer/test/app-hub.test.js`:
  `tests 4, pass 4, fail 0` (exit 0; full `app-hub.test.js` hit 3 unrelated pre-existing `/tmp` ENOSPC fixture failures because `/tmp` is 100% full on this host)
- `npm --prefix viewer run test:browser -- test/app-take-back.spec.js --project=chromium`:
  `12 passed (11.0s)` (exit 0)
- `npm --prefix viewer run test:browser -- test/app-send-now.spec.js --project=chromium`:
  `6 passed (12.3s)` (exit 0)
- `npm --prefix viewer run test:browser -- test/app-assistant-popup.spec.js --project=chromium`:
  `23 passed (52.6s)` (exit 0)
- Guide reference verification (`verify.py`):
  `PASS: 715 source references exist; new behavior lines checked; exact guide anchor resolves` (exit 0)

## Known gaps / residual risks

- All accepted risks are recorded in `docs/plans/take-back-queued-message/PLAN.md` under `## Accepted Risks`.
- Host `/tmp` (`tmpfs`, 14G) is currently 100% full on `hearth`, causing 3 pre-existing hardcoded-`/tmp` fixture tests in `viewer/test/app-hub.test.js` to fail with `ENOSPC`. Pre-push `full-run.sh` will require `/tmp` space to be freed on `hearth`.

## Remediation rounds

None yet.
