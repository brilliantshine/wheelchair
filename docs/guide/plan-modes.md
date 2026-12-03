# Plan modes

Plan mode controls how much hardening a feature includes now. It is separate from the verification level that checks the work.

### What are the three plan modes?

The lead asks **How thorough should the plan be?** Choose Thorough, Two-part or Proof of concept; an unclear answer or no choice means Thorough. **Thorough** plans the full feature; **two-part** plans what normal use needs now and defers hardening to a follow-up; **proof of concept** also defers hardening but records it as accepted risk without an automatic follow-up; an accepted risk is an issue knowingly left unfixed. Hardening is work not needed for normal use: neither lighter mode defers what the feature needs to work or to build the right thing.

Source: `protocol/app/lead.md:247`, `protocol/app/lead.md:250`, `protocol/app/lead.md:331`, `protocol/app/lead.md:334`, `protocol/app/lead.md:349`

### What is the Deferred list?

The Deferred list records hardening left out of a lighter-mode build, with evidence and notes for later. A card, a box in the thread with buttons, shows the list as it changes. It is labelled **Saved for the follow-up** in two-part mode and **Skipped for this proof of concept** in proof-of-concept mode; its hint explains that the items go into a new thread or are accepted as risks. Review or verification can add suitable hardening; failed required validation and items you pulled back cannot be deferred.

Source: `viewer/pages/thread.js:1617`, `viewer/pages/thread.js:1619`, `protocol/app/lead.md:347`, `protocol/app/lead.md:350`, `protocol/app/lead.md:398`, `protocol/app/lead.md:554`

### Can I pull a deferred item back into the build?

Yes. Remove it from the Deferred card before **Start building** is accepted and it goes into the specification, the agreed description of the work. During review it takes effect after the current round is assessed; after you press **Start building** and it is accepted, the list is fixed.

Source: `protocol/app/lead.md:355`, `protocol/app/lead.md:356`, `protocol/app/lead.md:360`, `protocol/app/lead.md:370`, `protocol/app/lead.md:523`

### Can I change the plan mode?

Yes, until **Start building** is accepted. Switching to thorough brings Deferred items into the specification; a lighter mode can move suitable hardening out. A change during review waits until the round is assessed; after approval it sends the plan back to review.

Source: `protocol/app/lead.md:336`, `protocol/app/lead.md:338`, `protocol/app/lead.md:341`, `protocol/app/lead.md:343`, `protocol/app/lead.md:366`

### What happens to deferred work when the feature is done?

Two-part creates a follow-up stub, a saved starting point for another thread, if items remain; proof of concept lists them on the done card, the box reporting finished work, without creating a follow-up automatically. You can start a thread about an item yourself. See [stubs](stubs.md).

Source: `protocol/app/lead.md:580`, `protocol/app/lead.md:586`
