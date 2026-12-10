import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { readAuthModalSource } from "./helpers/auth-modal-source.mjs";
import { readShellSource } from "./helpers/shell-source.mjs";
import * as ast from "./helpers/source-ast.mjs";
import ts from "typescript";

// The migrations are written for Supabase, so this suite rebuilds the tiny part
// of the Supabase environment they depend on (schema auth, auth.users, auth.uid)
// on a scratch Postgres database and then exercises the data path the client
// uses: signup trigger -> onboarding upsert -> row level security.
const ADMIN_URL = process.env.PG_ADMIN_URL || "postgresql://ubuntu:ubuntu@localhost:5432/postgres";
const DB = `profiles_api_${process.pid}`;
const DB_URL = ADMIN_URL.replace(/\/[^/]*$/, `/${DB}`);

const migrations = [
  "supabase/migrations/0001_profiles.sql",
  "supabase/migrations/0002_interests.sql",
  "supabase/migrations/0015_signup_stages_before_profile.sql",
].map((path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));

const SUPABASE_SHIM = `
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
  grant select, insert, update, delete on all tables in schema public to authenticated;
`;

function psql(sql, { url = DB_URL, stop = true } = {}) {
  return execFileSync(
    "psql",
    [url, "-q", "-t", "-A", "-F", "|", "-v", `ON_ERROR_STOP=${stop ? 1 : 0}`, "-c", sql],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  ).trim();
}

let available = false;
try {
  psql("select 1", { url: ADMIN_URL });
  available = true;
} catch {
  available = false;
}

const skip = available ? false : "no local Postgres (start it with `mlai-service start postgres`)";

test.after(() => {
  if (!available) return;
  try {
    psql(`drop database if exists ${DB} with (force)`, { url: ADMIN_URL });
  } catch {
    // a leftover scratch database is harmless
  }
});

test("profiles migrations create the table, trigger and policies", { skip }, () => {
  psql(`drop database if exists ${DB}`, { url: ADMIN_URL });
  psql(`create database ${DB}`, { url: ADMIN_URL });
  psql(SUPABASE_SHIM);

  // Each migration must be re-runnable: the dashboard may run them twice.
  for (const sql of [...migrations, ...migrations]) psql(sql);

  // Supabase grants these on new public tables; do it after the table exists.
  psql("grant select, insert, update, delete on all tables in schema public to authenticated");

  const policyCount = psql(
    "select count(*) from pg_policies where schemaname = 'public' and tablename = 'profiles'",
  );
  assert.ok(Number(policyCount) >= 3, `profiles has select/insert/update policies (got ${policyCount})`);
  assert.equal(psql("select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'touch_updated_at'"), "1");
  assert.equal(psql("select count(*) from pg_trigger where tgname = 'on_auth_user_created'"), "0");
});

test("a new auth user has no profile row until the sign-up steps finish", { skip }, () => {
  psql(`insert into auth.users (id, email, raw_user_meta_data)
        values ('11111111-1111-1111-1111-111111111111', 'sara@example.com', '{"full_name":"Sara Lee"}'::jsonb)`);
  assert.equal(psql("select count(*) from public.profiles"), "0");
});

test("onboarding upsert writes every column and touches updated_at", { skip }, () => {
  // 0015 leaves the row to the onboarding upsert, so the test starts from the row a
  // later edit works on: the same statement must update all columns, not blank them.
  psql("insert into public.profiles (id, email) values ('11111111-1111-1111-1111-111111111111', 'sara@example.com')");
  const written = psql(`
    begin;
    set local role authenticated;
    set local request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
    insert into public.profiles
      (id, email, account_type, workspace_name, full_name, personal_purpose,
       enterprise_industry, interests, interest_other, onboarding_completed, updated_at)
    values
      ('11111111-1111-1111-1111-111111111111', 'sara@example.com', 'personal',
       'Sara workspace', 'Sara Lee', 'personal', null,
       array['contracts','research'], null, true, now())
    on conflict (id) do update set
      account_type = excluded.account_type,
      workspace_name = excluded.workspace_name,
      personal_purpose = excluded.personal_purpose,
      interests = excluded.interests,
      interest_other = excluded.interest_other,
      onboarding_completed = excluded.onboarding_completed,
      updated_at = excluded.updated_at;
    select account_type, workspace_name, array_to_string(interests, ','), onboarding_completed,
           updated_at > created_at
      from public.profiles;
    commit;`);
  assert.equal(written.split("\n").pop(), "personal|Sara workspace|contracts,research|t|t");
});

