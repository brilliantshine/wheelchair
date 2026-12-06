# Map: waiting lead startup recovery

Checked against `fa073ec815d6dca839bf80b7d9cdac625a4e2d44` (origin/main; HEAD `29d061c96` adds only this plan's IDEA.md). Built from `docs/maps/account-switchover-runtime.md` (its selection/preflight step rechecked for this map), `docs/maps/machine-session-lifecycle.md`, `docs/maps/usage-readings.md` and `docs/plans/assistant-updates/PLAN.md` (the parent, status done). Historical input: `git show 1e29421ce:docs/plans/assistant-updates/PLAN.md`, Spec 1 startup paragraphs and review rounds 4–9.

## What the parent shipped, and what this follow-up owns

Parent decision 23 moved "sign-in diagnosis and retry changes" here; the parent reports the existing waiting and failed states (`docs/plans/assistant-updates/PLAN.md:46`). Shipped and verified in its COMPLETION.md:

- A newly recorded waiting lead session produces one assistant notice per session, with fixed labels for the provider-disabled and model-settings categories (`viewer/app/assistant-notices.js:53-56`, categories at `:10-17`).
- A newly recorded failed, non-live lead session produces "Lead couldn't start", or "Couldn't confirm the lead started" when `unanswered_start` is set (`viewer/app/assistant-notices.js:58`).
- A preflight refusal on a waiting lead's retry adds a system needs card tagged `waiting_session` + `blocker_type: 'codex_preflight'`; the notice dedups repeated cards for the same blocker to one (`viewer/app/sessions.js:390`, `viewer/app/assistant-notices.js:33-41`).

Not shipped — this follow-up's territory: naming the account and machine in sign-in instructions, keeping one sign-in request across retries and closing it when it stops blocking, and preserving an accepted waiting start through a transient pre-launch disconnect. Evidence below shows the current code does none of these, and several round 4–9 rules were never implemented.

## End-to-end flow

A lead start enters `startSession` from thread creation (`viewer/app/threads.js:120`), stub open (`viewer/app/threads.js:265`), lead restart (`viewer/app/threads.js:328`), or an agent's `wc.js session start` relayed by the machine (`viewer/app/sessions.js:944`, machine relay `machine/service.js:2226-2245`). `choose` (`viewer/app/balancer.js:70-150`) reads settings, usage readings, the machine sign-in cache and last-chosen, then ranks accounts; the first with room wins. No eligible account returns `{ wait }` with reason "no account has room" and `until` = earliest known blocking reset or +60s (`viewer/app/balancer.js:136-149`); Settings blockers get their own fixed reasons (`viewer/app/balancer.js:94,134-135`). A wait persists a durable session: `status: 'waiting'`, `waiting_until/reason/provider`, and `pending_start` (the original start input) under a stable name and token (`viewer/app/sessions.js:360-376`).

With an account chosen and a Codex provider (the only connector with `capabilities.preflight`, enforced single at `connectors/contract.js:86`), the hub POSTs `/v1/preflight` with the account dir (`viewer/app/sessions.js:379-381`). On failure it writes `accounts[id] = false` into the 15-second machine cache, re-runs `choose`, and either waits (lead + waiting retry: add the tagged needs card, throw 409) or preflights the fallback account, whose failure throws 409 (`viewer/app/sessions.js:382-399`). The machine runs `codex/preflight.sh` synchronously via `spawnSync` with no timeout (`machine/service.js:2877`, `:154-160`); the script holds an unbounded `flock`, refreshes the token with a 60s HTTP timeout, and exits 0 (fresh/refreshed), 1 (transient), or 2 (reauth needed) (`codex/preflight.sh:40-41`, `:82`, `:89-97`). The machine answers 200 or 409 with `{ok, status, stdout, stderr}` (`machine/service.js:2877`).

Launch then checks `/v1/status` for an out-of-date machine — a failed status call is swallowed and launch proceeds (`viewer/app/sessions.js:416-417`, `viewer/app/ready.js:13-16`). The session record flips to `starting`, `pending_start` is deleted, and the hub POSTs `/v1/sessions` with a 60s timeout, retried once on a transport error (`viewer/app/sessions.js:447-451`, `:259-267`). The machine joins a repeated start under the same name instead of starting twice (`machine/service.js:967-971`). A machine refusal marks the session `failed`; a transport failure marks it `failed` plus `unanswered_start` and answers 503 (`viewer/app/sessions.js:484-496`). Only a caller retrying the same `attempt_id` resumes an unanswered start (`viewer/app/sessions.js:984-985`, `:292-327`).

```text
start request -> choose account -> waiting record (pending_start kept)
                      | account chosen (Codex)
                      v
               /v1/preflight -- 200 --> launch checks -> /v1/sessions -> running
                      | 409/timeout         (status failure ignored)      |
                      v                                                  v
               mark account false in cache,                        failed (+ unanswered_start
               re-choose -> wait: card + 409                       on transport); resume only
                      |                                            by same attempt_id
                      v
               stays waiting <- retryWaiting (boot, 60s timer, usage event, idle poll)
```

## Sign-out evidence, readiness and capacity selection

The hub's only login evidence is `/v1/status`: the machine synchronously probes each CLI's login (`connectors/common.js:16` — any nonzero exit, timeout or parse failure returns `logged_in: false`), enumerates default and seeded account dirs, and forces `logged_in = false` when a version-checked CLI has a problem (`machine/service.js:2318-2329`). Kimi's version check exposes an in-progress state ("Checking Kimi Code's version") and an upgrade problem as `problem` text (`connectors/kimi/machine.js:283-288`). The hub caches this for 15s as `accounts[id] = logged_in && installed`, plus separate `logins`, `problems`, `cliProblems` and per-provider `harnesses {installed, version, recipe}` (`viewer/app/usage.js:63-98`). An unreachable machine yields `{reachable: false, accounts: {}}` (`viewer/app/usage.js:92`).

`rank` treats anything but `loggedIn === true` as excluded and labels it "skipped: signed out on <machine>" — including an unreachable machine (`loggedIn` undefined) (`viewer/app/usage.js:118-122`). `choose` never sees these labels: a signed-out account, a capacity-blocked account and an unknown machine all collapse into the same "no account has room" wait (`viewer/app/balancer.js:136-149`). So today there is no confirmed-sign-out evidence distinct from probe failure or capacity, and no readiness ordering — exactly the gaps rounds 7–8 flagged. The readiness data the historical rule wanted does exist hub-side (`harnesses`, `cliProblems`, `problems`), and the Ready check already composes per-account sign-in lines for Start building (`viewer/app/ready.js:55-71`); neither feeds the waiting reason. A start can also fail with "machine service out of date" (`viewer/app/sessions.js:417`) and the harness checklist names the updating machine (`viewer/app/harnesses.js:24`).

## Preflight exit status, deadlines, lock and process cleanup

The machine sends the script's exit status in the 409 body, but the hub client throws `appError(httpStatus, body.error || 'machine refused request')` and drops the body; `appError` carries no body (`viewer/app/machine-client.js:83-85`, `viewer/app/state.js:13-17`). The preflight body has no `error` field, so the hub sees only "machine refused request" — `error.body?.output` at `viewer/app/sessions.js:390-391` is always undefined, and exit 1 (transient) is indistinguishable from exit 2 (reauth). The account-switch path has the same collapse (`viewer/app/balancer.js:60-67`).

Deadlines are mismatched: the hub's preflight call uses the 5s client default (`viewer/app/machine-client.js:73`), while the machine runs the script synchronously with no timeout — blocking the whole machine event loop (status, hooks, other sessions) for the flock wait plus up to 60s of refresh HTTP (`machine/service.js:2877`, `:154-160`; `codex/preflight.sh:82`). The flock itself is unbounded (`codex/preflight.sh:40-41`), and nothing kills a process group: `spawnSync` is the whole cleanup story. The explicit-start relay bounds each hub attempt at 5s inside a 90s retry window (`machine/service.js:286`, `:361-362`, `:2228-2243`), so a slow preflight outlasts both the hub's call and the relay's per-attempt deadline.

## Retry coordination, and disconnect vs dispatched failure

`retryWaiting` walks live waiting sessions in creation order, each under its thread lock, re-checks the session is still waiting, and re-enters `startSession` with `pending_start`; errors are swallowed per thread (`viewer/app/sessions.js:1189-1204`). It runs from four places with no shared in-flight pass: boot awaits it inline (`viewer/app/hub.js:133`), the 60s `waitTimer` runs it under `launch('waitPromise', ...)` which only dedups itself (`viewer/app/hub.js:114-122`), a machine usage event awaits it inside the event request (`viewer/app/hub.js:251`), and an idle usage poll runs it after recording (`viewer/app/usage-poll.js:50`). Shutdown awaits the timer promise and thread locks, so in-flight retries finish (`viewer/app/hub.js:136-146`). A usage-event acknowledgement therefore waits on the whole retry pass, including 5s preflight calls and 60s launch calls — the round-9 "tracked background work" change was not made.

A transient disconnect before launch is not preserved. The pre-launch `/v1/status` failure is ignored and launch proceeds (`viewer/app/sessions.js:416`); a transport failure of the launch call then marks the accepted waiting session `failed` with `unanswered_start` (`viewer/app/sessions.js:488-493`), and `retryWaiting` never picks it up again (it filters `status === 'waiting'`). Nothing automatic resumes it: only a caller repeating the same `attempt_id` does (`viewer/app/sessions.js:984-985`). A transport preflight failure is treated as a refusal: the account is marked signed-out in the cache and the start waits with a "Codex preflight failed" card. For project leads on automatic recovery, any retry error — transport included — ends the waiting lead as failed and publishes `lead_start_error` (`viewer/app/project-lead.js:215-231`, `:200-208`). The dispatched-failure path (machine answered with a refusal) is the recorded `failed` session plus the parent's failed-start notice.

## Identity, and the sign-in request lifecycle

A waiting start's identity is its session name + token + `pending_start`; the chosen account is not persisted — `session.account` is set only when launch begins (`viewer/app/sessions.js:447`, `:505`). The needs card carries `waiting_session` (name) and `blocker_type` but no account or machine (`viewer/app/sessions.js:390`). Every qualifying retry adds a new card: the current test pins two retries producing two cards and one notice (`viewer/test/app-balancer.test.js:600-609`). Nothing resolves the card when the account recovers, another account launches the start, the account is paused or removed, or the start is canceled — `Codex preflight failed` appears only at its creation site and in tests. The user can dismiss it (it is not `blockingNeeds`, `viewer/app/card.js:301-304`): dismissal resolves it as 'user' (`viewer/app/threads.js:796-806`), and the next refusal simply opens a fresh card. Leads cannot resolve system needs cards themselves ("a system needs card closes itself", `viewer/app/card.js:311`). A waiting session canceled via stop gets no machine call and leaves `pending_start` behind on a non-live record (`viewer/app/sessions.js:1052-1071`). The sign-in flow the instructions would point at exists per account+machine: hub routes to `/v1/logins` start a `wc-login-<account>` tmux running the CLI login (`viewer/app/routes.js:863-866`, `machine/service.js:2269-2291`), driven from Settings.

## State, ordering and race boundaries

- Thread operations serialize on the per-thread lock; card + session changes save atomically in one write (`viewer/app/hub.js:171-174`, `viewer/app/state.js`).
- The 15s machine-accounts cache is mutated in place to mark a preflight-failed account, so the immediate re-choose sees it; the mark expires with the cache (`viewer/app/sessions.js:387`, `viewer/app/usage.js:63-66`; tests call `clearCache`, `viewer/test/app-balancer.test.js:597`).
- `startOnMachine` retries once on transport error; the machine joins the in-flight start by name, so a retried request never starts a second tmux (`viewer/app/sessions.js:260-267`, `machine/service.js:967-971`).
- Two overlapping `retryWaiting` passes (boot + timer, or event + timer) serialize per thread; the second re-checks `status === 'waiting'` inside the lock, but can re-run preflight for a session the first pass just re-waited (`viewer/app/sessions.js:1192-1197`).
- The machine's synchronous preflight and login probes block its event loop, so a long refresh stalls `/v1/status`, hooks and other sessions machine-wide (`machine/service.js:154-160`, `:2311-2312`).
- Notice derivation runs inside the same save as the qualifying transition, keyed by hashed source identity, so replays do not duplicate (`viewer/app/assistant-notices.js:20-27`).

## Fixtures and targeted tests

Fake machine: `viewer/test/helpers/app-machine.js` — `preflightOk` (bool or fn of `{dir}`) answers 200/409 with `{ok}` only, no exit status (`:179-182`); `dropNextStart` drops start requests (`:135-136`); `/v1/status` serves configurable `accounts` (`:174-177`).

- `viewer/test/app-balancer.test.js:328` preflight reselects the other signed-in GPT account; `:563-610` waiting-retry cards and fixed-label notices (pins today's duplicate cards).
- `viewer/test/app-hub.test.js:646` unanswered start → 503, same-attempt retry finds the same session.
- `viewer/test/assistant.test.js:717-737` waiting categories, failed-start and pause notices.
- `machine/test/service.test.js:1169` preflight rejects a bad dir; `:1188-1207` preflight accepts an account dir and creates the lock file.
- `codex/test/run.sh:630-674` preflight.sh exit 0/1/2 against a stub token endpoint, lock behavior, model heads-up.

Targeted commands: `node --test viewer/test/app-balancer.test.js viewer/test/app-hub.test.js viewer/test/assistant.test.js viewer/test/app-switch.test.js`, `node --test machine/test/service.test.js`, `bash codex/test/run.sh`.

## Prior proposed rules that no longer fit current source

- "Preserve the preflight exit status from the machine response through the hub client" (Spec 1, round 5): the machine sends it; the hub client discards the body (`viewer/app/machine-client.js:83-85`). Not implemented.
- "Preserve the pending start and skip launch for that retry" on a failed pre-launch status request (round 7): the status failure is swallowed and launch proceeds (`viewer/app/sessions.js:416-417`). Not implemented.
- "Use explicit connector evidence… failed or legacy observations are unknown" (round 8): every probe failure maps to `logged_in: false` (`connectors/common.js:16`), and rank labels an unreachable machine "signed out" (`viewer/app/usage.js:118-122`). Not implemented.
- "Compatible bounded deadlines" (round 8) and "bound lock acquisition, terminate the whole process group" (round 9): 5s hub call vs unbounded synchronous machine run and unbounded flock (`machine/service.js:2877`, `codex/preflight.sh:40-41`). Not implemented.
- "Tracked background work shared across initialization, the periodic trigger, and machine usage events" (round 9): four unshared call sites; the event ack waits on the pass (`viewer/app/hub.js:133,122,251`). Not implemented.
- "Persist the first sign-in request… reuse it… resolve it when it stops blocking" (rounds 6–7): cards accumulate per retry and nothing resolves them (`viewer/app/sessions.js:390`, `viewer/test/app-balancer.test.js:600-606`). Not implemented; the notice-layer dedup shipped instead.

## Not checked

Live CLI behavior (`codex login status` exit semantics, Kimi/Antigravity probes beyond reading the connector code); the Settings sign-in UI flow end to end; Windows bridge and multi-repo start variants; `pollDead` interactions with starting sessions; every assertion inside the named test files; production state and deployed services.
