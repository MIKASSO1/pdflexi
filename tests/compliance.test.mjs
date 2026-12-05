import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// The company decision is server-side, so this suite runs the real migration on a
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
  end $$;
  grant usage on schema public, auth to authenticated;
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
};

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

function payload(overrides = {}) {
  return JSON.stringify({
    company_name: "Acme LLC",
    main_industry: "trade",
    sub_industry: "trade-clothing",
    products: ["Cotton shirts"],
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

test("the compliance migration builds the taxonomy and is re-runnable", { skip }, () => {
  psql(`drop database if exists ${DB}`, ADMIN_URL);
  psql(`create database ${DB}`, ADMIN_URL);
  psql(SHIM);
  const profiles = readFileSync(new URL("../supabase/migrations/0001_profiles.sql", import.meta.url), "utf8");
  const compliance = readFileSync(new URL("../supabase/migrations/0007_halal_compliance.sql", import.meta.url), "utf8");
  for (const sql of [profiles, compliance, compliance]) psql(sql);
  psql("grant select, insert, update, delete on all tables in schema public to authenticated");

  assert.equal(psql("select count(*) from public.industry_taxonomy where level = 1 and status = 'supported'"), "14");
  assert.equal(psql("select count(*) from public.industry_taxonomy where slug = 'banking-finance' and status = 'forbidden'"), "1");
  assert.equal(
    psql("select count(*) from public.industry_taxonomy c join public.industry_taxonomy p on p.id = c.parent_id where c.slug = 'trade-clothing' and p.slug = 'trade'"),
    "1",
  );
  assert.equal(psql("select public.compliance_domain('https://www.Example.com/path?x=1')"), "example.com");
  assert.equal(psql("select public.compliance_test_mode()"), "f");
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
    ('${USER.throwaway}', 'temp@mailinator.com')`);
  psql(`update public.profiles set platform_role = 'super_admin' where id = '${USER.admin}'`);
  assert.equal(psql(`select platform_role from public.profiles where id = '${USER.admin}'`), "super_admin");
});

test("a supported classification is accepted and stored as pending verification", { skip }, () => {
  assert.equal(submit(USER.supported), "accepted");
  assert.equal(
    psql(`select status || '|' || industry_label from public.companies where owner_id = '${USER.supported}'`),
    "pending_verification|Trade > Clothing & Textiles",
  );
  assert.equal(psql("select count(*) from public.blocked_fingerprints"), "0");
});

test("a forbidden industry is refused with the neutral message and fingerprinted", { skip }, () => {
  assert.equal(submit(USER.bank1, { main_industry: "banking-finance", sub_industry: "", products: ["Loans"] }), "rejected");
  const message = asUser(USER.bank1, `public.submit_company_registration('${payload({ main_industry: "banking-finance", sub_industry: "", products: ["Loans"] })}'::jsonb)->>'message'`);
  assert.equal(message, "We cannot create an account with this information at this time.");
  assert.equal(
    psql(`select status from public.companies where owner_id = '${USER.bank1}'`),
    "rejected",
  );
  // Email, domain and phone-free identities: email + domain for a business address.
  assert.equal(psql("select count(*) from public.blocked_fingerprints where kind = 'email' and label = 'f***@interest-bank.com'"), "1");
  assert.equal(psql("select count(*) from public.blocked_fingerprints where kind = 'domain' and label = 'interest-bank.com'"), "1");
});

test("the same domain is blocked even under a different email", { skip }, () => {
  assert.equal(submit(USER.bank2, { main_industry: "trade", sub_industry: "trade-general", products: ["Stationery"] }), "rejected");
  assert.equal(psql("select count(*) from public.companies where owner_id = 'a1000000-0000-4000-8000-000000000003'"), "0");
});

test("free mail domains are never fingerprinted, but a banned inbox stays banned", { skip }, () => {
  assert.equal(submit(USER.pork, { main_industry: "trade", sub_industry: "trade-pork", products: ["Ham"] }), "rejected");
  assert.equal(psql("select count(*) from public.blocked_fingerprints where kind = 'domain' and label = 'gmail.com'"), "0");

  assert.equal(submit(USER.gmail), "accepted");
  assert.equal(submit(USER.pork, { main_industry: "trade", sub_industry: "trade-general", products: ["Soap"] }), "rejected");
});

test("disposable inboxes cannot carry a verification", { skip }, () => {
  assert.equal(submit(USER.throwaway), "invalid");
  assert.equal(psql("select count(*) from public.companies where owner_id = 'a1000000-0000-4000-8000-000000000010'"), "0");
});

test("the Super Admin bypasses the rule and writes no fingerprint", { skip }, () => {
  const before = psql("select count(*) from public.blocked_fingerprints");
  assert.equal(submit(USER.admin, { main_industry: "banking-finance", sub_industry: "", products: ["Loans"] }), "accepted");
  assert.equal(psql("select count(*) from public.blocked_fingerprints"), before);
});

test("a whitelisted domain can never be blocked", { skip }, () => {
  asAdmin(`public.admin_add_whitelist('domain', 'partner-bank.com', 'owner partner')`);
  assert.equal(
    asAdmin(`public.admin_add_whitelist('domain', 'partner-bank.com', 'owner partner')->>'kind'`),
    "domain",
  );
  assert.equal(submit(USER.whitelisted, { main_industry: "banking-finance", sub_industry: "", products: ["Loans"] }), "accepted");
  assert.equal(psql("select count(*) from public.blocked_fingerprints where label = 'partner-bank.com'"), "0");
});

test("TEST_MODE reports a rejection without touching the production blocklist", { skip }, () => {
  asAdmin(`public.admin_set_test_mode(true)`);
  assert.equal(psql("select public.compliance_test_mode()"), "t");
  const before = psql("select count(*) from public.blocked_fingerprints");
  assert.equal(submit(USER.testMode, { main_industry: "tobacco", sub_industry: "", products: ["Cigarettes"] }), "rejected");
  assert.equal(psql("select count(*) from public.blocked_fingerprints"), before);
  assert.equal(psql("select count(*) from public.companies where owner_id = 'a1000000-0000-4000-8000-000000000008'"), "1");
  asAdmin(`public.admin_set_test_mode(false)`);
});

test("a custom classification goes to a human, and approval locks the industry", { skip }, () => {
  assert.equal(
    submit(USER.custom, { main_industry: "other", other_main_industry: "Space mining", sub_industry: "", products: ["Rocks"] }),
    "manual_review",
  );
  assert.equal(psql(`select status from public.companies where owner_id = '${USER.custom}'`), "manual_review");
  const reviewId = psql(`select q.id from public.manual_review_queue q join public.companies c on c.id = q.company_id where c.owner_id = '${USER.custom}'`);
  asAdmin(`public.admin_resolve_review('${reviewId}', 'approve')`);
  assert.equal(
    psql(`select status || '|' || industry_locked || '|' || (probation_ends_at > now() + interval '29 days') from public.companies where owner_id = '${USER.custom}'`),
    "approved|true|true",
  );
});

test("a locked industry cannot be switched by the company itself", { skip }, () => {
  const code = asUser(
    USER.custom,
    `public.submit_company_registration('${payload({ main_industry: "trade", sub_industry: "trade-general", products: ["Goods"] })}'::jsonb)->>'code'`,
  );
  assert.equal(code, "industry_locked");
  assert.equal(psql(`select sub_industry from public.companies where owner_id = '${USER.custom}'`), "Other");
});

test("the owner can unblock a fingerprint and the identity can register again", { skip }, () => {
  const id = psql("select id from public.blocked_fingerprints where kind = 'domain' and label = 'interest-bank.com'");
  assert.equal(asAdmin(`public.admin_unblock_fingerprint('${id}')->>'status'`), "lifted");
  assert.equal(psql(`select status from public.blocked_fingerprints where id = '${id}'`), "lifted");
  assert.equal(submit(USER.bank2, { main_industry: "trade", sub_industry: "trade-general", products: ["Stationery"] }), "accepted");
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

test("the publishing gate blocks restricted listings and opens re-verification", { skip }, () => {
  const companyId = psql(`select id from public.companies where owner_id = '${USER.custom}'`);
  assert.equal(asUser(USER.custom, `public.assert_company_can_publish('${companyId}', 'Halal-certified cotton')::jsonb->>'allowed'`), "true");
  assert.equal(
    asUser(USER.custom, `public.assert_company_can_publish('${companyId}', 'Now selling beer and wine')::jsonb->>'code'`),
    "restricted_activity",
  );
  assert.equal(psql(`select status from public.companies where id = '${companyId}'`), "reverification");
  assert.equal(psql(`select count(*) from public.manual_review_queue where company_id = '${companyId}' and status = 'open'`), "1");
});

test("strikes escalate warning, suspension, then a permanent ban", { skip }, () => {
  const companyId = psql(`select id from public.companies where owner_id = '${USER.supported}'`);
  assert.equal(asAdmin(`public.record_compliance_strike('${companyId}', 'first')::jsonb->>'kind'`), "warning");
  assert.equal(asAdmin(`public.record_compliance_strike('${companyId}', 'second')::jsonb->>'kind'`), "suspension");
  assert.equal(asAdmin(`public.record_compliance_strike('${companyId}', 'third')::jsonb->>'kind'`), "ban");
  assert.equal(psql(`select status || '|' || strike_count from public.companies where id = '${companyId}'`), "banned|3");
  assert.equal(psql("select count(*) from public.blocked_fingerprints where label = 'acme-trade.com'"), "1");
});
