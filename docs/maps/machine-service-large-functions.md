# Machine service large functions and route conditions

Checked against `6f25a05755ea52d8dfaad79ad7d024495d552aef`; `machine/service.js`. Sizes are the project's own-line metric, not the full enclosing spans: callbacks are counted separately. Thus a small own-line number does not make a callback-heavy function small to understand.

| Function (line, own lines) | Observed seams, carried state and ordering |
|---|---|
| handle (8413, 858) | URL and path segments are made once before the try, and `planningGitInput` crosses later authorization/dispatch. The conditions below preserve source order, including nested conditions. Agent preauthorization precedes agent handlers at 8954. The agent/git condition at 8959 pre-reads the body for the planning gate; the later handler at 9215 reuses `planningGitInput` so it does not consume the request twice. Session DELETE recovery branches precede generic deletion (8755–8772). |
| pollStructuredHooks (4932, 3) | Thin wrapper passes `this`, adapters and defaultAccount to `machine/lib/structured-turns.js:194`; the work is outside the wrapper. |
| hook (7034, 55) | Initial managed session, adapter, origin and timing feed the long `runHook` closure; its returned outcome drives initialization retry, terminal relay and event drain. Hook lock and `lockHeld` change ordering (7035-7056, 7066-7068, 7437-7458). |
| handoffAction (8100, 188) | Git/run/ancestor/repository/status and guarded-push closures share `repo`, `input`, branch and worktree. Claim operations, branch actions, reopen/running, push and inspect dispatch in source order (8101-8141, 8142-8329); guarded writes must stay guarded. |
| startIn (2788, 156) | Build session and launch guard from input and prepared worktree, prepare/launch inside try, then persist, check readiness, and recheck archive and retirement before returning. `session`, `guard`, `windowsTools`, `created` and prepared values cross seams (2789-2815, 2935-2957). |
| createWorktree (1817, 57) | Early planning/special/multi paths precede ordinary branch validation; repo, project, thread, branch and destination feed the per-repo queued callback. Worker branch reservation is removed on failure (1818-1868, 1871-1981). |
| getSubmissionStatus (5479, 88) | Current and retained follow-up records precede legacy receipts; adapter/boundary evidence is sampled then identity/boundary is checked again under session then hook locks. `session`, `record`, `boundary`, `binding`, `snapshot` and `outcome` bridge the phases (5480-5567, 5592-5632). |
| start (2507, 100) | Validate and classify input, check existing or in-flight admission, then reserve under thread lock and await the start. `input`, `name`, comparison, `guard`, `prepared` and restart attempt cross those phases (2508-2552, 2589-2657). |
| submitFollowUpdate (4769, 26) | Validate immutable identity/text, construct hashes and follow-update binding, then pass callbacks to `runSubmit`; `followRec`, digest and identity variables are captured across callbacks (4770-4790). |
| constructor (588, 130) | Root/temp selection, state and coordination initialization, then manager and callback construction; `options`, temporary-root values and `fastPaste` cross sections. Deferred callbacks can refer to managers constructed later (588-721). |
| messageStartController (4306, 17) | Cache check, current/exact/pane/writable-pane closures, then callback dependency object. Closures share instance, generation and physical pane fencing; persistence and spool callbacks use current session state (4307-4436). |
| admitVerifierReportStop (6888, 130) | Receipt-source and archive gates precede reservation; candidate/source validation precedes raw staging or probing; completion is saved before session mutation and persistence. `current`, `binding`, `receipt`, `raw`, `record` and `candidate` carry identity through phases; admission release is in finally (6889-7016). |
| init (1224, 106) | See startup map for ordered loads, identity backfill, replay and timers. Config/options and restored session/archive state cross the steps (1225-1351). |
| checkReady (3569, 120) | Managed-launch and reentrancy gate, retirement and prompt handling, initial submit, durable ready/switch state and event, then stuck detection. `session`, `pane`, switch state and `deferReady` cross phases; readiness set is cleared in finally (3570-3687). |
| archiveLegacy (6280, 18) | Verify settled lead input and retire attempts before command admission closes; under thread lock persist archive fence, stop sessions, tear down worktrees, save state, handle uploads and finally release markers. `threadId`, names, pending attempts, sessions, kept worktrees and stop results span callbacks (6281-6396). |
| startNamed (2668, 100) | Select transport and preflight, gate native restarts and resolve account, reserve worktree, then prepare and launch inside try/finally. `input`, `name`, `choice`, `options`, `account`, `created` and `reserved` carry context (2669-2698). |

