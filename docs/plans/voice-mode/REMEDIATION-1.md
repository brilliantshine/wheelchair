# Remediation 1 — voice mode

Verification attempt 1 checked `b984cf8f05a2227542564758708806b0be076330` (one verifier, gemini top tier, `--not-provider gpt`). Verdict: FAIL. Comparison commit and picker base: `f78ec313b802359f77d90e5558bb699858016c63`. No full run yet (verifiers first).

## Gaps (verbatim)

GAP: S2 — `WCVoice.spokenForm` leaves heading `#` markup on any heading after the first line because `stripProse` joins lines with spaces before running `/^\s{0,3}#{1,6}\s+/gm` (`WCVoice.spokenForm("Intro.\n## Details\nBody.")` returns `"Intro. ## Details Body."`), and leaves dotted filenames/paths followed by sentence punctuation (e.g. `WCVoice.spokenForm("Check notes.md. Also check settings.js.")` returns `"Check notes. md. More on screen."`) — viewer/pages/voice.js#L44-L57

GAP: S6 — Pressing `Esc` while listening when the assistant/project-lead pop-up is open discards the listening text and also closes the pop-up, because `voice.js` handles `Escape` in capture phase without calling `event.stopPropagation()` and `assistant-popup.js` closes on any `Escape` keydown without checking `ev.defaultPrevented` — viewer/pages/voice.js#L955-L960, viewer/pages/assistant-popup.js#L1490-L1495

GAP: repo law CONTRIBUTING.md#L43 — Insertions into `viewer/pages/thread.js`, `thread.html`, `thread.css`, `assistant-popup.js`, and `settings.js` shifted existing `Source:` references in 14 files under `docs/guide/` so they now point at wrong lines (for example, `docs/guide/cards.md:27` `viewer/pages/thread.js:6877-6888` now points inside `composerEl`'s submit handler instead of `syncJump`; `docs/guide/settings.md:15` `viewer/pages/settings.js:1380,1398,1403` now points into `renderLadders`/`modelsSection('assistants', ...)` instead of Command card expiry / Thread view; `docs/guide/threads.md:36` `viewer/pages/thread.html:74,88` now points to `</section>` and `#jump-decision` instead of `#load-older` and `#jump-bottom`), plus `agents-and-models.md`, `asides-diagrams-mockups.md`, `assistant-and-project-lead.md`, `plan-modes.md`, `private-credentials.md`, `projects-and-tools.md`, `pull-requests.md`, `recipes.md`, `review-and-verification.md`, `stubs.md`, and `sudo.md`

## Triage

All three are must-fix: the first two are normal-use Spec gaps (S2, S6); the third breaks the project's repo law in this change (always fixed). No rare paths. Order: T5 and T6 in parallel (disjoint files), then T7 after both merge (it remaps every guide reference, including the voice answers T5 and T6 shift). Routed to the building provider (gpt). Before dispatch I prototyped T5's four changes on a scratch copy (expected outputs confirmed, 19/19 existing Node tests pass) and dry-ran T7's script on the current tip (210 references remapped, 0 needing review, 0 whose line text differs).

## Task T5

### Gap (verbatim from verification attempt 1)

GAP: S2 — `WCVoice.spokenForm` leaves heading `#` markup on any heading after the first line because `stripProse` joins lines with spaces before running `/^\s{0,3}#{1,6}\s+/gm` (`WCVoice.spokenForm("Intro.\n## Details\nBody.")` returns `"Intro. ## Details Body."`), and leaves dotted filenames/paths followed by sentence punctuation (e.g. `WCVoice.spokenForm("Check notes.md. Also check settings.js.")` returns `"Check notes. md. More on screen."`)

Spec S2 (PLAN.md): drop file paths (tokens containing `/` or a dotted file extension) and heading markup; take the first one or two sentences, at most 40 words; append "More on screen." if anything was dropped or cut.

### Ownership boundary (only these files)

- `viewer/pages/voice.js` — only `hasFileExtension`, `stripProse`, `sentenceList` and `spokenForm` (lines 13-93 today). Nothing else in the file.
- `viewer/test/voice.test.js`
- your report `docs/plans/voice-mode/reports/T5.md`

### Exact changes in `viewer/pages/voice.js`

