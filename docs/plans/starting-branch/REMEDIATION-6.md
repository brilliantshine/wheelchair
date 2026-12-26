# Remediation 6 — Choose the branch threads start from

Attempt 6 checked `5ac6114a1`. Both verifiers said FAIL. Collin chose "Fix the likely one" (card 3679fcf6-3d28-12c2-54ab-2b5e7d2ccdaf): the first two gaps are task R10.

## Gaps

**round-base-publishes-ignored** (Claude verifier) — S1/S7: a new round that moves the thread to another base
(`round start --base main`) gives no protection to files only the old base ignored, so a folder commit and a push
publish them. Reproduced with a real hub, machine and local bare remote.

Cause: the list of files ignored before a change of base is saved only by a switch (`prepare`,
`machine/lib/base-switch.js`). A round start checks out the new base (`machine/lib/thread-round.js`) and saves none.

**whole-folder-entry** (Claude verifier, called rare) — S7: a folder that held only ignored files on the old base is
saved as one entry, which covers files the new base tracks there and files made later. A folder commit fails and a
push is refused with an untrue reason. Nothing is lost or published.

Cause: `prepare` reads the list with `git ls-files --directory`, which names a folder when all it holds is ignored,
not only when a rule names the folder.

## Task

R10 fixes both. One function in `machine/lib/base-switch.js` saves the list, called by a switch and by a round start
before the checkout moves to another base. It adds to an earlier list and reads with `--ignored=matching`. The push
check also runs before `wc.js git pr`.

## Accepted

**clean-branch** (GPT verifier) — S7: a push that names only a clean branch is refused when HEAD holds an unpublished
raw commit of a listed file, because the check always reads HEAD. Needs a raw commit the rules forbid and a push of
another branch; it only refuses.

**tracked-later** (GPT verifier) — S7: the new base later tracks a file at a listed path; the private contents are put
over it, and a folder commit publishes them. The last check reads additions only. In the same state a new round saves
the private contents in its local commit and replaces the file on disk. Accepted by Collin (card 3679fcf6-3d28-12c2-54ab-2b5e7d2ccdaf).
