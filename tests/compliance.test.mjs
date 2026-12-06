import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// The company decision is server-side, so this suite runs the real migrations on a
// scratch Postgres, signs users in through request.jwt.claim.sub the way PostgREST
// does, and asserts the stored state after every call.
const ADMIN_URL = process.env.PG_ADMIN_URL || "postgresql://ubuntu:ubuntu@localhost:5432/postgres";
const DB = `compliance_${process.pid}`;
const DB_URL = ADMIN_URL.replace(/\/[^/]*$/, `/${DB}`);

const SHIM = `
  create schema if not exists auth;
  create table if not exists auth.users (
    id uuid primary key default gen_random_uuid(),
    email text,
    raw_user_meta_data jsonb default '{}'::jsonb
  );
  create or replace function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  do $$ begin
    if not exists (select 1 from pg_roles where rolname = 'authenticated') then
      create role authenticated;
    end if;
    if not exists (select 1 from pg_roles where rolname = 'anon') then
      create role anon;
    end if;
  end $$;
  grant usage on schema public, auth to authenticated, anon;
`;

function psql(sql, url = DB_URL) {
  return execFileSync(
    "psql",
    [url, "-q", "-t", "-A", "-F", "|", "-v", "ON_ERROR_STOP=1", "-c", sql],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  ).trim();
}

function psqlFails(sql, url = DB_URL) {
  try {
    psql(sql, url);
    return null;
  } catch (error) {
    return String(error.stderr || error.message);
  }
}

const USER = {
  supported: "a1000000-0000-4000-8000-000000000001",
  bank1: "a1000000-0000-4000-8000-000000000002",
  bank2: "a1000000-0000-4000-8000-000000000003",
  pork: "a1000000-0000-4000-8000-000000000004",
  gmail: "a1000000-0000-4000-8000-000000000005",
  admin: "a1000000-0000-4000-8000-000000000006",
  whitelisted: "a1000000-0000-4000-8000-000000000007",
  testMode: "a1000000-0000-4000-8000-000000000008",
  custom: "a1000000-0000-4000-8000-000000000009",
  throwaway: "a1000000-0000-4000-8000-000000000010",
  legacy: "a1000000-0000-4000-8000-000000000011",
  alcohol: "a1000000-0000-4000-8000-000000000012",
  porkTrade: "a1000000-0000-4000-8000-000000000013",
  mixed: "a1000000-0000-4000-8000-000000000014",
};

const ACTIVITY_MESSAGE = "Sorry, this activity is not supported on our platform at this time.";
const GENERIC_MESSAGE = "We cannot create an account with this information at this time.";

// Runs one statement as a signed-in API user, exactly as PostgREST would.
function asUser(id, sql) {
  return psql(
    `begin;
     set local role authenticated;
     set local request.jwt.claim.role = 'authenticated';
     set local request.jwt.claim.sub = '${id}';
     select ${sql};
     commit;`,
  );
}

function asAdmin(sql) {
  return asUser(USER.admin, sql);
}

// A visitor with no session yet, exactly as the Step 2 preflight reaches Postgres.
function asAnon(sql) {
  return psql(
    `begin;
     set local role anon;
     set local request.jwt.claim.role = 'anon';
     select ${sql};
     commit;`,
  );
}

