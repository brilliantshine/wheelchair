# Package finish notices remediation 2

Checked `dc9b9367574fb65c1c5a0a42fb15cf8eced3cd05`. All four Spec commands passed and the four prior fixes passed independently.

- GAP: Spec 2, upgrade reconciliation — A member that reopened and was later archived lets its pre-upgrade finish and closing summary survive. The startup fixture retained `2026-01-02T00:00:00.000Z` and still accepted the old closing card. The archived-member shortcut skips the saved reopen check.

Check saved post-stamp work for every owned member before granting the historical archive exception. Archived-only satisfaction still counts toward the new finish, and an archived member without post-stamp work can retain a valid historical finish. Change `viewer/app/packages.js` and exercise both outcomes in the package startup regression in `viewer/test/app-packages.test.js`.
