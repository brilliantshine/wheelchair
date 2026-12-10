# R4-4: Kimi fatal stop fixture

## Changed
- `machine/test/kimi-turns.test.js`: `setup()` builds the service with `Object.create(MachineService.prototype)`, so it skipped the constructor-owned `startingMeta` map. It now sets `machine.startingMeta = new Map()`.

## Production
The constructor sets `this.startingMeta = new Map()` (`machine/service.js:554`), so every production construction path has it. No production change; no undefined suppression.

## Validation
- `node --test machine/test/kimi-turns.test.js`: exit 0, 29 pass, 0 fail (includes "fatal stop refuses input and waits for confirmed absence", which still asserts both kill-session and list-sessions tmux calls).
- `bash machine/test/run.sh machine/test/service.test.js machine/test/kimi-turns.test.js`: 216 pass, 0 fail.
- `git diff --check`: clean.

## Choices
none
