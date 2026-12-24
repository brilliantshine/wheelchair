# Remediation 11 — after verification attempt 11 on 1c427f6d2

## Gap

- **g26, the timing check's own test fails by chance on an overloaded machine**: `the timing check fails a scan that starts over at every match`, added in Remediation 10, failed in 1 of 22 runs beside 16 to 32 busy processes. The filter's timing tests never failed on the unchanged filter.

Confirmed: only the test file and plan files changed since f78b3e8fd, and the check catches a slowed filter. Attempt 10's result for f78b3e8fd stands.

## Fix, by the sub-lead

**Cause:** the test measured a deliberately slow scan with real elapsed time. A busy machine can slow all three small readings of one try, and one good try is enough to pass, so the slow scan got through. The check has to forgive that; its own test does not need real time at all. So the test now gives `growsInStep` a simulated clock. The check itself is unchanged apart from taking the clock as an argument.

Four cases replace the one: time in step passes, four interrupted tries out of five pass, a scan that starts over fails, and a fast one that starts over fails.

## Also seen

Without its memory of brackets the filter is slow on `token: {` followed by many lines, which no timing test uses. The filter as it is has that memory. A missing test input, older than this change; left as it is.