1. **Headings, per line.** In `stripProse`'s line loop, before `kept.push(line)`, turn a heading line into its text: if `line` matches `/^\s{0,3}#{1,6}\s+(.*)$/`, push the captured text, with a `.` appended when it does not already end in `.`, `!`, `?` or `:`, so the heading reads as its own sentence. A heading's markup is not "dropped content": do not set `dropped` for it. Remove the later `text.replace(/^\s{0,3}#{1,6}\s+/gm, ' ')` line.
2. **Paths followed by punctuation.** In the `withoutPaths` regex, let a path or dotted file name be followed by sentence punctuation that stays in the text: change the trailing lookahead `(?=\s|$)` to `(?=[.,;:!?)]*(?:\s|$))`. Also require a file extension to start with a letter so decimals such as `3.5` are kept: in that regex and in `hasFileExtension`, use `\.[A-Za-z][A-Za-z0-9]{0,9}` instead of `\.[A-Za-z0-9]{1,10}`.
3. **No space before punctuation.** After the final `text = text.replace(/\s+/g, ' ').trim();` in `stripProse`, add `text = text.replace(/\s+([.,;:!?])/g, '$1');`.
4. **Sentence split only at sentence ends.** Replace the body of `sentenceList` so a sentence ends only at `.`, `!` or `?` followed by whitespace or the end of the text (so `3.5` stays one sentence). Without regex lookbehind (older Safari): `return text.replace(/([.!?]+)\s+/g, '$1\n').split('\n').map(trimSentence).filter(Boolean);`

### Tests in `viewer/test/voice.test.js`

Keep every existing test unchanged; they must still pass. Add:

```js
test('spoken form removes heading markup on every line', () => {
  assert.equal(voice.spokenForm('Intro.\n## Details\nBody.'), 'Intro. Details. More on screen.');
});

test('spoken form drops file names followed by sentence punctuation', () => {
  assert.equal(voice.spokenForm('Check notes.md. Also check settings.js.'), 'Check. Also check. More on screen.');
});

test('spoken form keeps decimal numbers', () => {
  assert.equal(voice.spokenForm('It costs 3.5 dollars.'), 'It costs 3.5 dollars.');
});
```

If an expected string above turns out to be impossible under the four changes, do not change the code beyond them: report the actual output and stop.

### Validation (paste output in your report)

```bash
npm --prefix viewer test -- test/voice.test.js
npm --prefix viewer run test:browser -- test/app-voice.spec.js
git diff --stat
```

If the same gate fails twice, stop and report rather than iterating.

### Closing

Write `docs/plans/voice-mode/reports/T5.md` with the pasted output, commit each file with `wc.js git commit` (one path per call), then send your `result` with `commit` set to the full 40-character commit id (`git rev-parse HEAD`), never a short id.

List each decision you made that this brief did not settle, one line each, naming the file or piece of the design it affected. Write 'none' if there were none.

## Task T6

### Gap (verbatim from verification attempt 1)

GAP: S6 — Pressing `Esc` while listening when the assistant/project-lead pop-up is open discards the listening text and also closes the pop-up, because `voice.js` handles `Escape` in capture phase without calling `event.stopPropagation()` and `assistant-popup.js` closes on any `Escape` keydown without checking `ev.defaultPrevented`

Spec S6: "Esc while listening discards: listening stops and the text added by this session is removed from the box." Nothing else should happen. `voice.js` already calls `event.preventDefault()` on that Esc (in `handleKeyDown`), the same convention `thread.js` uses for its own Escape handlers.

### Ownership boundary (only these files)

- `viewer/pages/assistant-popup.js` — only `onKeydown` (about line 1490).
- `viewer/test/app-voice.spec.js` — one new test.
- your report `docs/plans/voice-mode/reports/T6.md`

Do not edit `viewer/pages/voice.js` (another task owns it right now).

### Exact changes

1. `viewer/pages/assistant-popup.js`, in `function onKeydown(ev)`, change
   `    if (ev.key !== 'Escape' || !isOpen) return;`
   to
   `    if (ev.key !== 'Escape' || !isOpen || ev.defaultPrevented) return;`
