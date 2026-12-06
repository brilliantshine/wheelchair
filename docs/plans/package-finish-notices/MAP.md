# Map: package finish notices

Checked against `fa073ec815d6dca839bf80b7d9cdac625a4e2d44` (origin/main); line pointers at worktree HEAD `04c959eb0d64d102890200415d16fafdaf894244` (source identical). Built from [assistant notices](../../maps/assistant-notices.md) and [package portability and views](../../maps/package-portability-and-views.md), both rechecked at that commit, plus the parent's [MAP](../assistant-updates/MAP.md) and [COMPLETION](../assistant-updates/COMPLETION.md). This follow-up split from the parent draft at `c6f833caa`; what landed since is listed at the end.

```text
member done card -> hub accepts -> memberEvent('done') ----------> coordinator lock:
member PR merges (sweep) -> merge_noticed_url + merged card ----->  notify lead queue +
member archived -> memberEvent('archived') ----------------------> recompute
                                                                      | all items merged/archived
reopened member: new progress / new done / retracted progress       v
  -> NO trigger today                                          finished_at set/cleared
assistant chat <- derive() on every source save <- finished_at transition: NO notice today
coordinator lead <- "[wc:from app] package: ..." <- recompute/notify only
```

## Assistant notices today

`derive(before, after, enabled, now)` runs inside both thread write paths under the settings lock and appends entries to the source thread in the same atomic write (`viewer/app/state.js:153-190`, `viewer/app/state.js:268`, `viewer/app/assistant-notices.js:18-28`, `:66-67`). Three families: a newly current done card ("Lead posted Done"), newly actionable needs, and stalled conditions (startup waits, failed starts, usage-limit pauses) (`viewer/app/assistant-notices.js:31-64`). Entry identity is `sha256([thread id, key])`, so replays are no-ops (`viewer/app/assistant-notices.js:25-27`). Coordinators are excluded from done notices by `!after.package` but keep needs/stalled notices; members are ordinary threads and get Done notices (`viewer/app/assistant-notices.js:29-31`; fixture `viewer/test/assistant.test.js:795-801`). Nothing derives from a merge, from `finished_at`, or from a `package_done` card (`viewer/test/app-packages.test.js:419`). Chat projects entries from all threads sorted by time then id; the two storage fields are stripped from every public payload (`viewer/app/chat.js:155-161`, `:187-188`; `viewer/app/routes.js:44`, `:953-954`, `:1212`).

## Package finish and stop today

`recompute` finishes a package when the roadmap revision is confirmed and every item is merged or archived: it stamps `finished_at`, saves, and queues the coordinator lead `[wc:from app] package: every part is merged or archived`; a later non-qualifying state clears `finished_at` (`viewer/app/packages.js:45-54`). The notice goes only to the coordinator lead's queue (`viewer/app/packages.js:36-44`). The lead then posts the closing `package_done` card, refused unless finished and not already posted for this `finished_at`; `abandoned: true` makes its heading "Package stopped" (`viewer/app/cards.js:283-286`, `viewer/app/packages.js:8-10`, `protocol/app/cards-lead.md:150-163`). Stop paths: `wc.js package stop` sets `stopped_at` with no recompute and no notice, and blocks further opens; archiving an unfinished coordinator also stamps `stopped_at` (`viewer/app/packages.js:95`, `:111`, `viewer/app/threads.js:399`; `protocol/app/coordinator.md:50-52`, `:62`). Archiving a coordinator is refused while an owned member is unarchived without merge evidence or a finished package lacks its closing card (`viewer/app/threads.js:367-371`).

## Member completion boundaries

The ordinary-thread boundary machinery is current-boundary aware: `doneBoundary` is the latest unretracted done card (or import), `isMerged` checks merged cards and `merge_noticed_url`/`merge_noticed_at`/`pr_states_head` against that boundary, and `activeProgress` finds unretracted progress newer than the boundary, which `resolveThreadStatus` shows as Building/Verifying/Verified on a done thread (`viewer/app/status.js:32-78`, `:88-96`). Accepting a new done card unpins progress and resets `pr_states` to already-merged PRs at the new head (`viewer/app/cards.js:99-104`); the merge sweep also unpins progress when it records a merge (`viewer/app/threads.js:858`).

