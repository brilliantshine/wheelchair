# Package finish notices remediation 3

Checked `1e7fad2b103a5aeb696c65ad7d3869b148bcc6f6`. All Spec commands passed and the archived-member recovery fix passed independently.

- GAP: Spec 1, current package links — The picker’s package-scoped detail test expects access to a member whose coordinator has an empty roadmap. The new link guard correctly refuses it with `that thread is not a member of this package`, so the test never reaches its sibling-state and export checks. The same test passes at the comparison commit. Update the fixture to include the saved link and keep the guard.
- GAP: Spec 1, settled verification withdrawal — The post-verification card description and two PR-wait instructions still tell ordinary leads to withdraw settled checks. The hub restricts that exception to package members. An independent check returned `card is already answered` for an ordinary thread and accepted the same withdrawal for a package member.

The earlier withdrawal remediation fixed the clauses it identified. This remediation covers the remaining references to the same rule.
