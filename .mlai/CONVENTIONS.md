# Conventions

## Guards (added after a mistake repeated)
- Before calling UI work done, render it in the browser at 390px and 1280px and check overflow, clipped text, overlap and contrast.
- Fix overflow, clipped text, overlap and low contrast that the browser check reports before calling UI work done.
- Before finishing, stop the servers and background commands you started; long-lived work goes in a job or the preview.
- Report a test, build or fix as passing only after running it in the same task; quote the command and its result, and write "Not verified:" otherwise.

## Desktop shell
- There is no horizontal header on desktop (≥1101px): `.siteTopBar` in `GUTTER_CSS` hides `Header.tsx`, and `.mainResponsive` drops its 57px top padding. Below 1101px the header stays as the phone-only bar (menu, account, Get Started).
- Left sidebar: `withStickyCta()` in `src/App.tsx` wraps `<Sidebar>` in a scroll column plus a fixed footer (Get Started + Sign In when logged out, account button when logged in). The aside itself is `overflow: hidden`.
- Right rail top links (Workspace / How it works / Plans) live in `src/features/shell/RightBar.tsx` and highlight off the current `view`; Quick and Settings icons were removed on purpose.

## Auth and onboarding
- The live sign-up sheet and its 3-stage onboarding (account type → purpose/industry → interests) are in `src/features/auth/AuthModal.tsx`. `OnboardingModal.tsx` is legacy and not imported anywhere; change `AuthModal`.
- Account types: UI says "Company account" / "Personal account"; the database stores `account_type` as `enterprise` / `personal`.
- Supabase config comes from Vault at build time (`vite.config.ts` injects `NEXT_PUBLIC_SUPABASE_ANON_KEY` as `VITE_SUPABASE_ANON_KEY`); the service-role key is never used in `src/`.
- Migrations live in `supabase/migrations` and are run by the user in the Supabase dashboard. Empirical rule: an invalid anon key returns 401 on `/auth/v1/health`, so no session and no onboarding can be reached live.

## Settings pages
- Company Settings and Workspace Settings are sectioned in `src/features/account/AccountPages.tsx` (`SettingsPage` header + tablist). Section ids: company `profile/team/billing/security/api/usage`; workspace `general/members/defaults/files/notifications`.
- `supabase/migrations/0019_company_workspace_settings.sql` adds the columns these forms save to (`company_website`, `company_country`, `company_logo_url`, `workspace_description/icon/color`, `default_export`, `ocr_quality`, `workspace_members.permission`) and the public `company-logos` bucket. Run it before the new controls can persist.
- Seats per plan for the Team Members counter live in `PLAN_SEATS` in `AccountPages.tsx` (free 1, core 3, professional 5, enterprise 10).

## Capturing session-gated screens
- To screenshot onboarding stages before real auth works, serve the dev server on port 3000 (the browser tool only reaches 3000), add a temporary root `shots.html` + `src/shots-boot.tsx` that seeds `sb-<ref>-auth-token` in localStorage, stubs `window.fetch` for `/rest/v1/profiles` and `/auth/v1/*`, and renders `<AuthProvider><AuthModal /></AuthProvider>`. Delete both files and restart the preview job afterwards; a root html file in `public/` is served raw and fails on the React refresh preamble.
- The same harness pattern works for any account page: seed `pdflexi-auth` with a fake session and stub `/rest/v1/*` routes (profiles, workspace_members, developer_api_keys, invoices, notifications).