Package item states use none of that. An owned member counts as merged on the bare presence of `merge_noticed_url`, with no comparison to its current boundary (`viewer/app/packages.js:27`). So today a reopened member — new progress or a new unmerged done card after its PR merged — still counts as merged: the package can reach `finished_at`, dependents can open, and archive is admitted while the member works. Three more boundary gaps: a reopened member's second done card is dropped by `package_noticed` dedupe (only a forced `merged` re-fires), so the coordinator never recomputes on the new boundary (`viewer/app/packages.js:59-64`); nothing triggers a coordinator refresh when progress is posted after a done card or when that progress is retracted (the only recompute triggers are member events, roadmap save, the roadmap question press, and handoff catch-up: `viewer/app/packages.js:71`, `:109`, `viewer/app/threads.js:792`, `viewer/app/handoff-ops.js:125-134`); and the merge sweep's progress unpin discards the pin even when newer progress exists, leaving only the cards-array fallback (`viewer/app/threads.js:858`, `viewer/app/status.js:64-70`). Single-repo `isMerged` also accepts `merge_noticed_url === boundary.pr_url` with no timestamp check; multi-repo requires `merge_noticed_at >= boundary.at` or a full `pr_states_head` match (`viewer/app/status.js:59-61`).

## Dependency and archive admission

`package open` requires every `needs` item's state to be exactly `merged`; an archived member without merge evidence blocks, an archived member with `merge_noticed_url` satisfies (`viewer/app/packages.js:111-118`; fixture `viewer/test/app-packages.test.js:265-277`). The same URL-only evidence admits coordinator archive (`viewer/app/threads.js:369`). The away-member sweep fills carried `merged_url` for members on other machines (`viewer/app/threads.js:873-894`). Since the split, machine-published build progress (below) means reopened work can post progress without any lead card.

## Coordinator refresh and locks

`memberEvent` writes `package_noticed` under the member's thread lock, releases it, then takes the coordinator lock to notify and recompute — sequential, never nested (`viewer/app/packages.js:55-73`). `recompute` re-reads all threads inside the caller's coordinator lock (`viewer/app/packages.js:45-47`). Thread writes serialize per file, and notice derivation serializes against settings writes (`viewer/app/state.js:94-104`, `:157`, `:180`, `:268`).

## Startup and sweep retries

The hub launches the merge poll at startup and runs it on the 60-second wait timer alongside waiting-stub, command-expiry, lead-retry and limit-release sweeps (`viewer/app/hub.js:122`, `:130-133`, `:391-404`). There is no durable recompute mark: if the hub stops between the member save and the coordinator recompute, nothing retries until another member event — the handoff catch-up comment says exactly that (`viewer/app/handoff-ops.js:134`). `finished_at` is recomputed idempotently whenever a trigger does arrive, so the finish itself self-heals, but a finish notice derived from the transition would be lost with the missed recompute.

## Focused fixtures

`viewer/test/app-packages.test.js` (40 tests): finish and coordinator notify (`:378`), merge polling for an archived member (`:391`), `package_done` gates and no assistant notice (`:406`), archive guards and stop-on-archive (`:423`), dependency admission (`:265`), member-event dedupe (`:111`), away members and carried outcomes (`:450-542`), multi-repo completion only after all PRs merge (`:543`), member stages from done boundaries (`:564`). `viewer/test/assistant.test.js` notice fixtures at `:691`, `:717`, `:741`, `:764`, `:784`, `:817`. Browser: `viewer/test/app-packages.spec.js:13`, `:90`, `:103`, `:120`, `:151`. Merge sweep: `viewer/test/app-merged.test.js:41-110`. No test covers a reopened member, a second done boundary, or progress retraction — grep finds no "reopen" in either suite.

