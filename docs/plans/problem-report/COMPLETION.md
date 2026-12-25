---
slug: problem-report
date: 2026-12-24
implemented-by: gpt-6-luna (Light), gpt-6.1-terra (Standard), gpt-6.2-sol (Heavy); lead claude opus
verified-by:
  - round: 1
    lane: gemini
    checks: gpt
    commit: 192d2696d
    verdict: "FAIL"
  - round: 2
    lane: claude
    checks: gpt
    commit: ff89ceedd
    verdict: "FAIL"
  - round: 3
    lane: claude
    checks: gpt
    commit: 16607a4df
    verdict: "FAIL"
  - round: 4
    lane: claude
    checks: gpt
    commit: df1a33a3e
    verdict: "FAIL"
  - round: 5
    lane: claude
    checks: gpt
    commit: b2bc38a7a
    verdict: "FAIL"
  - round: 6
    lane: claude
    checks: gpt
    commit: 17ee92553
    verdict: "FAIL"
  - round: 7
    lane: claude
    checks: gpt
    commit: 4755db956
    verdict: "FAIL (whole plan checked; only filter gaps g17 and g18)"
  - round: 8
    lane: claude
    checks: gpt
    commit: c18f49462
    verdict: "FAIL"
  - round: 9
    lane: claude
    checks: gpt
    commit: 30eb1c193
    verdict: "FAIL"
  - round: 10
    lane: claude
    checks: gpt
    commit: f78b3e8fd
    verdict: "FAIL as reported; counts as passed since the lead accepted g22 to g25 as rare paths"
  - round: 11
    lane: claude
    checks: gpt
    commit: 1c427f6d2
    verdict: "FAIL (g26 only)"
  - round: 12
    lane: claude
    checks: gpt
    commit: 5fb3aadd5
    verdict: "PASS"
---

# Completion Report — Report a problem

Written for a hostile reviewer: every claim checkable, no claim without evidence.

## Spec coverage

Tests named "node" are in `viewer/test/problem-report.test.js`, "browser" in `viewer/test/problem-report.spec.js`,
"filter" in `viewer/test/report-filter.test.js` and "machine" in `machine/test/report-logs.test.js`.

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| S1 Where it opens | this run | `viewer/pages/thread.js:1855`, `viewer/pages/settings.js:3856` | browser: "archived and stub threads offer report; assistant does not", both "real hub" entry cases |
| S2 Report screen | this run | `viewer/pages/problem-report.js:326` (open), `:194` (focus kept inside), `:208` (body), `:281` (footer), `viewer/pages/problem-report.css` | browser: focus, Esc, Tab, backdrop, draft and switch cases; pictures of T10 and T6 against the mockups |
| S3 Gathering | this run | `viewer/pages/problem-report.js:130` | browser: "saving waits for pending base, note and chat", "Try again keeps focus in the dialog" |
| S4 Preview | this run | `viewer/pages/problem-report.js:32`, `:49` | browser: "real hub: a thread report ..." compares preview, file and clipboard |
| S5 Saving | this run | `viewer/pages/problem-report.js:281-323` | browser: the same case, "copy fallback ...", "copy uses selected textarea when clipboard is unavailable" |
| S6 What the report holds | this run | `viewer/app/problem-report.js:14`, `:25`, `:252`, `:257`, `:295`, `:366`, `:224` (code blocks left out of chat); `viewer/app/history.js:25` | node tests 1, 2, 11, 12, 19, 20, T11 cases and "chat leaves code blocks out ..."; `viewer/test/app-session-history.test.js` |
| S7 Logs and saved keys, machine side | this run | `machine/lib/report-logs.js:91`, `machine/lib/key-redact.js:66`, `machine/lib/project-keys.js:66`, `machine/service.js:8080` | machine tests (16) |
| S7 Hub side | this run | `viewer/app/problem-report.js:131`, `:157`, `:185`, `:295`; the filter places the markers | node tests 3, 5, 8, 9, 10, 13, 17, 18 |
| S8 Missing logs, unchecked machines | this run | `viewer/app/problem-report.js:295`, `viewer/pages/problem-report.js:25`, `:63` | node tests 4, 6, 7; browser: "real hub: a machine that does not answer ...", "real hub: chat is refused ..." |
| S9 Browser errors | this run | `viewer/pages/browser-errors.js:12`, `:23`, `:28`; loaded by all ten `viewer/pages/*.html` | browser: "real hub: a real browser error reaches the report", "serialized error payload keeps newest within 128 KiB" |
| S10 Filter | this run | `viewer/app/report-filter.js:428`, `:153`, `:41` (inline code) | filter tests (637), one table row per rule, order and exemption |
| S10 Where known values come from | this run | `viewer/app/problem-report.js:56`, `viewer/server.js:2190`, `viewer/app/hub.js:25` | node tests 16, 17, 23, 24 and the hub token cases |
| S11 Hub route | this run | `viewer/app/routes.js:97-150`, `:158` | node tests 14, 15, 21, 22, 23, 24 |
| Documentation | this run | `docs/guide/threads.md:12`, `docs/guide/README.md:21`, `docs/guide/settings.md:5`, `viewer/AGENTS.md`, `machine/AGENTS.md:90`, `viewer/app/API.md:12`, `machine/API.md:10`, `test-support/test-map.json` | own recount of all 1,418 guide source references; test-support suite (130) |

