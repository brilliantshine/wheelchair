# Plan modes

Plan mode controls how much hardening a feature includes now. It is separate from the verification level that checks the work.

### What are the three plan modes?

The lead asks **How thorough should the plan be?** Choose Thorough, Two-part or Proof of concept; an unclear answer or no choice means Thorough. **Thorough** plans the full feature; **two-part** plans what normal use needs now and defers hardening to a follow-up; **proof of concept** also defers hardening but records it as accepted risk without an automatic follow-up; an accepted risk is an issue knowingly left unfixed. Hardening is work not needed for normal use: neither lighter mode defers what the feature needs to work or to build the right thing.

Source: `protocol/app/lead.md:332`, `protocol/app/lead.md:335`, `protocol/app/lead.md:482`, `protocol/app/lead.md:485`, `protocol/app/lead.md:501`

### What is the Deferred list?

The Deferred list records hardening left out of a lighter-mode build, with evidence and notes for later. A card, a box in the thread with buttons, shows the list as it changes. It is labelled **Saved for the follow-up** in two-part mode and **Skipped for this proof of concept** in proof-of-concept mode; its hint explains that the items go into a new thread or are accepted as risks. Review or verification can add suitable hardening; failed required validation and items you pulled back cannot be deferred.

Source: `viewer/pages/thread.js:4149`, `viewer/pages/thread.js:4151`, `protocol/app/lead.md:499`, `protocol/app/lead.md:502`, `protocol/app/lead.md:602`, `protocol/app/lead.md:877`

### Can I pull a deferred item back into the build?

Yes. Remove it from the Deferred card before **Start building** is accepted and it goes into the specification, the agreed description of the work. During review it takes effect after the current round is assessed; after you press **Start building** and it is accepted, the list is fixed.

Source: `protocol/app/lead.md:507`, `protocol/app/lead.md:508`, `protocol/app/lead.md:512`, `protocol/app/lead.md:526`, `protocol/app/lead.md:842`

### Can I change the plan mode?

Yes, until **Start building** is accepted. Switching to thorough brings Deferred items into the specification; a lighter mode can move suitable hardening out. A change during review waits until the round is assessed; after approval it sends the plan back to review.

Source: `protocol/app/lead.md:487`, `protocol/app/lead.md:489`, `protocol/app/lead.md:492`, `protocol/app/lead.md:494`, `protocol/app/lead.md:519`

### What happens to deferred work when the feature is done?

Two-part creates a follow-up stub, a saved starting point for another thread, if items remain; proof of concept lists them on the done card, the box reporting finished work, without creating a follow-up automatically. You can start a thread about an item yourself. See [stubs](stubs.md).

Source: `protocol/app/lead.md:940`, `protocol/app/lead.md:947`
