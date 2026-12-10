// The theme tokens, exercised for real: theme.ts is imported (Node strips the
// types) so the palette is the one the app renders, and the colours that are used
// most across src must come from the token set instead of being repeated inline.

import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const repoRoot = fileURLToPath(new URL("../", import.meta.url));
const theme = await import(
  pathToFileURL(join(repoRoot, "src/ui/theme.ts")).href
);

const HEX = /#[0-9a-fA-F]{3,8}\b/g;

function normalize(hex) {
  const digits = hex.slice(1).toUpperCase();
  if (digits.length === 3)
    return `#${digits
      .split("")
      .map((digit) => digit + digit)
      .join("")}`;
  return `#${digits}`;
}

function sourceFiles(dir, out = []) {
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) sourceFiles(path, out);
    else if (/\.(ts|tsx|css|mjs)$/.test(name)) out.push(path);
  }
  return out;
}

test("the token set is a real palette", () => {
  const tokens = Object.entries(theme.colors);
  assert.ok(tokens.length >= 5, `only ${tokens.length} tokens`);
  for (const [name, value] of tokens) {
    assert.equal(typeof value, "string", `${name} is not a string`);
    assert.match(value, /^#[0-9A-Fa-f]{6}$/, `${name} is not a 6-digit hex`);
  }
  for (const required of ["brand", "border", "surface", "text", "white"]) {
    assert.ok(required in theme.colors, `missing token ${required}`);
  }
});

test("both themes expose the same keys and a different look", () => {
  const light = theme.getPalette("light");
  const dark = theme.getPalette("dark");
  assert.deepEqual(Object.keys(light).sort(), Object.keys(dark).sort());
  for (const [name, value] of Object.entries(light)) {
    if (typeof value !== "string") continue;
    assert.equal(typeof value, "string", `light.${name} is not a string`);
    assert.ok(value.length > 0 && value !== "any", `light.${name} is empty`);
  }
  for (const [name, value] of Object.entries(dark)) {
    if (typeof value !== "string") continue;
    assert.ok(value.length > 0 && value !== "any", `dark.${name} is empty`);
  }
  assert.equal(typeof light.isSun, "boolean");
  assert.equal(light.isSun, true);
  assert.equal(dark.isSun, false);
  assert.notDeepEqual(light, dark);
  assert.equal(light.headerBg, theme.colors.dark);
  assert.equal(dark.headerBg, theme.colors.white);
});

test("the five most used colours in src are tokens", () => {
  const counts = new Map();
  for (const file of sourceFiles(join(repoRoot, "src"))) {
    const text = readFileSync(file, "utf8");
    for (const match of text.matchAll(HEX)) {
      const value = normalize(match[0]);
      counts.set(value, (counts.get(value) ?? 0) + 1);
    }
  }
  const top = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([value]) => value);
  assert.equal(top.length, 5, "src carries fewer than five colours");
  const tokens = new Set(Object.values(theme.colors).map(normalize));
  for (const value of top) {
    assert.ok(
      tokens.has(value),
      `${value} is used everywhere but is not a token`,
    );
  }
});
