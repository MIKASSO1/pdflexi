import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readAuthModalSource } from "./helpers/auth-modal-source.mjs";

const modal = readAuthModalSource();
const header = readFileSync(new URL("../src/components/Header.tsx", import.meta.url), "utf8");
const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");

test("the sheet starts on the finishing screen when saved answers exist", () => {
  // First paint after the provider return: no step screen at all.
  assert.match(modal, /useState\(\(\) => peekOnboardingDraft\(\) !== null\)/);
  assert.match(modal, /finishingOnboarding && session && needsOnboarding/);
  assert.match(modal, /Finishing your account/);
  // The finishing screen renders before the steps branch.
  assert.ok(
    modal.indexOf("finishingOnboarding && session && needsOnboarding") <
      modal.indexOf('if (draftOnboarding || (session && (needsOnboarding || forceOnboarding)))'),
  );
});

test("a refused draft drops the key and shows the reason instead of retrying forever", () => {
  assert.match(modal, /saveOnboarding\(draft\)\.catch/);
  assert.match(modal, /setFinishingOnboarding\(false\);\s*\n\s*setObError\(authErrorMessage\(err\)\)/);
});

test("the account menu claims nothing until the profile row is read", () => {
  assert.match(header, /const setupIncomplete = plan === null && !profilePending;/);
  assert.match(header, /\{!profilePending && \(/);
  assert.match(header, /\{profilePending \|\| plan === null \? \(/);
  // Pending means "the row has not been read for this session", not "the status is loading",
  // so the menu never shows a finished or an unfinished account before it knows.
  assert.match(app, /const profilePending = Boolean\(session\) && !profileSettled;/);
  assert.match(app, /profilePending=\{profilePending\}/);
  const provider = readFileSync(new URL("../src/features/auth/AuthProvider.tsx", import.meta.url), "utf8");
  assert.match(provider, /profileSettled: !session \|\| \(profileUserId === session\.user\.id && status !== "loading"\)/);
});

test("a returned session shows one wait screen, never the form or the steps first", () => {
  assert.match(modal, /const waitingForSession = status === "loading";/);
  assert.match(modal, /if \(\(session && !profileSettled\) \|\| waitingForSession\) \{/);
  assert.ok(
    modal.indexOf("if ((session && !profileSettled) || waitingForSession) {") <
      modal.indexOf("finishingOnboarding && session && needsOnboarding"),
    "the wait screen must render before the finishing screen",
  );
});

test("the profile is read before, and apart from, the blocklist gate", () => {
  const provider = readFileSync(new URL("../src/features/auth/AuthProvider.tsx", import.meta.url), "utf8");
  // A slow or failing blocklist call must not leave the account looking empty.
  assert.ok(
    provider.indexOf("void loadProfile(userId);") < provider.indexOf("await checkAccountBlock()"),
    "the profile lookup must start before the blocklist round trip",
  );
  assert.match(provider, /try \{\s*blocked = await checkAccountBlock\(\);\s*\} catch \{\s*blocked = null;/);
});

test("no half-second flash of the signed-out site while a session is restored", () => {
  const index = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  // The cover exists in the served HTML, not only after React mounts.
  assert.match(index, /id="bootSplash"/);
  assert.match(index, /html\.auth-booting #bootSplash/);
  assert.match(index, /html\.auth-booting #root\{visibility:hidden\}/);
  // It is shown only when a session is actually coming, never to a first-time visitor.
  // The stored session lives under pdflexi-auth (see AUTH_STORAGE_KEY), not the default
  // sb-<ref>-auth-token: the splash must read the key this app actually writes.
  assert.match(index, /k\.indexOf\("pdflexi-auth"\)===0/);
  assert.match(index, /v\.indexOf\("access_token"\)>-1/);
  const client = readFileSync(new URL("../src/lib/supabaseClient.ts", import.meta.url), "utf8");
  assert.match(client, /export const AUTH_STORAGE_KEY = "pdflexi-auth";/);
  assert.match(client, /storageKey: AUTH_STORAGE_KEY/);
  assert.match(index, /\[\?&\]\(code\|error_description\)=/);
  // And it can never trap the page if the session read never answers.
  assert.match(index, /setTimeout\(function\(\)\{document\.documentElement\.classList\.remove\("auth-booting"\)\},10000\)/);
  assert.match(app, /if \(authStatus === 'loading'\) return;\n\s*document\.documentElement\.classList\.remove\('auth-booting'\);/);
});
