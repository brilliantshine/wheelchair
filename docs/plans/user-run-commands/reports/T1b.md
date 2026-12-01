# T1b — harden the machine command runner

## Changes

- `machine/lib/commands.js`: process-group signalling now returns `false` for every signalling error; environment timeout and kill-grace settings use defaults unless finite and greater than zero; exported `signalGroup` for direct coverage.
- `machine/test/commands.test.js`: added coverage for dedupe before validation, invalid requests without tracking, missing process groups, and non-zero and signal exits.

## Validation

`bash machine/test/run.sh machine/test/commands.test.js`

```text
exit 0
# tests 18
# pass 18
# fail 0
```

`bash machine/test/run.sh`

```text
exit 0
# tests 1075
# pass 1073
# fail 0
# skipped 2
```

Regression demonstration for dedupe ordering: moved the existing-entry check below input validation with this one-line change:

```diff
-      if (typeof id === 'string' && Object.hasOwn(entries, id)) return resultOf(entries[id]);
       const remembered = finished.find(item => item.id === id);
       if (remembered) { const { id: ignored, ...result } = remembered; return result; }
       if (!['id', 'thread_id', 'command', 'cwd'].every(k => typeof input?.[k] === 'string' && input[k].length > 0) || Buffer.byteLength(input.command) > 4096 || input.command.includes('\0')) throw Object.assign(new Error('invalid command request'), { status: 400 });
+      if (typeof id === 'string' && Object.hasOwn(entries, id)) return resultOf(entries[id]);
```

The targeted run failed as expected, then the original ordering was restored:

```text
not ok 4 - 3a dedupe precedes validation for finished and running ids
```

## Choices

none