function payload(overrides = {}) {
  return JSON.stringify({
    company_name: "Acme LLC",
    activity: "We sell clothing and textiles to retailers",
    ...overrides,
  }).replace(/'/g, "''");
}

function submit(userId, overrides) {
  return asUser(userId, `public.submit_company_registration('${payload(overrides)}'::jsonb)->>'decision'`);
}

let available = false;
try {
  psql("select 1", ADMIN_URL);
  available = true;
} catch {
  available = false;
}

const skip = available ? false : "no local Postgres (start it with `mlai-service start postgres`)";

test.after(() => {
  if (!available) return;
  try {
    psql(`drop database if exists ${DB} with (force)`, ADMIN_URL);
  } catch {
    // a leftover scratch database is harmless
  }
});

test("the compliance migrations build the taxonomy and are re-runnable", { skip }, () => {
  psql(`drop database if exists ${DB}`, ADMIN_URL);
  psql(`create database ${DB}`, ADMIN_URL);
  psql(SHIM);
  const profiles = readFileSync(new URL("../supabase/migrations/0001_profiles.sql", import.meta.url), "utf8");
  const interests = readFileSync(new URL("../supabase/migrations/0002_interests.sql", import.meta.url), "utf8");
  const compliance = readFileSync(new URL("../supabase/migrations/0007_halal_compliance.sql", import.meta.url), "utf8");
  const activity = readFileSync(new URL("../supabase/migrations/0008_company_activity.sql", import.meta.url), "utf8");
  const preflight = readFileSync(new URL("../supabase/migrations/0009_activity_preflight.sql", import.meta.url), "utf8");
  const blocklist = readFileSync(new URL("../supabase/migrations/0010_activity_blocklist.sql", import.meta.url), "utf8");
  const lockout = readFileSync(new URL("../supabase/migrations/0011_signup_rejection_lockout.sql", import.meta.url), "utf8");
  const device = readFileSync(new URL("../supabase/migrations/0012_device_fingerprint_block.sql", import.meta.url), "utf8");
  const writePath = readFileSync(new URL("../supabase/migrations/0013_write_path_device_block.sql", import.meta.url), "utf8");
  const providerGate = readFileSync(new URL("../supabase/migrations/0014_oauth_account_gate.sql", import.meta.url), "utf8");
  const stages = readFileSync(new URL("../supabase/migrations/0015_signup_stages_before_profile.sql", import.meta.url), "utf8");
  const finish = readFileSync(new URL("../supabase/migrations/0016_complete_onboarding.sql", import.meta.url), "utf8");
  const grants = readFileSync(new URL("../supabase/migrations/0017_profile_grants.sql", import.meta.url), "utf8");
  for (const sql of [profiles, interests, compliance, activity, preflight, blocklist, lockout, device, writePath, providerGate, stages, finish, grants,
                     compliance, activity, preflight, blocklist, lockout, device, writePath, providerGate, stages, finish, grants]) psql(sql);
  psql("grant select, insert, update, delete on all tables in schema public to authenticated");

  assert.equal(psql("select count(*) from public.industry_taxonomy where level = 1 and status = 'supported'"), "14");
  assert.equal(psql("select count(*) from public.industry_taxonomy where slug = 'banking-finance' and status = 'forbidden'"), "1");
  assert.equal(
    psql("select count(*) from public.industry_taxonomy c join public.industry_taxonomy p on p.id = c.parent_id where c.slug = 'trade-clothing' and p.slug = 'trade'"),
    "1",
  );
  assert.equal(psql("select public.compliance_domain('https://www.Example.com/path?x=1')"), "example.com");
  assert.equal(psql("select public.compliance_test_mode()"), "f");
  // Global audience: no religious wording in any label the UI can show.
  assert.equal(psql("select count(*) from public.industry_taxonomy where name ilike '%halal%' or name ilike '%haram%' or name ilike '%non-interest%'"), "0");
  // The supported path needs keywords, or every free-text declaration would go to review.
  assert.ok(Number(psql("select count(*) from public.industry_taxonomy where level = 2 and status = 'supported' and cardinality(keywords) > 0")) >= 40);
});

test("signups exist before the decision runs", { skip }, () => {
  psql(`insert into auth.users (id, email) values
    ('${USER.supported}', 'ops@acme-trade.com'),
    ('${USER.bank1}', 'finance@interest-bank.com'),
    ('${USER.bank2}', 'other@interest-bank.com'),
    ('${USER.pork}', 'halal-check@gmail.com'),
    ('${USER.gmail}', 'innocent@gmail.com'),
    ('${USER.admin}', 'owner@pdflexi.app'),
    ('${USER.whitelisted}', 'partner@partner-bank.com'),
    ('${USER.testMode}', 'bad@test-bank.com'),
    ('${USER.custom}', 'hello@custom-mining.com'),
    ('${USER.throwaway}', 'temp@mailinator.com'),
    ('${USER.legacy}', 'ops@legacy-trade.com'),
    ('${USER.alcohol}', 'owner@cellar-traders.example'),
    ('${USER.porkTrade}', 'owner@meat-traders.example'),
    ('${USER.mixed}', 'ops@mixed-trade.example')`);
  // 0015 stops creating a profile with the auth user, so the fixture writes the rows
  // that finished onboarding earlier — except the admin, whose role is set next.
  psql(`insert into public.profiles (id, email)
        select id, email from auth.users where id <> '${USER.admin}'
        on conflict (id) do nothing`);
  psql(`insert into public.profiles (id, email) values ('${USER.admin}', 'owner@pdflexi.app')`);
  psql(`update public.profiles set platform_role = 'super_admin' where id = '${USER.admin}'`);
  assert.equal(psql(`select platform_role from public.profiles where id = '${USER.admin}'`), "super_admin");
});

test("one clear sentence is accepted and stored as pending verification", { skip }, () => {
  assert.equal(submit(USER.supported), "accepted");
  assert.equal(
    psql(`select status || '|' || industry_label || '|' || activity from public.companies where owner_id = '${USER.supported}'`),
    "pending_verification|Trade > Clothing & Textiles|We sell clothing and textiles to retailers",
  );
  assert.equal(psql("select count(*) from public.blocked_fingerprints"), "0");
});

test("the classifier labels one match and accepts zero or several", { skip }, () => {
  assert.equal(psql("select public.compliance_classify_activity('We sell clothing and textiles')::jsonb->>'decision'"), "accepted");
  assert.equal(psql("select public.compliance_classify_activity('We sell clothing and textiles')::jsonb->>'sub_slug'"), "trade-clothing");
  assert.equal(psql("select public.compliance_classify_activity('We do several things across trade and services')::jsonb->>'decision'"), "accepted");
  assert.equal(psql("select public.compliance_classify_activity('We offer accounting and marketing services')::jsonb->>'decision'"), "accepted");
  assert.equal(psql("select public.compliance_classify_activity('We sell clothes and run a consumer lending business')::jsonb->>'decision'"), "forbidden");
});

test("an empty activity box is refused before anything is stored", { skip }, () => {
  assert.equal(submit(USER.gmail, { activity: "   " }), "invalid");
  assert.equal(
    asUser(USER.gmail, `public.submit_company_registration('${payload({ activity: "   " })}'::jsonb)->>'field'`),
    "activity",
  );
  assert.equal(psql(`select count(*) from public.companies where owner_id = '${USER.gmail}'`), "0");
});

test("a restricted activity is refused with the neutral message and fingerprinted", { skip }, () => {
  const result = JSON.parse(
    asUser(USER.bank1, `public.submit_company_registration('${payload({ activity: "We run a consumer lending business" })}'::jsonb)`),
  );
  assert.equal(result.decision, "rejected");
  assert.equal(result.message, ACTIVITY_MESSAGE);
  assert.equal(result.blocked, true);
  assert.equal(psql(`select status || '|' || rejection_code from public.companies where owner_id = '${USER.bank1}'`), "rejected|restricted_activity");
  // Email and domain for a business address; free-mail domains never.
  assert.equal(psql("select count(*) from public.blocked_fingerprints where kind = 'email' and label = 'f***@interest-bank.com'"), "1");
  assert.equal(psql("select count(*) from public.blocked_fingerprints where kind = 'domain' and label = 'interest-bank.com'"), "1");
});

test("the legacy classification payload is still honoured and refused", { skip }, () => {
  const result = JSON.parse(
    asUser(USER.legacy, `public.submit_company_registration('${payload({ main_industry: "banking-finance", sub_industry: "", products: ["Loans"] })}'::jsonb)`),
  );
  assert.equal(result.decision, "rejected");
  assert.equal(result.message, ACTIVITY_MESSAGE);
  assert.equal(psql(`select rejection_code from public.companies where owner_id = '${USER.legacy}'`), "restricted_activity");
  assert.equal(psql(`select count(*) from public.blocked_fingerprints where label = 'ops@legacy-trade.com'`), "0");
});

test("the same domain is blocked even under a different email", { skip }, () => {
  assert.equal(submit(USER.bank2), "rejected");
  assert.equal(psql("select count(*) from public.companies where owner_id = 'a1000000-0000-4000-8000-000000000003'"), "0");
  const message = asUser(USER.bank2, `public.submit_company_registration('${payload()}'::jsonb)->>'message'`);
  assert.equal(message, GENERIC_MESSAGE);
});

test("free mail domains are never fingerprinted, but a banned inbox stays banned", { skip }, () => {
  assert.equal(submit(USER.pork, { activity: "We sell ham and bacon to restaurants" }), "rejected");
  assert.equal(psql("select count(*) from public.blocked_fingerprints where kind = 'domain' and label = 'gmail.com'"), "0");

  assert.equal(submit(USER.gmail), "accepted");
  assert.equal(submit(USER.pork, { activity: "We sell clothing and textiles" }), "rejected");
});

test("disposable inboxes cannot carry a verification", { skip }, () => {
  assert.equal(submit(USER.throwaway), "invalid");
  assert.equal(psql("select count(*) from public.companies where owner_id = 'a1000000-0000-4000-8000-000000000010'"), "0");
});

test("the Super Admin bypasses the rule and writes no fingerprint", { skip }, () => {
  const before = psql("select count(*) from public.blocked_fingerprints");
  assert.equal(submit(USER.admin, { activity: "We run a consumer lending business" }), "accepted");
  assert.equal(psql("select count(*) from public.blocked_fingerprints"), before);
});

test("a whitelisted domain can never be blocked", { skip }, () => {
  asAdmin(`public.admin_add_whitelist('domain', 'partner-bank.com', 'owner partner')`);
  assert.equal(
    asAdmin(`public.admin_add_whitelist('domain', 'partner-bank.com', 'owner partner')->>'kind'`),
    "domain",
  );
  assert.equal(submit(USER.whitelisted, { activity: "We run a consumer lending business" }), "accepted");
  assert.equal(psql("select count(*) from public.blocked_fingerprints where label = 'partner-bank.com'"), "0");
});

test("TEST_MODE reports a rejection without touching the production blocklist", { skip }, () => {
  asAdmin(`public.admin_set_test_mode(true)`);
  assert.equal(psql("select public.compliance_test_mode()"), "t");
  const before = psql("select count(*) from public.blocked_fingerprints");
  assert.equal(submit(USER.testMode, { activity: "We sell cigarettes and tobacco products" }), "rejected");
  assert.equal(psql("select count(*) from public.blocked_fingerprints"), before);
  assert.equal(psql("select count(*) from public.companies where owner_id = 'a1000000-0000-4000-8000-000000000008'"), "1");
  asAdmin(`public.admin_set_test_mode(false)`);
});

test("an unclear activity is accepted with an Other label", { skip }, () => {
  assert.equal(submit(USER.custom, { activity: "We run a space mining operation" }), "accepted");
  assert.equal(
    psql(`select status || '|' || coalesce(industry_label, '') from public.companies where owner_id = '${USER.custom}'`),
    "pending_verification|Other > Other",
  );
  assert.equal(
    psql(`select count(*) from public.manual_review_queue q join public.companies c on c.id = q.company_id where c.owner_id = '${USER.custom}'`),
    "0",
  );
  // A certified company: the next tests start from an approved, locked industry.
  psql(`update public.companies set status = 'approved', industry_locked = true where owner_id = '${USER.custom}'`);
});

test("a locked industry cannot be switched by the company itself", { skip }, () => {
  const code = asUser(
    USER.custom,
    `public.submit_company_registration('${payload({ activity: "We sell stationery and general goods" })}'::jsonb)->>'code'`,
  );
  assert.equal(code, "industry_locked");
  assert.equal(psql(`select sub_industry from public.companies where owner_id = '${USER.custom}'`), "Other");
});

test("a locked industry that rewrites its sentence goes to re-verification", { skip }, () => {
  assert.equal(submit(USER.custom, { activity: "We do many different things" }), "reverification");
  assert.equal(psql(`select status from public.companies where owner_id = '${USER.custom}'`), "reverification");
  // Put the approved state back for the publishing-gate test.
  psql(`update public.companies set status = 'approved' where owner_id = '${USER.custom}'`);
});

test("the owner can unblock a fingerprint and the identity can register again", { skip }, () => {
  const id = psql("select id from public.blocked_fingerprints where kind = 'domain' and label = 'interest-bank.com'");
  assert.equal(asAdmin(`public.admin_unblock_fingerprint('${id}')->>'status'`), "lifted");
  assert.equal(psql(`select status from public.blocked_fingerprints where id = '${id}'`), "lifted");
  assert.equal(submit(USER.bank2, { activity: "We sell stationery and general goods" }), "accepted");
});

test("the admin API is closed to everyone else", { skip }, () => {
  const error = psqlFails(
    `begin; set local role authenticated; set local request.jwt.claim.sub = '${USER.gmail}';
     select public.admin_list_blocked(null); commit;`,
  );
  assert.match(String(error), /Only the Super Admin/);
});

test("a user cannot promote himself to Super Admin", { skip }, () => {
  const error = psqlFails(
    `begin; set local role authenticated; set local request.jwt.claim.sub = '${USER.gmail}';
     update public.profiles set platform_role = 'super_admin' where id = '${USER.gmail}'; commit;`,
  );
  assert.match(String(error), /Only the Super Admin can change platform roles/);
  assert.equal(psql(`select platform_role from public.profiles where id = '${USER.gmail}'`), "user");
});

test("blocked rows are invisible to a normal session", { skip }, () => {
  const visible = asUser(USER.gmail, "count(*) from public.blocked_fingerprints");
  assert.equal(visible, "0");
  assert.ok(Number(psql("select count(*) from public.blocked_fingerprints")) > 0);
  // Owners only see their own company row.
  assert.equal(asUser(USER.gmail, "count(*) from public.companies"), "1");
  assert.equal(
    asUser(USER.gmail, `count(*) from public.companies where owner_id = '${USER.supported}'`),
    "0",
  );
});

test("the publishing gate scans the stored declaration and opens re-verification", { skip }, () => {
  const companyId = psql(`select id from public.companies where owner_id = '${USER.custom}'`);
  assert.equal(asUser(USER.custom, `public.assert_company_can_publish('${companyId}', 'Cotton shirts')::jsonb->>'allowed'`), "true");

  // The stored sentence is scanned even when the listing text is clean.
  psql(`update public.companies set activity = 'We run a consumer lending business' where id = '${companyId}'`);
  assert.equal(
    asUser(USER.custom, `public.assert_company_can_publish('${companyId}', 'Cotton shirts')::jsonb->>'code'`),
    "restricted_activity",
  );
  assert.equal(psql(`select status from public.companies where id = '${companyId}'`), "reverification");
  assert.equal(psql(`select count(*) from public.manual_review_queue where company_id = '${companyId}' and status = 'open'`), "1");

  // The review queue still resolves a re-verification, and approval keeps the lock.
  const reviewId = psql(`select id from public.manual_review_queue where company_id = '${companyId}' and status = 'open'`);
  asAdmin(`public.admin_resolve_review('${reviewId}', 'approve')`);
  assert.equal(
    psql(`select status || '|' || industry_locked from public.companies where id = '${companyId}'`),
    "approved|true",
  );
});

test("strikes escalate warning, suspension, then a permanent ban", { skip }, () => {
  const companyId = psql(`select id from public.companies where owner_id = '${USER.supported}'`);
  assert.equal(asAdmin(`public.record_compliance_strike('${companyId}', 'first')::jsonb->>'kind'`), "warning");
  assert.equal(asAdmin(`public.record_compliance_strike('${companyId}', 'second')::jsonb->>'kind'`), "suspension");
  assert.equal(asAdmin(`public.record_compliance_strike('${companyId}', 'third')::jsonb->>'kind'`), "ban");
  assert.equal(psql(`select status || '|' || strike_count from public.companies where id = '${companyId}'`), "banned|3");
  assert.equal(psql("select count(*) from public.blocked_fingerprints where label = 'acme-trade.com'"), "1");
});

test("the two reported sentences are refused before the email step", { skip }, () => {
  const reported = ["We sell alcoholic beverages and wine", "We trade in selling pork meat"];
  for (const activity of reported) {
    const quoted = activity.replace(/'/g, "''");
    // Signed out, as Step 2 is before the confirmation link: the preflight is the gate.
    assert.equal(
      asAnon(`public.compliance_preview_activity('${quoted}')::jsonb->>'decision'`),
      "rejected",
    );
    assert.equal(
      asAnon(`public.compliance_preview_activity('${quoted}')::jsonb->>'message'`),
      ACTIVITY_MESSAGE,
    );
  }
  // Signed in: the write-side RPC reaches the same verdict and stores no verification.
  assert.equal(submit(USER.alcohol, { activity: reported[0] }), "rejected");
  assert.equal(submit(USER.porkTrade, { activity: reported[1] }), "rejected");
  assert.equal(
    psql(`select count(*) from public.companies where owner_id in ('${USER.alcohol}', '${USER.porkTrade}') and status = 'rejected'`),
    "2",
  );
});

test("the blocklist table holds every restricted term, in full", { skip }, () => {
  const terms = [
    // Pork and its products
    "pork", "pig", "pigs", "swine", "ham", "bacon", "lard", "pepperoni",
    // Alcohol
    "alcohol", "alcoholic", "wine", "beer", "liquor", "spirits", "vodka",
    "whisky", "whiskey", "champagne", "brewery", "winery", "bar", "pub", "nightclub",
    // Gambling
    "gambling", "gamble", "betting", "bet", "casino", "lottery", "poker",
    "slot", "slots", "bingo",
    // Tobacco
    "tobacco", "cigarette", "cigarettes", "cigar", "cigars", "vape", "vaping",
    "e-cigarette", "hookah", "shisha",
    // Interest-based banking and finance
    "bank", "banking", "conventional bank", "commercial bank", "interest",
    "lending", "loan", "loans", "credit card", "usury", "riba", "pawn", "payday loan",
    // Drugs
    "drugs", "drug", "cannabis", "marijuana", "cocaine", "heroin", "narcotics",
    // Adult content
    "adult entertainment", "porn", "pornography", "escort", "strip club", "sex shop",
    // Divination
    "horoscope", "astrology", "fortune telling", "tarot",
  ];
  assert.equal(psql("select count(*) from public.activity_blocklist"), String(terms.length));
  for (const term of terms) {
    assert.equal(
      psql(`select count(*) from public.activity_blocklist where term = '${term}'`),
      "1",
      `${term} must be in the blocklist`,
    );
  }
});

test("a normal sentence without a blocklisted word passes", { skip }, () => {
  const sentence = "We repair bicycles and sell spare parts to local shops";
  assert.equal(
    asAnon(`public.compliance_preview_activity('${sentence}')::jsonb->>'decision'`),
    "accepted",
  );
  assert.equal(submit(USER.gmail, { activity: sentence }), "accepted");
  assert.equal(
    psql(`select status from public.companies where owner_id = '${USER.gmail}'`),
    "pending_verification",
  );
});

test("a one-word field of work is enough, and a blocked word still stops it", { skip }, () => {
  assert.equal(asAnon(`public.compliance_preview_activity('textiles')::jsonb->>'decision'`), "accepted");
  assert.equal(asAnon(`public.compliance_preview_activity('wine')::jsonb->>'decision'`), "rejected");
  assert.equal(
    asAnon(`public.compliance_preview_activity('wine')::jsonb->>'message'`),
    "Sorry, this activity is not supported on our platform at this time.",
  );
});

test("the forbidden scan runs before the supported match", { skip }, () => {
  const sentence = "We sell wine and clothing to retailers";
  // "clothing" alone is supported; the forbidden word must win.
  assert.equal(
    asAnon(`public.compliance_preview_activity('${sentence}')::jsonb->>'decision'`),
    "rejected",
  );
  assert.equal(submit(USER.mixed, { activity: sentence }), "rejected");
});

test("the preflight writes nothing and never echoes the matched word", { skip }, () => {
  const before = psql("select count(*) from public.blocked_fingerprints");
  const pork = asAnon("public.compliance_preview_activity('We trade in selling pork meat')::text");
  const wine = asAnon("public.compliance_preview_activity('We sell alcoholic beverages and wine')::text");
  assert.equal(psql("select count(*) from public.blocked_fingerprints"), before);
  assert.equal(/pork|pig|ham|bacon/i.test(pork), false);
  assert.equal(/alcohol|wine|beer|liquor/i.test(wine), false);
});

test("a whitelisted owner address passes the preflight, a blank one does not", { skip }, () => {
  asAdmin(`public.admin_add_whitelist('domain', 'owner-office.example', 'owner office')`);
  assert.equal(
    asAnon("public.compliance_preview_activity('We sell alcoholic beverages and wine', 'boss@owner-office.example')::jsonb->>'decision'"),
    "accepted",
  );
  assert.equal(
    asAnon("public.compliance_preview_activity('   ')::jsonb->>'decision'"),
    "invalid",
  );
});

const LOCK = {
  retry: "a1000000-0000-4000-8000-000000000015",
  spare: "a1000000-0000-4000-8000-000000000016",
};

function previewField(field, text, email) {
  return asAnon(`public.compliance_preview_activity('${text}', '${email}')::jsonb->>'${field}'`);
}

test("a rejected sign-up is remembered and refused even with a supported field of work", { skip }, () => {
  psql(`insert into auth.users (id, email) values
    ('${LOCK.retry}', 'retry@lockout-trade.example'),
    ('${LOCK.spare}', 'spare@lockout-trade.example')`);

  assert.equal(previewField("decision", "We sell alcoholic beverages and wine", "retry@lockout-trade.example"), "rejected");
  assert.equal(previewField("decision", "We trade in selling pork meat", "spare@lockout-trade.example"), "rejected");
  assert.equal(
    psql("select count(*) from public.blocked_fingerprints where source = 'preflight' and kind = 'email' and status = 'active'"),
    "2",
  );

  // The address is remembered, not the sentence: a supported activity is still refused.
  assert.equal(previewField("decision", "We repair bicycles and sell spare parts", "retry@lockout-trade.example"), "rejected");
  assert.equal(previewField("blocked", "We repair bicycles and sell spare parts", "retry@lockout-trade.example"), "true");
  assert.equal(
    previewField("message", "We repair bicycles and sell spare parts", "retry@lockout-trade.example"),
    ACTIVITY_MESSAGE,
  );

  // The write side agrees once that address holds a session.
  assert.equal(submit(LOCK.retry, { company_name: "Retry Bikes", activity: "We repair bicycles and sell spare parts" }), "rejected");
  assert.equal(psql(`select count(*) from public.companies where owner_id = '${LOCK.retry}'`), "0");

  // Only that address was remembered: a colleague on the same domain still gets through.
  assert.equal(previewField("decision", "We repair bicycles and sell spare parts", "colleague@lockout-trade.example"), "accepted");
});

const FP_SIGNUP = { first: "a1000000-0000-4000-8000-000000000017", second: "a1000000-0000-4000-8000-000000000018" };
const FP_A = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const FP_B = "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210";

function previewWith(text, email, fingerprint) {
  return asAnon(`public.compliance_preview_activity('${text}', '${email}', '${fingerprint}')::jsonb`);
}

test("a refused sign-up blocks the device as well as the address", { skip }, () => {
  psql(`insert into auth.users (id, email) values
    ('${FP_SIGNUP.first}', 'first@device-trade.example'),
    ('${FP_SIGNUP.second}', 'second@device-trade.example')`);

  const first = JSON.parse(previewWith("We sell alcoholic beverages and wine", "first@device-trade.example", FP_A));
  assert.equal(first.decision, "rejected");
  assert.equal(
    psql("select count(*) from public.blocked_fingerprints where kind = 'fingerprint' and status = 'active' and source = 'preflight'"),
    "1",
  );

  // A second inbox on the same device, with a supported sentence, is still refused.
  const second = JSON.parse(previewWith("We repair bicycles and sell spare parts", "second@device-trade.example", FP_A));
  assert.equal(second.decision, "rejected");
  assert.equal(second.blocked, true);
  assert.equal(second.message, ACTIVITY_MESSAGE);

  // Another device on a fresh address gets through.
  const other = JSON.parse(previewWith("We repair bicycles and sell spare parts", "fresh@device-trade.example", FP_B));
  assert.equal(other.decision, "accepted");
});

test("a malformed device hash is ignored rather than stored", { skip }, () => {
  assert.equal(psql("select public.compliance_signup_fingerprint('not-a-hash') is null"), "t");
  assert.equal(psql(`select public.compliance_signup_fingerprint('${FP_A.toUpperCase()}')`), FP_A);
  const before = psql("select count(*) from public.blocked_fingerprints");
  JSON.parse(previewWith("We sell alcoholic beverages and wine", "anon@device-trade.example", "short"));
  assert.equal(psql("select count(*) from public.blocked_fingerprints"), before);
});

test("the preflight remembers real sign-ups only, and never the owner's own address", { skip }, () => {
  const before = psql("select count(*) from public.blocked_fingerprints");

  assert.equal(previewField("decision", "We sell alcoholic beverages and wine", "stranger@no-signup.example"), "rejected");
  assert.equal(psql("select count(*) from public.blocked_fingerprints"), before);

  assert.equal(previewField("decision", "We sell alcoholic beverages and wine", "owner@pdflexi.app"), "accepted");
  assert.equal(psql("select count(*) from public.blocked_fingerprints"), before);
});

test("a signed-in submission is refused when the device is blocked, even with a supported sentence", { skip }, () => {
  const device = "a1b2c3d4e5f60718293a4b5c6d7e8f901a2b3c4d5e6f708192a3b4c5d6e7f801";

  // The preflight has already refused this device.
  const first = JSON.parse(previewWith("We trade in selling pork meat", "device@write-path.example", device));
  assert.equal(first.decision, "rejected");

  const answer = JSON.parse(
    asUser(USER.supported, `public.submit_company_registration('${payload({ activity: "We sell stationery and general goods" })}'::jsonb, '${device}')`),
  );
  assert.equal(answer.decision, "rejected");
  assert.equal(answer.code, "blocked_device");

  // A different device still gets through the same call.
  const other = JSON.parse(
    asUser(USER.supported, `public.submit_company_registration('${payload({ activity: "We sell stationery and general goods" })}'::jsonb, '${"f".repeat(64)}')`),
  );
  assert.notEqual(other.code, "blocked_device");
});

test("TEST_MODE keeps a restricted test sign-up out of the real list", { skip }, () => {
  asAdmin("public.admin_set_test_mode(true)");
  const before = psql("select count(*) from public.blocked_fingerprints");
  assert.equal(previewField("decision", "We sell alcoholic beverages and wine", "bad@test-bank.com"), "rejected");
  assert.equal(psql("select count(*) from public.blocked_fingerprints"), before);
  asAdmin("public.admin_set_test_mode(false)");
  assert.equal(psql("select public.compliance_test_mode()"), "f");
});

test("a blocked address cannot sign back in with another provider", { skip }, () => {
  const device = "a1b2c3d4e5f60718293a4b5c6d7e8f901a2b3c4d5e6f708192a3b4c5d6e7f801";

  // The address refused during email sign-up answers the same way for a Google,
  // Microsoft or GitHub session: the query is the same blocklist row.
  assert.equal(asUser(USER.pork, `public.compliance_account_block(null)->>'blocked'`), "true");
  assert.equal(asUser(USER.pork, `public.compliance_account_block(null)->>'message'`), ACTIVITY_MESSAGE);
  assert.equal(asUser(USER.pork, `public.compliance_account_block(null)->>'decision'`), "rejected");

  // A blocked business domain covers every inbox on it — until the owner lifts the
  // block, which the gate respects exactly like the email write path does.
  assert.equal(asUser(USER.bank2, `public.compliance_account_block(null)->>'blocked'`), "false");
  assert.equal(asUser(USER.gmail, `public.compliance_account_block(null)->>'blocked'`), "false");

  psql(`insert into public.blocked_fingerprints (kind, value_hash, label, reason)
        values ('domain', public.compliance_hash('gate-check.example'), 'gate-check.example', 'test')`);
  psql(`insert into auth.users (id, email)
        values ('b2000000-0000-4000-8000-000000000001', 'ops@gate-check.example')
        on conflict do nothing`);
  assert.equal(
    asUser("b2000000-0000-4000-8000-000000000001", `public.compliance_account_block(null)->>'blocked'`),
    "true",
  );

  // The device block answers on a live session too, whatever address signs in.
  assert.equal(asUser(USER.gmail, `public.compliance_account_block('${device}')->>'blocked'`), "true");
  assert.equal(asUser(USER.gmail, `public.compliance_account_block('${"f".repeat(64)}')->>'blocked'`), "false");

  // Only a signed-in caller may ask; a visitor is answered by the preflight instead.
  assert.ok(psqlFails(`begin; set local role anon; select public.compliance_account_block(null); commit;`));
});

test("no provider can finish onboarding for a blocked address, personal or company", { skip }, () => {
  const refused = psqlFails(`begin;
    set local role authenticated;
    set local request.jwt.claim.sub = '${USER.pork}';
    update public.profiles set onboarding_completed = true where id = '${USER.pork}';
    commit;`);
  assert.match(String(refused), /Sorry, this activity is not supported on our platform at this time\./);
  assert.equal(psql(`select onboarding_completed from public.profiles where id = '${USER.pork}'`), "f");

  // The Personal path writes this same row, so it is closed by the same trigger.
  psql(`begin;
    set local role authenticated;
    set local request.jwt.claim.sub = '${USER.gmail}';
    update public.profiles set onboarding_completed = true where id = '${USER.gmail}';
    commit;`);
  assert.equal(psql(`select onboarding_completed from public.profiles where id = '${USER.gmail}'`), "t");

  // TEST_MODE keeps testing off the rule; the block row itself is untouched.
  asAdmin("public.admin_set_test_mode(true)");
  psql(`update public.profiles set onboarding_completed = true where id = '${USER.pork}'`);
  assert.equal(psql(`select onboarding_completed from public.profiles where id = '${USER.pork}'`), "t");
  asAdmin("public.admin_set_test_mode(false)");
  psql(`update public.profiles set onboarding_completed = false where id = '${USER.pork}'`);
});

test("every sign-in method finishes onboarding through one server-side door", { skip }, () => {
  const personal = "b3000000-0000-4000-8000-000000000001";
  const company = "b3000000-0000-4000-8000-000000000002";
  const refused = "b3000000-0000-4000-8000-000000000003";
  const deviceUser = "b3000000-0000-4000-8000-000000000004";
  const device = "c".repeat(64);
  psql(`insert into auth.users (id, email, raw_user_meta_data) values
    ('${personal}', 'desk@finish-personal.example', '{"full_name":"Desk Owner"}'),
    ('${company}', 'ops@finish-trade.example', '{"name":"Company Owner"}'),
    ('${refused}', 'refused@finish-company.example', '{}'),
    ('${deviceUser}', 'mixed@finish-device.example', '{}')
    on conflict do nothing`);
  psql(`insert into public.blocked_fingerprints (kind, value_hash, label, reason)
        values ('email', public.compliance_hash('refused@finish-company.example'), 'refused', 'test')`);
  psql(`insert into public.blocked_fingerprints (kind, value_hash, label, reason)
        values ('fingerprint', public.compliance_hash('${device}'), 'device c', 'test')`);
  // 0015 stops writing a profile with the auth user, so the door is what creates it.
  assert.equal(psql(`select count(*) from public.profiles where id in ('${personal}','${company}','${deviceUser}')`), "0");

  const personalPayload = JSON.stringify({
    accountType: "personal",
    workspaceName: "My desk",
    purpose: "Contracts",
    interests: ["Contracts", "Invoices"],
  }).replace(/'/g, "''");
  const accepted = JSON.parse(
    asUser(personal, `public.complete_onboarding('${personalPayload}'::jsonb, null)::text`),
  );
  assert.equal(accepted.decision, "accepted");
  assert.equal(
    psql(`select account_type || '|' || workspace_name || '|' || full_name || '|' || personal_purpose || '|' || onboarding_completed || '|' || array_to_string(interests, ',')
          from public.profiles where id = '${personal}'`),
    "personal|My desk|Desk Owner|Contracts|true|Contracts,Invoices",
  );

  const companyPayload = JSON.stringify({
    accountType: "enterprise",
    workspaceName: "Acme workspace",
    companyName: "Acme LLC",
    company: { company_name: "Acme LLC", activity: "We sell clothing and textiles to retailers" },
  }).replace(/'/g, "''");
  const companyAnswer = JSON.parse(
    asUser(company, `public.complete_onboarding('${companyPayload}'::jsonb, null)::text`),
  );
  assert.equal(companyAnswer.decision, "accepted");
  assert.equal(
    psql(`select account_type || '|' || full_name || '|' || enterprise_industry || '|' || onboarding_completed
          from public.profiles where id = '${company}'`),
    "enterprise|Acme LLC|Trade > Clothing & Textiles|true",
  );
  assert.equal(psql(`select count(*) from public.companies where owner_id = '${company}'`), "1");

  // A blocked address is refused before anything is written, even with a clean sentence.
  const refusedAnswer = JSON.parse(
    asUser(refused, `public.complete_onboarding('${companyPayload}'::jsonb, null)::text`),
  );
  assert.equal(refusedAnswer.decision, "rejected");
  assert.equal(refusedAnswer.message, ACTIVITY_MESSAGE);
  assert.equal(psql(`select count(*) from public.profiles where id = '${refused}'`), "0");
  assert.equal(psql(`select count(*) from public.companies where owner_id = '${refused}'`), "0");

  // The same refusal follows the device to a fresh address.
  assert.equal(
    JSON.parse(asUser(deviceUser, `public.complete_onboarding('${personalPayload}'::jsonb, '${device}')::text`)).decision,
    "rejected",
  );
  assert.equal(psql(`select count(*) from public.profiles where id = '${deviceUser}'`), "0");
  // Another device at the same address finishes normally.
  assert.equal(
    JSON.parse(asUser(deviceUser, `public.complete_onboarding('${personalPayload}'::jsonb, '${"e".repeat(64)}')::text`)).decision,
    "accepted",
  );

  // A restricted company declaration is refused by the door itself.
  assert.equal(
    JSON.parse(asUser(personal, `public.complete_onboarding('${JSON.stringify({
      accountType: "enterprise",
      company: { company_name: "Cellar", activity: "We sell alcoholic beverages and wine" },
    }).replace(/'/g, "''")}'::jsonb, null)::text`)).message,
    ACTIVITY_MESSAGE,
  );

  // A second finish is a repeat, not a duplicate row.
  asUser(personal, `public.complete_onboarding('${personalPayload}'::jsonb, null)`);
  assert.equal(psql(`select count(*) from public.profiles where id = '${personal}'`), "1");

  // A visitor without a session is refused, and has no permission to call the door.
  assert.equal(
    psql(`select public.complete_onboarding('${personalPayload}'::jsonb, null)->>'decision'`),
    "rejected",
  );
  assert.ok(psqlFails(`begin; set local role anon; select public.complete_onboarding('{}'::jsonb, null); commit;`));
});

test("the grant migration gives the client role back its profile read", { skip }, () => {
  const grants = readFileSync(new URL("../supabase/migrations/0017_profile_grants.sql", import.meta.url), "utf8");
  // The live project's failure: the client role has no table privilege at all.
  psql("revoke all on public.profiles from authenticated");
  assert.ok(psqlFails(`begin; set local role authenticated; select count(*) from public.profiles; commit;`));

  psql(grants);
  assert.equal(psql(`begin; set local role authenticated; select count(*) from public.profiles; commit;`), "0");
  // Re-running is safe, and the browser never gains the blocklist tables.
  psql(grants);
  assert.ok(psqlFails(`begin; set local role anon; select count(*) from public.profiles; commit;`));
});
