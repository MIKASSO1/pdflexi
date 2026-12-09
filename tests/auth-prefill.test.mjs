// This test guards against the drift introduced in PR #9 (commit e9cb773):
// while splitting AuthModal.tsx into hooks, two lines silently changed behaviour —
// companyName started prefilling from prefill?.company_name instead of
// workspace_name, and the purpose default changed from "work" to "".
// The assertions read the source of useSignUp.ts directly (like
// tests/company-activity.test.mjs) so any future edit that reintroduces
// either drift fails here, even if no test exercises the hook at runtime.
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";

const source = readFileSync(
  new URL("../src/features/auth/hooks/useSignUp.ts", import.meta.url),
  "utf8",
);

// A declaration may wrap across lines; read from its first line to the
// closing ");  " so formatting changes cannot hide the prefill source.
function declaration(marker) {
  const lines = source.split("\n");
  const start = lines.findIndex((text) => text.includes(marker));
  assert.ok(start !== -1, `${marker} declaration found in useSignUp.ts`);
  let block = lines[start];
  for (let i = start; !/;\s*$/.test(block) && i < lines.length - 1; i += 1) {
    if (i > start) block += `\n${lines[i]}`;
  }
  return block;
}

test("companyName prefills from prefill.workspace_name, not company_name", () => {
  const block = declaration("setCompanyName] = useState");
  assert.match(
    block,
    /prefill\?\.workspace_name/,
    "prefill source must be workspace_name",
  );
  assert.doesNotMatch(
    block,
    /prefill\?\.company_name/,
    "company_name must not be the prefill source",
  );
});

test('purpose defaults to "work" when prefill.personal_purpose is empty or missing', () => {
  const block = declaration("setPurpose] = useState");
  // "||" (not "??") so an empty string from a saved draft also falls back to "work".
  assert.match(block, /prefill\?\.personal_purpose \|\| "work"/);
  assert.doesNotMatch(
    block,
    /personal_purpose \?\? ""/,
    'must not default to ""',
  );
});

test("purpose keeps a saved non-empty value instead of the default", () => {
  const block = declaration("setPurpose] = useState");
  // The expression must pass prefill?.personal_purpose through as the left side.
  assert.match(block, /=> prefill\?\.personal_purpose/);
});
