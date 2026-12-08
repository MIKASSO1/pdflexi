import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("a refused sign-up is remembered by activity, address and IP only", async () => {
  const sql = await read("supabase/migrations/0021_refusal_memory_activity_and_ip.sql");

  assert.match(
    sql,
    /kind in \('email', 'domain', 'phone', 'website', 'tax_id', 'fingerprint', 'activity', 'ip'\)/,
    "the block kinds must include activity and ip",
  );

  // No new device fingerprint: 0012 already blocks by fingerprint, this file
  // must not add a second device signal.
  assert.doesNotMatch(sql, /kind = 'fingerprint'\s+and\s+.*value_hash = public\.compliance_hash\(p_fingerprint\)/);

  // The original classifiers keep their rules; the file only wraps them.
  for (const base of [
    "compliance_preview_activity_base",
    "complete_onboarding_base",
    "compliance_account_block_base",
  ]) {
    assert.ok(sql.includes(base), `missing wrapper base ${base}`);
  }

  // Wrappers must refuse before running the classifier and record after it.
  for (const call of [
    "public.compliance_refusal_hit(v_activity, v_ip)",
    "public.compliance_record_refusal(",
    "public.compliance_account_block_base(p_fingerprint)",
  ]) {
    assert.ok(sql.includes(call), `missing ${call}`);
  }

  // Nobody can call the unwrapped versions to skip the memory.
  for (const base of ["compliance_preview_activity_base(text, text, text)", "complete_onboarding_base(jsonb, text)"]) {
    assert.ok(
      sql.includes(`revoke all on function public.${base} from public`),
      `base ${base} must be revoked from public`,
    );
  }
});

test("refusal memory is permanent and never expires", async () => {
  const sql = await read("supabase/migrations/0021_refusal_memory_activity_and_ip.sql");
  assert.doesNotMatch(sql, /expires_at|interval '[0-9]+ (day|month|year)'/, "refusals must not expire");
});

test("the address is recorded only when it belongs to a real Supabase user", async () => {
  const sql = await read("supabase/migrations/0021_refusal_memory_activity_and_ip.sql");
  assert.match(
    sql,
    /and exists \(select 1 from auth\.users u where lower\(u\.email\) = v_email\)/,
    "the public preflight must not be able to block an arbitrary inbox",
  );
});
