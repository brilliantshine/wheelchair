---
slug: private-secret-entry
status: done
created: 2026-12-05
---

# Private entry for secrets

**Idea:** `IDEA.md`. **Current behavior:** `MAP.md`.

## Open Questions

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Use Thorough mode. | Trace how a value is received, used and cleared. | user |
| 2 | The request is bound to an identified consumer, and the card and agent receive status only. | A generic field on an ordinary card would save and forward the user's answer. | defaulted |
| 3 | Require isolation from the unrestricted agent account, including during tool use. | File permissions on the agent's own account and output scrubbing alone do not fulfill the confirmed privacy requirement. | defaulted |
| 4 | Catch high-confidence secret patterns before ordinary draft saves and before hub chat enqueue. Keep the agent warning for recognized secrets that have already reached the conversation. | The browser currently saves drafts before sending them, and the hub saves messages before session delivery. Either guard alone leaves a normal exposure point. See MAP.md §3. | defaulted |
| 5 | Start with pasted text credentials. Leave private file uploads outside this version. | Collin chose Pasted secrets. | idea-change |
| 6 | Start on Linux with Tailscale and a one-time admin install. Include macOS if it can use the same security design with limited platform-specific work and equivalent verification. | Collin approved Linux and asked to add macOS if it is not too difficult. | user |
| 7 | Ship the first version for Linux tool machines. Leave running the private service on macOS for separate work. | macOS needs a system daemon distinct from Wheelchair's user services, a protected runtime, and live verification of the restricted Tailscale listener. Current macOS CI exercises LaunchAgents with a fake Tailscale client. | defaulted |
| 8 | Make private entry usable with production credentials across supported tools and APIs. | Collin clarified that this should encompass keys in general. Examples demonstrate the workflow without limiting it to a vendor. | idea-change |
| 9 | Use one owner-approved configuration per tool, with both ordinary HTTPS API operations and authenticated HTTP MCP endpoints considered in the plan. | Plain HTTPS APIs do not all speak MCP. The service needs to enforce the approved binding independently of Wheelchair's project-tool files. | defaulted |
| 10 | Give the owner approval and removal controls on the private page after the initial admin install. | The user should not need a privileged installer command whenever a new API needs a key. | defaulted |
| 11 | Keep credential values in memory only and clear them on service restart. | Collin chose Clear on restart. | user |
| 12 | Let the user reuse a supplied key for eight hours from submission and remove it sooner from the private page. Expire an unanswered request after one hour. | A key lasts through a workday without an open-ended grant. A request remains available long enough to answer from another device. | defaulted |
| 13 | Use the four v3 mockups listed in the Spec. | Collin agreed to the screens. | user |
| 14 | Use a dedicated private-entry sign-in established during admin setup and a bookmark on a trusted client. | Tailnet identity alone can represent a machine account the agent can use. An independent owner credential keeps collection and management separate without requiring the owner's system password. | defaulted |
| 15 | Ship a provider-neutral HTTPS operation tool with bearer and named-header support. Use the local tool bridge to make it available inside Wheelchair. Leave remote HTTP MCP passthrough out of the initial version. | Fixed operations serve ordinary APIs across vendors. They provide a substantially smaller credential and response boundary than a general MCP transport. | defaulted |
| 16 | Terminate TLS in the no-swap credential daemon and keep private-browser session credentials in the private page's memory. | An HTTP intermediary can page decrypted input out, and cookie scoping does not distinguish ports. | review-round-1 |
| 17 | Let one approved tool use its credential across several declared operations on one HTTPS origin. | A key ordinarily authorizes more than one operation on its API. A separate paste for each endpoint would defeat reuse. | review-round-1 |
| 18 | Let the agent propose a structured tool definition, and let the owner approve or reject the complete snapshot from the private page. | This fits the approved screens and keeps schema authoring out of the private page. A proposed change has no authority until approved. | review-round-1 |
| 19 | Treat thread and role admission as app policy, separate from owner authorization at the private service. | The hub, machine service and agent may share a UID. A token readable by that account cannot prove to the broker that an untrusted local process is actually the lead. The owner approves the exact operation scope on the independent private page. | review-round-2 |
| 20 | Continue the plan review after the third round. | Collin chose Keep going. | user |
| 21 | Continue the plan review after the sixth round. | Collin chose Keep going. | user |
| 22 | Continue the plan review after the ninth round. | Collin chose Keep going. | user |
| 23 | Wait for broker confirmation before closing a dispatched request. | A hub clock sample taken before dispatch cannot prove that an offline broker stopped accepting a code. Waiting keeps archive and handoff safe without guessing what happened to a key. | review-round-12 |
| 24 | Continue the plan review after the twelfth round. | Collin chose Keep going. | user |
| 25 | Split smoother handoff into the follow-up “Smoother handoff after private key requests.” | Keep the safety check for open codes. Defer tailored handoff reconnect messages and handing off with a status notice queued for an ended lead. | user |

> **Note:** Decision 14's bookmark-only entry requirement is superseded by [private-entry-button](../private-entry-button/PLAN.md) (Decision 4): each browser can save the administrator-verified HTTPS origin per exact machine key to open the private page from the card, keeping the trusted bookmark as a fallback and still requiring the dedicated owner sign-in.

## Spec

```mermaid
flowchart TD
    Request["Lead requests a key for an approved tool"] --> Code["Thread card shows a request code"]
    Code --> SignIn["Open the trusted bookmark and sign in"]
    SignIn --> Scope{"Is the code active for the approved tool?"}
    Scope -->|No| Closed["Private page explains why entry is unavailable"]
    Scope -->|Yes| Paste["Review the allowed operations and paste the key"]
    Paste --> Memory["Private service keeps the key in memory"]
    Memory -->|Status only| Receipt["Thread and lead receive submission status"]
    Memory -->|Credential| Call["Approved API receives the authenticated call"]
    Memory --> Clear["Key clears on expiry, removal or restart"]
```

### Mockups

| File under `artifacts/` | Screen or state | Size |
|------------------------|-----------------|------|
| `mockup-thread-request-mobile-v3.html` | Request, blocked destination and expiry in the thread | 390 × 844 |
| `mockup-private-entry-mobile-v3.html` | Private entry, sign-in, destination and removal on a phone | 390 × 844 |
| `mockup-private-entry-desktop-v3.html` | Desktop entry and sign-in, approval and removal panels | 1280 × 900 |
| `mockup-thread-after-warning-mobile-v3.html` | Supplied state and chat warnings | 390 × 844 |

### 1. Install and trust boundary

