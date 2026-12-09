import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { readAuthModalSource } from "./helpers/auth-modal-source.mjs";
import * as ast from "./helpers/source-ast.mjs";
import ts from "typescript";

// The activity decision belongs to the database. These assertions keep the client
// a renderer: one sentence in, a decision out, no rule logic and no table access.
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const step = read("src/features/auth/CompanyComplianceStep.tsx");
const modal = readAuthModalSource();
const provider = ast.loadSource("src/features/auth");
const migration = read("supabase/migrations/0010_activity_blocklist.sql");
const css = read("src/styles/auth.css");

function sourceFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path));
    else if (/\.(ts|tsx)$/.test(name)) out.push(readFileSync(path, "utf8"));
  }
  return out;
}

test("Step 2 asks one field of work, keeps the work-area chips, and offers no picker", () => {
  assert.match(step, /Your field of work/);
  assert.match(step, /Write your field of work in a word or two\./);
  assert.match(step, /type="text"/);
  assert.doesNotMatch(step, /authTextarea/);
  assert.doesNotMatch(step, /mainIndustry|subIndustry|otherMain|otherSub/);
  assert.doesNotMatch(step, /products|tax_id|website|phone/);
  // The chips stay: they are how the company says what it works with most.
  assert.match(step, /What do you work with most\?/);
  assert.match(step, /Contracts/);
  assert.match(modal, /onToggleWork/);
  // The example shows a field, not a sentence.
  assert.doesNotMatch(step, /We sell clothing and textiles/);
});

test("the signup payload sends the sentence, not a classification", () => {
  assert.match(modal, /company_name: companyName\.trim\(\)/);
  assert.match(modal, /activity: activity\.trim\(\)/);
  assert.doesNotMatch(modal, /main_industry:/);
  assert.doesNotMatch(modal, /products: declaredProducts/);
  assert.ok(
    ast.findWhere(ast.loadSource("src/features/auth/guards/activityPreview.ts"), (n) =>
      ts.isFunctionDeclaration(n) && n.name?.text === "previewActivity" &&
      n.parameters.length > 0 &&
      ts.isIdentifier(n.parameters[0].name) && n.parameters[0].name.text === "activity" &&
      n.parameters[0].type && n.parameters[0].type.getText() === "string",
    ).length > 0,
    "the preflight's first parameter is the raw activity sentence, typed string",
  );
});

test("the neutral rejection is the exact sentence the request asks for", () => {
  assert.match(migration, /Sorry, this activity is not supported on our platform at this time\./);
});

test("the blocklist lives in the database with row level security", () => {
  assert.match(migration, /create table if not exists public\.activity_blocklist/);
  assert.match(migration, /alter table public\.activity_blocklist enable row level security/);
  assert.match(migration, /revoke all on table public\.activity_blocklist from public/);
  assert.match(migration, /create or replace function public\.compliance_forbidden_keyword/);
  assert.match(migration, /create or replace function public\.compliance_preview_activity/);
});

test("no client file decides compliance or reads the blocklist", () => {
  const files = sourceFiles(new URL("../src", import.meta.url).pathname);
  for (const code of files) {
    assert.doesNotMatch(code, /blocked_fingerprints/);
    assert.doesNotMatch(code, /compliance_classify_activity/);
    assert.doesNotMatch(code, /submit_company_registration[\s\S]{0,200}decision\s*===/);
  }
});

test("Step 2 asks the database to classify before the email step is shown", () => {
  const start = modal.indexOf("const saveCompany");
  const end = modal.indexOf("\n  const ", start + 10);
  const saveCompany = modal.slice(start, end === -1 ? undefined : end);
  // A new sign-up has no session yet, so the write-side RPC cannot run: the preflight does.
  assert.match(saveCompany, /if \(!session\) \{[\s\S]{0,160}previewActivity\(/);
  assert.ok(
    saveCompany.indexOf("previewActivity(") < saveCompany.indexOf('setScreen("checkEmail")'),
    "the preflight must run before the email step",
  );
  assert.match(saveCompany, /decision === "rejected"[\s\S]{0,160}return;/);
  assert.match(saveCompany, /decision === "invalid"[\s\S]{0,160}return;/);
  assert.ok(
    ast.callsEndingWith(provider, ".rpc").some(({ node }) => ast.sameCode(node.arguments[0], '"compliance_preview_activity"')),
    "the preflight RPC is the one the request names",
  );
  assert.ok(
    ast.findWhere(provider, (n) =>
      ts.isPropertyAssignment(n) && ts.isIdentifier(n.name) && n.name.text === "p_email",
    ).length > 0,
    "the preflight sends the email for the address blocklist",
  );
});

test("a rejected sign-up is locked out by address, not only by sentence", () => {
  const lockout = read("supabase/migrations/0011_signup_rejection_lockout.sql");
  assert.match(lockout, /create or replace function public\.compliance_preview_activity/);
  assert.match(lockout, /f\.kind = 'email'[\s\S]{0,120}public\.compliance_hash\(v_email\)/);
  assert.match(lockout, /public\.compliance_block_identity\([\s\S]{0,120}'email'/);
  assert.match(lockout, /revoke all on function public\.compliance_block_identity/);
  assert.match(lockout, /compliance_test_mode/);
});

test("the misuse warning is the exact sentence the request asks for, on the signup screen", () => {
  const exact =
    "⚠️ PDFlexi must not be used for forgery, falsifying official documents, or any unlawful activity. " +
    "You are solely responsible for the files you upload and edit. Accounts found to be involved in such misuse will be permanently banned.";
  // the two string literals are joined, then whitespace is collapsed, so the copy is compared as one sentence
  const joined = modal.replace(/"\s*\+\s*\n\s*"/g, "").replace(/\s+/g, " ");
  assert.ok(joined.includes(exact), "the warning must be the request's copy, word for word");
  // shown only while registering, above the email form, and dismissible
  assert.match(modal, /mode === "signup" && warningOpen && \(\s*<div className="authWarning"/);
  assert.match(modal, /aria-label="Dismiss warning"/);
  assert.match(css, /\.authWarningClose/);
});

test("a refused field of work locks the step: the box cannot be rewritten into an accepted one", () => {
  const step = read("src/features/auth/CompanyComplianceStep.tsx");
  const start = modal.indexOf("const saveCompany");
  const end = modal.indexOf("\n  const ", start + 10);
  const saveCompany = modal.slice(start, end === -1 ? undefined : end);
  // the refusal is remembered, and Continue refuses to run again
  assert.match(saveCompany, /decision === "rejected"[\s\S]{0,120}setActivityLocked\(true\)/);
  assert.match(saveCompany, /if \(activityLocked\) return;/);
  assert.match(modal, /disabled=\{saving \|\| activityLocked \|\| !companyComplete\}/);
  assert.match(modal, /locked=\{activityLocked\}/);
  // and the box itself is read-only while locked
  assert.match(step, /locked\?: boolean/);
  assert.match(step, /readOnly=\{locked\}/);
  assert.match(step, /authInput--locked/);
});
