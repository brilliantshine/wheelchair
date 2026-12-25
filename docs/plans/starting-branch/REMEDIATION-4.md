# Remediation 4 — Choose the branch threads start from

Attempt 4 checked `b0d61c0e7`. The Claude verifier's extra check said PASS. The GPT verifier's complete check said
FAIL.

## Gap to fix

**commit-sweeps-ignored** — S7: a file ignored before the switch can still be committed and pushed during phase 2.
`dev` ignored `conf/local.log` and `main` did not. After phase 1, `conf/app.txt` was edited and `conf` committed
through the machine's normal commit handler. The commit included `conf/local.log`, the finish check returned
`ready`, and the local bare remote received the file. `machine/service.js:7408`, `machine/lib/base-switch.js:415`

Cause: the list of files ignored before the switch is known only to the switch's own steps. The commit handler,
which stages what a session names, judges a folder by the new base's ignore rules alone.

## Judged not a gap

`--continue` does not commit a new file that was staged and then deleted from disk (row c of the table). The file
on disk decides everywhere in `--continue`: an edit after staging wins, and so does a deletion, as with
`git commit -a`. The lead deleted the file; `--abort` still keeps the staged version at `after^`.
