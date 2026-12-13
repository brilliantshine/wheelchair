# Verification remediation 1

The independent Claude Opus verifier checked `30caaab42a0b47be43c38b8eaeffadcbace82e1e` against comparison commit `3d1468b56d4ab647385bb3dcd81356e73c4acefa`. The verdict was FAIL. The Spec machine command passed 283 tests, the Spec viewer command passed 129, and C1 and C2 passed.

## Gap

GAP: Keep the original completion (machine retry exhaustion before releasing raw-spool custody) — Rare path: if the verifier session is stopped, or is compacting or switching, after its original Stop is reserved but before the 60-second retry window runs out, the reserved raw Stop is rejected out of the spool and no unresolved observation is ever written. The reservation stays `reserved` forever. Lookup and reconcile return `pending` indefinitely, the hub gets no completion and no unresolved work, and same-owner replacement never opens because it needs `unresolved`. The Spec requires an unresolved observation to be persisted before raw-spool custody is released. — machine/service.js:4838 returns `{ ignored: true }` for `status === 'stopped' || end_reason || archived_pending || compacting || status === 'switching'` before the reservation record is read. On `ignored`, machine/service.js:3422/3442/4703 call `rejectSpool`. machine/lib/verifier-report-lookup.js:231 `tick()` only handles `unresolved` records, and :203 `lookup` returns `pending` for `reserved`. Why it may be rare: it needs both the feature's unreadable-source condition and a stop or transient state inside the roughly 60-second window. Found by reading the code. No fixture ran this.

**Decision.** Must fix. An ordinary ended verifier can encounter this path. Indefinite pending custody prevents both exact recovery and authorized replacement.

| Task | Change | Owner | Validation |
|------|--------|-------|------------|
| T8 | Keep the already-reserved Stop through a lifecycle pause until durable completion or unresolved transfer. Preserve prompt and archive fences and earlier identity. | GPT Standard | Machine Spec command and focused stopped/compacting reservation regression |
