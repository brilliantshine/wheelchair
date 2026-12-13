# Map: Mockups popup

Checked against `5f5ef6a524c7c559560e5d37ced7a71830df3384` (origin/main = worktree HEAD). Full detail with `file:line` pointers is in [mockups overlay](../../maps/mockups-overlay.md); gestures in [artifact viewport](../../maps/artifact-viewport.md). Read those; this page is only what matters for the change.

```text
▣ Mockups / "Open this version" / deep link / "#mockups" hash
   -> openMockups -> .mo-scrim + .mo-dialog (thread inert)
   -> thumbnail stage (scaled-down iframe) + screens list
        |-- Comment on a spot  (inline layer, mouse drag, touch tap only)
        '-- Open full size  -> navigates to /app/picture (zoom, pan, pinch, spot composer)
                               -> Back -> thread#mockups-<card>&version=<v> -> popup reopens
```

## The popup already exists

The "Mockups popup" is `openMockups`/`updateOverlay` in `viewer/pages/thread.js:4002-4130`, built on the shared `buildGroup` (`:3513`). It is not a new surface to invent; the work is restyle plus moving the picture page's viewport into it.

## Three things that matter

1. **Why your screenshot looks wrong.** The stage is hard-coded pale `#e9edf0` (`viewer/pages/thread.css:972`), capped to `--stage-h: min(376px, 100vh - 330px)` (`:1060`), and the dialog is `inset: 84px 60px 30px 210px` (`:1046`): off-centre, mostly empty below the stage. The scrim is a fixed `#000c` (`:1045`). The theme token that fits is `--figure` (`app.css:23`; the picture page canvas already uses it, `picture.css:38`). Phone is a bottom sheet (`inset: 112px 0 0 0`, `:1078`).
2. **"Open full size" is a page navigation, not a popup.** It sets `/wheelchair/app/picture?thread=&card=` plus `&back=mockups&version=` (`thread.js:1484,3618`). Zoom, pan, pinch and spot placement exist only on that page (`picture-viewport.js`, `picture.js:100 offerSpotComment`). The popup stage has none of them and its iframe is only scaled down, never up (`diagram.js:80-107`). To put them in the popup, `picture.js`'s `offerSpotComment`/`viewportFor` must be lifted to a shared place; `WCPictureViewport.attach` itself only needs plain elements and has `destroy()`, but registers page-wide key handlers (`+ - 0 1`, Space) that would also be live while the popup is open.
3. **Identity.** A screen is one mockup card; the card id is its identity and each version is its own file/card. The original HTML is `GET /threads/<id>/mockups/<card id>/html` under a CSP with `sandbox` and no scripts (`routes.js:36,1142`), so the artifact cannot run JS; only CSS reacts. The version is not stored in the card; the popup keeps `state.version` + `state.member`, and the full-size round trip carries it through the `&version=` query and the return hash (`thread.js:4088,3618`; `picture.js:17`). Spot drafts are keyed per surface: `overlay|<card>|<file>` in the popup vs `<card>|<file>` on the picture page, so a half-written comment does not follow you between them. Comment text carries the exact file path, so version is safe on send.

## Entry points

Mockup (affected): header `▣ Mockups` (`thread.js:3347`), reply rows' "Open this version" (`:3908`), deep link to a card with no chat row (`:322-326`), `#mockups…` return hash (`:346-353`); "Open full size" on reply/approval groups (`back=row-<key>`), the plain mockup artifact card (`:4569`), the image card's Mockup half (`:4608`), Files panel (`pictureList`, `:1485`), comparison Mockup side (`:3693`), legacy inline gallery (`renderGallery`, used with compact rows off).
Not mockups (leave on the picture page): aside graphs (`aside.js:65`), image Built half / screenshots (`view=image`), non-mockup artifacts, forms, graphs.
Decision for the plan: which of the mockup links should open the popup versus still navigate (Files panel, comparison, a card in chat). The popup has no way today to show one card that is not in `data.gallery` (it opens a gallery version; `memberOf` falls back to chat cards, `:3465`).

## Return and focus

`closeMockups` restores scroll via `restorePlace`, then focuses the opener, else the reply's open-version button, else the header Mockups button (`thread.js:4044-4056`); title is focused on open; Tab is trapped, Escape closes unless an aside or assistant is on top (`:1621-1634`); the rest of the page is `inert`. A popup that opens from "Open full size" without leaving the page keeps all of this; the `#mockups-` hash round trip would become unneeded for that path (it stays for old links).

## Responsive

Three layouts today: wide (≥900px), middle (600-899px) and phone sheet (<600px) with a grid footer holding a second "Open full size" (`thread.css:1076-1100`). The picture page has its own phone rules and sets `--picture-vh` from `visualViewport` for the soft keyboard (`picture.js:25-30`); the popup has no such handling, and the spot composer would sit under the canvas.

## Tests (desktop and phone, Chromium and Firefox)

`app-mockups.spec.js` asserts the overlay's exact geometry (`:660-710`, pixel values at `:684-701`), focus/trap (`:295-299`, `:989-1000`), history, and the full-size round trip (`:817-840`): expect rewriting. `app-picture-zoom.spec.js` and `app-spot-comment.spec.js` cover gestures and coordinates on the picture page and inline; they are the ones to point at the popup. All three are on `viewer/test/firefox-specs.js`. Desktop/phone projects: `viewer/playwright.config.js`.

## Wrong or at odds

The pale stage inside a dark popup and unused height are real, from the CSS above. The touch spot hint says "open full size to drag an area" (`diagram.js:125`); that wording becomes false once the viewport is inside the popup.

## Not looked at

Live rendering beyond the supplied screenshot; the server's gallery data (`versions/members/aliases`); archived-thread HTML route; remote machine paths; per-theme token values besides `--figure`; whether the two existing mockup plans' (`mockup-gallery`, `mockup-polish`) decisions constrain the new layout. No tests were run.
