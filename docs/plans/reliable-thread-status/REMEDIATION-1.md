# Remediation 1 — reliable-thread-status

Checked commit: `9a070026dd6bcfaecb79d9b1abf4cbdb7e646120`

## Verifier gaps

- GAP: §4 Thread sidebar (`viewer/pages/threads.js`), regression — the assistant and project-lead rows no longer show how many cards need you. They used to read `1 needs you` and now read only `needs you`. The new code turns the count into the true/false `t.status.needs_you`, which has no count, and now that `/features` is no longer fetched the old count map is always empty. The spec asked only to read `needs_you` from `t.status`, not to drop the count, and two existing browser specs now fail that pass on main — `viewer/pages/threads.js:132` (`const n = t ? (t.status ? t.status.needs_you : waiting[t.id]) : 0;`) and `:141` (`(typeof n === 'number' ? n + ' ' : '') + 'needs you'`). Running `npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-assistant.spec.js viewer/test/app-project-lead.spec.js --project=chromium` gives exit 1 with 3 failed and 21 passed: `app-assistant.spec.js:134` (line 158 `Expected: "1 needs you" / Received: "needs you"`) and `app-project-lead.spec.js:47` on both phone and desktop (line 65, same message). The same command on main `1954d23b6` gives exit 0 with 24 passed.

## Tasks

### Task R1-1: Restore `needs_count` on canonical thread status and conversation rows

- **Files owned:**
  - `viewer/app/status.js`
  - `viewer/pages/threads.js`
  - `viewer/app/API.md`
  - `viewer/test/app-status.test.js`
- **What to change:**
  1. In `viewer/app/status.js` (`resolveThreadStatus`):
     - Compute `const needs_count = collectNeeds(thread).length;` and `const needs_you = needs_count > 0;`.
     - Include `needs_count` in both return objects (the early return for `special(thread) || thread.package || (thread.stub && !(thread.sessions || []).length)` and the normal return at the bottom).
     - Keep `needs_you` as a boolean so all existing callers and tests stay intact.
  2. In `viewer/pages/threads.js` (`conversationRow`, line 132):
     - Change:
       ```js
       const n = t ? (t.status ? t.status.needs_you : waiting[t.id]) : 0;
       ```
       to:
       ```js
       const n = t ? (t.status ? (typeof t.status.needs_count === 'number' ? t.status.needs_count : t.status.needs_you) : waiting[t.id]) : 0;
       ```
     - Keep line 141 `(typeof n === 'number' ? n + ' ' : '') + 'needs you'` so `needs_count: 1` renders `'1 needs you'`, `needs_count: 0` omits the badge and amber dot, and a mocked `t.status` without `needs_count` still falls back to `t.status.needs_you`.
     - Do **not** re-add `/features` polling to `threads.js` and do **not** touch unrelated sidebar code.
  3. In `viewer/app/API.md` (line 178):
     - Update the documented `status` shape to include `needs_count`:
       `status: {key, label, group, tone, needs_you, needs_count, working, merged, done, plan_status}`.
  4. In `viewer/test/app-status.test.js`:
     - Add assertions verifying `resolveThreadStatus` returns accurate `needs_count` (0 when none, exact count for multiple open needs cards, excluding `merged` cards, and for `assistant` / `project_lead` special threads).
- **Validation commands:**
  - `node --test viewer/test/app-status.test.js viewer/test/app-thread-list.test.js viewer/test/app-hub.test.js viewer/test/assistant.test.js`
  - `npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-assistant.spec.js viewer/test/app-project-lead.spec.js --project=chromium`
  - `npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-threads.spec.js -g "canonical status" --project=chromium`
