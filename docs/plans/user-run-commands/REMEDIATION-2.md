# Remediation 2 — user-run-commands

Verification attempt 2 on `1fe583c9` (claude-opus-5-5 FAIL, gpt-6.2-sol FAIL). Attempt-1 gaps 2–7 confirmed fixed. Lead's answer (2026-12-01): fix both.

## Gaps (verbatim, merged)

```
Verification attempt 2 (1fe583c9) failed. Both verifiers confirm that remediation gaps 2-7 are fixed and all Spec validation commands pass (71, 22 and 22, plus the picker-selected viewer 429 and machine 668). No rare paths. Two gaps remain; please answer fix or defer for each. My recommendation is to fix both.

1. must-fix (CONTRIBUTING.md:43, S8; second remediation of attempt-1 gap 1): in docs/guide/handoffs.md, R3 shifted the Source references from lines T5 had already corrected, so they moved twice. "When can I export a thread?" (line 9) has lost its references for agents busy, root command waiting, assistant refusal, PR still open and uncommitted changes (base handoff.js 100/103/139/143/148, now 101/105/141/145/150). It cites 143, 149 and 107 twice instead. "What travels in a handoff?" (line 15) lost the lessons line (base 76, now 77) and cites 78 twice. The fix maps every guide reference from the merge-base through a line diff, using the verifier's script, not by hand.
2. hardening: protocol/app/cards-lead.md:418-419 (retract refusals) says an already answered card returns `card is already answered`, with sudo as the only exception. A command card is also checked by state, so retracting a withdrawn one returns `the command is already declined`. The fix is one protocol line naming command beside sudo. The code stays as it is.
```

Gap 1 is the second fix attempt for attempt-1 gap 1 (stale guide references).

## Task R4 (both gaps)

# Remediation 2, task R4 — remap guide references from the merge-base; retract refusal line (attempt-2 gaps 1, 2)

Plan slug `user-run-commands`, task R4. Read `docs/plans/user-run-commands/REMEDIATION-2.md` (the gap list) and Spec S8 in `docs/plans/user-run-commands/PLAN.md`. The thread's lead is `wc-5c13a5f8ac5b-lead` (questions the brief does not settle go there as a `message` with `asks: true`).

## Ownership boundary
`docs/guide/` and lines 418-419 of `protocol/app/cards-lead.md` only, plus `docs/plans/user-run-commands/reports/R4.md`.

## 1. Retract refusal line (gap 2). Do this first.
In `protocol/app/cards-lead.md`, rule 4 of the retract refusals (~lines 418-419) reads "`card is already answered`: including a previous retraction, resolution or press; sudo cards are checked by state instead." Change "sudo cards are checked by state instead" to "sudo and command cards are checked by state instead". Keep it on the same two lines (rewrap within them if needed), so no line below moves. Confirm with `git diff --stat` that the file's line count is unchanged.

## 2. Remap every guide `Source:` reference from the merge-base (gap 1)
The merge-base is `4d190c5ebf4abc6872209a86c75e6f48400d8109`. The earlier fixes moved references by hand, and some moved twice. This time the truth is a line map from the merge-base to HEAD. Save this script outside the repository and run it from the worktree root:

```python
import subprocess,re,difflib
B='4d190c5ebf4abc6872209a86c75e6f48400d8109'
def show(rev,p):
    r=subprocess.run(['git','show',f'{rev}:{p}'],capture_output=True,text=True)
    return r.stdout.split('\n') if r.returncode==0 else None
maps={}
def fwd(p):
    if p not in maps:
        a=show(B,p); b=show('HEAD',p); m={}
        if a and b:
            for tag,i1,i2,j1,j2 in difflib.SequenceMatcher(None,a,b,autojunk=False).get_opcodes():
                if tag=='equal':
                    for k in range(i2-i1): m[i1+k+1]=j1+k+1
        maps[p]=m
    return maps[p]
def answers(lines):
    out={};h=None
    for t in lines:
        if t.startswith('#'): h=t
        if t.startswith('Source:'): out[h]=re.findall(r'`([^`:]+):(\d+)`',t)
    return out
files=subprocess.run(['git','ls-files','docs/guide'],capture_output=True,text=True).stdout.split()
for f in files:
    A=answers(show(B,f) or []); H=answers(show('HEAD',f) or [])
    for h,refs in A.items():
        if h not in H: continue
        expected=[]
        for p,n in refs:
            m=fwd(p); expected.append((p,m.get(int(n))))
        got=[(p,int(n)) for p,n in H[h]]
        for e in expected:
            if e[1] is None: continue  # base line changed/removed
            if e not in got: print('MISSING-EXPECTED',f,h,e)
        newset=set()
        for p,n in got:
            m=fwd(p); inv={v:k for k,v in m.items()}
            if (p,n) in expected: continue
            if n in inv: print('UNEXPLAINED',f,h,p,n,'(base line',inv[n],')')
```

It compares each answer's references at the merge-base, mapped through a difflib line map, with the references the answer has now. It prints:
- `MISSING-EXPECTED <file> <heading> (<path>, <n>)`: the merge-base reference's line, mapped to HEAD, is not cited now.
- `UNEXPLAINED <file> <heading> <path> <n> (base line <b>)`: a current reference maps back to merge-base line b, but that line was not cited at the merge-base.

For each answer it flags, decide as follows:
- If the merge-base line the base reference pointed at supports the answer's claim (`git show 4d190c5e:<path> | sed -n '<b>p'`), the answer must cite the mapped HEAD line. Add or replace that line, and remove a wrong or duplicate number it replaces.
- If the merge-base line did not support the claim (a blank line, a lone brace, an unrelated line), the reference was already wrong on main. Leave a current reference that does support the claim, and record the pair as pre-existing in your report with both texts.
- New references for the Run a command card, which have no merge-base counterpart, stay as they are.

Fix first, with the most detail: `docs/guide/handoffs.md` "When can I export a thread?" (~line 9) must cite `viewer/app/handoff.js` 101, 105, 141, 145 and 150 (the merge-base's 100, 103, 139, 143 and 148: agents busy or aside open, root command waiting, assistant and project-lead refusal, PR still open, uncommitted changes). Also keep the new `:104` for a command card. Drop the wrong `:143` and `:149` and the duplicate `:107`. Then check the whole list. "What travels in a handoff?" (~line 15) must cite 77 (the merge-base's 76, lessons) and lose the duplicate 78. Confirm each number by opening the line.

When you are done, run the script again and paste its full output in the report. Every line left must be one you listed as pre-existing, with the merge-base text and current text side by side.

## Validation
```
node --test viewer/test/protocol-rules.test.js
python3 <your saved script>   # from the worktree root
```
Paste `# tests / # pass / # fail` and the script's full final output.

## Rules
- If the same validation command fails twice for the same reason, stop and report rather than iterating.
- Commit with `wc.js git commit` and exact paths. Your own `wc.js` and `card.js` calls are always allowed.
- Closing request: List each decision you made that this brief did not settle, one line each, naming the file or piece of the design it affected. Write 'none' if there were none.
