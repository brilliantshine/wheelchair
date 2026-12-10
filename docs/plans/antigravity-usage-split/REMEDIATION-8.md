# Remediation 8 — Antigravity usage split

Claude independently passed `29a38d734386173aab83a115048a398fa84c1dbf`. The full run on that commit reran the five required scenarios and found the remaining fixture issue below.

## Full-run findings

```text
commit 29a38d734386173aab83a115048a398fa84c1dbf
suite viewer-browser exit 1 seconds 1416
suite viewer-node exit 0 seconds 548
suite machine exit 0 seconds 749
suite test-support exit 0 seconds 79
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 18
suite install exit 0 seconds 93
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 34
```

GAP: Spec 2 and 6, Lessons fixture — Minor. In Chromium, “the entry and tag appear only when lessons exist” saw zero lesson entries after the fixture seeded two. Its legacy-shaped direct file write can race the newly required first-read provider order migration. Holding the real migration after it reads the old fixture, seeding a lesson, and releasing it reproduced zero saved lessons. The comparison commit and the current-schema fixture each kept one. — `viewer/test/app-lessons.spec.js:31`, `:57`, `viewer/app/settings.js:588`, `viewer/app/state.js:846`.

On comparison `be105cff311f4e3129934264e79c6c69a27b378f`, all four after-midnight waiting-line cases failed in each browser with the same assertions. The comparison also reproduced Chromium case “14 [req 9] both renderers with deferred redraw and unchanged storage block old Open button once latest request becomes ineligible” with the same `route.fetch: Test ended` from an in-flight poll. The logs are recorded beside the full runner output. These are baseline errors.

## Tasks

### T60 — Seed the current Settings schema for Lessons

The sub-lead owns `viewer/test/app-lessons.spec.js`. The isolated fixture tests Lessons and starts with current, already migrated settings. Seed the provider-order migration marker with fixture state so the migration does not race the direct test seed. Keep the exact assertions for missing and present entries, their counts, labels and order and their edit behavior. Run the whole Lessons browser spec, the controlled read/seed race and the applicable retry checks. Existing Antigravity migration fixtures still verify the legacy input.

The controlled proof uses the real `State.updateSettings`, a scratch model command held after the old file is read, and the same direct fixture write. The [reproducer](/tmp/wc-1000/f948e37837e5/wc-agy-build.rMwFJd/lessons-fixture-race.cjs) takes the checkout, scratch base and `old` or `current` seed schema. It reported `migrationStarted=false, lessons=1` at the comparison commit with the old seed, `migrationStarted=true, lessons=0` on the failed commit with the old seed, and `migrationStarted=false, lessons=1` with the corrected seed.
