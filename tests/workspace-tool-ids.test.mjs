// The workspace identifies a tool by its capability id, never by its English name.
// These tests pin both halves of that: the source has no name comparisons left, and
// the id→label / id→export-format lookups behave exactly like the code they replaced.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import { findWhere, loadSource, walk } from "./helpers/source-ast.mjs";
import ts from "typescript";

const repoRoot = fileURLToPath(new URL("../", import.meta.url));
const read = (rel) => readFileSync(join(repoRoot, rel), "utf8");

const capabilities = JSON.parse(read("src/data/capabilities.json"));
const capabilityIds = capabilities.map((c) => c.id);

// The workspace, shell and sidebar are the surfaces that used to compare names.
const TOUCHED = [
  "src/features/workspace",
  "src/features/shell",
  "src/components/Sidebar.tsx",
  "src/lib/guestSession.ts",
  "src/features/auth/useAuthFlow.ts",
];

// ---- the code runs: bundle the two modules so the tables are exercised for real ----
const outDir = mkdtempSync(join(tmpdir(), "pdflexi-tool-ids-"));
const entry = join(outDir, "entry.ts");
const abs = (rel) => JSON.stringify(join(repoRoot, rel).replace(/\\/g, "/"));
writeFileSync(
  entry,
  [
    `export { exportTarget, exportFormats } from ${abs("src/features/workspace/exportTarget.ts")};`,
    `export { toolLabel, toolShortLabel, toolCatalog } from ${abs("src/data/toolCatalog.ts")};`,
    `export { normalizeStoredTool } from ${abs("src/lib/guestSession.ts")};`,
    `export { readGuestSession } from ${abs("src/lib/guestSession.ts")};`,
  ].join("\n"),
);
const bundlePath = join(outDir, "bundle.mjs");
await esbuild.build({
  entryPoints: [entry],
  bundle: true,
  format: "esm",
  platform: "node",
  outfile: bundlePath,
  absWorkingDir: repoRoot,
  logLevel: "silent",
  define: { "import.meta.env": "{}" },
});
const runtime = await import(bundlePath);
test.after(() => rmSync(outDir, { recursive: true, force: true }));

// The label the interface shows for a capability is the catalog's, not the
// capabilities.json working title.
const displayName = new Map(
  runtime.toolCatalog.map((t) => [t.capabilityId, t.en]),
);
const fullName = displayName;

test("the tool catalog still carries 41 capabilities with a stable id each", () => {
  assert.equal(runtime.toolCatalog.length, 41);
  assert.deepEqual(
    [...runtime.toolCatalog.map((t) => t.capabilityId)].sort(),
    [...capabilityIds].sort(),
  );
});

test("a stored display name is read back as a capability id", () => {
  // Sessions written before ids stored the full name or the editor's short form.
  assert.equal(runtime.normalizeStoredTool("Sign PDF"), "sign");
  assert.equal(runtime.normalizeStoredTool("Sign"), "sign");
  assert.equal(runtime.normalizeStoredTool("Compress"), "compress");
  assert.equal(runtime.normalizeStoredTool("Merge"), "merge");
  assert.equal(runtime.normalizeStoredTool("Split"), "split");
  assert.equal(runtime.normalizeStoredTool("PDF to Word"), "pdf-to-word");
  assert.equal(
    runtime.normalizeStoredTool("Extract Invoices to Excel"),
    "invoice-excel",
  );
  // An id is already an id.
  assert.equal(runtime.normalizeStoredTool("sign"), "sign");
  assert.equal(runtime.normalizeStoredTool("pdf-to-word"), "pdf-to-word");
  // Anything unrecognised becomes "no tool", never a name that survives.
  assert.equal(runtime.normalizeStoredTool("AI Tools"), null);
  assert.equal(runtime.normalizeStoredTool("Not A Tool"), null);
  assert.equal(runtime.normalizeStoredTool(""), null);
  assert.equal(runtime.normalizeStoredTool("   "), null);
  assert.equal(runtime.normalizeStoredTool(null), null);
  assert.equal(runtime.normalizeStoredTool(undefined), null);
  assert.equal(runtime.normalizeStoredTool(7), null);
  assert.equal(runtime.normalizeStoredTool({ en: "Sign PDF" }), null);
});

