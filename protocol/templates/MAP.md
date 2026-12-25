---
slug: <slug>
---

# How this works today

The current system, before any of this plan's changes. Written before planning starts and
extended as questions dig deeper.

## End to end

```
request → step → step → step → result
             ↓ failure path
           what happens
```

## What happens

Numbered, in order. Things happening, not things existing. Each specific claim carries
`file:line`.

When the change mutates shared runtime or external state, include each reader of that state and each gate that can reject or misread it.

1.
2.
3.

## What matters for this change

Two or three points. What we're touching, and what it connects to.

## Problems found

Anything broken, contradictory, or that makes the idea harder than it looks. Say it
straight, with evidence. Empty if none.

## Not checked

What was left unread, so nobody mistakes this for a complete picture.
Name each reader or gate of changed state that was not traced.
