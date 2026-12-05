# Company registration and activity compliance verification

## Goal and users
Companies signing up for PDFlexi must say in one sentence what they do before they get a workspace.
The operator (site owner, acting as Super Admin) must be able to accept, park for review, or
permanently reject a company — without ever locking himself out. "Working" means: a company submits
Step 2, the decision is taken by the database, the UI never invents an approval, a rejected identity
is fingerprinted, and the owner can see, search and lift every block at `#/admin/blocked`.

## Scope
In scope: activity reference data, company record, fingerprint blocking, manual review queue,
whitelist, role-based bypass, test mode, the Step 2 screen, the admin panel, the publishing gate and
the warning/suspension/ban strikes.
Out of scope for now: document upload to storage, email/OTP verification, Luhn/TIN checksum
validation, automated website crawling, and the public directory.

## Architecture
- **Backend = Supabase Postgres.** The app is a static Vite SPA, so every rule that must not be
  bypassable lives in `security definer` functions and RLS, not in React.
- `public.industry_taxonomy` — level 1 (main industry) and level 2 (sub-industry) with a status of
  `supported` / `forbidden`, plus keyword lists used to scan free text. Display names are neutral;
  no religious wording reaches the UI.
- `public.companies` — one row per owner: the declared activity sentence, classification, status
  (`pending_verification`, `approved`, `rejected`, `manual_review`, `reverification`, `suspended`,
  `banned`), `industry_locked`, `strike_count`, `probation_ends_at`.
- `public.blocked_fingerprints` — SHA-256 hashes of email, domain, phone, website, tax id with a
  masked label, reason, date and lift status. Free-mail domains are never fingerprinted.
- `public.owner_whitelist` — email / domain / phone that can never be blocked.
- `public.manual_review_queue`, `public.verification_events`, `public.verification_documents`.
- `public.app_settings` — `test_mode`.
- `profiles.platform_role` — `user` | `super_admin`; the super admin bypasses fingerprinting.
- RPCs: `submit_company_registration`, `compliance_classify_activity`,
  `assert_company_can_publish`, `record_compliance_strike`, `am_i_super_admin`, and the `admin_*`
  family, all guarded by `is_super_admin()`.
- **Auth boundary:** identity is `auth.uid()`; ownership is `companies.owner_id`; admin is
  `profiles.platform_role = 'super_admin'`. The anon key can read taxonomy and its own company only.
- **Which layer owns what:** the decision (accept / reject / review / bypass) is server side only,
  in one function. The client renders states and sends one payload; it never decides.