test("every stored full name and short label round-trips to its own id", () => {
  for (const tool of runtime.toolCatalog) {
    assert.equal(
      runtime.normalizeStoredTool(tool.en),
      tool.capabilityId,
      `full name ${tool.en}`,
    );
    if (tool.shortLabel) {
      assert.equal(
        runtime.normalizeStoredTool(tool.shortLabel),
        tool.capabilityId,
        `short label ${tool.shortLabel}`,
      );
    }
  }
});

test("labels come from the catalog by id, and an unknown id has none", () => {
  assert.equal(runtime.toolLabel("merge"), "Merge PDF");
  assert.equal(runtime.toolLabel("pdf-to-word"), "PDF to Word");
  assert.equal(runtime.toolLabel(null), "");
  assert.equal(runtime.toolLabel("no-such-tool"), "");
  // The five page-editing tools keep the short word the editor has always shown.
  assert.equal(runtime.toolShortLabel("sign"), "Sign");
  assert.equal(runtime.toolShortLabel("compress"), "Compress");
  assert.equal(runtime.toolShortLabel("split"), "Split");
  assert.equal(runtime.toolShortLabel("merge"), "Merge");
  assert.equal(runtime.toolShortLabel("edit-text"), "Edit");
  // Every other tool shows its full name.
  assert.equal(runtime.toolShortLabel("pdf-to-word"), "PDF to Word");
  assert.equal(runtime.toolShortLabel("ocr"), "OCR - Extract Text");
  assert.equal(runtime.toolShortLabel(null), "");
});

// ---- export parity: the old if/else chain, verbatim, as the oracle ----
function legacyExportTarget(activeName, wsShort) {
  const svc = activeName;
  const ws = wsShort;
  if (svc === "PDF to Word") return "PDF to Word|Word";
  if (svc === "Word to PDF") return "Word to PDF|PDF";
  if (svc === "PDF to Excel" || svc === "Extract Invoices to Excel")
    return `${svc}|Excel`;
  if (svc === "Excel to PDF") return "Excel to PDF|PDF";
  if (svc === "PDF to JPG") return "PDF to JPG|Image";
  if (svc === "JPG to PDF") return "JPG to PDF|PDF";
  if (svc === "OCR - Extract Text") return "OCR - Extract Text|TXT";
  if (
    svc === "Chat with PDF" ||
    svc === "Summarize Contract in 3 Lines" ||
    svc === "Detect Risky Clauses" ||
    svc === "Detect Forgery" ||
    svc === "Compare Two Contracts" ||
    svc === "Fill Form by Chat" ||
    svc === "Translate PDF - Keep Design"
  )
    return `${svc}|PDF`;
  if (svc === "Smart CV from Job Offer") return "Smart CV|PDF";
  if (svc === "Bulk Stamp 100 Docs") return "Bulk Stamp|PDF";
  if (
    [
      "Split PDF",
      "Merge PDF",
      "Compress PDF",
      "Delete Pages",
      "Rotate Pages",
      "Reorder Pages",
      "Watermark",
      "Page Numbers",
      "Protect PDF",
      "Unlock PDF",
      "Sign PDF",
      "Edit PDF",
      "Repair PDF",
    ].includes(svc)
  )
    return `${svc}|PDF`;
  if (ws === "Split") return "Split PDF|PDF";
  if (ws === "Merge") return "Merge PDF|PDF";
  if (ws === "Compress") return "Compress PDF|PDF";
  if (ws === "Sign") return "Sign PDF|PDF";
  return "Edit PDF|PDF";
}

test("the export menu offers the same first format for every tool", () => {
  const wsCases = [
    ["sign", "Sign"],
    ["compress", "Compress"],
    ["merge", "Merge"],
    ["split", "Split"],
  ];
  const rows = [[null, "Sign"], ...capabilityIds.map((id) => [id, "Sign"])];
  for (const [id, wsShort] of rows) {
    const name = id === null ? "AI Tools" : fullName.get(id);
    for (const [wsId, wsName] of wsCases) {
      const expected = legacyExportTarget(name, wsName);
      const got = runtime.exportTarget(id, wsId);
      assert.equal(
        `${got.label}|${got.targetKey}`,
        expected,
        `id=${id} ws=${wsId}`,
      );
    }
  }
});

test("a tool this table does not carry keeps the editor's current format", () => {
  const before = runtime.exportTarget(null, "sign");
  const after = runtime.exportTarget("no-such-tool", "sign");
  assert.deepEqual(after, before);
  assert.equal(runtime.exportTarget(null, null).targetKey, "PDF");
});

