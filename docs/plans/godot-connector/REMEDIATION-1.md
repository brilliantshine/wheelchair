# Remediation 1

Verification attempt 1: the verifier passed c07242c3d854dcee2ae798b6b9ebb78d3508bcdd with no gaps. The full run on that commit then failed. Every failure but the one below also occurs on the comparison commit `1ce85a268dc078addc94199c221f3070b9ec6724`, or is still being compared there.

- Failed commit (picker base for the next attempt): `c07242c3d854dcee2ae798b6b9ebb78d3508bcdd`
- Retry command: `node --test machine/test/replace-entries.test.js`

## Gaps

- GAP: [full-run-replace-entries] suite `machine`, `machine/test/replace-entries.test.js`: "codex validates replacement and classifies original", "agy validates replacement and classifies original" and "Claude preserves original Windows classification and JSON drops internal symbols" fail. Expected `[{ name: 'win', windows: true, wrapped: true }]`, actual `wrapped: false`. All pass on the comparison commit.

## Tasks

### T12 — Keep `wrapped` as it was for every replacement except the Godot guard

`connectors/common.js` `loadedTools` used to report `wrapped: true` for a stdio entry with any non-null own-key replacement. The build changed that to "the replacement is the ready-file proxy", which also changed the answer for replacements that have nothing to do with Godot. Spec 9a only asks that a guarded Godot entry is not `wrapped`. Restore the original rule and exclude only the guard, using a path that `machine/lib/win-tool-wrap.js` owns and exports. `replace-entries.test.js` keeps its existing cases unedited; add one case for a guarded entry.
