# Plan modes

Plan mode controls how much hardening a feature includes now. It is separate from the verification level that checks the work.

### What are the three plan modes?

The lead asks **How thorough should the plan be?** Choose Thorough, Two-part or Proof of concept; an unclear answer or no choice means Thorough. **Thorough** plans the full feature; **two-part** plans what normal use needs now and saves hardening for later; **proof of concept** also defers hardening but records it as accepted risk without an automatic follow-up; an accepted risk is an issue knowingly left unfixed. Hardening is work not needed for normal use: neither lighter mode defers what the feature needs to work or to build the right thing.

Source: `protocol/app/lead.md:476`, `protocol/app/lead.md:479`, `protocol/app/lead.md:650-653`, `protocol/app/lead.md:653`, `protocol/app/lead.md:655-665`

### What is the Deferred list?

The Deferred list records hardening left out of a lighter-mode build, with evidence and notes for later. A card, a box in the thread with buttons, shows the list as it changes. It is labelled **Saved for later** in two-part mode outside packages and **Skipped for this proof of concept** in proof-of-concept mode. Package members name a follow-up instead. Review or verification can add suitable hardening; failed required validation and items you pulled back cannot be deferred.

Source: `protocol/app/cards-lead.md:51`, `viewer/pages/thread/cards.js:67`, `viewer/pages/thread/cards-plan.js:121`, `protocol/app/lead.md:667`, `protocol/app/lead.md:667`, `protocol/app/lead.md:770-772`, `protocol/app/lead.md:1042`

### Can I pull a deferred item back into the build?

Yes. Remove it from the Deferred card before **Start building** is accepted and it goes into the specification, the agreed description of the work. During review it takes effect after the current round is assessed; after you press **Start building** and it is accepted, the list is fixed.

Source: `protocol/app/lead.md:671`, `protocol/app/lead.md:672`, `protocol/app/lead.md:676`, `protocol/app/lead.md:690`, `protocol/app/lead.md:1006`

### Can I change the plan mode?

Yes, until **Start building** is accepted. Switching to thorough brings Deferred items into the specification; a lighter mode can move suitable hardening out. A change during review waits until the round is assessed; after approval it sends the plan back to review.

Source: `protocol/app/lead.md:655`, `protocol/app/lead.md:658`, `protocol/app/lead.md:662-665`, `protocol/app/lead.md:687`

### What happens to deferred work when the feature is done?

Outside packages, a two-part list stays saved. After merge, choose **Start this next**, **Move to a new thread**, or **Leave it**. Package members create a follow-up stub when items remain. Proof of concept lists items on Done without an automatic follow-up. See [stubs](stubs.md).

Source: `protocol/app/cards-lead.md:55-62`, `protocol/app/lead.md:1115-1116`