test("the export menu still offers all seven formats", () => {
  assert.deepEqual(
    runtime.exportFormats.map((f) => f.key),
    ["PDF", "Word", "Excel", "Image", "TXT", "CSV", "ZIP"],
  );
});

// ---- source: no display name is ever used to decide anything ----
const units = TOUCHED.flatMap((p) => loadSource(p));
const toolNames = new Set([
  ...runtime.toolCatalog.map((t) => t.en),
  ...runtime.toolCatalog.map((t) => t.shortLabel).filter(Boolean),
  "Edit",
  "Smart CV",
  "Bulk Stamp",
]);

const STATE_NAMES = new Set(["wsTool", "activeTool", "svc", "ws"]);

function identName(node) {
  if (ts.isIdentifier(node)) return node.text;
  if (ts.isPropertyAccessExpression(node)) {
    return `${identName(node.expression)}.${node.name.text}`;
  }
  return null;
}

function stringOf(node) {
  return ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)
    ? node.text
    : null;
}

test("no tool display name survives in the workspace source", () => {
  const leftovers = [];
  walk(units, (node) => {
    if (!ts.isStringLiteral(node) && !ts.isNoSubstitutionTemplateLiteral(node))
      return;
    const text = node.text;
    if (!toolNames.has(text)) return;
    // A name is allowed only as a copied label ("Smart CV", "Bulk Stamp") or in a
    // message, never in a condition or a find(). Comparisons are checked below.
    const parent = node.parent;
    const isComparison =
      ts.isBinaryExpression(parent) &&
      (parent.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
        parent.operatorToken.kind ===
          ts.SyntaxKind.ExclamationEqualsEqualsToken ||
        parent.operatorToken.kind === ts.SyntaxKind.EqualsEqualsToken ||
        parent.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsToken);
    if (isComparison) leftovers.push(`${text} compared at ${describe(node)}`);
  });
  // "smart-cv"/"bulk-stamp" labels live in exportTarget as a lookup value, but the
  // names themselves may still be compared only against a state variable, which the
  // catalogue-id state can no longer equal. Nothing else may compare them at all.
  assert.deepEqual(leftovers, []);
});

test("wsTool and activeTool are compared only against capability ids", () => {
  const bad = [];
  walk(units, (node) => {
    if (!ts.isBinaryExpression(node)) return;
    const kind = node.operatorToken.kind;
    const isEquality =
      kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
      kind === ts.SyntaxKind.ExclamationEqualsEqualsToken ||
      kind === ts.SyntaxKind.EqualsEqualsToken ||
      kind === ts.SyntaxKind.ExclamationEqualsToken;
    if (!isEquality) return;
    const left = identName(node.left);
    const right = identName(node.right);
    const literal = stringOf(node.right) ?? stringOf(node.left);
    const other = stringOf(node.right) !== null ? left : right;
    if (literal === null) return;
    if (!STATE_NAMES.has(other)) return;
    // A capability id is lowercase and hyphenated; a display name never is.
    if (capabilityIds.includes(literal)) return;
    bad.push(`${other} compared with "${literal}" at ${describe(node)}`);
  });
  assert.deepEqual(bad, []);
});

test("state is initialised from a capability id, never from a name", () => {
  // A state may start from null or from a capability id literal. Since task 6-b the
  // default lives in constants.ts (DEFAULT_WS_TOOL), so a named constant that resolves
  // to a capability id counts too — a display name never does.
  const constantIds = {};
  const constantsSource = read("src/features/workspace/constants.ts");
  for (const m of constantsSource.matchAll(
    /export const ([A-Z_]+) = "([^"]*)"/g,
  )) {
    constantIds[m[1]] = m[2];
  }
  const seen = [];
  walk(units, (node) => {
    if (!ts.isVariableDeclaration(node)) return;
    if (!ts.isArrayBindingPattern(node.name)) return;
    const bound = node.name.elements
      .map((el) =>
        ts.isBindingElement(el) && ts.isIdentifier(el.name)
          ? el.name.text
          : null,
      )
      .filter(Boolean);
    const name = ["wsTool", "activeTool"].find((n) => bound.includes(n));
    if (!name || !node.initializer) return;
    const call = node.initializer;
    if (
      !ts.isCallExpression(call) ||
      !/useState$/.test(call.expression.getText())
    )
      return;
    const arg = call.arguments[0];
    const text = arg ? arg.getText() : "undefined";
    const resolved = ts.isIdentifier(arg) ? constantIds[arg.text] : undefined;
    const ok =
      text === "null" ||
      ((ts.isStringLiteral(arg) || ts.isNoSubstitutionTemplateLiteral(arg)) &&
        capabilityIds.includes(arg.text)) ||
      (resolved !== undefined && capabilityIds.includes(resolved));
    seen.push({ name, text, ok });
  });
  assert.ok(seen.length >= 2, `found ${JSON.stringify(seen)}`);
  assert.deepEqual(
    seen.filter((s) => !s.ok),
    [],
    `state started from a display name: ${JSON.stringify(seen.filter((s) => !s.ok))}`,
  );
});