- Add a separate Linux/systemd private credential service and manual administrator installer under `secret-helper/`. Require setup and every upgrade from a reviewed release or verified commit staged in an administrator-owned checkout that the ordinary machine account cannot alter. Document fetching from the trusted upstream into the protected directory, verifying the expected release or commit independently of the agent account, and checking parent directories from a trusted admin session before running any project code with privileges. Verify effective ownership and write permissions of the resolved source paths and their parents before copying or sourcing files. A canonical-clone check alone is insufficient. The ordinary installer and self-update cannot install, replace or manage this service. Install code, assets, service definition and system configuration as root-owned files. The service runs as a dedicated non-root OS account with its own private state, no shell and a restrictive systemd unit. Disable core dumps. Treat access from root and the trusted client as outside the ordinary agent-account threat boundary.
- Terminate TLS inside the credential service. Use a root-configured systemd socket bound to the machine's tailnet address and interface on a dedicated port and pass that listener to the dedicated service account. Direct TLS keeps the key out of decrypted intermediary buffers. Install the host certificate and key using a root-only Tailscale certificate command, make the key readable only by the service account and root, and use a managed renewal timer that atomically loads the replacement without clearing active grants. Require a trusted certificate valid for the exact bookmarked hostname. Refuse an occupied port, invalid certificate, userspace-only network without the required interface, or ordinary machine account authorized to change the protected origin or obtain its certificate private key. Do not change an existing Serve or Funnel route, use HTTP or bind a public interface. If a deployment loses the protected listener or certificate, stop taking keys until it is healthy.
- Require the unified cgroup memory controller and verify the service's effective `memory.swap.max` is 0 before loading owner auth data or binding any secret-handling actions. Set `MemorySwapMax=0` (including startup) and prevent dumpable service processes, including resource-limit and process-level dump protection. Shut down the listener and clear memory before systemd sleep actions that can hibernate the host. Restart only after resume with new instance state. Protect any privileged dumps and out-of-band sleep modes separately as host administration outside the service threat boundary. The installer does not disable swap for other services or restart Tailscale.
- Use a separate Unix listener available to the configured machine UID and check peer UID. Methods are propose tool definitions, list approved operations, register untrusted requests, read status, cancel pending requests and invoke approved operations. This listener cannot accept secrets, authenticate owners, approve tools or manage grants. Context from that UID, including any claimed thread and agent identity or request ID, is advisory to the owner. Broker registration creates only an untrusted pending request. First authenticate the owner independently, then display the broker's actual approved revision, full operation scope and machine before granting any capability to use a key. Broker-side protection of keys, owner authentication and approvals must hold even if the machine UID bypasses app role checks. Ordinary app cards and app-thread lifecycle are authorized by the hub, not by trusting a claim from this socket.
- The installer or a separate root-only enrollment command generates a dedicated high-entropy owner sign-in credential and prints it once on the trusted admin terminal. Store a salted memory-hard verifier in private state, never the plaintext. Allow root to regenerate the credential, invalidating existing browser sessions. The installation instructions have the user bookmark the exact enrolled HTTPS origin on a trusted device outside the agent account. No login through a card link. Require the exact Host for browser requests and the exact HTTPS Origin for browser writes, bounded inputs and rate-limited sign-in. Use short idle and absolute sessions. The static page holds an opaque session token only in JavaScript memory and supplies it in an explicit authorization header to exact-origin requests with redirects refused. The service ignores cookies and issues none. Reloading the page requires sign-in. No framing, cross-origin API access, referrers, response caching, external assets or analytics on that origin. The tailnet identity and request code cannot sign the owner in.
- Uninstalled, unhealthy, unsupported or version-mismatched brokers produce an actionable unavailable state before a key can be entered. Linux tool machines with systemd and Tailscale are supported. The trusted client may use another OS. Keep macOS broker installation, file uploads, legacy secret migration and automatic rotation out of scope.
- Validate with `python3 -m unittest discover -s secret-helper/test` and `bash secret-helper/test/install-test.sh`. Cover socket separation, same-machine-UID refusal on Unix browser operations, wrong Host/Origin, invalid and expired auth sessions, same-host/sibling-port hub isolation, swap-limit refusal, owned installation files, cert renewal, sleep handling and canonical worktree guard. The installer fixture uses a temp root, shims systemd and Tailscale, and never touches the real installation. Document an exact post-build owner check from a trusted tailnet device, an unprivileged local probe of the protected listener and certificate key, and how to inspect the actual no-swap limit. Identify any live check that could not be run.

### 2. Approved tools

- The machine listener accepts bounded nonsecret proposals for tool definitions from the lead's normal CLI. Document a versioned JSON proposal format and show an example in the tools guide. Each definition has a stable broker-issued ID and non-reused approved revision, human label, exact HTTPS origin, one credential binding (Authorization bearer or dedicated request header), and one or more named operations. Each operation declares a fixed method and path template, allowed argument schema for path parameters, query names and optional JSON body, and an explicit response field selection. Every operation in the definition uses the same origin and grant. Refuse duplicate operation IDs, unsupported schemas, malformed data and over-limit proposals before review.
- On the private page, a signed-in owner opens the pending proposal, sees the exact normalized host, port, credential binding and each operation's method, path, allowed inputs and response selection, and approves or rejects that specific immutable snapshot. Show mutations clearly and provide an expanded details view. Approval binds the proposed contents and proposal ID. A change proposal records the tool's current revision as its base. Atomically compare that base with the current revision at approval, and fail stale proposals without altering the definition or grant. New proposals for an undefined tool have an empty base and require the tool still to be undefined. Save approved definitions in the private store. Disable requires the exact revision the owner saw. Compare it under the tool lock before changing anything. On a mismatch show the current revision and require a fresh decision. Disabling the matching revision advances it and removes its active key, invalidating old pending proposals and requests. Apply the same comparison principle for every owner mutation to a displayed proposal, request, tool revision or grant. Re-enabling requires a fresh proposal against the disabled revision and explicit owner approval. A nonexistent or unapproved definition produces a blocked card with no usable request code. After approval, the lead uses the approved definition to request a fresh code. The key field is never available for an unapproved proposal.
- Expose fixed list and call tools through a machine-defined MCP bridge entry for eligible Linux tool sessions and equivalent commands in `wc.js tool`. Attach the entry independently of folder scripts or current tool approvals. Reserve its server name `wheelchair-private-tools` for the machine entry. If a project declaration collides, report the collision and use the machine entry for these tools. The shell CLI covers tool-enabled sessions without MCP. An already-running eligible session started with the bridge and no definitions can list approvals and call operations without restarting. At list time return only nonsecret approved metadata including tool ID, revision, operation IDs, argument schema and availability. At request registration, owner form submission and invocation require the exact current tool ID and revision. An invocation additionally names an approved operation ID. Bind pending requests and grants to that revision. Each newly approved revision invalidates prior codes, sessions' saved definitions and active grants for that tool for future calls. Reject a stale revision and tell the caller to list definitions again.
- Broker validates tool arguments against the approved definition, resolves and connects only to the approved HTTPS origin with certificate and hostname verification, substitutes each declared path segment with strict URL encoding, and injects the key after constructing the URL and validating arguments. Caller cannot set origin, method, fixed path, auth or hop-by-hop headers, outbound proxy, or redirect policy. Reject dangerous or ambiguous paths, credential control bytes, overlapping or reserved header names, upstream redirects, and response or request bodies beyond the documented size and time limits. No shell execution, dynamic code, shared credentials across tool IDs, redirects, raw HTTP proxy, or unbounded upstream response streams.
- Return only JSON scalar leaves selected by the approved proposal and generic failures. The proposal declares field paths with literal object keys and an explicit array-element step. The owner reviews these paths as part of approving the proposal. Omit fields with missing or non-scalar values, preserve array ordering within response bounds, and exclude sibling fields and raw subtrees. A successful upstream response with no body, including HTTP 204, returns success without data. An empty selection also returns status only. For a nonempty body, run the credential check before projection and before releasing the final payload. Discard unsafe, malformed or uncheckable result data. Once a final upstream HTTP status is received, both CLI and MCP preserve that HTTP outcome. If a successful response body is withheld, times out or disconnects, report successful HTTP status with result data unavailable. Only a failure after dispatch and before a final status produces an unknown upstream outcome. Never automatically retry a dispatched operation. Never relay raw upstream headers, cookies, authentication challenge bodies, debug logs or exception messages. Use the existing key-detection rules as defense in depth with equivalent coverage. Document that the owner trusts the approved upstream to receive and handle the credential, and that processes under the authorized machine UID can invoke the approved operation while a grant is active.
- Validate with `python3 -m unittest discover -s secret-helper/test` and `node --test machine/test/private-secret-tools.test.js machine/test/key-redact.test.js machine/test/folder-tools-run.test.js`. Exercise two HTTPS fixture origins with different auth bindings, one grant serving two approved operations, request injection and normal Tool CLI/MCP results in an already-running session, a redirect target that must receive zero requests, parameter path escape rejection, unauthorized methods, operation IDs and headers, stale or rejected proposal and tool revision, empty successful 204 without an automatic retry, preservation of successful HTTP status when result data is withheld or the body disconnects after final response headers, in both CLI and MCP, bounded response and raw/escaped echo refusal. Keep the hub, process environment, shell args and fixtures' test logs free of the supplied token.