2. `viewer/test/app-voice.spec.js`: add a test directly after `popup mic keeps dictated words in its own composer with review on`, using that test's helpers (`openAssistantPopup`, `emitPartial`, `emitFinal`, `countRequests`):
   - open the pop-up; click `.wc-asst-panel .voice-mic`; `emitPartial(page, 'discard me')`; expect the pop-up input to have value `discard me`;
   - `page.keyboard.press('Escape')`;
   - expect the pop-up input to have value `` (empty), `.wc-asst-panel` still visible (pop-up open), `.wc-asst-panel .voice-listening` hidden, and `countRequests(page, '/messages')` to be 0;
   - then `page.keyboard.press('Escape')` again and expect `.wc-asst-panel` to be hidden (a plain Esc still closes the pop-up when not listening).
   Name it `Esc while listening in the popup discards the words and keeps the popup open`.

### Validation (paste output in your report)

```bash
npm --prefix viewer run test:browser -- test/app-voice.spec.js test/app-assistant-popup.spec.js
git diff --stat
```

If the same gate fails twice, stop and report rather than iterating.

### Closing

Write `docs/plans/voice-mode/reports/T6.md` with the pasted output, commit each file with `wc.js git commit` (one path per call), then send your `result` with `commit` set to the full 40-character commit id (`git rev-parse HEAD`), never a short id.

List each decision you made that this brief did not settle, one line each, naming the file or piece of the design it affected. Write 'none' if there were none.

## Task T7

### Gap (verbatim from verification attempt 1)