test("no caller filters a tool list by its display name", () => {
  const bad = [];
  findWhere(units, (node) => {
    if (!ts.isCallExpression(node)) return false;
    // guestSession's normalizeStoredTool is the one place that reads a display name;
    // it converts a name to an id, it never decides behaviour from one.
    if (node.getSourceFile().fileName.endsWith("guestSession.ts")) return false;
    const callee = node.expression;
    if (!ts.isPropertyAccessExpression(callee)) return false;
    const method = callee.name.text;
    if (!["find", "filter", "some", "findIndex", "includes"].includes(method))
      return false;
    const arg = node.arguments[0];
    if (!arg) return false;
    const text = arg.getText();
    if (/\b(tool|t|f|item)\.en\b/.test(text)) {
      bad.push(`${text} at ${describe(node)}`);
    }
    return false;
  });
  assert.deepEqual(bad, []);
});

test("the two name→short maps are gone", () => {
  const names = ["wsFullToShort", "wsShortToFull"];
  const found = [];
  for (const unit of units) {
    for (const name of names) {
      if (new RegExp(`\\b${name}\\b`).test(unit.text)) {
        found.push(`${name} in ${unit.file}`);
      }
    }
  }
  assert.deepEqual(found, []);
});

// ---- real guest sessions, as the app wrote them before this change ----
const SESSION_KEY = "pdflexi-guest-session";

function storeSession(json) {
  const store = new Map([[SESSION_KEY, json]]);
  globalThis.window = {
    sessionStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, v),
      removeItem: (k) => store.delete(k),
    },
  };
  return store;
}

test("an old session that stored the full tool name reads back as its id", () => {
  // Exactly what the previous build wrote after a guest picked Sign PDF.
  storeSession(
    JSON.stringify({
      runs: 1,
      fileName: "Q3 report.pdf",
      tool: "Sign PDF",
      startedAt: "2026-12-01T10:00:00.000Z",
    }),
  );
  const session = runtime.readGuestSession();
  assert.equal(session.tool, "sign");
  assert.equal(session.fileName, "Q3 report.pdf");
  assert.equal(session.runs, 1);
  delete globalThis.window;
});

test("an old session that stored the editor's short form reads back as its id", () => {
  storeSession(
    JSON.stringify({
      runs: 2,
      fileName: "invoice.pdf",
      tool: "Compress",
      startedAt: "2026-12-02T09:30:00.000Z",
    }),
  );
  const session = runtime.readGuestSession();
  assert.equal(session.tool, "compress");
  // The rest of the session survives the migration untouched.
  assert.equal(session.fileName, "invoice.pdf");
  assert.equal(session.runs, 2);
  assert.equal(session.startedAt, "2026-12-02T09:30:00.000Z");
  delete globalThis.window;
});

test("a corrupted session that stored a file name as the tool reads back with no tool", () => {
  // guestSession.ts:45 could write the file name into `tool`; it must not become an id.
  storeSession(
    JSON.stringify({
      runs: 0,
      fileName: "REPORT Q3 2026.pdf",
      tool: "REPORT Q3 2026.pdf",
      startedAt: "",
    }),
  );
  const session = runtime.readGuestSession();
  assert.equal(session.tool, null);
  assert.equal(session.fileName, "REPORT Q3 2026.pdf");
  assert.equal(session.runs, 0);
  delete globalThis.window;
});

function describe(node) {
  const unit = units.find((u) => node.getSourceFile() === u.sf);
  const file = unit ? unit.file.replace(repoRoot, "") : "?";
  const { line } = node
    .getSourceFile()
    .getLineAndCharacterOfPosition(node.getStart());
  return `${file}:${line + 1}`;
}
