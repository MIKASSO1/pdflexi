import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

// The activity decision belongs to the database. These assertions keep the client
// a renderer: one sentence in, a decision out, no rule logic and no table access.
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const step = read("src/features/auth/CompanyComplianceStep.tsx");
const modal = read("src/features/auth/AuthModal.tsx");
const provider = read("src/features/auth/AuthProvider.tsx");
const migration = read("supabase/migrations/0008_company_activity.sql");

function sourceFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path));
    else if (/\.(ts|tsx)$/.test(name)) out.push(readFileSync(path, "utf8"));
  }
  return out;
}

test("Step 2 asks one activity question and offers no picker", () => {
  assert.match(step, /What does your company do\?/);
  assert.match(step, /Describe your business activity in one sentence\./);
  assert.match(step, /authTextarea/);
  assert.doesNotMatch(step, /mainIndustry|subIndustry|otherMain|otherSub/);
  assert.doesNotMatch(step, /products|tax_id|website|phone/);
  // The chips are kept on purpose.
  assert.match(step, /Contracts/);
});

test("the signup payload sends the sentence, not a classification", () => {
  assert.match(modal, /company_name: companyName\.trim\(\)/);
  assert.match(modal, /activity: activity\.trim\(\)/);
  assert.doesNotMatch(modal, /main_industry:/);
  assert.doesNotMatch(modal, /products: declaredProducts/);
  assert.match(provider, /activity: string/);
});

test("the neutral rejection is the exact sentence the request asks for", () => {
  assert.match(migration, /Sorry, this activity is not supported on our platform at this time\./);
});

test("no client file decides compliance or reads the blocklist", () => {
  const files = sourceFiles(new URL("../src", import.meta.url).pathname);
  for (const code of files) {
    assert.doesNotMatch(code, /blocked_fingerprints/);
    assert.doesNotMatch(code, /compliance_classify_activity/);
    assert.doesNotMatch(code, /submit_company_registration[\s\S]{0,200}decision\s*===/);
  }
});
