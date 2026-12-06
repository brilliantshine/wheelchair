---
slug: private-secret-entry
status: confirmed
mode: thorough
created: 2026-12-05
---

# Private entry for secrets

## What we're building

When an agent needs an API key or another text credential for its work, it can send a card where the user can paste it privately. This works across supported tools and APIs. The tool that needs the secret can use it, and the agent sees whether it was supplied.

## Why — the problem

A user who pastes a secret into thread chat can expose it to the agent and leave a copy in the conversation. Setting a key elsewhere also takes the user away from the thread at the moment the agent needs it.

## What good looks like

- The user can tell what the agent is requesting and where the secret will be used before submitting it.
- The agent can carry on once the secret is supplied, without receiving its contents. The value stays out of thread history and agent memory.
- If the agent recognizes a secret in chat, it leaves the value out of its reply, warns the user, suggests rotating it if possible, and sends the private card for the replacement.

## Not doing

Private file uploads in the first version, automatic credential rotation, or removal of secrets that were already sent in chat.

## Constraints

The private route has to protect the submitted content through entry, storage, and use, including when an agent runs on the same machine. The tool that needs the secret must be able to use it without returning it to the agent.
