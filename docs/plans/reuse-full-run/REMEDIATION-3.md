# Verification attempt 3

COMMIT: 1a91a410232b5f2b2b389cebfe49474290340d34
VERDICT: FAIL
GAP: Spec 3, restart before first publication — The end-of-restart dispatcher routes a Full build with a saved result and no accepted Done to step 8 when `status: done` exists only in the working file. Step 8 and the multi-repo readiness entry require that status to be committed. An interruption between editing and committing `PLAN.md` leaves the dispatcher pointing to an inapplicable path — `protocol/app/lead.md:1681–1683`, `:825–832`, `:1092`. In the isolated rehearsal, `git show HEAD:PLAN.md` returned `status: verifying`, the working file said `status: done`, and the remote thread branch was absent.

## T6 — Read committed done status at restart

Remediate reuse-full-run T6 for wc-eb389bd51e6a-lead. Read PLAN.md and REMEDIATION-3.md. Own the three-line end-of-restart dispatcher in protocol/app/lead.md, viewer/test/protocol-rules.test.js and reports/T6.md. Require committed status: done in the dispatcher, explicitly read from HEAD rather than the working file, to match both existing entry points. A working-copy-only done follows existing handling for unfinished work or tracked edits. Keep Quick, Skip, missing-result and after-Done routing, the Start building handoff, and restart sub-lead selection unchanged. Keep the dispatcher at three lines and extend its test to require the committed-status check. Prove it fails against the prior paragraph and run node test-support/supervised-run.js --timeout-ms 600000 --label full-run-reuse-protocol -- node --test viewer/test/protocol-rules.test.js and git diff --check. List each decision you made that this brief did not settle, one line each, naming the file or piece of the design it affected. Write 'none' if there were none.
