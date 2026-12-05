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

## Phase 2: One field of work, a fixed blocklist, decided server-side
Goal: Step 2 asks one question — "Your field of work" — and the database, not the browser, decides
reject or accept. No pickers, no manual-review detour for a sign-up.

**Screen (client, no decision logic)**
- [x] Step 2 keeps the company name, the Contracts / Invoices / Reports / Forms chips with the
      Other box, and one required single-line field, label "Your field of work", helper "Write your
      field of work in a word or two.", example "e.g. Textiles, logistics, restaurants", 2–80
      characters, inline error. The industry pickers, the three product slots and the website /
      phone / tax-id fields are gone.
- [x] Payload sent to `submit_company_registration`: `{ company_name, activity }`.
- [x] The screen renders whatever `decision`/`message` the RPC returns and only moves to "Check your
      email" on `accepted`. The rejection reads exactly: "Sorry, this activity is not supported on
      our platform at this time." No religious wording anywhere.

**Server (`supabase/migrations/0010_activity_blocklist.sql`, after 0008 and 0009)**
- [x] `public.activity_blocklist(term, category)` holds the whole list, one row per term, RLS on and
      no grants: the browser cannot read it. Categories: pork, alcohol, gambling, tobacco, finance,
      drugs, adult, divination.
- [x] `compliance_forbidden_keyword(text)` scans that table only, whole-word, longest term first.
      The taxonomy's older keyword arrays no longer gate a registration.
- [x] `compliance_classify_activity(text)` returns `forbidden` or `accepted`; a single supported
      match still supplies `industry_label`, zero or several no longer send anyone to a human.
- [x] `submit_company_registration` replaced: the blocklist scan runs first among the checks, before
      disposable-inbox and fingerprint lookups. Restricted → `rejected` + the neutral message +
      fingerprints (unless `compliance_test_mode()`); anything else → `accepted`,
      `pending_verification`. Super Admin and the whitelist still bypass; a certified company that
      edits its sentence is sent to re-verification instead of being blocked.
- [x] `compliance_preview_activity(text, email)` (0009) answers rejected / invalid / accepted before
      the email step, signed out, with no writes; the client fails closed if it errors.
- [x] `assert_company_can_publish` scans the stored `companies.activity` with the same list.

**Tests**
- [x] `tests/compliance.test.mjs` (DB, real Postgres): every term of the list is present; the two
      reported sentences are rejected before the email step; a forbidden word rejects and a normal
      sentence passes; TEST_MODE writes no fingerprint; unclear sentence accepted with an `Other`
      label; whitelisted and Super Admin bypass; publish gate and re-verification still work.
- [x] `tests/company-activity.test.mjs` (always runs): one field of work, chips kept, no picker, no
      client reference to `blocked_fingerprints` or `test_mode`.

Acceptance: "We sell alcoholic beverages and wine" and "We trade in selling pork meat" → the neutral
rejection on Step 2, never "Check your email"; "We repair bicycles and sell spare parts" → accepted,
`pending_verification`.

## Phase 3: Automated re-verification
Cron scanning of published listings and website content against the forbidden keywords, automatic
strike escalation and a re-verification flow for locked industries.

## Phase 4: Public company directory
Approved companies only, searchable by industry and certified products.
