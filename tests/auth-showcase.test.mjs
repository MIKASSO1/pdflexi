import test from "node:test";
import assert from "node:assert/strict";
import { authShowcase, pickShowcase } from "../src/data/authShowcase.ts";

test("ten services, each with a code, a sentence and a label", () => {
  assert.equal(authShowcase.length, 10);
  const codes = new Set(authShowcase.map((item) => item.code));
  assert.equal(codes.size, authShowcase.length);
  for (const item of authShowcase) {
    assert.match(item.code, /^[A-Z]{2,3}$/);
    assert.ok(item.sentence.trim().length > 20, `short sentence: ${item.sentence}`);
    assert.ok(item.label.trim().length > 2);
    assert.ok(!/[.!?]$/.test(item.label), "a label is a name, not a sentence");
  }
});

test("every load draws one service from the list", () => {
  assert.equal(pickShowcase(authShowcase, () => 0), authShowcase[0]);
  assert.equal(pickShowcase(authShowcase, () => 0.9999), authShowcase[authShowcase.length - 1]);
  const seen = new Set();
  for (let i = 0; i < 500; i += 1) seen.add(pickShowcase(authShowcase).code);
  assert.equal(seen.size, 10);
});