### 3. Request, entry and lifecycle

- Add a lead-only private secret card with tool ID, human explanation and broker metadata. A worker can ask its lead to request one. Derive thread, project and destination machine from the authenticated session on the ordinary hub/machine path. Persist the local run ID with each session when it is admitted. At first card delivery, verify the authenticated originating session belongs to the current local run before assigning an admission. Reject delayed first deliveries from old runs and sessions without a recorded run ID. Use the stable machine spool delivery ID to identify the originating attempt. In one thread-locked save, create the hub admission and bind the delivery ID to its new admission ID, originating thread run, exact tool revision, target machine, deadline and pre-dispatch state. A replay finds and resumes or returns that admission even before the card exists. Reusing the ID with different metadata fails. Before the first registration call, recheck that the admission is pre-dispatch, its originating run is still current, the thread is active and no cancellation has started. Commit the dispatch marker with the confirmed broker instance, fixed broker-clock deadline and clock bound under the same thread lock used by cancellation and all lifecycle transitions, then send the registration. Close a still-pre-dispatch admission locally as unavailable when the health exchange fails, with no request code. Once the marker is saved, use broker reconciliation even if the sender is unsure whether the call arrived. Keep all retries tied to the recorded instance and admission. Broker registration is idempotent for that pair and identical metadata. Only publish the card's code after the hub commits the confirmed registration. A lost reply or hub restart checks status or retries the same admission. Never resume a pre-restart registration in a new broker instance. Retain the attempt mapping until the spool can no longer replay it, including for settled admissions. Retry spools contain only schema-checked metadata. Reject arbitrary request URLs or secret-bearing fields. The thread's copy action supplies the code for the separately bookmarked private page.
- Require owner login and an approved matching tool revision before rendering a masked paste input. Show the approved machine, HTTPS origin and the full set of methods and paths the key will enable, highlighting writes. The single-operation mockup shows the one-operation case. Use a list in that section for more operations. If the agent names a triggering operation, validate its ID against the same revision and distinguish it from the rest of the grant. Submit directly to the private origin with a bounded POST body. Validate header-safe input without silently changing the credential, and clear the field on submission or leaving the form. Do not include the value in URLs, caches, local storage, session storage, analytics, persistence, environment files, command lines or error payloads. Do not allow post-submit readback.
- Set the immutable hub deadline one hour after recording admission. In the pre-dispatch health exchange, record hub time immediately before sending and immediately after receiving the broker's timestamp. Accept the exchange only if the resulting interval of possible broker-minus-hub offsets lies within ±60 seconds. Use its lower bound for conversion: the fixed broker-clock deadline equals the broker's sampled time plus the time remaining on the hub at receipt. If no time remains, close locally. Save both deadlines before dispatch and use the same broker deadline on every retry. The broker takes deadlines in its own clock domain, including on direct calls, and refuses a deadline more than one hour ahead at first receipt. Refuse registrations and paste at or after the broker deadline. If the exact tool revision is disabled or no longer current at first registration, the broker returns a terminal refusal for that admission. The hub records it as settled and stops retries. Preserve cancellation tombstones through the deadline and retain enough retired-attempt metadata in the hub to reject delayed machine replays. Use synchronized UTC host clocks; verify the hub/broker clock bound during the authenticated health exchange before registering, with a 60-second maximum difference. The broker enforces the deadline with both its wall-clock check and a monotonic countdown once registered and fails closed on a detected unsafe clock change. The clock bound governs registration only. Use broker evidence to close a dispatched request. Document the supported clock requirement and what happens if the broker is offline when a code expires.
- Owner approval to supply a key binds it to an approved tool revision. Store it in service memory only, with a fixed eight-hour lifetime from successful submission. Remove or replace it in the private page, clearing the old grant. The Remove action submits the grant ID shown to the owner and clears only that active grant under the tool lock. If the current grant differs, return a stale-state message and refresh the key list for review. Mint a distinct opaque submission attempt ID for each rendered owner confirmation, including separate tabs. Bind it to the request, owner session, approved revision and exact displayed active grant ID or absence of a grant. A request code is never the submission identity. Under the tool lock compare the grant state and verify the request is still pending and before its deadline before accepting a new attempt. Refuse a distinct attempt on an already-supplied request or with stale grant state, and require a fresh request or confirmation. Record the accepted attempt ID and its status-only receipt atomically with key installation. After a lost response the same authenticated owner can look up that attempt's receipt without resending the key, even after request expiry or replacement by another grant. An authenticated retry of the accepted ID returns its receipt, never reinstalls the original key. The signed-in owner can find retained receipts in the private page's recent submissions list by tool, request description and submission time, including after reload and request expiry. That listing comes from broker-owned receipts and needs no attempt ID in browser storage. Show only status metadata and keep historical success distinct from current key availability. A new owner session cannot use an unaccepted attempt issued in an earlier session to install a key. The request deadline limits new installation, while receipt access follows its separate retention. Disable or edit invalidates the old grant. Restart drops pending requests and keys. Scope calls at admission to the current grant, abort in-flight work on removal where still possible, and never retry using a revoked or expired value. Configuration and auth verifier may persist outside the agent account.
- Reconcile card states from the private service, keyed by admission ID and instance, with idempotent status delivery. During an outage show unavailable. Block archive, handoff export and in-place handoff import advance while the originating run has a pre-dispatch, registering, waiting or cancelling private request. Put the handoff gate in the shared quiet check used by export and import advance and keep the archive guard under the same thread serialization boundary. Release the gate on a local terminal result before dispatch or, after dispatch, on a terminal report from the original broker instance or positive confirmation that the broker restarted and the original instance no longer serves requests. Use the existing busy and unreachable handling for handoff and preserve imports that only open the existing thread without advancing it. Persist decline or retraction as a cancellation intent before sending it to the broker. The broker serializes submit and cancel and records a cancellation tombstone even if cancel arrives before the first registration. If the original broker can no longer return an outcome, it may confirm closure once it enforces that the saved deadline has passed and rejects both registration and submission for that admission. A missing admission before the deadline is still unresolved. Settled historical cards may export with status only and no code, grant or machine-local action.
- Record a status-only success receipt in the same broker state transition that installs the grant. Keep it available from that broker instance for the full eight-hour grant window and one additional hour, even when the owner removes or replaces the key earlier. Keep definitive unsuccessful outcomes recoverable for the same nine-hour period from completion. Save each terminal outcome with a pending status-only notice in the hub, whether supplied, unsuccessful, or closed with supply unconfirmed. Use the last outcome when a restart or the original broker confirms closure and the submission outcome is unavailable. Keep notices eligible for delivery when a lead restarts the same run. Save the notice deduplication key and stable machine submit ID atomically with enqueue. After a hub restart, replay a queued notice with the same submit ID to the same recipient so the machine can acknowledge an already accepted notice without delivering it again. A late definitive receipt can update the originating card and produce one definitive notice after an unconfirmed closure. It cannot reissue a code, reopen entry or assert availability of an expired or different grant. Never downgrade a definitive outcome to unconfirmed. Keep undelivered status notices local to the originating run. Apply the existing quiet check to queued notices, including when a lead has ended. If that queue blocks handoff, resume the lead to deliver the notice. Exclude private notices from the handoff payload and discard any remaining private notices when the originating run is replaced by an in-place advance. Use a non-exported local run ID, preserved across lead restart and changed in the same save that applies an import or in-place import advance. Never enqueue in a frozen or archived thread or into a successor run. If a receipt belongs to an earlier run, only reconcile a historical card attributable to that run if it still exists. The owner can remove the resulting grant on the private page. Document these behaviors in the guide and its README index and update role, card and tool rules and affected routers.
- Validate with `node --test viewer/test/app-private-secret-card.test.js viewer/test/card-receipt.test.js viewer/test/protocol-rules.test.js machine/test/private-secret-tools.test.js` and `npm --prefix viewer run test:browser -- test/app-private-secret-card.spec.js`. Exercise a request from the lead's normal CLI through the hub and target machine, owner approval, paste, status receipt and tool call. Confirm value absence in browser draft state, hub routes/state/transcripts, machine card queue, command/agent environment and ordinary upload endpoints. Exercise a health failure before dispatch and a lost reply after dispatch, replay before card publication and first spool delivery after import advance, late first registration and retries, valid starts with broker clocks 45 seconds ahead and behind, an outage past the hub deadline that continues to block archive and both handoff paths until confirmed closure, a broker restart after a lost submission reply that wakes the lead with unconfirmed closure, a late definitive receipt and independent deduplication, a hub restart after the machine accepts the notice and before queue removal is saved, opening an older or same-head handoff file while an unresolved request blocks import advance, the existing handoff busy response for a private notice already queued to an ended lead until the lead resumes and it is delivered, timeout/cancellation recovery, unsuccessful receipt notices, archive/export/import advance during pre-dispatch and after dispatch, late success before and after an in-place import, two owner tabs sharing a request code but using distinct submission IDs, stale replacement refusal, receipt lookup after reload with a fresh owner session and after request expiry, and stale Remove and accepted-attempt replay after a later grant, stale Disable after a later approved revision has received a key, outcome persisted while the lead is stopped and delivered after its restart, direct registration without a deadline, disable before first registration, remote routing, restart and reconnection, stale proposal after disable, full scope in a mixed read/write approval and empty-project bridge discovery. Prove an untrusted direct broker registration cannot grant key access without owner approval on the independent page. Use isolated fixtures with dummy keys.

