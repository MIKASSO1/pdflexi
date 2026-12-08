import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("the activity blocklist carries Arabic terms for every blocked category", async () => {
  const sql = await read("supabase/migrations/0022_arabic_activity_blocklist.sql");

  const categories = ["pork", "alcohol", "gambling", "tobacco", "drugs", "finance", "adult", "divination"];
  for (const category of categories) {
    assert.match(
      sql,
      new RegExp(`\\('[^']+', '${category}'\\)`),
      `missing Arabic terms for ${category}`,
    );
  }

  for (const term of ["مخدرات", "خمور", "قمار", "سجائر", "خنزير", "ربا", "اباحية", "تنجيم"]) {
    assert.ok(sql.includes(`('${term}'`), `missing term ${term}`);
  }
});

test("Arabic matching normalizes the sentence before comparing", async () => {
  const sql = await read("supabase/migrations/0022_arabic_activity_blocklist.sql");

  assert.match(sql, /create or replace function public\.compliance_ar_normalize/);
  // diacritics and tatweel are stripped, alef/yaa/ta-marbuta unified, "ال" dropped
  assert.ok(sql.includes("[\\u064B-\\u0652\\u0670\\u0640]"), "diacritics must be stripped");
  assert.ok(sql.includes("translate(v, 'أإآٱ', 'اااا')"), "alef forms must be unified");
  assert.ok(sql.includes("translate(v, 'ىة', 'يه')"), "yaa and ta-marbuta must be unified");
  assert.ok(sql.includes("regexp_replace(v, '(^| )ال', '\\1', 'g')"), "the article must be dropped");

  // English whole-word matching from 0010 is kept.
  assert.ok(sql.includes("v_text ~ ('\\m' || b.term || '\\M')"), "English matching must stay");
});

test("the Arabic terms are allowed by the term constraint and hashed normalized", async () => {
  const sql = await read("supabase/migrations/0022_arabic_activity_blocklist.sql");

  assert.ok(sql.includes("drop constraint if exists activity_blocklist_term_plain"));
  assert.ok(sql.includes("[\\u0600-\\u06FF ]"), "the term constraint must admit Arabic");

  // Refusal memory must key on the normalized text, not the raw typing.
  assert.match(sql, /v_activity text := public\.compliance_ar_normalize\(p_activity\)/);
  assert.ok(
    sql.includes("public.compliance_hash(public.compliance_ar_normalize(p_activity))"),
    "activity blocks must be looked up by the normalized text",
  );
});
