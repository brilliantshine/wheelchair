# Private keys for HTTPS tools

### How do I enter a private API key?

Use this for pasted credentials to supported HTTPS operations on an enrolled Linux tool machine.
The lead proposes a tool, and you review its destination, methods, inputs and response fields on
the private page. After you approve it, the lead sends a card with a request code. Copy that code
and open the bookmark your administrator enrolled on a trusted device. Sign in, review the
machine and every operation the key enables, then paste the key there. The thread and the lead
receive a status update. Follow the [administrator setup guide](../../secret-helper/README.md) if
the machine needs enrollment.

Source: `viewer/app/private-secrets.js:461`, `secret-helper/broker_state.py:737`

### How long do codes and keys last?

A request code is valid for at most one hour. A supplied key lasts eight hours from submission,
or until you remove it, replace it, change or disable its tool, or restart the private service.
The private page lists recent submissions separately from the keys currently available. After
a lost reply, sign in again and look under recent submissions before asking for another code.

Source: `secret-helper/broker_state.py:22-24`, `secret-helper/broker_state.py:255`, `secret-helper/broker_state.py:994`

### What if chat warns me about a key?

If the app recognizes a credential pattern, it blocks the submission and preserves surrounding
draft text. Use an existing private request for the appropriate tool or ask the lead for one.
If a key already appeared in chat, rotate it if possible and use private entry for the
replacement. A warning can show the confirmed replacement code once the lead makes a
private request for it. A warning cannot erase an earlier message or catch every kind of key.

Source: `viewer/pages/credential-guard.js:12`, `viewer/app/threads.js:78`

### Can I archive or hand off a thread with a private request?

Archive and handoff advance wait until an open request closes. After dispatch, an offline
service can leave the thread blocked past the code's deadline until the service can confirm
closure. You can still open an older or same-head handoff for the existing thread. A queued
status notice follows the ordinary handoff rules. If it is waiting for an ended lead, resume
the lead so it can be delivered. Status notices stay with the run that requested the key.
A handoff can carry historical card status. The code, the grant and the private controls
stay on the original machine.

Source: `viewer/app/private-secrets.js:128`, `viewer/app/handoff.js:71`, `viewer/app/handoff.js:133`, `viewer/app/handoff-ops.js:114`
