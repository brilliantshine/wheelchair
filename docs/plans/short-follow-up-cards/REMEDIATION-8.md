# Verification 8 documentation remediation

Both independent lanes verified the behavior at `55eef166b3c0eb019ed5c4637bfd5052ef161a54`. The GPT lane passed. The Claude lane found one source citation on the feature list in the threads guide. Both reports and approved previews were checkpointed together.

GAP: repo law CONTRIBUTING.md:43 — This commit changed the "What if the lead stops or I am finished with a thread?" citation in the threads guide to `viewer/app/views.js:46`. Line 46 is `const rows = await Promise.all(threads.map(...))`, which has nothing to do with "removes it from active lists". The line that filters out archived threads is still `viewer/app/views.js:40`, which is what main cited, so the edit broke a correct reference.

R8-1 points the citation to line 40, the actual archived-thread filter, as on main. No executable files changed. The failed full-run retry commands remain required.
