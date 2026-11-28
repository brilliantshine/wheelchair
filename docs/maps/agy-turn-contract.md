# Map: Antigravity turn detection and connector contract

Checked against: `17a9e42406a84b07f1c40a4f223c8900349fcbba` (origin/main; covered source matches worktree HEAD).
Files covered: `connectors/agy/machine.js`, `connectors/agy/manifest.js`, `connectors/contract.js`, `connectors/README.md`, `machine/service.js`, `machine/lib/hook-in.js`, `machine/lib/hook-post.js`, `machine/test/connectors-contract.test.js`, `machine/test/name-guard.test.js`, `machine/test/service.test.js`.

```text
agy ready pane -> initial role message -> Stop hook -> translated event
  -> bind role conversation and transcript -> accept matching Stop -> hub turn end
  -> nonmatching or unbound Stop -> ignore
```

Antigravity installs its Stop hook under `~/.gemini/config/hooks.json`; its manifest supplies stdin and session-from-environment hook settings (`connectors/agy/machine.js:34`, `connectors/agy/manifest.js:123`, `machine/lib/hook-in.js:7`). Its ready predicate requires `? for shortcuts` without onboarding or permission text; permission detection separately requires both prompt phrases (`connectors/agy/machine.js:10`, `connectors/agy/machine.js:110`). Only Stop is translated: errors become `turn-failed` or `limit-hit`; normal Stop carries conversation ID, transcript path and last user input (`connectors/agy/machine.js:115`).

On the first normal end, `onTurnEnded` binds `agy_conversation_id` and `source_transcript` only when the last user input starts `[wc:role]` and both IDs/path exist; later ends with another conversation ID are ignored (`connectors/agy/machine.js:121`). `findTranscript` returns only that bound source (`connectors/agy/machine.js:114`). The machine copies `event.transcript_path` before this callback, but agy's translated field is `agy_transcript`; its first binding therefore does not itself invoke that copy (`machine/service.js:1661`, `connectors/agy/machine.js:119`). Transcript reads call the copier for the bound source (`machine/service.js:1598`). Agy supplies `hookEvent`, not a `turnPoller`, so the generic turn loop does not infer an agy end from its pane or transcript (`connectors/agy/machine.js:115`, `machine/service.js:1201`). Failure events bypass the normal-end binding callback (`machine/service.js:1663`).

Each connector must provide the required functions and exactly one of `hookEvent` or `turnPoller`; hook tools need a valid manifest payload, while pollers need three transcript helpers and no hook manifest (`connectors/contract.js:17`, `connectors/contract.js:25`). Capability booleans require their named functions when true and forbid them when false; optional members such as `beforeTurnEvent`, `onTurnEnded`, `promptText` and `retryStartupEnter` are listed separately, but the validator does not generally check optional-member types (`connectors/contract.js:18`, `connectors/contract.js:24`, `connectors/contract.js:34`). The connector guide directs new behavior into a capability or optional member instead of tool-name dispatch (`connectors/README.md:1`; `machine/test/name-guard.test.js:143`). Contract tests exercise registry, required members and hook/poller exclusions (`machine/test/connectors-contract.test.js:19`, `machine/test/connectors-contract.test.js:33`); the name guard checks dispatch and has detector examples (`machine/test/name-guard.test.js:128`). Agy pane and login fixtures are exercised in the service tests (`machine/test/service.test.js:1387`).

Not checked: external Antigravity hook delivery guarantees, all connector members, or live CLI behavior.