### Check Once Built

| # | Result | Evidence |
|---|--------|----------|
| C1 | holds | node: "5: trickling response exceeds the wall clock limit" (a real local server that keeps sending), "4, 6 and 7: missing log causes distinguish remote 404 from local errors and 503" (the local error carries status 404 and still counts as unreachable) |
| C2 | holds | browser: "real hub: focus returns to the live menu item after a redraw" (the page's own polling redraws the header), and the stubbed cases for the menu open and closed |
| C3 | holds | node: "8: slow log machine spends only its own budget; healthy machines check all texts" |

## Deviations from plan

- The Spec's test commands for Node files were corrected to `test/<file>`; the `viewer/test/<file>` form does not run.
- `dropped` from a machine is a minimum, because `journalctl` can hold more than the line cap. The report always says "At least N lines were left out" (lead's decision).
- The hub's sign-in token lives in `viewer/server.js`, not in the hub. The server hands the hub a function that returns the active token, and the one on disk when it differs. The report fails without an active token (lead's decision).
- `viewer/app/routes.js` checks a thread through one shared function for the thread routes and the report route. It reads the record once, as before.
- An unregistered machine of a thread is shown as unreachable, without a machine number.

## Routers

`viewer/AGENTS.md` lists the filter, the report module, the page files and their tests. `machine/AGENTS.md` lists the log reader. No ownership moved.

## Validation evidence

On commit a708eb766, all exit 0:

```text
npm --prefix viewer test -- test/report-filter.test.js test/problem-report.test.js test/app-session-history.test.js
# tests 258   # pass 258   # fail 0   # skipped 0

node --test machine/test/report-logs.test.js
# tests 16    # pass 16    # fail 0   # skipped 0

npm --prefix viewer run test:browser -- viewer/test/problem-report.spec.js viewer/test/app-thread-header-menu.spec.js viewer/test/app-settings.spec.js
  1 skipped
  284 passed (2.5m)

node test-support/supervised-run.js --timeout-ms 600000 --label test-support -- node --test test-support/test/*.test.js   (on a7d802031)
# tests 130   # pass 130   # fail 0

npm --prefix viewer test -- test/problem-report.test.js test/report-filter.test.js test/app-session-history.test.js test/server.test.js   (on e1a777d7d)
# tests 309   # pass 309   # fail 0
```

The one skipped browser case is in the existing header menu or Settings specs, not in this feature's.

### Full run and later checks

The full run passed on 5fb3aadd54d3c835592ad95fe31740971c536297, the commit attempt 12 passed. No failure needed comparing with main.

```
bash test-support/full-run.sh <log-dir>
commit 5fb3aadd54d3c835592ad95fe31740971c536297
suite viewer-browser exit 0 seconds 0
suite viewer-node exit 0 seconds 11
suite machine exit 0 seconds 1
suite test-support exit 0 seconds 46
suite sensitivity exit 0 seconds 0
suite codex exit 0 seconds 0
suite install exit 0 seconds 0
suite sudo-helper exit 0 seconds 1
suite secret-helper exit 0 seconds 0
```

- The run used the project's test cache, as it does by default, so most results are earlier passes the cache found still valid for this code. Run fresh: 1 of 209 viewer-node files and 2 of 10 test-support files. From the cache: all 82 viewer-browser files, all 135 machine files, and the other suites whole.
- `app-mockups.spec.js:1276` did not fail in this run, but its file came from the cache, so this run says nothing new about it. It failed once in Firefox during this build, on 9da795042 (see the entry on it below). It was not reproduced on the comparison commit, so it is not shown to be on main already. It may fail again now and then.
- Commits after 5fb3aadd5 change plan files only.

## Known gaps / residual risks

- Accepted Risks in PLAN.md: with a machine offline, an unusual-looking key saved only on it can stay in a report; the screen and the file say so.
- The filter knows the forms listed in S10. Forms outside it, such as `my password is x` in plain prose, stay unless the value matches another rule; the ones known are in PLAN.md Accepted Risks. The dialog tells people to read the report first.
- A line whose secret spans lines is caught by the hub's own rules, but a saved project key that itself holds a line break is only matched inside one log entry.

### Known limits of the filter, in plain words

These can stay in a report. The screen tells people to read it before sharing.

- A password in an ordinary sentence without quotes, such as "my password is x" or "Password - x".
- A label in one place and its value in another: separate name and value fields in JSON, or a value on the line after `password: |` in YAML.
- A password in a code block in your own note. Chat leaves code blocks out altogether, so error output pasted into chat as a code block is missing from the report too.
- A secret in inline code when the label is not directly followed by a colon or an equals sign ("the token for staging:", a heading "Token"), or a plain value on the line below its label.
- Inline code on the line below its label when something else is on that line, unless the line is indented.
- In chat, a code block in a few unusual places: a `~~~` block in a quote that starts on the same line as a list marker, a block that is slightly indented and holds another fence indented further, and a `~~~` block in text with old-style line breaks. The filter still reads what shows.
- A few rarer code forms: Ruby's `||=`, an index written with spaces, an unquoted Bash array key, and a path in `${DIR-/srv/x}`.
- The second word of an unquoted YAML password, and the rest of a password with an apostrophe when a shell prints it.
- Less common commands and files: `docker login -p x`, `redis-cli -a x`, `.netrc` lines, Nodemailer's `pass: 'x'`, SQL Server's `Pwd=x`.
- A password in coloured terminal output, after a type note in source code (`password: str = "x"`), or in the debug output of `curl --trace-ascii` and `wget --debug`.
- With a machine offline, an unusual-looking key that is saved only on that machine; the screen and the report say so.
- The network card name after an IPv6 address; the address itself is removed.

The filter also removes some harmless text: the word after a flag such as `--token`, a cell beside or a column under a name such as Token, and four-part version numbers, which look like addresses. In pasted code, `=== undefined)` after a name such as `row["token"]` loses `undefined)`. In chat, a code block that never closes, or one with backticks in a quote that starts on the same line as a list marker, takes the rest of its message with it.

## Remediation rounds

### Remediation 1 (after attempt 1 on 192d2696d)

The first verifier (Gemini) found three leaks in the filter; see `REMEDIATION-1.md`. Its sandbox had no browser, tmux or git history,
so it could not run the picker or the browser specs. After R2 the filter had 268 tests. The line numbers in the coverage table were refreshed after remediation 2.

| Gap | What was wrong | Fixed by | Now at |
|---|---|---|---|
| g1 structured secret values | The value reader knew quoted strings and one kind of list; anything else was cut at the first space | R1, R2 | `viewer/app/report-filter.js:175` (strings), `:265` (brackets), `:325` (one reader for all keys and headers) |
| g2 `<wheelchair>/` text skipped the filter | The path was protected before any rule ran | R1 | `viewer/app/report-filter.js:498` (kept only for code folders, after secrets, emails and links) |
| g3 `/wheelchair/assets/` inside another path | The exemption did not check where the path starts | R1, R2 | `viewer/app/report-filter.js:66` |
| g4 `%eth0` after an IPv6 address | Rare path, in Accepted Risks | not fixed | |

R2 exists because the sub-lead's own inputs, after R1, still found leaks from the same rules. Still kept on purpose, outside S10: keys such as
`tokens` or `tokenValue`, and program code such as `new Token('...')`. In a block cut off before it closes, text after an empty line stays.

Rerun by the sub-lead on 50a70ca54:

```
npm --prefix viewer test -- test/problem-report.test.js test/report-filter.test.js test/app-session-history.test.js test/server.test.js
# tests 376   # pass 376   # fail 0
node --test machine/test/report-logs.test.js
# tests 16    # pass 16    # fail 0
npm --prefix viewer run test:browser -- viewer/test/problem-report.spec.js
  41 passed (28.9s)
```

### Remediation 2 (after attempt 2 on ff89ceedd)

The second verifier (Claude) found one leak; see `REMEDIATION-2.md`. Its sandbox had no browser, tmux, passwd entry or git history either.

| Gap | What was wrong | Fixed by | Now at |
|---|---|---|---|
| g5 a saved key inside a longer secret | The hub replaced saved keys first, so the secret rules read text where the start of the secret was gone | R3 | `viewer/app/report-filter.js:153` (all secret ranges found on the original text), `:129` (joined and replaced once), `viewer/app/problem-report.js:185` (ranges shifted for joined texts), `viewer/pages/credential-guard.js:104` (its finder exported) |

Three existing assertions changed with the joined rule: a known token directly beside other hex characters is one hex run, so the neighbours go too
(`viewer/test/problem-report.test.js:481`, `:493`, `:495`); a check with brackets around the token was added.

The sub-lead's own picker run on 83970d0a4 found one more break that no verifier could see from its sandbox: `machine/test/name-guard.test.js` failed because
`appDetails` kept its own list of tool names (from T4). It now reads the connector registry (`viewer/app/problem-report.js:39`, commit 076efded0).
On 83970d0a4 the whole hub Node suite (175 files) and the whole browser suite (80 files) passed.

### Checks the sub-lead ran for attempt 3, on 16607a4df

The verifiers' sandboxes have no browser, tmux, passwd entry or git history, so by the lead's decision the sub-lead ran these on the exact commit attempt 3 checks.

| Command | Result |
|---|---|
| viewer-node suite (picked from ff89ceedd) | exit 0, 0 failed (2 files run, 207 from the content cache) |
| viewer-browser suite (picked from ff89ceedd) | exit 0, 0 failed (2 files run, 80 from the content cache) |
| whole machine suite (the picker asked only for `name-guard.test.js`) | exit 0, 0 failed (104 files run, 31 cached) |
| `npm --prefix viewer test -- test/report-filter.test.js test/problem-report.test.js test/app-session-history.test.js test/server.test.js` | exit 0, 426 of 426 passed |
| `npm --prefix viewer run test:browser -- viewer/test/problem-report.spec.js viewer/test/app-thread-header-menu.spec.js viewer/test/app-settings.spec.js` | exit 0, 284 passed, 1 skipped |
| test-support suite | exit 0, 0 failed |
| Pictures of the six screens against their mockups at 390x844 and 1280x800 | match; the menu and Settings keep their existing items, and the footer adds the count of unchecked machines (S8) |

### Remediation 3 (after attempt 3 on 16607a4df)

The third verifier (Claude) found two leaks; see `REMEDIATION-3.md`. The sub-lead then ran 9,315 combinations of private values, surroundings and endings, and R4 fixed the three causes behind them.

| Gap | What was wrong | Fixed by | Now at |
|---|---|---|---|
| g6 quoted header name, unquoted value | A quoted field name was taken as proof of JSON, so the value ended at the first space or comma | R4 | `viewer/app/report-filter.js:244`, `:325` |
| g7 private text after a written-out line break | Each rule decided for itself where a value may start | R4 | `viewer/app/report-filter.js:66` (one owner for the start of a value) |
| (found by the matrix) text glued to a kept path | A kept path ran to the next space, past every later rule | R4 | `viewer/app/report-filter.js:498` |
| (found by the sub-lead) `My\ Folder` and `https:\/\/` | An escaped space or slash ended the path or hid the link | sub-lead, 2f4702baa | `viewer/app/report-filter.js:14` |

The filter's test file now holds the matrix of private values, a matching matrix of text that must survive (commits, UUIDs, code paths with lines, routes, browser versions, times, prose) and one
40-line log with its exact output. All of it runs in a few seconds. Agreed exception: a token shape directly after an underscore.

### Checks the sub-lead ran for attempt 4, on df1a33a3e

| Command | Result |
|---|---|
| picked from 16607a4df: `problem-report.test.js`, `report-filter.test.js`, `machine/test/name-guard.test.js` | exit 0, all run fresh |
| viewer-node suite | exit 0, 0 failed (1 file run, 208 cached) |
| machine suite | exit 0, 0 failed |
| `npm --prefix viewer test -- test/report-filter.test.js test/problem-report.test.js test/app-session-history.test.js test/server.test.js` | exit 0, 539 of 539 passed |
| `npm --prefix viewer run test:browser -- viewer/test/problem-report.spec.js viewer/test/app-thread-header-menu.spec.js viewer/test/app-settings.spec.js` | exit 0, 284 passed, 1 skipped |
| viewer-browser suite | exit 0, 0 failed (2 files run, 80 cached) |
| test-support suite | exit 0, 0 failed |
| Pictures | taken again; no page file changed since the full comparison on 16607a4df; preview and missing-logs screens looked at again |

### Remediation 4 (after attempt 4 on df1a33a3e)

The fourth verifier (Claude) found three leaks; see `REMEDIATION-4.md`. Collin then set the bar for new filter finds (PLAN.md, Decision 13).

| Gap | What was wrong | Fixed by | Now at |
|---|---|---|---|
| g8 IPv6 address with a port | Address and port were judged as one run | R5 | `viewer/app/report-filter.js:539` |
| g9 private text after a written-out quote or angle bracket | The shared start rule listed only control characters | R5 | `viewer/app/report-filter.js:66` |
| g10 path as a shell default, `${ROOT:-/srv/a}` | A path could not start after a `-` | R5 | `viewer/app/report-filter.js:497` |
| (found reviewing R5) `/srv/${USER}/name` cut at the brace | Every `}` or curly apostrophe ended a path, even when the path went on | sub-lead, 0d8657a83 | `viewer/app/report-filter.js:514` |
| (found by the sub-lead) `SECRET_KEY`, `SECRET_ACCESS_KEY`, `SECRET_KEY_BASE`, `PRIVATE_KEY`, `passphrase`, `MYSQL_PWD`, full-width `：` and `＝` | The field list held only the plain words; S10 rule 2 now names these, by the lead's decision | sub-lead, 463d95808 | `viewer/app/report-filter.js:28` |

### Checks the sub-lead ran for attempt 5, on b2bc38a7a

| Command | Result |
|---|---|
| picked from df1a33a3e: `problem-report.test.js`, `report-filter.test.js`, `machine/test/name-guard.test.js` | exit 0, all run fresh |
| viewer-node suite | exit 0, 0 failed (1 file run, 208 cached) |
| machine suite | exit 0 (all 135 files cached) |
| `npm --prefix viewer test -- test/report-filter.test.js test/problem-report.test.js test/app-session-history.test.js test/server.test.js` | exit 0, 670 of 670 passed |
| `npm --prefix viewer run test:browser -- viewer/test/problem-report.spec.js viewer/test/app-thread-header-menu.spec.js viewer/test/app-settings.spec.js` | exit 0, 284 passed, 1 skipped |
| viewer-browser suite | exit 0, 0 failed (2 files run, 80 cached) |
| test-support suite | exit 0, 130 of 130 passed |
| Pictures | taken again; no page file changed since the full comparison on 16607a4df; preview and missing-logs screens looked at again |

### Remediation 5 (after attempt 5 on b2bc38a7a)

The fifth verifier (Claude) found three leaks that meet Decision 13's bar, and four rare ones; see `REMEDIATION-5.md`. The sub-lead then ran real tools with invented values and fixed what survived.

| Gap | What was wrong | Now at |
|---|---|---|
| g11 next field on the same line | The search went on only after the whole unbroken value | `viewer/app/report-filter.js:379` |
| g12 bold labels, names with a space | Only a quote mark could stand between name and sign | `viewer/app/report-filter.js:28`, `:36` |
| g13 short host name | Only the full name was known | `viewer/app/problem-report.js:111` |
| (real output) flags, list items, "is", logins | The rule knew only name, sign, value | `viewer/app/report-filter.js:43`, `:46` |
| (real output) tables | A cell's name is in another cell | `viewer/app/report-filter.js:95` |

### Checks the sub-lead ran for attempt 6, on 17ee92553

| Command | Result |
|---|---|
| picked from b2bc38a7a: `problem-report.test.js`, `report-filter.test.js`, `machine/test/name-guard.test.js` | exit 0, all run fresh |
| viewer-node suite | exit 0, 0 failed (1 file run, 208 cached) |
| machine suite | exit 0 (all 135 files cached) |
| `npm --prefix viewer test -- test/report-filter.test.js test/problem-report.test.js test/app-session-history.test.js test/server.test.js` | exit 0, 716 of 716 passed |
| `npm --prefix viewer run test:browser -- viewer/test/problem-report.spec.js viewer/test/app-thread-header-menu.spec.js viewer/test/app-settings.spec.js` | exit 0, 284 passed, 1 skipped |
| viewer-browser suite | exit 0, 0 failed (2 files run, 80 cached) |
| test-support suite | exit 0, 130 of 130 passed |
| Pictures | taken again, not compared again: no page file changed since the full comparison on 16607a4df |

### Remediation 6 (after attempt 6 on 17ee92553)

The sixth verifier (Claude) found two leaks and a rare path; see `REMEDIATION-6.md`. Collin chose to fix the two and do one last check (PLAN.md, Decision 14).

| Gap | What was wrong | Fixed by | Now at |
|---|---|---|---|
| g14 value in a code block under its label | A value on the next line was followed only when indented | sub-lead | removed in Remediation 9 |
| g15 quoted index, `os.environ["API_TOKEN"] = "x"` | `]` could not stand between name and sign | sub-lead | `viewer/app/report-filter.js:36` |

### Checks the sub-lead ran for attempt 7, on 4755db956

| Command | Result |
|---|---|
| picked from b2bc38a7a: `problem-report.test.js`, `report-filter.test.js`, `machine/test/name-guard.test.js` | exit 0, all run fresh |
| viewer-node suite | exit 0, 0 failed (1 file run, 208 cached) |
| machine suite | exit 0 (all 135 files cached) |
| `npm --prefix viewer test -- test/report-filter.test.js test/problem-report.test.js test/app-session-history.test.js test/server.test.js` | exit 0, 732 of 732 passed |
| `npm --prefix viewer run test:browser -- viewer/test/problem-report.spec.js viewer/test/app-thread-header-menu.spec.js viewer/test/app-settings.spec.js` | exit 0, 284 passed, 1 skipped |
| viewer-browser suite | exit 0, 0 failed (2 files run, 80 cached) |
| test-support suite | exit 0, 130 of 130 passed |
| Pictures | taken again, not compared again: no page file changed since the full comparison on 16607a4df |

### Remediation 7 (after attempt 7 on 4755db956)

**Attempt 7 covered the rest of the plan, on 4755db9562a4cee6e8217bd3a8fb604e5f9558de:** g1 to g15 with fresh inputs, the text that must stay, C1 and C3, and every Spec item outside the filter by reading the code. It found nothing outside the filter. Its sandbox had no browser, so the browser specs, C2 and the pictures rest on the sub-lead's runs. The next attempt is narrow: it checks only the change below.

| Gap | What was wrong | Fixed by | Now at |
|---|---|---|---|
| g17 other code fences below a label | Only three backticks and a simple language word were read as a fence | sub-lead | removed in Remediation 9 |
| g18 two or three backticks on the same line | The first two backticks were read as an empty quoted value | sub-lead | removed in Remediation 9 |

### Checks the sub-lead ran for attempt 8, on c18f49462

| Command | Result |
|---|---|
| picked from 4755db956: `problem-report.test.js`, `report-filter.test.js`, `machine/test/name-guard.test.js` | exit 0, all run fresh |
| viewer-node suite | exit 0, 0 failed (2 files run, 207 cached) |
| machine suite | exit 0 (all 135 files cached) |
| `npm --prefix viewer test -- test/report-filter.test.js test/problem-report.test.js test/app-session-history.test.js test/server.test.js` | exit 0, 749 of 749 passed |
| `npm --prefix viewer run test:browser -- viewer/test/problem-report.spec.js viewer/test/app-thread-header-menu.spec.js viewer/test/app-settings.spec.js` | exit 0, 284 passed, 1 skipped |
| viewer-browser suite | exit 0, 0 failed (2 files run, 80 cached) |
| test-support suite | exit 0, 130 of 130 passed |

### Remediation 8 (after attempt 8 on c18f49462)

Attempt 8 was narrow: it checked only the change since 4755db956. It found a tilde fence on the label's own line still open. The sub-lead found that the g14 fix had brought back an older leak, which attempt 7 had not noticed; see `REMEDIATION-8.md`.

| Gap | What was wrong | Fixed by | Now at |
|---|---|---|---|
| g18 tilde fence on the label's line | Only backticks could open a fence there | sub-lead | removed in Remediation 9 |
| g19 a value over several lines in one backtick, below its name | The g14 fix stopped at the end of the line | sub-lead | removed in Remediation 9 |
| (found by the comparison) values that start with `~~~` or hold a backtick, three backticks around several lines | `codeValue` ended the search when it found no code | sub-lead | removed in Remediation 9 |

**Compared with 17ee92553**, on 982,800 generated and 70,689 recorded inputs, the new filter keeps these on purpose. None of it is a secret:

- the marks around a code block or inline code under a label: the backticks or tildes, and a written-out `\n` beside them;
- the language or title on the opening line of a code block, such as `ini title="app.ini"`;
- the text after the closing mark when line breaks are written out, as in a JSON log. The old filter took it all up to the next space.

### Checks the sub-lead ran for the next attempt, on 9da795042

| Command | Result |
|---|---|
| picked: `problem-report.test.js`, `report-filter.test.js`, `machine/test/name-guard.test.js` | exit 0, all run fresh |
| viewer-node suite | exit 0, 0 failed (26 files run, 183 cached) |
| machine suite | exit 0, 0 failed (27 files run, 108 cached) |
| `npm --prefix viewer test -- test/report-filter.test.js test/problem-report.test.js test/app-session-history.test.js test/server.test.js` | exit 0, 757 of 757 passed |
| `npm --prefix viewer run test:browser -- viewer/test/problem-report.spec.js viewer/test/app-thread-header-menu.spec.js viewer/test/app-settings.spec.js` | exit 0, 284 passed, 1 skipped |
| viewer-browser suite, first run | **exit 1**: 76 files passed, 5 cached, 1 failed (`app-mockups.spec.js`, below) |
| viewer-browser suite, second run on the same commit | exit 0, 0 failed (8 files run, 74 cached) |
| test-support suite | exit 0, 130 of 130 passed |

The one failure was in Firefox, `app-mockups.spec.js:1276`, "the stored reply renders and, from an older row, Mockups, history and new messages keep the row and focus": the row had moved 40.4 pixels where at most 1 is allowed. This build does not change that spec. The same test failed by the same 40.4 pixels in another thread's full run on 5bbd58d4e. Alone it passed 40 of 40 runs on 9da795042, and the whole file passed in the second suite run. It fails now and then, and its cause was not looked into here. It was not reproduced on the comparison commit.

### Remediation 9 (after attempt 9 on 30eb1c193)

Attempt 9 found that the newer code reader removed useful text after an empty pair of backticks (g20), kept part of a value with an escaped backtick (g19) and kept a secret typed after an existing marker (g21); see `REMEDIATION-9.md`. Collin chose to leave code blocks out of the chat part instead (PLAN.md, Decision 16). The code reader is gone.

| Part | What it does now | Fixed by | Now at |
|---|---|---|---|
| g14, g17, g18 in chat code blocks | The block is replaced by "[code block left out]" before the machines, the filter and the cut | sub-lead | `viewer/app/problem-report.js:224` |
| g14, g18 in inline code | One rule on one line, only where the older reader found nothing | sub-lead | `viewer/app/report-filter.js:41`, `:388` |
| g19, g20, g21 | The 17ee92553 reader handles them again | sub-lead | `viewer/app/report-filter.js:325` |
| g14, g17 and three backticks on one line (g18) in the note | Known limit, by Collin's choice | | PLAN.md, Accepted Risks |

Inside chat, a label right before a block (`Password: [code block left out]`) shows as "Password: [filtered secret]", because the filter reads the bracket as the value. Nothing private stays; only the reason shown differs.

**Compared with 17ee92553**, both ways, on 1,000,000 random inputs (over 997,000 of them different) with escapes, empty pairs and existing markers:

- The inline code rule never lets anything stay that was removed without it, and never removes text outside a pair of backticks on one line.
- Every difference comes from g15 or the inline code rule.
- In 32 inputs something stays that 17ee92553 removed, all through g15: a quoted index whose value is itself a secret name in quotes with another sign after it, such as `env['API_KEY'] = "password" := x`. No real source is known. g15 has done this since 4755db956.
- A second pass changes 134 of the 1,000,000 outputs (83 on 17ee92553). On the 250,000 inputs looked at more closely, it only ever removed more, and the inline code rule added none.

### Remediation 10 (after attempt 10 on f78b3e8fd)

Attempt 10 confirmed that the filter equals 17ee92553 except for g15 and the inline code rule, and found four rare message shapes in the chat cut (g22 to g25). The lead accepted all four as rare paths, unfixed (PLAN.md, Accepted Risks), so attempt 10 counts as passed for f78b3e8fd. Attempt 7 checked the rest of the plan, on 4755db956.

Since f78b3e8fd only `viewer/test/report-filter.test.js` and plan files changed. `growsInStep`, the timing check, could fail by chance: it compared the smallest of three CPU readings, and one such reading was far too low. It now measures elapsed time, grows the small input until it takes 15 ms, and fails only when five tries in a row grow more than nine times for four times the text.

| Proof | Result |
|---|---|
| The test file alone | 634 of 634, 23 s; with `WHEELCHAIR_PERF_TESTS=1` 634 of 634, 48 s |
| 30 runs, 6 at a time, beside 48 busy processes on 16 cores (load about 55) | 30 of 30 passed |
| The version before it, without the 15 ms rule, beside 32 busy processes | 3 of 30 failed, which is why the rule is there |
| Filter without its memory in `wordEnd` | fails: 40 ms becomes 590 ms, five times |
| Filter without its memory of unclosed quotes | fails: 1.6 s becomes 26 s, five times |
| Filter without its memory of brackets, or of continued quotes | passes: no test input gets out of step |
| A test in the file itself runs the check on a scan that starts over at every match | the check fails it, as it should |

### Remediation 11 (after attempt 11 on 1c427f6d2)

Attempt 11 confirmed that only the test file and plan files changed since f78b3e8fd and that the timing check catches a slowed filter. It carries attempt 10's result for f78b3e8fd by name. It failed on one point (g26): the test of the timing check used real elapsed time and could fail on an overloaded machine. That test now uses a simulated clock; see `REMEDIATION-11.md`.

| Proof | Result |
|---|---|
| 30 runs, 6 at a time, beside 48 busy processes on 16 cores | 30 of 30 passed, 637 tests each |
| Filter without its memory in `wordEnd` | fails: 41 ms becomes 604 ms, five times |
| The check made wrong in four ways (a limit of 99 or of 3, four tries, no growth of the small input) | its own tests fail each time in the normal mode |

### Attempt 12 on 5fb3aadd5: PASS

It confirmed that only the test file and plan files changed since f78b3e8fd, that the timing check catches a slowed filter, and that the file passes repeatedly under load (20 of 20 runs started together, 637 tests each). It carries attempt 10's result for f78b3e8fd by name and did not check the filter, the chat cut or the rest of the plan again.

Its limits: its sandbox has no user entry, so one test that reads the user name failed as written, and all 687 tests passed once only that lookup was supplied. It had no git history and ran no browser specs or whole suites. For those, and for the heavier load (30 of 30), it relied on the sub-lead's runs.
