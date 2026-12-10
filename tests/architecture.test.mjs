// The architecture after the refactor, asserted instead of described: import
// edges, the size of the composition root, catalogue completeness, and the two
// facts the product rests on (41 capabilities, 25 of them free without an account).

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const repoRoot = fileURLToPath(new URL("../", import.meta.url));
const srcDir = join(repoRoot, "src");

const IMPORT_RE = /(?:from\s+|import\s*\(\s*)["']([^"']+)["']/g;

function filesUnder(dir) {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...filesUnder(path));
    else if (/\.(ts|tsx|mjs)$/.test(name)) out.push(path);
  }
  return out;
}

const all = filesUnder(srcDir);
const rel = (path) => relative(repoRoot, path).split(sep).join("/");

function importsOf(path) {
  const text = readFileSync(path, "utf8");
  const found = [];
  for (const match of text.matchAll(IMPORT_RE)) {
    const specifier = match[1];
    if (!specifier.startsWith(".")) continue;
    found.push({
      specifier,
      target: resolve(path, "..", specifier).split(sep).join("/"),
    });
  }
  return found;
}

// A relative specifier in this repo carries either an extension or nothing, and
// a directory import means its index.ts. Compare on the folder instead of guessing.
function importsFromZone(zone) {
  const hits = [];
  for (const file of all) {
    for (const { specifier, target } of importsOf(file)) {
      if (target.startsWith(`${zone}/`) || target === zone) {
        hits.push(`${rel(file)} → ${specifier}`);
      }
    }
  }
  return hits;
}

const ZONES = {
  auth: join(srcDir, "features/auth").split(sep).join("/"),
  workspace: join(srcDir, "features/workspace").split(sep).join("/"),
  features: join(srcDir, "features").split(sep).join("/"),
  core: join(srcDir, "core").split(sep).join("/"),
  data: join(srcDir, "data").split(sep).join("/"),
};

test("auth never imports the workspace, and the workspace never imports auth", () => {
  const authToWorkspace = importsFromZone(ZONES.workspace).filter((line) =>
    line.startsWith("src/features/auth/"),
  );
  const workspaceToAuth = importsFromZone(ZONES.auth).filter((line) =>
    line.startsWith("src/features/workspace/"),
  );
  assert.deepEqual(authToWorkspace, []);
  assert.deepEqual(workspaceToAuth, []);
});

test("core imports nothing from features", () => {
  const offenders = importsFromZone(ZONES.features).filter((line) =>
    line.startsWith("src/core/"),
  );
  assert.deepEqual(offenders, []);
});

test("data imports nothing from features", () => {
  const offenders = importsFromZone(ZONES.features).filter((line) =>
    line.startsWith("src/data/"),
  );
  assert.deepEqual(offenders, []);
});

test("App.tsx stays a composition root: short, and with no state of its own", () => {
  const source = readFileSync(join(srcDir, "App.tsx"), "utf8");
  const lines = source.split("\n").filter((line) => line.trim().length > 0);
  assert.ok(lines.length <= 20, `App.tsx has ${lines.length} non-empty lines`);
  assert.doesNotMatch(source, /useState|useReducer|useEffect/);
});

test("every English key has an Arabic and a French translation", async () => {
  const [en, ar, fr] = await Promise.all(
    ["en", "ar", "fr"].map((locale) =>
      import(
        pathToFileURL(join(srcDir, `i18n/locales/${locale}.ts`)).href
      ).then((module) => module[locale]),
    ),
  );
  const keys = Object.keys(en);
  assert.deepEqual(Object.keys(ar).sort(), keys.slice().sort());
  assert.deepEqual(Object.keys(fr).sort(), keys.slice().sort());
  for (const key of keys) {
    assert.ok(ar[key]?.trim().length > 0, `ar.${key} is empty`);
    assert.ok(fr[key]?.trim().length > 0, `fr.${key} is empty`);
  }
});

test("capabilities.json still carries exactly 41 capabilities", () => {
  const registry = JSON.parse(
    readFileSync(join(srcDir, "data/capabilities.json"), "utf8"),
  );
  assert.ok(Array.isArray(registry), "the registry is not an array");
  assert.equal(registry.length, 41);
});

