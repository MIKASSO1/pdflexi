# Known technical debt

## Source-string assertions in tests

Four tests read source code as single-line literal text instead of behaviour:

- tests/onboarding-resume.test.mjs
- tests/company-activity.test.mjs
- tests/device-fingerprint.test.mjs
- tests/profiles-api.test.mjs

This forces prettier-ignore on (`src/`, six directives):

- src/features/auth/hooks/useAuthModalState.ts:52 — guards `finishingOnboarding` (onboarding-resume)
- src/features/auth/hooks/useAuthModalState.ts:117 — guards `onboardingLocked` (profiles-api)
- src/features/auth/hooks/useSignUp.ts:221 — guards the activity-scan call (device-fingerprint)
- src/features/auth/session/authCallback.ts:69 — guards `exchangeCodeForSession` with the flow id (profiles-api)
- src/features/auth/session/authCallback.ts:83 — guards `setSession` (profiles-api)
- src/features/auth/session/authCallback.ts:89 — guards `verifyOtp` (profiles-api)

src/features/auth/AuthProvider.tsx also stays in `.prettierignore`: the line it holds,
`profileSettled` at src/features/auth/AuthProvider.tsx:58, is asserted as single-line
source text by tests/onboarding-resume.test.mjs. The test's sibling single-line
assertion, `profilePending`, lives in src/App.tsx:340, which is listed separately.

tests/helpers/auth-provider-source.mjs concatenates the provider shell and its
`session/`, `guards/` and `actions/` modules in the pre-split file order, so the
source-reading assertions still match after the split. Delete the helper together
with these tests when they are rewritten.

Fix later in a dedicated task: rewrite these tests to assert behaviour or export values, not source text. Then remove the prettier-ignore lines.

## Pre-existing landing page UI issues (not caused by this branch)

- Overlap at 1440px: "See Plans", "Merge files, extract invoice d..."
- Clipped text at 390px: "Compress report under 2MB"

These exist on main before PR #9. Fix in a dedicated UI task.

## GitHub Actions Node 20 deprecation warning

actions/checkout@v4 and actions/setup-node@v4 internally run on Node 20, which is deprecated. Bump to @v5 when stable.