GAP: repo law CONTRIBUTING.md:43 — Insertions into `viewer/pages/thread.js`, `thread.html`, `thread.css`, `assistant-popup.js`, and `settings.js` shifted existing `Source:` references in 14 files under `docs/guide/` so they now point at wrong lines (for example, `docs/guide/cards.md:27` `viewer/pages/thread.js:6877-6888` now points inside `composerEl`'s submit handler instead of `syncJump`; `docs/guide/settings.md:15` `viewer/pages/settings.js:1380,1398,1403` now points into `renderLadders`/`modelsSection('assistants', ...)` instead of Command card expiry / Thread view; `docs/guide/threads.md:36` `viewer/pages/thread.html:74,88` now points to `</section>` and `#jump-decision` instead of `#load-older` and `#jump-bottom`), plus `agents-and-models.md`, `asides-diagrams-mockups.md`, `assistant-and-project-lead.md`, `plan-modes.md`, `private-credentials.md`, `projects-and-tools.md`, `pull-requests.md`, `recipes.md`, `review-and-verification.md`, `stubs.md`, and `sudo.md`

Repo law (root `CONTRIBUTING.md`, Editing conventions): "If a change makes an answer's `Source:` references point at the wrong lines, update those references."

### Ownership boundary (only these files)

- `docs/guide/*.md` — only `Source:` lines, only the line numbers inside their backticked references.
- your report `docs/plans/voice-mode/reports/T7.md`

### Procedure (mechanical; the script below decides every number)

1. Save the script below as `${TMPDIR:-/tmp}/remap-sources.py` (outside the repository). It maps every backticked `path:line` / `path:a-b` reference on `Source:` lines through `git diff -U0 <base>` to today's file, and checks that each referenced line holds the same text at today's number as at its base commit.
2. Dry run from the repository root:
   `python3 ${TMPDIR:-/tmp}/remap-sources.py . f78ec313b802359f77d90e5558bb699858016c63 b984cf8f05a2227542564758708806b0be076330 > ${TMPDIR:-/tmp}/remap-dry.txt`
   The first commit is where the existing guide answers were last true (the branch's merge-base with `main`); the second is where the new voice answers were last true.
3. If the last line reports any `need review`, `missing` or `differ`, handle each listed reference by hand: find the line in today's file that holds the same code the reference held at its base commit (`git show <base>:<path>`), and write that number after step 4. Record each such case in your report as `old -> new` with the code on the new line.
4. Apply: the same command with `--write` added at the end.
5. The dry run's `differ` count is the proof: each remapped reference holds the same line text at its new number. It must be 0 apart from step 3 cases.

```python
#!/usr/bin/env python3
"""Remap `path:line` / `path:a-b` references on `Source:` lines in docs/guide/*.md.

usage: remap-sources.py <repo> <base-for-old-lines> <base-for-new-lines> [--write]

A guide line that exists verbatim in the guide file at <base-for-old-lines> is
treated as valid at that commit; any other Source line is treated as valid at
<base-for-new-lines>. Each referenced line is mapped from its base commit to the
working tree through `git diff -U0`. A referenced line inside a changed hunk is
reported as NEEDS-REVIEW and left unchanged.
"""
import re, subprocess, sys, os, glob

repo, old_base, new_base = sys.argv[1:4]
write = '--write' in sys.argv
os.chdir(repo)

def git(*a):
    return subprocess.run(['git', *a], capture_output=True, text=True, check=True).stdout

_hunks = {}
def hunks(base, path):
    key = (base, path)
    if key not in _hunks:
        out = git('-c', 'core.quotePath=false', 'diff', '-U0', base, '--', path)
        hs = []
        for m in re.finditer(r'^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@', out, re.M):
            os_, oc, ns, nc = int(m[1]), int(m[2] or 1), int(m[3]), int(m[4] or 1)
            hs.append((os_, oc, ns, nc))
        _hunks[key] = hs
    return _hunks[key]

_show = {}
def show(base, path):
    if (base, path) not in _show:
        _show[(base, path)] = git('show', f'{base}:{path}').split('\n')
    return _show[(base, path)]

def map_line(base, path, n):
    """Return (new_n, ok)."""
    shift = 0
    for os_, oc, ns, nc in hunks(base, path):
        if oc == 0:  # pure insertion after line os_
            if os_ < n:
                shift += nc
            continue
        if n < os_:
            break
        if os_ <= n < os_ + oc:
            return n, False
        shift += nc - oc
    return n + shift, True

REF = re.compile(r'`([\w./-]+\.\w+):(\d+)(?:-(\d+))?`')
report = []
for f in sorted(glob.glob('docs/guide/*.md')):
    try:
        old_text = git('show', f'{old_base}:{f}').split('\n')
    except subprocess.CalledProcessError:
        old_text = []
    old_set = set(old_text)
    lines = open(f).read().split('\n')
    changed = False
    for i, line in enumerate(lines):
        if not line.startswith('Source:'):
            continue
        base = old_base if line in old_set else new_base
        def sub(m):
            path, a, b = m[1], int(m[2]), m[3]
            if not os.path.exists(path):
                report.append(f'{f}:{i+1} MISSING {m[0]}')
                return m[0]
            na, oka = map_line(base, path, a)
            nb, okb = (map_line(base, path, int(b)) if b else (None, True))
            if not (oka and okb):
                report.append(f'{f}:{i+1} NEEDS-REVIEW {m[0]} (base {base[:9]})')
                return m[0]
            old_lines = show(base, path)
            cur_lines = open(path).read().split('\n')
            for o, n in [(a, na)] + ([(int(b), nb)] if b else []):
                if o > len(old_lines) or n > len(cur_lines) or old_lines[o-1] != cur_lines[n-1]:
                    report.append(f'{f}:{i+1} DIFFER {m[0]} line {o} -> {n}')
            new = f'`{path}:{na}' + (f'-{nb}' if b else '') + '`'
            if new != m[0]:
                report.append(f'{f}:{i+1} {m[0]} -> {new}')
            return new
        nl = REF.sub(sub, line)
        if nl != line:
            lines[i] = nl
            changed = True
    if changed and write:
        open(f, 'w').write('\n'.join(lines))
print('\n'.join(report))
print(f'{sum(1 for r in report if "->" in r)} remapped, '
      f'{sum(1 for r in report if "NEEDS-REVIEW" in r)} need review, '
      f'{sum(1 for r in report if "MISSING" in r)} missing, '
      f'{sum(1 for r in report if "DIFFER" in r)} differ')
```

The `HEAD HEAD` run in Validation is only a sanity check that every reference still resolves after `--write`.

### Validation (paste output in your report)

```bash
tail -1 ${TMPDIR:-/tmp}/remap-dry.txt
python3 ${TMPDIR:-/tmp}/remap-sources.py . HEAD HEAD | tail -1      # run before committing the guide files
git diff --stat -- docs/guide
git diff -- docs/guide | grep '^[-+]' | grep -v '^[-+][-+]' | grep -vc '^[-+]Source:'   # must print 0: only Source lines changed
```

If the same gate fails twice, stop and report rather than iterating.

### Closing

Write `docs/plans/voice-mode/reports/T7.md` with the pasted output (include the full `remap-dry.txt`), commit each changed guide file and the report with `wc.js git commit` (one path per call), then send your `result` with `commit` set to the full 40-character commit id (`git rev-parse HEAD`), never a short id.

List each decision you made that this brief did not settle, one line each, naming the file or piece of the design it affected. Write 'none' if there were none.

