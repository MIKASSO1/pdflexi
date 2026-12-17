// The browser never holds a Lexi Big URL or bearer token: the client sources
// (and the built bundle when present) name neither the server env variables nor
// the old VITE_LEXI_BIG_* seam, and the only proxy-mounting code lives on the
// server side (server/, api/, vite.config.ts).

import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const walk = (dir, exts) => {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    const stat = statSync(full);
    if (stat.isDirectory()) out.push(...walk(full, exts));
    else if (exts.some((ext) => name.endsWith(ext))) out.push(full);
  }
  return out;
};

const CLIENT_FILES = [
  ...walk(path.join(ROOT, "src"), [
    ".ts",
    ".tsx",
    ".js",
    ".jsx",
    ".mjs",
    ".css",
  ]),
  ...walk(path.join(ROOT, "public"), [".html", ".js", ".json", ".txt"]),
  ...(existsSync(path.join(ROOT, "index.html"))
    ? [path.join(ROOT, "index.html")]
    : []),
];

const FORBIDDEN_IN_CLIENT = [
  /LEXI_BIG_BEARER_TOKEN/,
  /LEXI_BIG_ENDPOINT_URL/,
  /LEXI_BIG_API_TOKEN/,
  /LEXI_BIG_OWNER_TEST_TOKEN/,
  /VITE_LEXI_BIG/,
  /LEGACY_LEXI_BIG/,
];

test("client sources never name the server-side Lexi Big env variables", () => {
  assert.ok(CLIENT_FILES.length > 50, "client source scan found too few files");
  const hits = [];
  for (const file of CLIENT_FILES) {
    const text = readFileSync(file, "utf8");
    for (const pattern of FORBIDDEN_IN_CLIENT) {
      if (pattern.test(text))
        hits.push(`${path.relative(ROOT, file)} matches ${pattern}`);
    }
  }
  assert.deepEqual(hits, []);
});

test("client sources never read import.meta.env for a Lexi Big endpoint and never send an Authorization header", () => {
  const hits = [];
  for (const file of CLIENT_FILES.filter((f) =>
    f.includes(`${path.sep}src${path.sep}`),
  )) {
    const text = readFileSync(file, "utf8");
    if (/import\.meta\.env[^\n]*LEXI_BIG/i.test(text))
      hits.push(`${path.relative(ROOT, file)} reads import.meta.env LEXI_BIG`);
    if (/["'`]authorization["'`]\s*[:,]/i.test(text))
      hits.push(`${path.relative(ROOT, file)} sets an Authorization header`);
    if (/Bearer\s+[A-Za-z0-9_-]{8,}/.test(text))
      hits.push(`${path.relative(ROOT, file)} contains a bearer literal`);
  }
  assert.deepEqual(hits, []);
});

test("the proxy env is read only on the server side: server/, api/ and vite.config.ts", () => {
  const readers = walk(ROOT, [".ts", ".tsx", ".mjs", ".js"]).filter((file) => {
    const rel = path.relative(ROOT, file);
    if (
      rel.startsWith("tests") ||
      rel.startsWith("node_modules") ||
      rel.startsWith("dist")
    )
      return false;
    return /LEXI_BIG_ENDPOINT_URL|LEXI_BIG_BEARER_TOKEN/.test(
      readFileSync(file, "utf8"),
    );
  });
  const allowed = readers.map((file) => path.relative(ROOT, file)).sort();
  const unexpected = allowed.filter(
    (rel) =>
      !(
        rel.startsWith(`server${path.sep}`) ||
        rel.startsWith(`api${path.sep}`) ||
        rel === "vite.config.ts"
      ),
  );
  assert.deepEqual(unexpected, []);
  assert.ok(allowed.includes(path.join("server", "lexiBigProxy.ts")));
});

test("the built bundle (when dist exists) contains no Lexi Big server env name or token", () => {
  const bundleDir = path.join(ROOT, "dist");
  if (!existsSync(bundleDir)) {
    // No build present: the source scan above still proves the client tree.
    return;
  }
  const bundleFiles = walk(bundleDir, [".js", ".html", ".json", ".css"]);
  assert.ok(bundleFiles.length > 0);
  const hits = [];
  for (const file of bundleFiles) {
    const text = readFileSync(file, "utf8");
    for (const pattern of FORBIDDEN_IN_CLIENT) {
      if (pattern.test(text))
        hits.push(`${path.relative(ROOT, file)} matches ${pattern}`);
    }
    if (/lexiBigProxy|lexiBigProxyPlugin/.test(text))
      hits.push(`${path.relative(ROOT, file)} bundles the server proxy`);
  }
  const token = (process.env.LEXI_BIG_BEARER_TOKEN ?? "").trim();
  const ownerToken = (process.env.LEXI_BIG_OWNER_TEST_TOKEN ?? "").trim();
  for (const [name, value] of [
    ["bearer token", token],
    ["owner test token", ownerToken],
  ]) {
    if (value.length < 8) continue;
    for (const file of bundleFiles) {
      assert.equal(
        readFileSync(file, "utf8").includes(value),
        false,
        `${path.relative(ROOT, file)} contains the ${name}`,
      );
    }
  }
  assert.deepEqual(hits, []);
});
