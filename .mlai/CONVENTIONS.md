# Conventions

## Guards (added after a mistake repeated)
- Before calling UI work done, render it in the browser at 390px and 1280px and check overflow, clipped text, overlap and contrast.
- Fix overflow, clipped text, overlap and low contrast that the browser check reports before calling UI work done.
- Before finishing, stop the servers and background commands you started; long-lived work goes in a job or the preview.
- Report a test, build or fix as passing only after running it in the same task; quote the command and its result, and write "Not verified:" otherwise.

## Auth and onboarding
- The live sign-up sheet and its 3-stage onboarding (account type → purpose/industry → interests) are in `src/features/auth/AuthModal.tsx`. `OnboardingModal.tsx` is legacy and not imported anywhere; change `AuthModal`.
- Account types: UI says "Company account" / "Personal account"; the database stores `account_type` as `enterprise` / `personal`.
- Supabase config comes from Vault at build time (`vite.config.ts` injects `NEXT_PUBLIC_SUPABASE_ANON_KEY` as `VITE_SUPABASE_ANON_KEY`); the service-role key is never used in `src/`.
- Migrations live in `supabase/migrations` and are run by the user in the Supabase dashboard. Empirical rule: an invalid anon key returns 401 on `/auth/v1/health`, so no session and no onboarding can be reached live.

## Capturing session-gated screens
- To screenshot onboarding stages before real auth works, serve the dev server on port 3000 (the browser tool only reaches 3000), add a temporary root `shots.html` + `src/shots-boot.tsx` that seeds `sb-<ref>-auth-token` in localStorage, stubs `window.fetch` for `/rest/v1/profiles` and `/auth/v1/*`, and renders `<AuthProvider><AuthModal /></AuthProvider>`. Delete both files and restart the preview job afterwards; a root html file in `public/` is served raw and fails on the React refresh preamble.
