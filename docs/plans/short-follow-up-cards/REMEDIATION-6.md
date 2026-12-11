# Verification 6 remediation

The independent verifier checked `a072f909c0f844ec3187a5edd364c96fa7dd232a`. It confirmed the required legacy display behavior, named scenarios and compatibility, approved previews, and both previously corrected citations. The report `86e99607-0ba1-4596-96e6-76b62f7a921f` was checkpointed.

GAP: repo law CONTRIBUTING.md:43 — The refreshed “How is a plan reviewed?” citation drops the source for when to offer **Move to build** and which checks it carries forward — `docs/guide/review-and-verification.md:11` cites `protocol/app/lead.md:741–753`, which ends before the rules at `protocol/app/lead.md:755–766`. The comparison commit’s citation covered those rules.

R6-1 restores the whole corresponding source range `protocol/app/lead.md:739–766`. A comparison of changed guide references with their previous source ranges found only this additional mismatch where corresponding source lines could be located. The audit found no remaining mismatches after the correction.