test("the security-scope files carry no `as any`", () => {
  for (const file of [
    "src/features/workspace/workspaceTypes.ts",
    "src/lib/supabaseClient.ts",
    "src/lib/guestSession.ts",
  ]) {
    const source = readFileSync(join(repoRoot, file), "utf8");
    assert.doesNotMatch(source, /\bas any\b/, file);
  }
});

function cyclesWithin(zone) {
  const dir = zone;
  const files = filesUnder(dir);
  const known = new Set(
    files.map((file) => resolve(file).split(sep).join("/")),
  );
  const graph = new Map();
  for (const file of files) {
    const key = resolve(file).split(sep).join("/");
    const edges = [];
    for (const { target } of importsOf(file)) {
      for (const candidate of [
        target,
        `${target}.ts`,
        `${target}.tsx`,
        `${target}/index.ts`,
      ]) {
        if (known.has(candidate)) {
          edges.push(candidate);
          break;
        }
      }
    }
    graph.set(key, edges);
  }

  const state = new Map();
  const found = [];
  const visit = (node, trail) => {
    state.set(node, "open");
    for (const next of graph.get(node) ?? []) {
      if (state.get(next) === "open") {
        found.push([...trail, node, next].map((path) => rel(path)).join(" → "));
        continue;
      }
      if (!state.has(next)) visit(next, [...trail, node]);
    }
    state.set(node, "done");
  };
  for (const node of graph.keys()) if (!state.has(node)) visit(node, []);
  return found;
}

test("the auth feature has no circular import", () => {
  assert.deepEqual(cyclesWithin(join(srcDir, "features/auth")), []);
});

test("the workspace feature has no circular import", () => {
  assert.deepEqual(cyclesWithin(join(srcDir, "features/workspace")), []);
});

test("the catalog builds 41 tools and one More item", async () => {
  const catalog = await import(
    pathToFileURL(join(srcDir, "data/toolCatalog.ts")).href
  );
  assert.equal(catalog.toolCatalog.length, 41);
  // 16 Pro tools plus the one "More AI Tools" row, so the Plans list shows 17 rows.
  assert.equal(catalog.proTools.length, 17);
  assert.equal(catalog.toolCatalog.length + 1, 42);
  assert.equal(catalog.moreAiToolsItem.more, true);
  assert.equal(catalog.moreAiToolsItem.capabilityId, undefined);
  assert.equal(
    new Set(catalog.toolCatalog.map((t) => t.capabilityId)).size,
    41,
  );
});

test("the 25 free tools stay available without signing in", async () => {
  const catalog = await import(
    pathToFileURL(join(srcDir, "data/toolCatalog.ts")).href
  );
  assert.equal(catalog.freeTools.length, 25);
  assert.ok(catalog.freeTools.every((tool) => tool.tier === "free"));
  assert.ok(
    catalog.toolCatalog.filter((tool) => tool.tier === "pro").length === 16,
  );

  // The sign-in sheet is only reachable inside the Pro branch of the tool click.
  const shell = readFileSync(
    join(srcDir, "features/shell/AppShell.tsx"),
    "utf8",
  );
  const start = shell.indexOf("const handleToolClick");
  assert.ok(start > -1, "handleToolClick is gone");
  const click = shell.slice(start, shell.indexOf("\n  };", start));
  const proBranch = click.indexOf("if (isPro)");
  const gate = click.indexOf("askToSignIn(");
  assert.ok(proBranch > -1, "the Pro branch is gone");
  assert.ok(gate > proBranch, "a sign-in check appeared before the Pro branch");
  assert.equal(
    (click.match(/askToSignIn\(/g) ?? []).length,
    1,
    "a sign-in check appeared outside the Pro branch",
  );
});

test("the i18n and theme modules exist where the app imports them", () => {
  for (const file of [
    "src/i18n/index.ts",
    "src/i18n/types.ts",
    "src/i18n/rtl.ts",
    "src/i18n/locales/en.ts",
    "src/i18n/locales/ar.ts",
    "src/i18n/locales/fr.ts",
    "src/ui/theme.ts",
  ]) {
    assert.ok(existsSync(join(repoRoot, file)), `missing ${file}`);
  }
});
