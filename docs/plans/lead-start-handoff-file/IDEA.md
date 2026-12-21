---
slug: lead-start-handoff-file
status: confirmed
mode: thorough   # thorough | two-part | proof-of-concept
created: 2026-12-21
---

# Start a lead reliably, however long its thread is

## What we're building

When a lead is restarted or replaced, the new lead needs everything the thread already
knows. Today that is pasted into its first message. Instead, it will be saved in a private
file, and the first message will only say where the file is and what to do with it.

## Why — the problem

On Linux, a long thread's saved state can make the first message too big for Codex to
report that it finished (seen at 168.52 KiB). Wheelchair then never learns that the new
lead is ready. The lead looks fine, but its start-up times out and the user's waiting
messages stay stuck. Trying again sends the same large message and fails the same way.

## What good looks like

- Restarting or replacing a lead works the same for a short thread and for one with 1 MiB
  of saved state.
- The new lead receives everything the old way gave it, with nothing cut or merged.
- Messages waiting during the change arrive afterwards, in order, exactly once.
- Waiting messages are released only after the new lead has opened the complete file and
  read the essentials in it: the current step, open cards and recent messages. The rest
  stays in the file for the lead to look up.
- If the file cannot be written or read, the user sees a specific reason, their messages
  stay waiting, and they can try again.
- A thread already stuck this way can be freed with the existing Stop and restart action
  once the fix is installed.
- The private files disappear once the lead they were made for has ended, including after
  a crash.

## Not doing

- Fixing ordinary messages that are too large for older Codex versions.
- Shortening, summarising or removing repeats from the saved state.
- Updating Codex.
- Changing leads on the newer built-in connection, which already use a private file for
  large handoffs.
- Deploying the fix, restarting live services or editing live threads.

## Constraints

- Works for any project, account, thread and model, and when the app and the lead run on
  different machines.
- The files are readable only by the user's own account, live outside the repository, and
  one lead's instructions can never point at another lead's file.
- The first message stays under 4 KiB. The full saved state never appears in command
  arguments, environment variables, finish notifications or visible logs.
- The existing start-up markers, role rules, permission checks and message order stay.
- Threads saved before the change keep working.
- No longer timeouts, and no way around the start-up check.
- A late signal from an old attempt never affects a newer one.