## Parsed route-related conditions in source order

This includes nested tests and checks mentioning only a method or path segment; it is a syntax inventory, not a claim that each row is independently reachable. Enclosing guards and returns in source determine actual dispatch.

| Line | Condition |
|---:|---|
| 8418 | `request.method === 'POST' && url.pathname === '/v1/report-logs'` |
| 8423 | `url.pathname.startsWith('/v1/update/')` |
| 8425 | `request.method === 'GET' && url.pathname === '/v1/update/status'` |
| 8426 | `request.method === 'POST' && ['/v1/update/check', '/v1/update/apply'].includes(url.pathname)` |
| 8435 | `url.pathname.endsWith('/check')` |
| 8440 | `request.method === 'GET' && url.pathname === '/health'` |
| 8441 | `url.pathname === '/v1/agent-transport' && ['GET', 'POST'].includes(request.method)` |
| 8443 | `request.method === 'GET'` |
| 8457 | `url.pathname === '/v1/diagram-sensitivity' && ['GET', 'POST'].includes(request.method)` |
| 8461 | `request.method === 'GET'` |
| 8480 | `pathBits[0] === 'v1' && pathBits[1] === 'harnesses' && pathBits[3] === 'install' && pathBits.length === 4 && ['GET', 'POST', 'DELETE'].includes(request.method)` |
| 8484 | `request.method === 'GET'` |
| 8485 | `request.method === 'DELETE'` |
| 8491 | `request.method === 'GET' && url.pathname === '/v1/status'` |
| 8492 | `request.method === 'POST' && url.pathname === '/v1/project-tools/unity-prep'` |
| 8497 | `request.method === 'POST' && url.pathname === '/v1/project-tools/godot-location'` |
| 8503 | `request.method === 'POST' && url.pathname === '/v1/project-tools/builtin-prep'` |
| 8509 | `request.method === 'POST' && url.pathname === '/v1/project-tools/windows-status'` |
| 8533 | `request.method === 'POST' && ['/v1/project-tools/read', '/v1/project-tools/save', '/v1/project-tools/remove-key', '/v1/project-tools/key-status'].includes(url.pathname)` |
| 8547 | `request.method === 'POST' && ['/v1/shared-keys/read', '/v1/shared-keys/save', '/v1/shared-keys/remove'].includes(url.pathname)` |
| 8560 | `request.method === 'POST' && ['/v1/projects/validate-multi', '/v1/projects/scan-folder', '/v1/threads/changed-repos'].includes(url.pathname)` |
| 8564 | `request.method === 'GET' && url.pathname === '/v1/projects/browse'` |
| 8565 | `request.method === 'POST' && ['/v1/projects/check-duplicate', '/v1/projects/clone', '/v1/projects/init'].includes(url.pathname)` |
| 8568 | `url.pathname.endsWith('/check-duplicate')` |
| 8571 | `request.method === 'GET' && url.pathname === '/v1/projects'` |
| 8572 | `request.method === 'GET' && url.pathname === '/v1/spend'` |
| 8586 | `request.method === 'POST' && url.pathname === '/v1/model-catalog'` |
| 8594 | `request.method === 'POST' && url.pathname === '/v1/usage'` |
| 8614 | `request.method === 'POST' && url.pathname === '/v1/preflight'` |
| 8615 | `request.method === 'POST' && url.pathname === '/v1/preview'` |
| 8616 | `pathBits[0] === 'v1' && pathBits[1] === 'aside-turns'` |
| 8620 | `request.method === 'POST' && pathBits.length === 2` |
| 8621 | `pathBits.length === 3 && request.method === 'GET'` |
| 8622 | `pathBits.length === 3 && request.method === 'DELETE'` |
| 8626 | `pathBits.length === 4 && pathBits[3] === 'retire-if-unadmitted' && request.method === 'POST'` |
| 8629 | `pathBits.length === 4 && pathBits[3] === 'ack' && request.method === 'POST'` |
| 8634 | `request.method === 'POST' && url.pathname === '/v1/logins'` |
| 8635 | `pathBits[0] === 'v1' && pathBits[1] === 'logins' && pathBits[2]` |
| 8637 | `request.method === 'GET' && pathBits.length === 3` |
| 8638 | `request.method === 'GET' && pathBits[3] === 'pane'` |
| 8639 | `request.method === 'POST' && pathBits[3] === 'keys'` |
| 8640 | `request.method === 'POST' && pathBits[3] === 'code'` |
| 8652 | `request.method === 'POST' && url.pathname === '/v1/project-lead/refresh'` |
| 8659 | `request.method === 'POST' && url.pathname === '/v1/planning-input'` |
| 8660 | `request.method === 'POST' && url.pathname === '/v1/sessions/retire-if-unadmitted'` |
| 8661 | `request.method === 'GET' && url.pathname === '/v1/native/inventory'` |
| 8666 | `request.method === 'POST' && ['/v1/sessions', '/v1/native/sessions'].includes(url.pathname)` |
| 8672 | `url.pathname === '/v1/native/sessions' && input?.required_native_protocol !== 1` |
| 8686 | `request.method === 'POST' && pathBits[0] === 'v1' && pathBits[1] === 'sessions' && pathBits.length === 4 && pathBits[3] === 'settle-start'` |
| 8691 | `request.method === 'GET' && pathBits[0] === 'v1' && pathBits[1] === 'sessions' && pathBits.length === 4 && pathBits[3] === 'start-receipt'` |
| 8695 | `request.method === 'GET' && url.pathname === '/v1/sessions'` |
| 8696 | `request.method === 'POST' && url.pathname === '/v1/uploads/resolve'` |
| 8697 | `request.method === 'POST' && url.pathname === '/v1/uploads/handoff'` |
| 8698 | `request.method === 'POST' && url.pathname === '/v1/uploads'` |
| 8703 | `request.method === 'GET' && pathBits[0] === 'v1' && pathBits[1] === 'uploads' && pathBits.length === 4` |
| 8718 | `request.method === 'POST' && url.pathname === '/v1/try'` |
| 8725 | `request.method === 'POST' && ['/v1/branches', '/v1/branches/create'].includes(url.pathname)` |
| 8731 | `request.method === 'POST' && url.pathname === '/v1/thread-round'` |
| 8732 | `request.method === 'POST' && url.pathname === '/v1/base-switch'` |
| 8733 | `request.method === 'POST' && url.pathname === '/v1/thread-branch'` |
| 8734 | `request.method === 'POST' && url.pathname === '/v1/handoff'` |
| 8740 | `request.method === 'POST' && url.pathname === '/v1/plan-files'` |
| 8741 | `request.method === 'POST' && url.pathname === '/v1/archive-confirmed'` |
| 8746 | `request.method === 'POST' && url.pathname === '/v1/archive'` |
| 8747 | `pathBits[0] === 'v1' && pathBits[1] === 'sessions' && pathBits[2]` |
| 8749 | `pathBits[3] === 'message-start' && pathBits[4] === 'v1' && pathBits.length === 6` |
| 8751 | `request.method === 'GET' && action === 'capability'` |
| 8752 | `request.method === 'GET' && action === 'status'` |
| 8753 | `request.method === 'POST' && ['submit', 'ack'].includes(action)` |
| 8755 | `request.method === 'DELETE' && pathBits.length === 3 && url.searchParams.get('recovery_stop') === '1'` |
| 8759 | `request.method === 'DELETE' && pathBits.length === 4 && pathBits[3] === 'follow-update-recovery'` |
| 8763 | `request.method === 'DELETE' && pathBits.length === 3` |
| 8772 | `request.method === 'DELETE' && pathBits.length === 3` |
| 8777 | `request.method === 'GET' && pathBits[3] === 'pane'` |
| 8818 | `request.method === 'GET' && pathBits[3] === 'transcript'` |
| 8819 | `request.method === 'POST' && pathBits[3] === 'switch' && pathBits.length === 4` |
| 8820 | `request.method === 'GET' && pathBits[3] === 'switch' && pathBits.length === 5` |
| 8821 | `request.method === 'POST' && pathBits[3] === 'compact' && pathBits.length === 4` |
| 8822 | `request.method === 'POST' && pathBits[3] === 'succession' && pathBits.length === 4` |
| 8827 | `request.method === 'POST' && pathBits[3] === 'restart' && pathBits.length === 4` |
| 8831 | `request.method === 'POST' && pathBits[3] === 'submit' && pathBits.length === 4` |
| 8837 | `request.method === 'GET' && pathBits[3] === 'submit' && pathBits.length === 5` |
| 8840 | `request.method === 'POST' && pathBits[3] === 'typing' && pathBits.length === 4` |
| 8844 | `request.method === 'POST' && pathBits[3] === 'keys'` |
| 8856 | `pathBits[0] === 'v1' && pathBits[1] === 'managed-turns' && pathBits[2] && pathBits.length === 4 && request.method === 'POST'` |
| 8860 | `pathBits[3] === 'submit'` |
| 8861 | `pathBits[3] === 'recover'` |
| 8863 | `pathBits[0] === 'v1' && pathBits[1] === 'native-helper-reviews' && pathBits.length === 3 && request.method === 'GET'` |
| 8868 | `pathBits[0] === 'v1' && pathBits[1] === 'lead-input' && pathBits[2]` |
| 8877 | `request.method === 'GET' && pathBits.length === 3` |
| 8878 | `request.method === 'GET' && pathBits[3] === 'review' && pathBits.length === 4` |
| 8882 | `request.method === 'POST' && pathBits[3] === 'consultation' && pathBits.length === 4` |
| 8885 | `request.method === 'POST' && pathBits[3] === 'answer' && pathBits.length === 4` |
| 8886 | `request.method === 'POST' && pathBits[3] === 'interrupt' && pathBits.length === 4` |
| 8887 | `request.method === 'POST' && pathBits[3] === 'submit' && pathBits.length === 4` |
| 8888 | `request.method === 'POST' && pathBits[3] === 'report-notice' && pathBits.length === 4` |
| 8889 | `request.method === 'GET' && pathBits[3] === 'receipts' && pathBits.length === 5` |
| 8890 | `request.method === 'POST' && pathBits[3] === 'receipts' && pathBits[5] === 'finalize' && pathBits.length === 6` |
| 8895 | `request.method === 'GET' && pathBits.length === 3` |
| 8896 | `request.method === 'POST' && pathBits[3] === 'enroll' && pathBits.length === 4` |
| 8897 | `request.method === 'POST' && pathBits[3] === 'submit' && pathBits.length === 4` |
| 8898 | `request.method === 'GET' && pathBits[3] === 'receipts' && pathBits.length === 5` |
| 8899 | `request.method === 'POST' && pathBits[3] === 'receipts' && pathBits[5] === 'finalize' && pathBits.length === 6` |
| 8900 | `request.method === 'POST' && pathBits[3] === 'consultation' && pathBits.length === 4` |
| 8902 | `request.method === 'POST' && url.pathname === '/v1/commands/start'` |
| 8906 | `request.method === 'POST' && url.pathname === '/v1/commands/cancel'` |
| 8910 | `request.method === 'POST' && url.pathname === '/v1/commands/decline'` |
| 8914 | `request.method === 'POST' && pathBits[0] === 'v1' && pathBits[1] === 'sudo' && pathBits.length === 4 && pathBits[3] === 'cancel' && /^[0-9a-f]{32}$/.test(pathBits[2])` |
| 8920 | `request.method === 'POST' && url.pathname === '/v1/private-secret'` |
| 8925 | `request.method === 'POST' && url.pathname === '/v1/comparison/repair-task'` |
| 8929 | `request.method === 'POST' && url.pathname === '/v1/report-lookup'` |
| 8933 | `request.method === 'POST' && url.pathname === '/v1/comparisons/recovery'` |
| 8949 | `request.method === 'POST' && ['/v1/comparisons/checkpoint', '/v1/comparisons/verifier-report', '/v1/comparisons/heads', '/v1/comparisons/abandon', '/v1/comparisons/omit'].includes(url.pathname)` |
| 8954 | `url.pathname.startsWith('/v1/agent/')` |
| 8956 | `agent.project_lead_helper && !['/v1/agent/hooks', '/v1/agent/attachment'].includes(url.pathname)` |
| 8957 | `agent.project_lead && !['/v1/agent/project-lead', '/v1/agent/hooks', '/v1/agent/cards', '/v1/agent/session', '/v1/agent/attachment'].includes(url.pathname)` |
| 8958 | `planning.isPlanning(agent) && !planning.AGENT_ROUTES.has(url.pathname)` |
| 8959 | `request.method === 'POST' && url.pathname === '/v1/agent/git'` |
| 8963 | `request.method === 'POST' && url.pathname === '/v1/agent/attachment'` |
| 8967 | `request.method === 'POST' && ['/v1/agent/comparisons/intake', '/v1/agent/comparisons/status', '/v1/agent/comparisons/publish'].includes(url.pathname)` |
| 8972 | `request.method === 'POST' && url.pathname === '/v1/agent/gallery'` |
| 8986 | `request.method === 'POST' && url.pathname === '/v1/agent/cards'` |
| 9122 | `request.method === 'POST' && url.pathname === '/v1/agent/hooks'` |
| 9128 | `request.method === 'POST' && url.pathname === '/v1/agent/win'` |
| 9129 | `request.method === 'POST' && url.pathname === '/v1/agent/screen'` |
| 9130 | `request.method === 'POST' && url.pathname === '/v1/agent/tools'` |
| 9131 | `request.method === 'POST' && url.pathname === '/v1/agent/private-tool'` |
| 9176 | `request.method === 'POST' && url.pathname === '/v1/agent/tools/run'` |
| 9214 | `request.method === 'POST' && url.pathname === '/v1/agent/tool-keys'` |
| 9215 | `request.method === 'POST' && url.pathname === '/v1/agent/git'` |
| 9216 | `request.method === 'POST' && ['/v1/agent/assistant', '/v1/agent/project-lead', '/v1/agent/package', '/v1/agent/board'].includes(url.pathname)` |
| 9219 | `url.pathname === '/v1/agent/project-lead'` |
| 9220 | `url.pathname === '/v1/agent/board' && (agent.project_lead &#124;&#124; agent.assistant)` |
| 9221 | `url.pathname === '/v1/agent/project-lead'` |
| 9236 | `url.pathname === '/v1/agent/project-lead' && input.action === 'memory-correct'` |
| 9273 | `url.pathname === '/v1/agent/project-lead' && ['follow', 'unfollow'].includes(input?.action)` |
| 9285 | `request.method === 'POST' && ['/v1/agent/session', '/v1/agent/round'].includes(url.pathname)` |
| 9288 | `url.pathname === '/v1/agent/round' && (agent.role !== 'lead' &#124;&#124; agent.assistant &#124;&#124; agent.project_lead)` |

## Not checked

Other overlapping route predicates, all captured locals inside nested callbacks and the internals of each phase need a closer semantic trace.
