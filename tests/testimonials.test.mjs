import test from "node:test";
import assert from "node:assert/strict";
import { testimonials, initials, pickTestimonial } from "../src/data/testimonials.ts";

test("the sheet has a pool of twenty distinct user voices", () => {
  assert.equal(testimonials.length, 20);
  const quotes = new Set(testimonials.map((entry) => entry.quote.trim()));
  assert.equal(quotes.size, testimonials.length);
  for (const entry of testimonials) {
    assert.ok(entry.quote.trim().length > 20, `short quote: ${entry.quote}`);
    assert.ok(entry.name.trim().length > 0);
    assert.ok(entry.role.trim().length > 0);
  }
});

test("initials come from the first two name parts", () => {
  assert.equal(initials("Hana K."), "HK");
  assert.equal(initials("Amal"), "A");
  assert.equal(initials("  sami  omar  "), "SO");
});

test("each opening draws one entry inside the pool", () => {
  assert.equal(pickTestimonial(testimonials, () => 0), testimonials[0]);
  assert.equal(pickTestimonial(testimonials, () => 0.9999), testimonials[testimonials.length - 1]);
  const seen = new Set();
  for (let i = 0; i < 500; i += 1) seen.add(pickTestimonial(testimonials).name);
  assert.ok(seen.size > 15, "random draw should reach most of the pool");
});
