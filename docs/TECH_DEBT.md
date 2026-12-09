# Known technical debt

## Source-string assertions in tests

Three tests read source code as single-line literal text instead of behaviour:

- tests/onboarding-resume.test.mjs
- tests/company-activity.test.mjs
- tests/device-fingerprint.test.mjs

This forces prettier-ignore on:

- src/features/auth/hooks/useAuthModalState.ts:52
- src/features/auth/hooks/useAuthModalState.ts:117
- src/features/auth/hooks/useSignUp.ts:209

Fix later in a dedicated task: rewrite these tests to assert behaviour or export values, not source text. Then remove the prettier-ignore lines.

## Pre-existing landing page UI issues (not caused by this branch)

- Overlap at 1440px: "See Plans", "Merge files, extract invoice d..."
- Clipped text at 390px: "Compress report under 2MB"

These exist on main before PR #9. Fix in a dedicated UI task.

## GitHub Actions Node 20 deprecation warning

actions/checkout@v4 and actions/setup-node@v4 internally run on Node 20, which is deprecated. Bump to @v5 when stable.
