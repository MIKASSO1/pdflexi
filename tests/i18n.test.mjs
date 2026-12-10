// The i18n foundation, exercised for real: the module is bundled with esbuild and
// imported, so these assertions run the code the app ships instead of reading it.

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, after, before } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as esbuild from "esbuild";

const repoRoot = fileURLToPath(new URL("../", import.meta.url));
const read = (rel) => readFileSync(join(repoRoot, rel), "utf8");

let workdir;
let i18n;

before(async () => {
  workdir = mkdtempSync(join(tmpdir(), "pdflexi-i18n-"));
  const outfile = join(workdir, "i18n.mjs");
  await esbuild.build({
    entryPoints: [join(repoRoot, "src/i18n/index.ts")],
    bundle: true,
    format: "esm",
    platform: "node",
    outfile,
    absWorkingDir: repoRoot,
    logLevel: "silent",
  });
  i18n = await import(pathToFileURL(outfile).href);
});

after(() => {
  if (workdir) rmSync(workdir, { recursive: true, force: true });
});

test("t() answers in English by default", () => {
  assert.equal(i18n.getLocale(), "en");
  assert.equal(i18n.t("auth.email.label"), "Email");
  assert.equal(i18n.t("auth.password.label"), "Password");
});

test("switching the locale changes every answer of t()", () => {
  i18n.setLocale("ar");
  try {
    assert.equal(i18n.getLocale(), "ar");
    assert.equal(i18n.t("auth.email.label"), "البريد الإلكتروني");
    assert.notEqual(i18n.t("auth.password.label"), "Password");
    assert.match(
      i18n.t("workspace.proLock", "ar", { tool: "دمج PDF" }),
      /دمج PDF/,
    );
  } finally {
    i18n.setLocale("en");
  }
  assert.equal(i18n.t("auth.email.label"), "Email");
});

test("every locale carries the English keys, none empty", () => {
  const english = i18n.messagesFor("en");
  const keys = Object.keys(english).sort();
  assert.ok(keys.length > 60, `only ${keys.length} keys`);
  for (const locale of i18n.LOCALES ?? ["en", "ar", "fr"]) {
    const messages = i18n.messagesFor(locale);
    assert.deepEqual(
      Object.keys(messages).sort(),
      keys,
      `${locale} keys differ`,
    );
    for (const key of keys) {
      assert.equal(
        typeof messages[key],
        "string",
        `${locale}.${key} is not a string`,
      );
      assert.ok(messages[key].trim().length > 0, `${locale}.${key} is empty`);
    }
  }
  assert.equal(i18n.translationKeys().length, keys.length);
});

test("a missing value falls back to English, never to a blank", () => {
  const arabic = i18n.messagesFor("ar");
  const saved = arabic["auth.email.label"];
  delete arabic["auth.email.label"];
  try {
    assert.equal(i18n.t("auth.email.label", "ar"), "Email");
  } finally {
    arabic["auth.email.label"] = saved;
  }
  assert.equal(i18n.t("auth.email.label", "ar"), "البريد الإلكتروني");
});

test("RTL is computed from the locale, and only Arabic is right to left", () => {
  assert.equal(i18n.isRtl("ar"), true);
  assert.equal(i18n.isRtl("fr"), false);
  assert.equal(i18n.isRtl("en"), false);
  assert.equal(i18n.directionOf("ar"), "rtl");
  assert.equal(i18n.directionOf("fr"), "ltr");

  const written = new Map();
  const root = { setAttribute: (name, value) => written.set(name, value) };
  assert.equal(i18n.applyDirection("ar", root), "rtl");
  assert.equal(written.get("dir"), "rtl");
  assert.equal(written.get("lang"), "ar");
  i18n.applyDirection("fr", root);
  assert.equal(written.get("dir"), "ltr");
  assert.equal(written.get("lang"), "fr");
});

test("the migrated modules hold no hard-coded English message", () => {
  const validation = read("src/features/auth/authValidation.ts");
  const errors = read("src/features/auth/authErrors.ts");
  for (const source of [validation, errors]) {
    assert.match(source, /t\("/);
    assert.doesNotMatch(source, /"Enter a valid email address\."/);
    assert.doesNotMatch(
      source,
      /"That email and password do not match an account\."/,
    );
    assert.doesNotMatch(source, /"Something went wrong\. Try again\."/);
  }
});
