# Verification remediation 6

Checked commit `0fa216ba5fb5c54ab9d2828b624303427dcf9680`. Both verifiers accepted the latest v3 geometry. Gemini passed. GPT reproduced one new horizontal overflow bug with broker-validated long operation metadata.

## Finding

- GAP: Spec §2, desktop destination approval — Long broker-validated operation paths and IDs extend past the proposal panel in both collapsed and expanded states. At 1280×900, the 225 px list has 430 px of scrollable content in Chromium and 429 px in Firefox, so reading the operation summary requires horizontal scrolling. The full details still open, and all three lists scroll vertically. [CSS](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-a4102d8f545b-verifier-11/secret-helper/web/entry.css:717) · [Measurements](/tmp/wc-1000/643cd3b491da/wc-scratch-TdMPsy/owner_real.log) · [Chromium capture](/tmp/wc-1000/643cd3b491da/wc-scratch-TdMPsy/shots/chromium-real-metadata-collapsed-1280x900.png) · [Firefox capture](/tmp/wc-1000/643cd3b491da/wc-scratch-TdMPsy/shots/firefox-real-metadata-collapsed-1280x900.png)

## Work

| Gap | Task | Objective |
|---|---|---|
| 1 | T16 | Wrap long operation paths, IDs and detail fields in the owner review without requiring horizontal scroll. Preserve approved desktop and mobile layouts and controls. |
