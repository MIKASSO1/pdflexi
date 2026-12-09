import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fingerprintInput, hashHex } from "../src/lib/deviceFingerprint.ts";
import { readAuthModalSource } from "./helpers/auth-modal-source.mjs";
import { readAuthProviderSource } from "./helpers/auth-provider-source.mjs";

const source = readFileSync(new URL("../src/lib/deviceFingerprint.ts", import.meta.url), "utf8");
const provider = readAuthProviderSource();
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
  assert.match(modal, /previewActivity\(activity\.trim\(\), email\.trim\(\) \|\| null, await deviceFingerprint\(\)\)/);
  assert.match(provider, /p_fingerprint: fingerprint \?\? null/);
});

test("an older database without the fingerprint argument still answers", () => {
  assert.match(provider, /code === "PGRST202"[\s\S]{0,220}p_text: activity,[\s\S]{0,80}p_email: email \?\? null,/);
});

test("the fingerprint is built from visible browser settings only", () => {
  for (const signal of ["userAgent", "languages", "platform", "timeZone", "screen", "hardwareConcurrency", "maxTouchPoints"]) {
    assert.match(source, new RegExp(signal));
  }
  // No covert probes: no fonts, no plugins, no battery, no audio.
  assert.doesNotMatch(source, /navigator\.plugins|getBattery|AudioContext|measureText/);
});
