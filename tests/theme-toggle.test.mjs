import test from "node:test";
import assert from "node:assert/strict";
import { themeForToggle } from "../src/ui/themeToggle.mjs";

// Regression: the sidebar moon button used to set the current theme instead of
// the opposite one, so tapping it in light mode left the UI unchanged.
test("light theme button turns dark mode on", () => {
  assert.equal(themeForToggle(true), "dark");
});

test("dark theme button returns to light mode", () => {
  assert.equal(themeForToggle(false), "light");
});

test("toggling twice returns to the original theme", () => {
  const once = themeForToggle(true);
  assert.equal(themeForToggle(once === "light"), "light");
});
