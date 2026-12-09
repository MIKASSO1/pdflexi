import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { passwordStrength } from "../src/features/auth/passwordStrength.ts";
import { readAuthModalSource } from "./helpers/auth-modal-source.mjs";

const css = readFileSync(new URL("../src/styles/auth.css", import.meta.url), "utf8");
const modal = readAuthModalSource();

test("password strength: empty and short passwords are weak", () => {
  assert.equal(passwordStrength("").level, "weak");
  assert.equal(passwordStrength("abc").level, "weak");
  assert.equal(passwordStrength("abcdefgh").level, "weak");
  assert.equal(passwordStrength("abcdefgh").score, 1);
});

test("password strength: length plus one more kind of character is medium", () => {
  assert.equal(passwordStrength("Password1").level, "medium");
  assert.equal(passwordStrength("password1").level, "weak");
  assert.equal(passwordStrength("Password1").score, 2);
});

test("password strength: long and mixed passwords are strong", () => {
  assert.equal(passwordStrength("Password1!").level, "strong");
  assert.equal(passwordStrength("correct-horse-9").level, "strong");
  assert.equal(passwordStrength("Password1!").score, 3);
});

test("password strength: each level keeps its own label and colour", () => {
  assert.equal(passwordStrength("abc").label, "Weak");
  assert.equal(passwordStrength("Password1").label, "Medium");
  assert.equal(passwordStrength("Password1!").label, "Strong");
  assert.match(css, /\.authStrengthFill \{[^}]*background: #ef4444/);
  assert.match(css, /\[data-level="medium"\] \.authStrengthFill \{[^}]*background: #f59e0b/);
  assert.match(css, /\[data-level="strong"\] \.authStrengthFill \{[^}]*background: #22c55e/);
  assert.match(css, /width: 33\.333%/);
  assert.match(css, /width: 66\.666%/);
});

test("the meter sits under the password box and follows every keystroke", () => {
  const passwordInput = modal.indexOf('name="password"');
  const strengthBlock = modal.indexOf('className="authStrength"');
  assert.ok(passwordInput > -1 && strengthBlock > passwordInput, "the meter must come after the password input");
  assert.match(modal.slice(strengthBlock - 160, strengthBlock + 420), /passwordMeter && mode === "signup"[\s\S]*data-level=\{passwordMeter\.level\}[\s\S]*role="status" aria-live="polite"/);
  // computed from the live password state, not from a submit handler
  assert.match(modal, /const passwordMeter = password\.length > 0 \? passwordStrength\(password\) : null;/);
});

test("short screens shrink the tall stages instead of scrolling inside them", () => {
  assert.match(css, /@media \(max-height: 760px\)/);
  const block = css.slice(css.indexOf("@media (max-height: 760px)"));
  assert.match(block, /\.authSheet--dense \.authInput \{[^}]*min-height: 39px/);
  assert.match(block, /\.authSheet--dense \.authPrimary \{[^}]*min-height: 43px/);
  assert.match(block, /\.authSheet--dense \{/);
  // the provider screen keeps its full size on a short window
  assert.doesNotMatch(block, /^\s*\.authSheet \{/m);
});

test("the page behind the sheet is blurred, so only the sheet is readable", () => {
  const overlay = css.slice(css.indexOf(".authOverlay {"), css.indexOf(".authSheet {"));
  assert.match(overlay, /backdrop-filter: blur\(7px\)/);
  assert.match(overlay, /-webkit-backdrop-filter: blur\(7px\)/);
  // The blur sits on the overlay, never on the sheet itself.
  assert.doesNotMatch(css.slice(css.indexOf(".authSheet {"), css.indexOf(".authSheet {") + 800), /backdrop-filter/);
});
