# Company registration and halal compliance verification

## Goal and users
Companies signing up for PDFlexi must declare what they do (main industry → exact sub-industry →
top declared products) before they get a workspace. The operator (site owner, acting as Super
Admin) must be able to accept, park for review, or permanently reject a company — without ever
locking himself out. "Working" means: a company submits Step 2, the decision is taken by the
database, the UI never invents an approval, a rejected identity is fingerprinted, and the owner can
see, search and lift every block at `#/admin/blocked`.

## Scope
In scope (Phase 1): classification reference data, company record, fingerprint blocking, manual
review queue, whitelist, role-based bypass, test mode, the Step 2 screen, the admin panel, the
publishing gate and the warning/suspension/ban strikes.
Out of scope for now: document upload to storage, email/OTP verification, Luhn/TIN checksum
validation, automated website crawling, and the public directory.

## Architecture
- **Backend = Supabase Postgres.** The app is a static Vite SPA, so every rule that must not be
  bypassable lives in `security definer` functions and RLS, not in React.
- `public.industry_taxonomy` — level 1 (main industry) and level 2 (sub-industry) with a status of
  `supported` / `forbidden`, plus keyword lists used to scan free text.
- `public.companies` — one row per owner: classification, declared products, contact identities,
  status (`pending_verification`, `approved`, `rejected`, `manual_review`, `reverification`,
  `suspended`, `banned`), `industry_locked`, `strike_count`, `probation_ends_at`.
- `public.blocked_fingerprints` — SHA-256 hashes of email, domain, phone, website, tax id with a
  masked label, reason, date and lift status. Free-mail domains are never fingerprinted.
- `public.owner_whitelist` — email / domain / phone that can never be blocked.
- `public.manual_review_queue`, `public.verification_events`, `public.verification_documents`.
- `public.app_settings` — `test_mode`.
- `profiles.platform_role` — `user` | `super_admin`; the super admin bypasses fingerprinting.
- RPCs: `submit_company_registration`, `assert_company_can_publish`,
  `record_compliance_strike`, `am_i_super_admin`, and the `admin_*` family, all guarded by
  `is_super_admin()`.
- **Auth boundary:** identity is `auth.uid()`; ownership is `companies.owner_id`; admin is
  `profiles.platform_role = 'super_admin'`. The anon key can read taxonomy and its own company only.
- **Which layer owns what:** the decision (accept / reject / review / bypass) is server side only,
  in one function. The client renders states and sends one payload; it never decides.
- Routes: existing `#/company-settings` shows the saved classification; new `#/admin/blocked`.
  Rejection is answered with a neutral message ("We cannot create an account with this information
  at this time.") so a blocked applicant cannot probe the rules.

## Risks and assumptions
- Supabase Vault key can be invalid in some environments; the UI must show a real error, never a
  silent success.
- Existing accounts have no company row: the panel and settings handle that as an empty state.
- `test_mode` is database-side (a client flag could be forged to escape blocking).

## Phase 1: Compliance core, Step 2 screen, owner protection
Goal: a company can only finish onboarding through the decision function, and the owner can unblock.

- [ ] `supabase/migrations/0007_halal_compliance.sql`: taxonomy seed, companies, fingerprints,
      whitelist, review queue, documents, events, settings, role helper, decision RPC, publishing
      gate, strikes, admin RPCs, RLS and grants.
- [ ] Step 2 "About your company": company name, supported main industry, exact sub-industry
      (no forbidden option), top declared products, website/phone/tax id, "+ Other" → manual review,
      mandatory fields, no Skip, Back arrow to step 1.
- [ ] Client sends the payload to `submit_company_registration`; a rejection stops the flow with the
      neutral message and the account is not completed.
- [ ] `#/admin/blocked`: search, list, one-click unblock, whitelist add/remove, test mode toggle and
      the manual review queue — super admin only.
- [ ] Postgres-backed tests for accept, reject, domain block, whitelist, super admin, test mode,
      Other → review, industry lock, unblock and the publishing gate.
- Acceptance: sign-up as a company with a supported classification completes; the same sign-up with
  Banking & Finance is refused with the neutral message and a fingerprint row appears at
  `#/admin/blocked`, where the owner unblocks it in one click.

## Phase 2: Verification documents and identity checks
Upload commercial registration and tax certificate to storage, verify website ownership and phone
(email OTP first), and require both before status leaves `pending_verification`.

## Phase 3: Automated re-verification
Cron scanning of published listings and website content against the forbidden keywords, automatic
strike escalation and a re-verification flow for locked industries.

## Phase 4: Public company directory
Approved companies only, searchable by industry and certified products.
