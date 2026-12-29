---
slug: mockups-canvas
status: confirmed
mode: thorough
created: 2026-12-28
---

# See mockups side by side

## What we're building

A way to see all of a thread's mockups next to each other in the Mockups popup, instead of
one at a time. The full view also lets you use what is on a mockup, the cards lose their
white background, and once something is built the popup can show it beside its mockup.

## Why — the problem

People iterating on designs have to step through mockups one by one and remember what the
last one looked like. The full view ignores clicks, while the tiny preview in the chat
accepts them, which is backwards. The near-white area behind previews is jarring in a dark
app. Comparing a built screen with its mockup at full size means opening two separate
popups.

## What good looks like

- From the Mockups popup, you can see every mockup in the set side by side, move around
  them, and open any one of them on its own.
- It is usable on a phone as well as a computer.
- In the full view, you can click links, hover, and use simple controls on a mockup. Moving
  around the picture and commenting on a spot still work.
- The area behind previews in mockup cards and built vs mockup cards fits the app's theme.
- In the card that asks you to approve mockups, the Open full size button sits on the same
  line as the approve and change buttons.
- When a built screen has a matching mockup, the popup can show both side by side.

## Not doing

- Running scripts inside mockups. Buttons that need a script still do nothing.
- Editing or rearranging mockups.
- Changing how agents produce mockups or built screenshots.
- Changing the mockups' own colours.

## Constraints

- Mockups stay locked down as they are today: no scripts and nothing loaded from the network.
- Commenting on a spot, version history, downloads and approving mockups keep working.
