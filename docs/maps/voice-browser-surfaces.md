# Map: voice surfaces in the browser viewer

Checked against: `f78ec313b802359f77d90e5558bb699858016c63` (worktree HEAD; fetched `origin/main` is this checkout's base).
Files checked: `viewer/pages/thread.js`, `viewer/pages/thread.html`, `viewer/pages/thread.css`, `viewer/pages/assistant-popup.js`, `viewer/pages/settings.js`, `viewer/server.js`, `viewer/app/routes.js`, `viewer/app/hub.js`, `viewer/test/app-send-now.spec.js`, `viewer/test/app-threads.spec.js`, `viewer/test/app-private-secret-card.spec.js`, `viewer/test/app-chat-stability.spec.js`, `viewer/test/firefox-specs.js`, `viewer/package.json`, `install/bootstrap.sh`.

## Flow

The thread page loads `/chat` through its authenticated same-origin API and polls/reconciles transcript content (`viewer/pages/thread.js:124,242-247`; popup polling uses `/chat` at `viewer/pages/assistant-popup.js:1321-1329`). The composer submits user text and optional attachment references to `/messages`, then shows a pending bubble while polling catches up (`viewer/pages/thread.js:1198-1219,6749-6758,6826-6857`). Queue entries expose Send now and Take back (`viewer/pages/thread.js:3325-3368,3184-3194`). A question's own-words textarea calls the card press helper with `action: answered`; option buttons use the same helper and endpoint (`viewer/pages/thread.js:3887-3924,3977-4030`). The assistant/project-lead popup has a separate composer but shares the `/messages` and card routes (`viewer/pages/assistant-popup.js:103-112,1105-1117`).

```text
hub chat -> page poll -> transcript and cards rendered
composer -> /messages -> queue/pending bubble -> lead delivery
question answer or option -> /cards/:id/press -> card settles
voice input -> existing composer or question textarea -> same existing submit path
lead reply/card text -> speech output in the browser
```

## What matters for voice

- Main composer and card answers are separate surfaces. Question own-words text is posted as `{action:'answered', value}` to `/api/threads/:id/cards/:card/press`, not as `/messages` (`viewer/pages/thread.js:3912-3914,3977-3991`; route handling in `viewer/app/routes.js:1480-1488` and card routes under `viewer/app/routes.js:...`). The popup also posts question answers through its conversation's thread API (`viewer/pages/assistant-popup.js:1006-1038,1105-1117`).
- The composer supports attachment selection/drop/paste, browser-local drafts, and project-lead IndexedDB drafts; a microphone action should avoid disrupting those states (`viewer/pages/thread.js:852-905,6746-6749,6826-6857`; `viewer/pages/project-lead-draft.js`). Enter-to-send is per-browser localStorage key `enter-sends`; default is keyboard pointer on, coarse pointer off (`viewer/pages/settings.js:894-912`; `viewer/pages/thread.js:6735-6745`). Hub preferences use `/settings/preferences` separately.
- Thread page is responsive and fixed around the composer; mobile composer styling is in `viewer/pages/thread.css` (composer and phone rules). Popup form is separately styled by `viewer/pages/assistant-popup.css`; it mounts in shared nav at phone widths (`viewer/pages/assistant-popup.js:114-122`). Both project-lead and personal-assistant conversations use this popup when offered by nav.
- App page CSP allows same-origin script/connect, but no `microphone` permission directive is present: `PAGE_CSP` and `APP_PAGE_CSP` are at `viewer/server.js:46,1761-1763`; app pages get that policy at `viewer/server.js:1830-1833`. No `Permissions-Policy` header was found in the checked server. Browser speech APIs (`getUserMedia`, `SpeechRecognition`, `speechSynthesis`) were not found under `viewer/`.
- Viewer API routes are served by the viewer server and hub (`viewer/server.js:2221-2230`); browser writes require the app's cookie/origin check. With Tailscale serve enabled, the viewer reads the saved HTTPS origin from `.serving` and uses it as the browser URL (`viewer/server.js:1961-1974`); bootstrap configures the `/wheelchair` path to the local viewer (`install/bootstrap.sh:374-388`). The server is the hub; no separate voice service is in these paths.
- Existing focused browser coverage: composer/queue/Enter behavior in `viewer/test/app-send-now.spec.js`; question options and answers in `viewer/test/app-threads.spec.js`; free-text card answer plus popup composer in `viewer/test/app-private-secret-card.spec.js`; transcript/poll stability in `viewer/test/app-chat-stability.spec.js`. Browser specs run with `npm --prefix viewer run test:browser`; Node tests with `npm --prefix viewer test`. `app-chat-stability.spec.js` is on the Firefox list; `app-assistant.spec.js` and phone popup geometry coverage are also there (`viewer/test/firefox-specs.js:19,33-34`). Include Firefox when the change tests touch/scroll/phone geometry.

## Not checked

I did not inspect every browser spec, every API route, or Tailscale's runtime configuration on a live machine. I searched `viewer/` for browser speech APIs and found no use.