## User guide

`docs/guide/assistant-and-project-lead.md:31-41` documents automatic notices and states that package-wide completion does not create one (`:33`); that line and its source citations (`:41`) change with this work. Package-adjacent entries: collapsed packages (`docs/guide/threads.md:92-94`), archived packages in Agents (`docs/guide/agents-and-models.md:54`), away packages (`docs/guide/handoffs.md:117`); index at `docs/guide/README.md:16`, `:54`, `:117`.

## Landed or changed since the parent draft (`c6f833caa`)

- The parent's notice system landed and was verified (`docs/plans/assistant-updates/COMPLETION.md`): derivation/persistence (`e4d4f08e4`, `0e8edff9f`, `b5166acb1`, `901ee0a5c`) and consultation (`5f968e4b2` and fixups). This follow-up builds on it; the parent keeps member and individual notices, coordinator requests and consultation.
- Changed against the parent Spec text: the landed derivation records no merged notice — the completion report's coverage row reads "Accepted Done card boundary and no merge or package completion trigger" (`docs/plans/assistant-updates/COMPLETION.md:30`), and the guide says a PR merge alone creates no notice (`docs/guide/assistant-and-project-lead.md:33`). The parent Spec's Finished bullet had described one; treat Done-only as the baseline vocabulary.
- New since the draft: the machine spools a build progress card when a sub-lead commit touches exactly one `PLAN.md` with a valid Implementation Tasks table (`bdef7e13a`; `machine/service.js:2204-2222`, `machine/lib/build-progress.js:11-41`). Reopened-member detection will see these machine-published progress cards, not only lead-posted ones.
- `viewer/app/packages.js`, `viewer/app/status.js` and the `pollMerged` sweep are unchanged since the draft (empty `git log c6f833caa..origin/main` for those paths), so the parent map's package claims still hold.
- Since the older package map's commit: handoff format v4 carries `package`/`package_of` (`viewer/app/handoff.js:19`, `:33-47`, `:96-108`), `collapsedPackages` persists in `localStorage` (`viewer/pages/threads.js:52-53`, `:161`), and Agents lists archived coordinators (`viewer/app/agents.js:72`, `viewer/pages/agents.js:150`, `:162`). Recorded in the updated package map.

## What this follow-up must build (gaps, grounded)

1. A package finish/stop notice: nothing derives from `finished_at` or `stopped_at` today (`viewer/app/assistant-notices.js:31`; `viewer/app/packages.js:45-54`), and the coordinator's own done exclusion (`:31`) means the notice needs the coordinator thread as its source with a new key namespace.
2. Current-boundary merge evidence in `itemStates` for owned members (`viewer/app/packages.js:27`), shared by completion (`:48`), dependency admission (`:117`) and archive admission (`viewer/app/threads.js:369`), keeping away-member `merged_url` and archived-member behavior (`:27-31`).
3. Reopened-member handling: keep a member with progress newer than its boundary open through verification in item states (`viewer/app/status.js:64-78` has the ordinary-thread version), re-fire the coordinator on a new done boundary (dedupe at `viewer/app/packages.js:59`), on reopen, and on progress retraction (no triggers exist; see the list in Member completion boundaries), and stop the merge sweep discarding newer progress (`viewer/app/threads.js:858`).
4. A durable recompute mark written with each relevant member change and retried on startup and the existing sweep (`viewer/app/hub.js:122`, `:130`), closing the crash window at `viewer/app/handoff-ops.js:134`.
5. Finish admission only while the assistant is on, with no historical scan — derive already runs only on live writes behind the settings lock (`viewer/app/state.js:157-160`, `:180-182`), so the new notice inherits both properties if it rides the same path.

Not checked: browser rendering of package rows and notices beyond the specs named above, consultation internals, `views.js` plan-status caching, machine-side sweep details beyond the build-progress spool, and live GitHub behavior.
