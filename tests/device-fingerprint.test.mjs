import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fingerprintInput, hashHex } from "../src/lib/deviceFingerprint.ts";
import { readAuthModalSource } from "./helpers/auth-modal-source.mjs";
import * as ast from "./helpers/source-ast.mjs";
import ts from "typescript";

const source = readFileSync(new URL("../src/lib/deviceFingerprint.ts", import.meta.url), "utf8");
const provider = ast.loadSource("src/features/auth");
const modal = readAuthModalSource();

const signals = {
  userAgent: "Mozilla/5.0 test",
  languages: "en-US,en",
  platform: "MacIntel",
  timeZone: "Africa/Casablanca",
  screen: "1920x1080x24@2",
  cores: "8",
  touch: "0",
  canvas: "canvas-bytes",
  deviceId: "abc123",
};

test("the same signals always give the same hash", async () => {
  const first = await hashHex(fingerprintInput(signals));
  const second = await hashHex(fingerprintInput(signals));
  assert.equal(first, second);
  assert.match(first, /^[a-f0-9]{64}$/);
});

test("a different device or browser changes the hash", async () => {
  const base = await hashHex(fingerprintInput(signals));
  assert.notEqual(await hashHex(fingerprintInput({ ...signals, deviceId: "other" })), base);
  assert.notEqual(await hashHex(fingerprintInput({ ...signals, userAgent: "Other browser" })), base);
  assert.notEqual(await hashHex(fingerprintInput({ ...signals, canvas: "other-canvas" })), base);
});

test("the sign-up sends the fingerprint with the preflight", () => {
  // The fingerprint rides along with the preflight call (AST: argument order and shape).
  assert.ok(
    ast.callsNamed(ast.loadSource("src/features/auth/hooks/useSignUp.ts"), "previewActivity").some(({ node }) =>
      node.arguments.length === 3 &&
      ast.containsCode(node.arguments[0], "activity.trim()") &&
      ast.containsCode(node.arguments[1], "email.trim() || null") &&
      ast.containsCode(node.arguments[2], "await deviceFingerprint()"),
    ),
    "the preflight carries activity, email and the device fingerprint",
  );
  assert.ok(
    ast.findWhere(provider, (n) =>
      ts.isPropertyAssignment(n) && ts.isIdentifier(n.name) && n.name.text === "p_fingerprint",
    ).some((p) => ast.containsCode(p.node.initializer, "fingerprint ?? null")),
    "the preflight payload carries the device fingerprint when known",
  );
});

test("an older database without the fingerprint argument still answers", () => {
  // The PGRST202 retry must resend the sentence (and email) without the fingerprint.
  const preview = ast.callsEndingWith(provider, ".rpc").filter(({ node }) =>
    ast.sameCode(node.arguments[0], '"compliance_preview_activity"'),
  );
  const withFingerprint = preview.filter(({ node }) => ast.propOf(node.arguments[1], "p_fingerprint") !== null);
  const without = preview.filter(({ node }) => ast.propOf(node.arguments[1], "p_fingerprint") === null);
  assert.ok(withFingerprint.length >= 1, "one call carries the fingerprint");
  assert.ok(without.length >= 1, "the retry drops it");
  for (const call of without) {
    assert.ok(ast.containsCode(ast.propOf(call.node.arguments[1], "p_text")?.initializer ?? null, "activity"),
      "the retry still sends the activity sentence");
    assert.ok(ast.containsCode(ast.propOf(call.node.arguments[1], "p_email")?.initializer ?? null, "email ?? null"),
      "the retry still sends the email");
  }
});

test("the fingerprint is built from visible browser settings only", () => {
  for (const signal of ["userAgent", "languages", "platform", "timeZone", "screen", "hardwareConcurrency", "maxTouchPoints"]) {
    assert.match(source, new RegExp(signal));
  }
  // No covert probes: no fonts, no plugins, no battery, no audio.
  assert.doesNotMatch(source, /navigator\.plugins|getBattery|AudioContext|measureText/);
});