- Routes: `#/company-settings` shows the saved activity, new `#/admin/blocked`. An identity block is
  answered with a generic message ("We cannot create an account with this information at this
  time.") so a blocked applicant cannot probe the rules; an unsupported activity is answered with
  "Sorry, this activity is not supported on our platform at this time."

## Risks and assumptions
- Supabase Vault key can be invalid in some environments; the UI must show a real error, never a
  silent success.
- Existing accounts have no company row: the panel and settings handle that as an empty state.
- `test_mode` is database-side (a client flag could be forged to escape blocking).
- A free-text activity has no automatic accept path unless supported sub-industries carry keywords,
  so `0008` seeds them. "Clear match" = exactly one supported sub-industry's keywords appear.

## Phase 1: Compliance core, Step 2 screen, owner protection
Goal: a company can only finish onboarding through the decision function, and the owner can unblock.

- [x] `supabase/migrations/0007_halal_compliance.sql` (file name kept; it is already applied):
      taxonomy seed, companies, fingerprints, whitelist, review queue, documents, events, settings,
      role helper, decision RPC, publishing gate, strikes, admin RPCs, RLS and grants.
- [x] Step 2 "About your company": company name, supported main industry, exact sub-industry
      (no forbidden option), top declared products, website/phone/tax id, "+ Other" → manual review,
      mandatory fields, no Skip, Back arrow to step 1. Replaced by Phase 2 below.
- [x] Client sends the payload to `submit_company_registration`; a rejection stops the flow with the
      neutral message and the account is not completed.
- [x] `#/admin/blocked`: search, list, one-click unblock, whitelist add/remove, test mode toggle and
      the manual review queue — super admin only.
- [x] Postgres-backed tests for accept, reject, domain block, whitelist, super admin, test mode,
      Other → review, industry lock, unblock and the publishing gate.
- Acceptance: sign-up as a company with a supported classification completes; the same sign-up with
  Banking & Finance is refused with the neutral message and a fingerprint row appears at
  `#/admin/blocked`, where the owner unblocks it in one click.

## Phase 2: One free-text activity box, classified server-side
Goal: Step 2 asks one question — "What does your company do?" — and the database, not the browser,
decides accept / reject / review.

**Screen (client, no decision logic)**
- [x] Step 2 keeps the company name and the Contracts / Invoices / Reports / Forms chips, and
      replaces the main-industry picker, the sub-industry picker, the three product slots and the
      website / phone / tax-id fields with one required text box: label "What does your company
      do?", helper "Describe your business activity in one sentence.", 10–600 characters, inline
      error, no dead "Other" toggle. The taxonomy fetch and the industry state in `AuthModal.tsx`
      and `CompanyComplianceStep.tsx` go away.
- [x] Payload sent to `submit_company_registration`: `{ company_name, activity }`. `website`,
      `phone`, `tax_id`, `products`, `main_industry` and `sub_industry` stay accepted by the RPC as
      optional fields (company settings and future use) but Step 2 no longer sends them.
- [x] The screen renders whatever `decision`/`message` the RPC returns. No religious wording in the
      UI; the activity rejection reads exactly: "Sorry, this activity is not supported on our
      platform at this time."

**Server (new migration `supabase/migrations/0008_company_activity.sql`)**
- [x] `companies.activity text` added; the review-queue snapshot stores the sentence.
- [x] Taxonomy display names neutralised (no "Halal", no "non-interest"); supported sub-industries
      get keyword lists so a clear declaration can be recognised.
- [x] New `compliance_classify_activity(p_text text)` (security definer, stable): returns the
      forbidden keyword, or the one supported sub-industry the text clearly matches, or `review`
      when it matches nothing or several.
- [x] `submit_company_registration` replaced (`create or replace`), same rules in the same order:
      1. Super Admin and whitelist bypass first — still inside the RPC, still no fingerprints.
      2. Blocked identities checked by hashed email / domain / website / phone / tax_id when
         supplied; free-mail domains still not fingerprinted; unchanged generic message.
      3. Forbidden keyword in the activity, or a forbidden taxonomy match → `rejected`, status
         `rejected`, fingerprints written **unless** `compliance_test_mode()` is on. Message:
         "Sorry, this activity is not supported on our platform at this time."
      4. Clearly supported activity → `accepted`, `pending_verification`, classification and
         `industry_label` stored.
      5. Anything else → `manual_review` with a queue row.
- [x] `assert_company_can_publish` also scans the stored `companies.activity`.
- [x] Nothing new is decided in the client; no browser fingerprinting; TEST_MODE and the Super Admin
      exemption stay inside the RPC / `compliance_test_mode()`.

**Tests**
- [x] `tests/compliance.test.mjs` (DB, runs when Postgres is available): forbidden sentence rejected
      with the exact neutral message and a fingerprint; same sentence under TEST_MODE writes no
      fingerprint; unclear sentence → `manual_review`; clear sentence → `accepted`; whitelisted and
      Super Admin bypass; publish gate catches a stored activity; unblock still works.
- [x] New `tests/company-activity.test.mjs` (always runs): one activity box in the step, no industry
      picker or product slot sent, and no client reference to `blocked_fingerprints` or `test_mode`.

Acceptance: "We sell clothing and textiles" → `pending_verification`; "We run a consumer lending
business" → the neutral rejection with a fingerprint at `#/admin/blocked`; "We do several things
across trade and services" → `manual_review`. The owner can unblock everything, including on his own
accounts.

## Phase 3: Automated re-verification
Cron scanning of published listings and website content against the forbidden keywords, automatic
strike escalation and a re-verification flow for locked industries.

## Phase 4: Public company directory
Approved companies only, searchable by industry and certified products.
