# Remediation 14 — Choose the branch threads start from

Attempt 14 checked `1f645741231d371e33c82e3f562122446faaf388` in two halves. The lead's half found no gaps. The Claude verifier said FAIL.

Collin's rule for this attempt (card f522bd83-81d2-2f8d-7e69-b5da9836a86e): a leak that needs an unusual setting, an odd command, raw git or a
deliberate act is accepted and listed on the Done card. A leak that takes only normal steps goes to Collin before any code changes.

## With the lead

The sub-lead ran each of these again with temporary repositories and local bare remotes, on the same commit. In every row the old base is `dev`
and the new one `main`, and the remote held the private text at the end unless the row says otherwise.

| Id | Steps | Result | Only normal steps |
|---|---|---|---|
| abort-old-ignored (A) | `dev` ignores `.env`. Start a switch, write `.env`, `--abort`. The answer names the `…/after` ref and gives no warning. `cherry-pick`, `merge` or `merge --squash` that ref, push | **leak**, six of six (`.env` and `conf/run.log`). Without bringing the ref back: none | yes |
| folder-tracked (D) | `dev` ignores `out/` and tracks `out/.gitkeep`; `out/old` is on disk. Switch, or start a round on `main`. Something writes `out/new`. Folder commit, push | **leak** of `out/new`, both; `out/old` is held back | yes |
| folder-renamed (K) | `dev` ignores `.env`; `server/.env` is on disk. Switch, or start a round on `main`. Rename `server` to `backend`. Folder commit, push | **leak**, also with the rename during a switch, and after an abort when only `main` ignores the file. Renamed before the move: none | yes |
| new-file (S) | `dev` ignores `.env`, none on disk. Switch. Write `.env`. Folder commit, push | **leak** | yes |
| same-base-round (N) | The thread adds `.env` to `.gitignore` and that edit is not merged. A new round on the same base. Folder commit, push | **leak** | yes |
| abort-new-tracked (B) | `dev` tracks `conf/local.json`, `main` ignores it. Start a switch, write private contents there, `--abort` (no warning). Pick the `…/after` ref | a plain pick stops on a conflict, no leak; with `-X theirs`: **leak** | unsure |
| interrupted-start (E) | The service is killed right after the saved step `backup` or `replay`. `.env` is written. The switch is run again and finished with a folder commit | **leak**, both steps | unsure |

Controls: a thread that was always on `main`, which does not ignore `.env`, publishes a new `.env` (as in S) and one in a renamed folder (as in
K) in the same way. That is what git does with a file no rule ignores.

## Accepted by Collin's rule

Not run again by the sub-lead, except the first.

- **withdrawn (C)** — a protected file is published with raw git, then removed on GitHub; the thread pushes the commit again. Reproduced.
- **hook (G)** — a pre-commit hook runs `git add -A`; another thread picks the local commit and pushes it.
- **moved-checkout (L)** — the checkout is made again at another path with raw git, `.env` is put back, a round starts, another thread picks the saved commit.
- **file-name-bytes** — not a leak: an ignored file whose name is not valid UTF-8 leaves a moved switch that can be neither finished nor undone. A rare path.

## Cause

- A: `restore` (`machine/lib/base-switch.js:1238`) adds what the new base ignores to the list, not what only the old base ignores. Such a file is
  written while the old rules are not checked out, so nothing sees it.
- B: the same place leaves out every path the old base tracks, whatever its contents.
- D: `readIgnored` (`:145`) asks git with `--ignored=matching`, which names files one by one in a folder that holds a tracked file. The
  Spec says a folder ignored as a whole protects everything in it.
- K and S: the list holds the paths that existed at the move, not the old base's rules.
- N: a round on the same base saves no list. This is older than the build: the sub-lead ran it on the comparison commit
  `1ce85a268dc078addc94199c221f3070b9ec6724`, and `.env` was published there too, with the `.gitignore` edit uncommitted and with it committed after
  the merge. With the rule in `.git/info/exclude` instead, nothing was published.
- E: `resume` (`:1310`) does not read the ignored files again before it goes on.

## Decided

- E is a rare path and N is not caused by this build: both in Accepted Risks (the lead). N is also for the Done card, as something a thread can be
  started about.
- Collin chose to fix A, B and D and to accept S and K (card 1e22a5f2-3ee6-ded3-7f3a-dd01a78b5644). One task, R20, with the wider form of D below.
- Attempt 15 is limited to the changed code and these three. A route outside it goes to Accepted Risks.

While preparing the brief the sub-lead found that D is wider: when `out/` holds only its tracked file at the move, git names nothing there, so
no file in it is protected.
