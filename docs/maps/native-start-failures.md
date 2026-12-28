# Native start failures and delivery

Checked against `a1edda905a2a4cf05b848901ad6df5d0df3fdece` (fetched `origin/main` `4384026babd846c35c8d629c48318363d6d7ff58`). Files covered: `machine/lib/native/{selection,lead,owners,documents,tools}.js`, `machine/service.js`, `viewer/app/{machine-client,sessions,start-problems,threads,lead-input,live-restart,succession}.js`.

```text
hub placement -> machine preflight -> checkout and profile -> native runner -> initial input
      |                 |                    |                   |                 |
    wait             refusal              refusal          unconfirmed          receipt check
```

For required starts, a changed project, terminal parent, unsupported protocol or unavailable role/provider is a 409; final profile selection checks again after checkout (`machine/lib/native/selection.js:358-373`, `machine/service.js:2831-2838`). Hub placement can explain a terminal parent as “Restart the lead first” (`viewer/app/balancer.js:213-215`). Pinned requests use a distinct route so an old machine's 404 becomes “machine does not support required native sessions”; a malformed successful response is treated as unconfirmed, not a safe refusal (`viewer/app/machine-client.js:73-102`).

The owner waits for startup and can report an unconfirmed start, or a 422 when a closed pre-input journal proves that the CLI could not confirm the model (`machine/lib/native/owners.js:64-91`). Cancellation returns 409 and an unaccepted role input returns 503 (`machine/lib/native/lead.js:581-609`). A plan helper can receive `lead must create the plan first` if its assignment is not bound to the lead (`machine/lib/native/documents.js:169-181`, `machine/lib/native/lead.js:432-452`).

The hub persists an unanswered launch and reconciles it, rather than treating an uncertain request as proof no process started (`viewer/app/sessions.js:730-816,1423-1451,1492-1553`). Confirmed refusals and waiting placement have their own outcomes. The new-thread form reports a start error and retains its draft; a thread with a stopped lead offers Restart (`viewer/pages/new.js:945-958,967-1003`, `viewer/pages/thread.js:2775-2801`).

A replacement lead gets a restart context and movable waiting entries. An entry with an unresolved delivery receipt stays with its original lead for reconciliation instead of being blindly repeated (`viewer/app/threads.js:752-788,965-1000`, `viewer/app/lead-input.js:142-149`, `viewer/app/live-restart.js:440-459`). Succession promotes a new candidate with an initialization gate and retains unresolved entries on the predecessor (`viewer/app/succession.js:450-490`). Native restart protocol pins prevent silent fallback to a terminal (`viewer/app/live-restart.js:2023-2037`, `viewer/app/succession.js:1099-1125`).

## Not checked

Problem-report collection, full provider parity, installer and platform checks are covered by separate research. This map does not claim that a real model turn was run.