### 4. Chat handling

- Share the high-confidence credential guard across the thread page, assistant/project-lead popup, New thread composer and saved-idea editor before writing drafts, saving edits or queuing sends. Guard both ordinary composers and free-text card answers. Validate at hub thread creation, including initial message, stub context and title derived before attachment upload, at saved-idea title and context updates, at ordinary message ingress, and at card-press ingress. At the browser-facing press entry reject a supplied value unless it is a string or null. Do not coerce or persist structured client values. Guard every client string that can be stored or queued, regardless of action, before any mutation or delivery. Fixed buttons may instead use validated stored values. Preserve surrounding unsent work without storing the matched value. Show a plain warning, with actionable private-entry directions for an existing supported request. The guard cannot assume a tool binding from a string match. When the agent recognizes an already exposed key, it omits the value, suggests rotation if possible and offers a new private card for the appropriate supported tool. If it cannot identify a supported tool, it explains what is needed without soliciting the replacement in chat. Do not claim that a guard detects every secret or edits earlier stored messages.
- Validate with `node --test viewer/test/app-private-secret-card.test.js viewer/test/app-chat.test.js` and `npm --prefix viewer run test:browser -- test/app-private-secret-card.spec.js`. Verify main, popup and New thread browser paths and direct route rejection before persistence. Include free-text card answers in the main thread and popup, direct-route checks with a credential in a non-answer press and in a structured value, New thread with attachments, saved idea creation and editing of both saved title and context, plus no reflected value in errors, retention of nonsensitive draft text and no false hit for documented dummy/example forms. Browser fixtures must distinguish prevention from the post-exposure warning.

### 5. Test routing

- Register the broker unit and fixture installer tests in the picker and full runner as a single named suite. Include `secret-helper/**` and the appropriate cross-boundary changes in `test-support/test-map.json`. Update the verification lists in `AGENTS.md` and `CONTRIBUTING.md`. Add the new lead-only card kind to the fixed list in `viewer/test/protocol-rules.test.js`. Validate routing with `node --test test-support/test/pick-tests.test.js test-support/test/full-run.test.js`.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-05

