---
slug: voice-mode
status: confirmed   # draft | confirmed
mode: thorough   # thorough | two-part | proof-of-concept
created: 2026-12-17
---

# Voice mode

## What we're building

A way to talk to a thread's lead instead of typing, and to hear its replies and cards read
aloud, from the browser on a PC or phone. It lives inside the app you already use.
Answering a card by voice comes in a follow-up thread.

## Why — the problem

Today the only way to steer the agents is to type and read. Typing on a phone is slow, and
reading long replies away from a desk is hard. The phone keyboard's own dictation helps
with typing, but nothing reads the lead's replies or cards to you, and nothing lets you
answer a card without tapping through it.

## What good looks like

- On a PC, you hold a shortcut, speak and let go. Your words show up in the message box as
  you speak, ready for you to check and send (or sent straight away, if you choose that
  setting).
- On a phone, you tap a mic button, speak and tap again, with the same result.
- With spoken replies turned on, the lead's reply is spoken in short form. Code, diffs and
  logs are never read aloud. The full reply stays in the chat.
- With spoken replies on, a new question card is read aloud with its options, and other
  cards that need you are announced.
- Talking or tapping the mic stops speech at once. It never stops the agents' work.
- The mic is never on without a visible sign on screen.
- If the mic is refused or speech fails, typing and tapping still work as today.
- Works in desktop Chrome, Android Chrome and iPhone Safari.

## Not doing

- Answering a card by voice (saying your choice, hearing it read back, confirming). Split
  into its own follow-up thread "Answer question cards by voice" (split question
  5c3f9636, stub card 0e93c3f7), which builds on this one.

- A new voice service on the server, or any change to how leads and other agents work.
- Letting a casual "yeah, go ahead" in chat approve anything; approvals still go through
  cards.
- Undo for each spoken request.
- Hands-free continuous conversation (the mic reopening by itself after each reply).
- Marking up screenshots while talking.
- Wake words, telling speakers apart, languages other than English, a shortcut that works
  when the app's tab is not focused, or talking to agents other than the thread's lead.

## Constraints

- Runs in the browser, over the existing Tailscale HTTPS address.
- Typed chat and card buttons keep working exactly as today.
- No card is answered by voice in this thread. (For the follow-up "Answer question cards by
  voice": a spoken card answer uses the same path as a button press or a typed card answer,
  so the existing approval rules still apply.)
- Wheelchair does not save recordings.
