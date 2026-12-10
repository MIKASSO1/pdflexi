// The security boundary is typed or it is not reviewed: these files read storage,
// read the environment and describe what the editor may hand around. `any` turns a
// wrong call into a runtime crash, so it is banned here and the parsed values are
// checked for a declared type.

import assert from "node:assert/strict";
import { test } from "node:test";
import ts from "typescript";
import { loadSource, walk } from "./helpers/source-ast.mjs";

const SCOPED = [
  "src/features/workspace/workspaceTypes.ts",
  "src/lib/supabaseClient.ts",
  "src/lib/guestSession.ts",
];

const units = SCOPED.flatMap((file) => loadSource(file));

function anyNodes(unitsToScan) {
  const found = [];
  walk(unitsToScan, (node) => {
    if (node.kind === ts.SyntaxKind.AnyKeyword) {
      const { line } = node
        .getSourceFile()
        .getLineAndCharacterOfPosition(node.getStart());
      found.push(`${node.getSourceFile().fileName}:${line + 1}`);
    }
  });
  return found;
}

test("the security boundary carries no `any`, written or asserted", () => {
  assert.deepEqual(anyNodes(units), []);
  for (const unit of units) {
    assert.doesNotMatch(unit.text, /\bas any\b/, unit.file);
    assert.doesNotMatch(unit.text, /<any>/, unit.file);
  }
});

test("guestSession parses untyped storage through unknown and guards", () => {
  const [guest] = loadSource("src/lib/guestSession.ts");
  assert.match(
    guest.text,
    /function isRecord\(value: unknown\): value is Record<string, unknown>/,
  );
  assert.match(guest.text, /function parseJson\(raw: string\): unknown/);
  assert.match(
    guest.text,
    /function readState\(value: unknown\): GuestState \| null/,
  );
  assert.match(
    guest.text,
    /function readStoredFile\(value: unknown\): StoredFile \| null/,
  );
  // The old shape trusted JSON.parse with a cast; that is what this guards against.
  assert.doesNotMatch(guest.text, /as Partial<GuestState>/);
  assert.doesNotMatch(guest.text, /JSON\.parse\(raw\) as/);
});

test("guestSession returns declared types, never an inferred anything", () => {
  const [guest] = loadSource("src/lib/guestSession.ts");
  const exported = [];
  walk([guest], (node) => {
    if (!ts.isFunctionDeclaration(node)) return;
    const name = node.name?.text;
    if (!name) return;
    const isExported = (node.modifiers ?? []).some(
      (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
    );
    if (!isExported) return;
    exported.push({ name, node, type: node.type });
  });
  assert.ok(exported.length >= 5, `only ${exported.length} exported functions`);

  const byName = new Map(exported.map((entry) => [entry.name, entry]));
  const expected = {
    readGuestSession: "GuestState",
    normalizeStoredTool: "string | null",
    guestRunsLeft: "number",
    loadGuestFile: "{ file: File; tool: string | null } | null",
  };
  for (const [name, type] of Object.entries(expected)) {
    const entry = byName.get(name);
    assert.ok(entry, `${name} is no longer exported`);
    assert.ok(entry.type, `${name} has no declared return type`);
    assert.notEqual(
      entry.type.kind,
      ts.SyntaxKind.AnyKeyword,
      `${name} returns any`,
    );
    assert.equal(entry.type.getText(entry.node.getSourceFile()), type, name);
  }
  assert.match(byName.get("loadGuestFile").type.getText(), /File/);
});
