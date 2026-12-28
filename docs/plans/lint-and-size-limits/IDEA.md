---
slug: lint-and-size-limits
status: confirmed
mode: two-part
created: 2026-12-28
---

# Linting and file size limits

## What we're building

Automatic checks on wheelchair's own code. One catches real mistakes, such as misspelled,
undefined or unused names and code that can never run. The other stops code files, and very
long functions, from growing without limit.

## Why — the problem

Nothing looks for these mistakes today. Some files have grown to thousands of lines (the
largest is 9,377), which makes them slow and risky for agents to change. Three later parts of
this package split the biggest files; without a limit they would grow back.

## What good looks like

- A pull request with an undefined name in JavaScript fails its checks, and the message
  names the file and line.
- A file over 500 lines gives a warning. A new file over 1,000 lines fails.
- A file already over 1,000 lines passes at its recorded size or smaller, and fails if it grows.
- Very long functions are held to a limit in the same way.
- Python and shell files get the lightest check that catches real mistakes.
- The test picker chooses these checks for the changes they cover.
- CONTRIBUTING.md states the rules, so agents follow them.
- What the linter finds in today's code is fixed or recorded.

## Not doing

- Style or formatting rules that would rewrite every file.
- Splitting the giant app files; the package's other three parts do that.
- Splitting old tests. They get the can't-grow rule only.
- Limits on outside libraries, generated files and data.

## Constraints

- The app keeps no build step and gains no new runtime dependency.
- App behaviour stays the same.
- The later splits must be able to update the recorded sizes easily.