**Lanes:** gemini / gemini-4-neon (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | blocking | Owner cookies can cross the private page and hub ports. | upheld | Only explicit authorization headers carry the in-memory owner session. The browser test covers sibling-port hub isolation. |
| Mechanics | blocking | Secret-bearing memory can be swapped out, including at the TLS terminator. | upheld | TLS terminates in the private process. Verify service no-swap and dump settings before accepting keys and stop before hibernation through systemd. |
| Mechanics | major | Stale tool revisions can use an edited operation. | upheld | Bind requests, forms, grants and invocations to the exact non-reused revision and reject stale calls. |
| Mechanics | major | Response field approval and projection were undefined. | upheld | Explicit owner-selected scalar paths, bounded array projection and status-only for an empty selection. |
| Mechanics | major | A running MCP client cannot discover newly approved operations. | upheld | Fixed list and call descriptors resolve live definitions on each request. |
| Mechanics | major | A waiting request can outlive a handoff. | upheld | Block handoff while the request is pending and serialize admission with freeze. |
| Mechanics | major | The popup can save a recognized key in its draft. | upheld | Use the same browser guard in the thread page and popup. |
| Mechanics | minor | Approval behavior after a blocked request was open. | upheld | The lead discovers the newly approved definition and requests a fresh code. |
| Mechanics | minor | New broker tests were absent from picker and full run. | upheld | Register the suite in both entry points and add routing coverage. |
| Mechanics | minor | The guide index update was omitted. | upheld | Update the guide's README index along with feature documentation. |
| Intent | major | A tool key was limited to a single API operation. | upheld | A grant now covers multiple individually approved operations at a single origin. |
| Intent | major | The private page required a schema authoring UI beyond the agreed approval flow. | upheld | Use validated immutable proposals and approve/reject in the private page. |
| Intent | minor | Broker tests were absent from routine verification and repository validation lists. | upheld | Register suite routing and document it in both root files. |

### Round 2 — 2026-12-05

**Lanes:** gemini / gemini-4-neon (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 1:** private TLS and process memory limits, owner session isolation, multi-operation approvals, revision binding, live discovery, handoff and popup guard, test routing and guide index.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | The response rules reintroduced editing response paths on the approval page. | upheld | The paths come from the proposed operation. The owner reviews them with the rest of the proposal. |
| Mechanics | blocking | Shared-UID requests had no distinct admission and authorization rules. | upheld | Hub durably admits normal app requests. Broker treats local requests as untrusted and independently locks credential entry and approvals to the owner. |
| Mechanics | blocking | Administrator installation could execute agent-editable checkout code. | upheld | Install and upgrade only from a reviewed source staged in protected ownership. |
| Mechanics | major | Archive and retraction could close a request while broker cancellation was unconfirmed. | upheld | Use persistent cancellation intents and a confirmed terminal broker result before closing. |
| Mechanics | major | Lost registration could orphan a broker request across a handoff. | upheld | Durable hub admissions and idempotent instance-bound broker operations. |
| Mechanics | major | A key could authorize more operations than the paste screen showed. | upheld | Show every approved operation and validate an optional highlighted trigger. |
| Mechanics | major | A stale proposal could replace a new revision. | upheld | Compare the proposal's base revision at approval under the tool lock. |
| Mechanics | major | Empty projects lacked the MCP bridge on startup. | upheld | Attach a machine-defined entry independent of scripts and approvals. Reserve its name. |
| Mechanics | major | The New thread composer could persist a key as draft, context or title. | upheld | Guard draft, initial message and attachment-derived title at browser and hub entry points. |
| Mechanics | minor | The response path wording asked the owner to edit an immutable proposal. | upheld | The response path text was corrected for the matching intent finding. |

### Round 3 — 2026-12-05

**Lanes:** gemini / gemini-4-neon (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 2:** trusted administrator installation source, owner authorization independent of app admission, registration and cancellation recovery, full operation scope on entry, stale proposal rejection, fixed bridge attachment and New thread prevention.

The intent check reported no findings.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | A lost receipt before card publication can duplicate an admission. | upheld | Store the spool delivery ID and admission atomically. Replay resumes the original admission. |
| Mechanics | major | The retry and cancellation windows did not end together. | upheld | Enforce a single deadline from hub admission, including late first arrivals, and define safe retirement and clock bounds. |
| Mechanics | major | A pending proposal could undo an owner's disable action. | upheld | Disable advances the tool revision and invalidates pending proposals, requests and grants. Re-enable explicitly. |
| Mechanics | major | Saved-idea edits could persist a recognized key and deliver it later. | upheld | Guard title and context edits in the browser and at the write route. |

### Round 4 — 2026-12-05

**Lanes:** gemini / gemini-4-neon (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 3:** persistent replay identity before registration, one deadline with safe retirement, disable invalidation and saved-idea edit guard.

The intent check reported no findings.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | Archive and handoff could unblock before safe retirement. | upheld | Keep both blocked until one of the same terminal or safe-retirement conditions. |
| Mechanics | major | A delayed success could outlive the hub's retirement of a request. | upheld | Keep a recoverable status-only receipt. Reconcile history and notify once when the originating thread is eligible. |
| Mechanics | major | Direct registrations lacked a lifetime. | upheld | Require and cap a valid deadline at the broker for every registration. |
| Mechanics | major | A disable before first registration could leave a request retrying. | upheld | Make a wrong or disabled first revision terminal for that admission. |
| Mechanics | major | A free-text card answer could save a recognized secret. | upheld | Guard inputs and the hub press path before saving or delivery. |

### Round 5 — 2026-12-05

**Lanes:** gemini / gemini-4-neon (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 4:** unified terminal and retirement gate, late success receipts, bound on direct request lifetime, terminal stale admission and free-text card guard.

The intent check reported no findings.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | Health failure could leave an unsent request blocking archive and handoff. | upheld | Save a pre-dispatch state and a separate dispatch marker. Pre-dispatch failures close locally. |
| Mechanics | major | In-place import can preserve the thread ID while replacing the run. | upheld | Bind notices to a local run ID and change it on import advance. |
| Mechanics | major | A waiting lead did not receive confirmed unsuccessful outcomes. | upheld | Enqueue one status-only notice per confirmed admission outcome. |
| Mechanics | blocking | Non-answer card presses could persist or forward a supplied value. | upheld | Check all client-supplied values before storage and queueing, or derive from trusted card data. |

### Round 6 — 2026-12-05

**Lanes:** gemini / gemini-4-neon (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 5:** pre-dispatch closure, originating run identity, one confirmed outcome notice, and credential checks for every persisted card-press value.

The intent check reported no findings.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | blocking | A structured press value could carry a key in a nested field. | upheld | Reject browser values beyond string, null or absent before mutation. |
| Mechanics | major | A first spool delivery after import could be assigned to the new run. | upheld | Bind first admission to the authenticated originating session's recorded run. |
| Mechanics | major | In-place import could withdraw a card while its code was live. | upheld | Use the shared quiet gate for both export and import advance. |
| Mechanics | major | Archive or handoff could race the pre-dispatch health check. | upheld | Include pre-dispatch in the gate and recheck under lock before recording dispatch. |
| Mechanics | major | A stale replacement confirmation could replace a newly supplied key. | upheld | Compare the exact displayed grant ID and handle idempotent retries before comparison. |

### Round 7 — 2026-12-05

**Lanes:** gemini / gemini-4-neon (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 6:** scoped first delivery after handoff, pre-dispatch and import guards, comparison to the active grant on replacement, typed card-press values.

The intent check reported no findings.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | A successful empty API response could be treated as a write failure. | upheld | Confirm success for HTTP 204 and distinguish withheld data and unknown upstream outcomes. |
| Mechanics | minor | A confirmed status could arrive while the lead is stopped. | upheld | Persist the pending notice for that run and continue delivery on restart. |
| Mechanics | minor | Replacement fixtures did not cover retry after a later grant. | upheld | Replay a lost-response submission after another key has been installed. |

### Round 8 — 2026-12-05

**Lanes:** gemini / gemini-4-neon (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 7:** status-only success for empty API responses, recoverable notices when the lead is stopped, and a replacement retry fixture.

The intent check reported no findings.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | Losing the response body could mask a known final HTTP outcome. | upheld | Preserve final HTTP status in both tool interfaces and report missing data separately. |
| Mechanics | major | Different submissions sharing a request code could be mistaken for retries. | upheld | Bind each rendered confirmation to a distinct attempt ID and exact grant state. |
| Mechanics | minor | Post-expiry recovery could be confused with accepting a new key. | upheld | Keep an authenticated status-only receipt lookup and leave the installation deadline in place. |

### Round 9 — 2026-12-05

**Lanes:** gemini / gemini-4-neon (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 8:** final HTTP status takes precedence over missing body data, per-form submission identity, and status-only recovery after expiry.

The intent check reported no findings.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | A fresh browser session could not find the receipt after losing its attempt ID. | upheld | List retained status-only receipts for the authenticated owner. |
| Mechanics | major | An old Remove control could clear a newer grant. | upheld | Compare the displayed grant ID under the same tool lock before removal. |
| Mechanics | minor | The new card contract could fail a protocol test absent from targeted verification. | upheld | Update the expected kind list and name the test in the Spec. |

### Round 10 — 2026-12-05

**Lanes:** gemini / gemini-4-neon (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 9:** owner receipt discovery after reload, removal bound to the visible grant, and card protocol test coverage.

The intent check reported no findings.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | A stale Disable control could revoke a newer revision. | upheld | Compare against the displayed revision and refresh instead of mutating when it differs. |

### Round 11 — 2026-12-05

**Lanes:** gemini / gemini-4-neon (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 10:** compare the tool revision shown to the owner before applying Disable.

The intent check reported no findings.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | An allowed clock offset could cause a valid deadline to fail the broker's limit. | upheld | Convert once from the measured offset bracket and use immutable deadlines in each clock domain. |
| Mechanics | major | Unconfirmed retirement could leave a lead waiting after the request closed. | upheld | Send distinct, deduplicated unconfirmed closure and definitive notices when applicable. |

### Round 12 — 2026-12-05

**Lanes:** gemini / gemini-4-neon (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 11:** translate the immutable request deadline between clock domains, and send an unconfirmed closure notice without suppressing a later definitive outcome.

The intent check reported no findings.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | Offline retirement had no reliable evidence that the broker stopped accepting the code. | upheld | Require broker evidence for closure after dispatch. An outage past the hub deadline keeps the existing lifecycle gate closed. |
| Mechanics | major | A restart after a lost receipt could close the request without waking the lead. | upheld | Save an unconfirmed closure notice when a restart confirms the request is gone without establishing its submission outcome. |
| Mechanics | major | A private notice in a stopped lead's queue could keep blocking handoff after closure. | upheld | Ignore only private status notices for stopped leads in the shared quiet check and keep those notices out of successor runs. |

### Round 13 — 2026-12-05

**Lanes:** gemini / gemini-4-neon (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 12:** require broker confirmation to close a dispatched request, notify the originating lead when a restart leaves supply unconfirmed, and keep undelivered private notices for stopped leads from blocking handoff.

The intent check reported no findings.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | The quiet-check exception could miss leads recorded as ended after an ordinary exit. | upheld | Define eligibility by liveness and pending start. Test both explicit stop and ordinary exit with a private notice still queued. |
| Mechanics | minor | Import could hide the private-request reconnection reason behind a generic busy or unreachable error. | upheld | Surface the request-specific reason in import when advance is blocked or the tool machine cannot be reached to inspect an unresolved dispatch. |

### Round 14 — 2026-12-05

**Lanes:** gemini / gemini-4-neon (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 13:** split custom handoff reconnect messages and the exception for private notices queued to ended leads into a follow-up. Keep broker-confirmed closure, the existing quiet check and run-local notices.

The intent check reported no findings.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | minor | A hub restart after the machine accepts a notice could deliver it twice. | upheld | Persist the machine submission ID in the queued entry before the first send and exercise replay after a hub restart. |
| Mechanics | minor | Import checks did not exercise opening an existing thread while advance is blocked. | upheld | Test older and same-head imports with an unresolved request. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|
| T1 | Broker authorization, state and HTTPS invocation (tricky) | secret-helper Python runtime and unit tests | Standard / gemini / gemini-4-hydrogen | wc-a4102d8f545b-worker-9 | Broker Python tests | done |
| T2 | Protected installation and service lifecycle (tricky) | secret-helper installer, systemd, admin docs and installer fixtures | Standard / gemini / gemini-4-hydrogen | wc-a4102d8f545b-worker-7 | Installer fixture | done |
| T3 | Machine transport and private CLI/MCP (tricky) | machine/, viewer/app/tool-cli.js and wc.js | Standard / gemini / gemini-4-hydrogen | wc-a4102d8f545b-worker-10 | Machine private tools and existing tool checks | done |
| T4 | Hub card, admission, queue, handoff and ingress (tricky) | viewer/app/ except tool-cli.js and wc.js, hub unit fixtures | Standard / gemini / gemini-4-hydrogen | wc-a4102d8f545b-worker-11 | Hub private card, receipts and chat checks | done |
| T5 | Thread card and composer safeguards | viewer/pages/, browser thread fixture | Standard / gemini / gemini-4-hydrogen | wc-a4102d8f545b-worker-3 | Browser private card fixture | done |
| T6 | Private owner screens | secret-helper/web/, browser owner fixture | Standard / gemini / gemini-4-hydrogen | wc-a4102d8f545b-worker-8 | Browser private owner fixture | done |
| T7 | Rules, test routing, guides and integrated checks | test-support/, root routers, protocol/, docs/guide/, protocol and integration fixtures | Sub-lead / gpt / gpt-6.2-sol | wc-a4102d8f545b-sub-lead | Test routing, protocol checks and integrated fixtures | done |
| T8 | Clear idle expired keys and report blocked destination (tricky) | secret-helper broker runtime and Python tests | Standard / gemini / gemini-4-hydrogen | wc-a4102d8f545b-worker-12 | Broker Python tests | done |
| T9 | Match thread warning and request screens (tricky) | Thread rendering, private card metadata relay and Firefox routing | Standard / gemini / gemini-4-hydrogen | wc-a4102d8f545b-worker-13 | Hub, machine and thread browser fixtures | done |
| T10 | Match private owner screens and removal controls (tricky) | secret-helper/web/ and owner browser spec | Standard / gemini / gemini-4-hydrogen | wc-a4102d8f545b-worker-14 | Chromium and Firefox owner browser fixture | done |
| T11 | Finish v3 thread controls and paused composer (tricky) | Thread page and browser spec | Standard / gemini / gemini-4-hydrogen | wc-a4102d8f545b-worker-15 | Chromium and Firefox thread fixtures | done |
| T12 | Finish v3 owner screen spacing and approval copy (tricky) | secret-helper/web/ and owner browser spec | Standard / gemini / gemini-4-hydrogen | wc-a4102d8f545b-worker-16 | Chromium and Firefox owner fixtures | done |
| T13 | Match mobile card spacing, retain paused drafts and stabilize action test (tricky) | viewer/pages/thread.js, viewer/pages/thread.css and viewer/test/app-private-secret-card.spec.js | Standard / gemini / gemini-4-hydrogen | wc-a4102d8f545b-worker-17 | Chromium and Firefox browser fixtures including dark mode | done |
| T14 | Match waiting card directions and preserve paused draft formatting (tricky) | viewer/pages/thread.js, viewer/pages/thread.css and viewer/test/app-private-secret-card.spec.js | Standard / gemini / gemini-4-hydrogen | wc-a4102d8f545b-worker-18 | Chromium and Firefox with exact geometry and draft fidelity | done |
| T15 | Align desktop owner overview and review spacing to v3 (tricky) | secret-helper/web/ and viewer/test/private-secret-owner.spec.js | Standard / gemini / gemini-4-hydrogen | wc-a4102d8f545b-worker-19 | Chromium and Firefox owner browser fixtures and measured v3 comparison | done |
| T16 | Wrap long operation metadata in private destination approvals (tricky) | secret-helper/web/ and viewer/test/private-secret-owner.spec.js | Standard / gemini / gemini-4-hydrogen | wc-a4102d8f545b-worker-20 | Chromium and Firefox plus the isolated real broker metadata reproduction | done |
| T17 | Keep headings and actions inside narrow desktop owner panels (tricky) | secret-helper/web/entry.css and viewer/test/private-secret-owner.spec.js | Standard / gemini / gemini-4-hydrogen | wc-a4102d8f545b-worker-21 | Chromium and Firefox layout probe across the desktop breakpoint | done |
| T18 | Fix handoff convergence and retraction fixture assertions (tricky) | viewer/test/app-handoff-ops.test.js and viewer/test/app-hub.test.js | Standard / gemini / gemini-4-hydrogen | wc-a4102d8f545b-worker-22 | handoff, hub, and Round 14 Node fixtures | done |
| T19 | Keep private MCP launch independent of project-tool status (tricky) | machine/service.js and affected machine tests | Standard / gemini / gemini-4-hydrogen | wc-a4102d8f545b-worker-23 | project tools state, multi-repo, Windows forwarding and private-tool Node fixtures | done |
| T20 | Reserve Codex launch capacity for the machine MCP bridge (tricky) | Codex connector, private bridge metadata and affected launch fixtures | Standard / gemini / gemini-4-hydrogen | wc-a4102d8f545b-worker-24 | Codex override budgets, actual generated launch and private tool discovery fixtures | done |

## Log

- Presented four v3 mockups covering the trusted bookmark and request code, owner sign-in and destination approval, key entry and removal, active and expired status, and chat warnings. They distinguish the one-hour request window from the eight-hour key lifetime.
- macOS portability check. The Linux precedent uses a root-owned systemd service and Unix socket for the private page (`sudo-helper/install.sh:44-66`). The existing Mac installer and CI cover user-domain LaunchAgents (`install.sh:375-409`, `.github/workflows/macos.yml:32-41`, `test-support/macos/check.sh:33-35`). The [Tailscale Serve requirements](https://tailscale.com/docs/features/tailscale-serve#limitations) document root requirements and macOS variant limits. A restricted Mac Unix-socket setup was not verified live.
- The [Tailscale Serve identity headers](https://tailscale.com/docs/features/tailscale-serve#identity-headers) identify the requesting tailnet user. They do not establish that the requester is the human owner when the agent runs on a machine logged into that account. [WebAuthn assertion verification](https://www.w3.org/TR/webauthn-3/#sctn-verifying-assertion) includes the expected origin, challenge and user verification. Enrollment, library choice, socket ownership, and a real Tailscale run still need a concrete test plan.
- Ready check passed. The hub and machine service answered, the reviewer starts passed the app version gate, the GPT and Gemini sessions reached Ready, and Codex preflight confirmed a fresh token.
- 2026-12-05 — T1 retry at Standard. Review found an idle timer in place of a whole-operation deadline, known status lost on redirect, and incomplete response echo checks.
- 2026-12-05 — T2 retry at Standard. Installer review found incomplete trusted source checking and an assertion pattern that let refusal cases pass without checking their exit status.
- 2026-12-05 — T6 retry at Standard. The first browser suite used different grant and receipt fields from the broker, and the active-key controls fell below the approved screen.
- 2026-12-05 — Choice: T5, composer warning. The request action preserves surrounding text and adds a prompt for private entry.
- 2026-12-05 — Choice: T5, exposure warning. Browser warnings have a local dismiss action and leave tool selection to the lead.
- 2026-12-05 — Choice: T5, credential guard. Recognized documentation placeholders and repeated-character examples pass draft safeguards.
- 2026-12-05 — T5 accepted (band: self). Independent Chromium run passed all five browser cases. The approved card layout sits within the existing thread chrome and theme. Real hub display metadata and Talk about it are checked in T7.
- 2026-12-05 — T3 retry at Standard. The first CLI and MCP fixtures used a different final-status schema and a shorter deadline than the broker.
- 2026-12-05 — T4 retry at Standard. Review found an outcome push route without original broker evidence and handoff fixture coverage that stopped at the quiet helper.
- 2026-12-05 — Choice: T1, broker limits. The broker uses a 15-second operation deadline, 1 MiB response cap, and bounded pending state.
- 2026-12-05 — Choice: T1, owner sessions. The owner sign-in uses scrypt with a generation marker, a 15-minute idle timeout and a one-hour absolute timeout.
- 2026-12-05 — Choice: T2, Linux setup. The dedicated listener uses port 8446 by default. The installer checks the Tailscale operator and permitted certificate UID.
- 2026-12-05 — Choice: T3, tool output. The CLI prints structured outcomes and uses distinct exit codes for known upstream errors and unknown outcomes. Client transport bounds leave time and space for the broker to return its final result.
- 2026-12-05 — Choice: T4, polling. The hub reconciles private requests on an independent three-second timer and backs off status rechecks on unconfirmed closure.
- 2026-12-05 — Choice: T6, owner layouts. The review shows an explicit HTTPS port. The mobile page places the active key near entry and the desktop page shows management controls side by side.
- 2026-12-05 — T1 accepted (band: self). Ran the broker suite, reviewed isolated HTTPS failure and response handling, and integrated terminal status metadata.
- 2026-12-05 — T2 accepted (band: self). Ran the installer fixture and statically checked the rendered systemd units. The integrated configuration names the bound interface, installs one atomic TLS bundle and orders closure against the actual hibernation services.
- 2026-12-05 — T3 accepted (band: self). The targeted machine run passed 60 tests and the isolated real-services integration exercised the actual CLI and broker wire.
- 2026-12-05 — T4 accepted (band: self). The independent worker-branch run passed 119 tests including real HTTP handoff imports and notice replay. The integrated check preserves the ordinary busy response and omits grant availability from late historical notices.
- 2026-12-05 — T6 accepted (band: self). Both layouts matched the approved screen layout in browser fixtures using the broker response fields. The combined Chromium run passed nine private-entry and thread cases.
- 2026-12-05 — T7 accepted (band: self). The real lead CLI, hub, machine and isolated TLS broker completed private entry. An already-running MCP bridge discovered the approval and used the same grant for a second operation. The fixture checked key absence in hub and machine state, denied credential-bearing attachment names, and used dummy keys throughout.
- 2026-12-05 — Verification attempt 1 produced seven ordinary-path, mockup or repo-law gaps. Dispatched T8–T10. The full suite waits for verifier acceptance.
- 2026-12-05 — Integration review found that a projected non-finite number or enlarged JSON could be rejected by the machine after the broker already knew the HTTP status. Added broker-side refusal of those result bodies while retaining the HTTP status.
- 2026-12-05 — Choice: T8, housekeeping. A one-second broker sweep clears idle grants and aborts possible in-flight use without touching receipts.
- 2026-12-05 — Choice: T10, owner overview. The sign-in panel reports the authenticated state, and recent submissions appear below the v3 approval and removal panels.
- 2026-12-05 — T8 accepted (band: self). The independent broker run passed 36 cases, including idle expiry and real broker refusal metadata.
- 2026-12-05 — T10 accepted (band: self). The owner browser test passed independently, and the worker also passed both browsers with the Firefox spec listed. The integrated run checks both browsers together.
- 2026-12-06 — Choice: T9, replacement correlation. The newest confirmed, explicitly marked waiting request can sit inside the immediately preceding exposed-message warning. Dismissing the warning restores the ordinary request card.
- 2026-12-06 — T9 accepted (band: self). The independent unit run passed 78 tests. Chromium and Firefox fit the warning, all request states and the owner controls in the approved layouts.
- 2026-12-06 — Integrated remediation validation passed. The installed contract fixture returned the real blocked destination from the broker. The combined hub and machine run passed 192 tests, broker housekeeping passed 36, and the combined browser run passed 20.
- 2026-12-06 — Verification attempt 2 passed all functional and repo-law remediation. One verifier found four remaining differences in the approved screen comparisons. T11 and T12 cover those differences. The full suite still waits for verifier acceptance.
- 2026-12-06 — T11 accepted (band: self, tricky): 12 Chromium and Firefox checks passed. Private request actions use a second mobile row. The export reason remains in the ordinary menu. The warning names the lead and the main composer pauses with a scrubbed draft.
- 2026-12-06 — T12 accepted (band: self, tricky): eight Chromium and Firefox checks passed. Owners can see the approval gate in the overview. The mobile form starts at the v3 position, and the desktop controls leave room for the next section.
- 2026-12-06 — Verification attempt 3 confirmed the previous issues were corrected. T13 covers three new gaps in mobile spacing, draft edits during pause and Firefox request timing. Both verifiers confirmed functional Round 14 behavior.
- 2026-12-06 — T13 accepted (band: self, tricky): both default and dark-theme Chromium and Firefox runs passed 14 tests. Adjacent mobile private cards use 10 px gaps. A companion record preserves the paused composer without changing ordinary draft storage. A parsed browser response now gates the action assertions.
- 2026-12-06 — Verification attempt 4 confirmed both mobile gaps measure 10 px and the safe text, reload and action-timing checks passed. GPT measured the waiting card shorter than v3 and found paused draft whitespace and repetition lost. T14 covers the remaining height issue and the new formatting regression.
- 2026-12-06 — T14 accepted (band: self, tricky): normal and dark browser runs each passed 14 tests. Waiting card height measured 374.0 px in Chromium and 374.1 px in Firefox, matching v3 with three direction lines. Resumed draft fixtures preserve indented and repeated safe text.
- 2026-12-06 — Verification attempt 5 confirmed the waiting card, draft fidelity, action timing and Round 14 results. T15 covers the measured desktop proportions while preserving the passed panel order, viewport fit and required controls.
- 2026-12-06 — T15 accepted (band: self, tricky): both browsers measured the desktop paste form at y=401–554 and the three owner panels at y=598–795, within 4 px of v3. Collapsed operation summaries use inline disclosure. The proposal and tool lists scroll as needed, and the related owner checks passed in default and dark browser runs.
- 2026-12-06 — Verification attempt 6 accepted the v3 desktop proportions. T16 covers new horizontal overflow in the desktop approval panel for long broker-validated operations.
- 2026-12-06 — T16 accepted (band: self, tricky): long paths and IDs wrap in owner approval while preserving their full text. Both browsers measured zero horizontal scroll in the real broker reproduction. The new browser test covers collapsed and expanded metadata at desktop, tablet and mobile widths and exercises approval and rejection.
- 2026-12-06 — Verification attempt 7 accepted the long-operation wrapping and approved views. T17 addresses a new overlap between desktop panel headings and their secondary controls at the 720 px breakpoint.
- 2026-12-06 — T17 accepted (band: self, tricky): Chromium and Firefox contain each 720 px header and its secondary control. The isolated broker probe passed, and Refresh stayed functional with short and long review content.
- 2026-12-06 — Verification attempt 8 passed both readers. The completed full run found eight branch test failures across handoff fixture assertions, retraction wording and machine project tools, plus two browser failures reproduced at the comparison commit. T18 and T19 cover the four branch gaps. The first runner exited before its summary, so the command was repeated on the same commit.
- 2026-12-06 — T18 accepted (band: self, tricky): the handoff fixture verifies that advance creates a new local run, clears old notice keys and keeps the new run ID stable after a finalization fault. It normalizes the generated UUID only between independent test runs. The retraction test checks the exact updated kind list. Worker Node runs passed 180 and 48 tests.
- 2026-12-06 — T19 accepted (band: self, tricky): connector launch still receives the Linux machine bridge. Project-tool reporting receives only folder project extras, preserving ownership and the reset and warning rules. The updated real launch assertions preserve Windows tool eligibility and confirm the reserved bridge remains available after a project reset. All 80 targeted tests passed.
- 2026-12-06 — Verification attempt 9 passed the required full-run retry files. T20 covers a distinct case where a valid near-limit Codex project config could prevent the machine bridge from starting.
- 2026-12-06 — T20 accepted (band: self, tricky): Codex gives the trusted machine bridge 8 KiB of separate headroom under a 112 KiB combined quoted argument bound. Project and folder overrides retain their existing 64 KiB budget and warnings. The near-limit and over-limit launch fixtures and real broker integration passed.
