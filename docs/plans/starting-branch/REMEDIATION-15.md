# Remediation 15 — Choose the branch threads start from

Attempt 15 checked `fc847745b7c20caf157dfe840191e5256989123e`, limited to task R20 and A, B and D of attempt 14. The lead's half found no gaps.
The Claude verifier said FAIL. It confirmed that A, B and D are closed for the steps in `REMEDIATION-14.md`.

## Gaps

- **merged-base-file** — must be fixed, broken by R20. During a switch the new base gains a public file that the old base's rules ignore, and the
  lead merges the new base in. After `--abort` that file stays in the checkout as a protected one, and every later switch or round to that base is
  refused, because git would overwrite it. Every step is ordinary. Nothing is lost or published.
- **own-excludes** — rare path. The user's own git excludes file covers a file that the old base tracks in a folder it ignores as a whole. Private
  text written there during a switch is copied, but also stays in the kept work. A plain pick stops on a conflict; `-X theirs` and a push publish it.
- **too-many-files** — very unlikely, but new with R20: the abort went through before it. When a file rule only the old base has, such as `*.o`, covers very many files written during the switch
  (9,500 with long paths; by the verifier's estimate about 20,000 with ordinary ones), the abort fails with `E2BIG`, and so does a repeat.
- **newline-name** — rare path. A tracked file with a newline in its name, in an ignored folder, lets a folder commit take a file whose name differs
  only there. The push refuses it.

The sub-lead reproduced all four with temporary repositories and local bare remotes.

| Steps for merged-base-file | Before R20 | With R20 |
|---|---|---|
| `dev` ignores `*.log`; `main` gains `shared.log`; merge, abort, switch again | switches | refused |
| The same with `dist/`, which `main` tracks files in | switches | refused |
| The same, and a private file in `dist/` written during the switch | switches, but the private file is published (A of attempt 14) | refused |
| The same, and the private file was there before the switch | refused | refused |

So the last form is older than R20. It has the same cause.

## Cause

An abort takes "the new base's files" from the base's tip saved when the switch began (`rec.base`), in `ignoredBefore` and in `unstageIgnored`
(`machine/lib/base-switch.js:1282`, `:1068`). A file merged from a newer tip is then neither side's, so it counts as the thread's private work and is
kept on disk. What the thread added is known: `additions` already reads it from the commits that neither base nor GitHub has.

too-many-files: the abort names every file it keeps to `git clean`, two arguments each.

## Tried on a copy

Outside the branch the sub-lead tried a fix of about twenty lines in `machine/lib/base-switch.js` for both. The files the switch's own commits
add come from one place, and everything else `HEAD` holds is the new base's and goes with it. `git clean` reads the files to keep from the excludes
file, and by name only those a `!` rule of the new base takes in again. All four rows above then switch, 9,500 files abort, and A, B and D stay closed.

## Decided

The lead: fix merged-base-file and too-many-files in one task, R21, starting from the tried change; it repairs what R20 broke, so it needs no new
choice by Collin. own-excludes and newline-name are accepted.

The lead asked that private text written over a merged file is copied and named, not kept in `after`. The sub-lead applies that to every path the old
base ignores and the new one tracks, also one tracked from the start: one rule, the mirror of B, instead of a case for merged files only.
