# Private keys for HTTPS tools

### How do I enter a private API key?

Use this for pasted credentials to supported HTTPS operations on an enrolled Linux tool machine.
The lead proposes a tool, and you review its destination, methods, inputs and response fields on
the private page. After you approve it, the lead sends a card with a request code (or an inline
chat warning shows the replacement code). Copy that code, then press **Open private entry** if
that machine's private entry address is saved in your browser, or open the administrator's
bookmark on a trusted device as a fallback. The request code, session token, and request metadata
never go in the URL. Sign in with your enrolled owner credential, review the machine and every
operation the key enables, then paste the key there. The thread and the lead receive a status
update. Follow the [administrator setup guide](../../secret-helper/README.md) if the machine needs
enrollment.

Source: `viewer/app/private-secrets.js:462`, `secret-helper/broker_state.py:737`, `protocol/app/lead.md:1613-1617`, `viewer/pages/thread/private-entry.js:230-254`

### Where do I get and how do I save the private entry address?

Get the administrator-verified exact HTTPS origin from your administrator setup (`https://<hostname>:<port>/`,
or `https://<hostname>/` for port `443`, including any custom port). On the host, an administrator can
recover the exact `hostname` and `port` fields from the root-managed `/etc/wheelchair-secret/config.json`;
see the [administrator setup guide](../../secret-helper/README.md#install-upgrade-and-uninstall).
This sign-in address is for the machine's `wheelchair-secret` page and is separate from the approved
upstream API destination shown on the tool approval or card—never copy or infer it from the API
destination, assistant text, or request metadata.

On an active waiting private request card (or inline replacement warning), select **Set up private entry**,
paste the complete HTTPS origin (hostname and optional port, with an optional `/` and no credentials,
paths, queries, or fragments), and select **Save address** (or **Cancel** to keep storage unchanged). When an
address is already saved, select **Edit** to update it or **Remove** to clear only that machine's
saved address.

The address is saved in your browser for the Wheelchair app origin and the exact recorded machine key
on the request, so each browser and device you sign in from needs its own setup. Historical `hub` and
hostname keys remain separate enrollments; if requests appear under both names, set up each one
separately. Store no credentials in this enrollment—you still sign in on the private page with the
enrolled owner credential. Keep the trusted bookmark as a fallback if browser storage is missing,
cleared, or unavailable, or if a card lacks a machine key or is no longer active. Existing
`wheelchair-secret` installs need no broker or installer change to use **Open private entry**.

Source: `secret-helper/README.md:41`, `secret-helper/README.md:47`, `secret-helper/README.md:49-53`, `secret-helper/install.sh:521-522`, `secret-helper/service.py:249-251`, `viewer/pages/thread/private-entry.js:264-345`, `viewer/pages/private-entry.js:18-21`, `viewer/pages/private-entry.js:120-193`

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

Source: `viewer/pages/credential-guard.js:12`, `viewer/app/threads.js:274`

### Can I archive or hand off a thread with a private request?

Confirming Archive on the thread page moves the thread to Archive and starts cleanup.
The app tracks closure of any active private request there. Handoff advance still waits
for closure, which can take past the code's deadline if the service is offline. You can
still open an older or same-head handoff for the existing thread. A queued
status notice follows the ordinary handoff rules. If it is waiting for an ended lead, resume
the lead so it can be delivered. Status notices stay with the run that requested the key.
A handoff can carry historical card status. The code, the grant and the private controls
stay on the original machine.

Source: `viewer/app/private-secrets.js:128`, `viewer/app/handoff.js:101`, `viewer/app/handoff.js:319`, `viewer/app/handoff-ops.js:173`, `viewer/app/archive-confirmed.js:405`, `viewer/app/archive-confirmed.js:1076`