test("row level security hides a profile from another user", { skip }, () => {
  const visible = psql(`
    begin;
    set local role authenticated;
    set local request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
    select count(*) from public.profiles;
    commit;`);
  assert.equal(visible.split("\n").pop(), "0");
});

test("account_type only accepts the two values the UI maps to", { skip }, () => {
  psql("insert into auth.users (id, email) values ('33333333-3333-3333-3333-333333333333', 'work@example.com')");
  psql("insert into public.profiles (id, email) values ('33333333-3333-3333-3333-333333333333', 'work@example.com')");
  assert.throws(
    () => psql("update public.profiles set account_type = 'team' where id = '33333333-3333-3333-3333-333333333333'"),
    /profiles_account_type_check/,
  );
  psql("update public.profiles set account_type = 'enterprise' where id = '33333333-3333-3333-3333-333333333333'");
  assert.equal(
    psql("select account_type from public.profiles where id = '33333333-3333-3333-3333-333333333333'"),
    "enterprise",
  );
});

// Regression: Google sign-in used to leave the header on its hardcoded demo user and
// dropped the user on the homepage with onboarding skipped. This pins the wiring that
// replaced it: session-driven header, persisted PKCE callback, and the onboarding gate.
test("google sign-in drives the header and onboarding from the session", () => {
  const src = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  const header = src("src/components/Header.tsx");
  const app = readShellSource();
  const provider = ast.loadSource("src/features/auth");
  const modal = readAuthModalSource();
  const client = src("src/lib/supabaseClient.ts");

  // Session survives a refresh on the deployed host: stored locally, PKCE callback.
  // The exchange is explicit in AuthProvider (detectSessionInUrl off), so a failed
  // callback shows an error instead of a silently signed-out header.
  assert.match(client, /persistSession: true/);
  assert.match(client, /autoRefreshToken: true/);
  assert.match(client, /detectSessionInUrl: false/);
  assert.match(client, /flowType: "pkce"/);
  // Every callback shape is consumed explicitly, and a failure reaches the sheet.
  assert.ok(
    ast.callsNamed(provider, "client.auth.exchangeCodeForSession").some(({ node }) =>
      ast.sameCode(node.arguments[0], "cb.code") &&
      ast.sameCode(node.arguments[1], "cb.flowId ? { flowId: cb.flowId } : undefined"),
    ),
    "the PKCE code is exchanged with its conditional flow id",
  );
  assert.ok(
    ast.callsNamed(provider, "client.auth.setSession").some(({ node }) => {
      const access = ast.propOf(node.arguments[0], "access_token");
      const refresh = ast.propOf(node.arguments[0], "refresh_token");
      return access && refresh &&
        ast.sameCode(access.initializer ?? access, "cb.accessToken") &&
        ast.sameCode(refresh.initializer ?? refresh, "cb.refreshToken");
    }),
    "an implicit callback sets the session from its access and refresh tokens",
  );
  assert.ok(
    ast.callsNamed(provider, "client.auth.verifyOtp").some(({ node }) => {
      const tokenHash = ast.propOf(node.arguments[0], "token_hash");
      return tokenHash && ast.sameCode(tokenHash.initializer ?? tokenHash, "cb.tokenHash");
    }),
    "an email-OTP callback verifies the token hash",
  );
  assert.ok(
    ast.callsNamed(provider, "setOauthError").some(({ node }) => ast.sameCode(node.arguments[0], "redirect.error")),
    "a failed callback reaches the sheet as an oauth error",
  );
  assert.match(app, /if \(oauthError \|\| accountBlocked\)\s*setAuthView/);
  assert.match(app, /if \(signingIn\) setAuthView/);
  // The session gate asks the database, and keeps working before 0014 is applied by
  // asking the preflight that already exists; only its explicit block flag counts.
  assert.ok(
    ast.callsEndingWith(provider, ".rpc").some(({ node }) =>
      ast.sameCode(node.arguments[0], '"compliance_account_block"'),
    ),
    "the session gate asks the compliance_account_block RPC",
  );
  assert.ok(
    ast.callsEndingWith(provider, ".rpc").some(({ node }) =>
      ast.sameCode(node.arguments[0], '"compliance_preview_activity"'),
    ),
    "the session gate falls back to the preflight RPC",
  );
  assert.ok(
    ast.findWhere(provider, (n) => ts.isBinaryExpression(n) && ast.sameCode(n, "answer.blocked === true")).length > 0,
    "only the explicit block flag counts",
  );

  // Signing up with a provider collects the two answers first; the provider consent
  // screen opens only after the activity passed, and the draft is applied on return.
  assert.match(modal, /if \(mode === "signup" && !session\) \{/);
  assert.match(modal, /setPendingProvider\(provider\);/);
  assert.match(modal, /const totalSteps = pendingProvider \? 2 : 3;/);
  assert.match(modal, /if \(!session \|\| !configured\) return;/);

  // A company account shows the company menu and badge from its account type, while
  // credits and billing keep following the real plan.
  assert.match(app, /const isCompanyAccount = profile\?\.account_type === "enterprise";/);
  assert.match(app, /accountType=\{profile\?\.account_type \?\? null\}/);

  // The onboarding gate cannot be dismissed, but it belongs to a sign-in attempt: a
  // plain page load with an unfinished session shows the site, not the steps, and the
  // stuck session can sign out instead of trapping the visitor.
  assert.doesNotMatch(app, /dismissOnboarding|ONBOARDING_DISMISS_KEY/);
  assert.doesNotMatch(app, /if \(!session \|\| !needsOnboarding\) return;/);
  assert.match(app, /const usableSession = Boolean\(session\) && !needsOnboarding;/);
  assert.ok(
    ast.sameCode(
      ast.findVarInit(ast.loadSource("src/features/auth/hooks/useAuthModalState.ts"), "onboardingLocked"),
      "Boolean(session) && needsOnboarding && !forceOnboarding",
    ),
    "the sheet cannot be dismissed while onboarding is pending",
  );
  assert.match(modal, /\{!onboardingLocked && \(/);
  assert.match(modal, /if \(onboardingLocked\) return;/);
  assert.match(modal, /Sign out/);
  assert.match(modal, /We could not open your account/);
  assert.match(header, /const isCompanyAccount = accountType === "enterprise";/);
  // Two menus built separately, so a company account never shows the personal entries.
  // A third branch covers the moment before the profile row is read.
  assert.match(header, /\{profilePending \|\| plan === null \? \([\s\S]*?\) : isCompanyAccount \? \(/);

  // Auth state comes from Supabase, never from a literal user.
  assert.ok(
    ast.callsEndingWith(provider, ".onAuthStateChange").length > 0,
    "auth state comes from Supabase, never from a literal user",
  );
  assert.doesNotMatch(header, /kamalhohoud2/);

  // Signed in: the header shows only the account icon, and the menu carries the account.
  assert.match(header, /userAvatar \? \(/);
  assert.match(header, /role="menu"/);
  assert.match(header, />👤 My Profile</);
  assert.match(header, />⚙ Account Settings</);
  assert.match(header, />📁 My Recent Files</);
  assert.match(header, />🔔 Notifications</);
  assert.match(header, />⬇ Download App</);
  assert.match(header, />💬 Help &amp; Support</);
  assert.match(header, />🏢 Company Settings</);
  assert.match(header, />🗂 Workspace Settings</);
  assert.match(header, />🎧 Priority Support</);
  assert.match(header, />🚪 Log out</);
  // Dropped from the menu in the two-list redesign.
  assert.doesNotMatch(header, /Billing &amp; Plans/);
  assert.doesNotMatch(header, /Privacy &amp; Terms/);
  assert.doesNotMatch(header, /Team Members/);
  assert.doesNotMatch(header, /Developer API/);
  // No avatar inside the menu itself, only the name and the real email.
  const menuSource = header.slice(header.indexOf("export function UserMenu"));
  assert.doesNotMatch(menuSource, /<img/);
  assert.match(header, /\{name \|\| "Your account"\}/);
  assert.match(header, /\{email \|\| "—"\}/);
  // The badge is one of the four plans, and a company account reads Enterprise.
  assert.match(header, /const planLabels: Record<string, string> = \{ free: "Free", core: "Core", professional: "Professional", enterprise: "Enterprise" \}/);
  assert.match(header, /const isEnterprise = !setupIncomplete && \(plan === "enterprise" \|\| isCompanyAccount\);/);
  assert.match(app, /name=\{displayName\}/);
  assert.match(app, /email=\{session\?\.user\.email \?\? null\}/);
  // A session with no profile row is "setup incomplete", not a free plan.
  // A lookup started before the steps finished must not overwrite the saved profile.
  assert.ok(
    ast.findWhere(provider, (n) =>
      ts.isPrefixUnaryExpression(n) &&
      n.operator === ts.SyntaxKind.PlusPlusToken &&
      ast.sameCode(n.operand, "profileRequest.current"),
    ).length > 0,
    "the profile read takes a request number so a stale answer loses",
  );
  assert.ok(
    ast.findWhere(provider, (n) =>
      ts.isIfStatement(n) && ast.sameCode(n.expression, "request !== profileRequest.current"),
    ).length > 0,
    "a stale profile answer is dropped before it reaches state",
  );
  assert.ok(
    ast.findWhere(provider, (n) =>
      ts.isBinaryExpression(n) &&
      n.operatorToken.kind === ts.SyntaxKind.PlusEqualsToken &&
      ast.sameCode(n, "profileRequest.current += 1"),
    ).length > 0,
    "resetting the profile bumps the request number",
  );
  assert.match(app, /plan=\{profile \? profilePlan : null\}/);
  assert.match(header, /const setupIncomplete = plan === null && !profilePending;/);
  // Log out asks for confirmation before it runs (user spec: confirm dialog, not direct).
  assert.match(app, /onLogout=\{\(\) => setLogoutConfirmOpen\(true\)\}/);
  assert.match(app, /Are you sure you want to log out\?/);
  // Log out goes through the real session.
  assert.match(header, /onLogout: \(\) => void/);

  // Returned from Google with an incomplete profile: the sheet stays open with the
  // steps, and a deep link does not jump into the workspace before they are finished.
  assert.match(app, /if \(!session \|\| needsOnboarding\) return;/);
  assert.match(app, /setAuthView\(["']login["']\)/);
  assert.match(app, /forceOnboarding=\{profileEdit\}/);

  // The sheet must survive a failed exchange: it closes only when a session exists,
  // otherwise the modal's own clearOAuthError() tore it down and hid the reason.
  assert.match(app, /if \(!callbackReturn \|\| signingIn \|\| !session\) return;/);
  // A provider return keeps the sheet only until the profile says "finished": closing
  // before that check let a Google/Microsoft/GitHub return skip the sign-up steps, and
  // closing while the row was unread dropped the person into a menu with no account type.
  assert.match(app, /if \(authStatus !== ["']ready["'] \|\| !profileSettled \|\| needsOnboarding\) return;/);
  // A verifier-missing failure is retried without the flow id, and the leftovers are
  // cleared so the next attempt does not inherit a spent verifier.
  assert.ok(
    ast.callsNamed(provider, "client.auth.exchangeCodeForSession").some(({ node }) =>
      node.arguments.length === 1 && ast.sameCode(node.arguments[0], "cb.code"),
    ),
    "a verifier-missing failure is retried without the flow id",
  );
  assert.ok(
    ast.callsNamed(provider, "clearOrphanedVerifiers").length > 0,
    "leftover verifiers are cleared after a failed callback",
  );
  assert.ok(
    ast.callsNamed(provider, "console.warn").some(({ node }) =>
      ast.sameCode(node.arguments[0], '"[auth] sign-in callback failed:"'),
    ),
    "a failed callback is kept on the console with its cause",
  );
  // The callback reason reaches the sheet as readable text, not a bare provider string.
  assert.match(modal, /setError\(authErrorMessage\(oauthError\)\)/);
  assert.match(modal, /t\("auth\.error\.exchangeCode", undefined, \{ raw \}\)/);

  // Signing in no longer throws the person into the file studio: the editor opens only
  // when the sign-in carried a file intent, and a callback that lands there goes home.
  assert.match(app, /router\.navigate\(["']workspace["']\);\s*\n\s*return;/);
  assert.match(app, /if \(view === ["']workspace["'] && callbackReturn\) router\.navigate\(["']homepage["']\)/);
  // The workspace branch renders the auth gate: without it #root went inert with no
  // sheet on screen, which made the whole studio look frozen.
  assert.match(
    app,
    /<Workspace[\s\S]*?ref=\{workspace\.wsRef\}[\s\S]*?\{authModal\}/,
  );
});
