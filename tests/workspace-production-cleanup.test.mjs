// Task 6-a: the workspace ships no demo document and no state nothing reads.
// Each assertion pins what production shows when there is no file: an honest upload
// state, an empty queue, no invented document, no fake file name.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { collapse, loadSource, walk } from "./helpers/source-ast.mjs";

const repoRoot = fileURLToPath(new URL("../", import.meta.url));
const read = (rel) => readFileSync(join(repoRoot, rel), "utf8");

const WORKSPACE_DIR = "src/features/workspace";
const workspaceFiles = readdirSync(join(repoRoot, WORKSPACE_DIR))
  .filter((f) => f.endsWith(".ts") || f.endsWith(".tsx"))
  .map((f) => `${WORKSPACE_DIR}/${f}`);
const workspaceSource = workspaceFiles.map(read).join("\n");

const HOOK = "src/features/workspace/useWorkspace.ts";
const PANEL = "src/features/workspace/WorkspaceDocumentPanel.tsx";

test("the queue starts empty, never with a demo file", () => {
  // AST, not source text: the old regex pinned the variable name and spacing, so a
  // rename or reformat in task 6-b would break the test without breaking behaviour.
  // The guarded truth is the same: a string[] state starts from [] and no state
  // starts from a PDF file name.
  const units = loadSource(WORKSPACE_DIR);
  const emptyStringArrays = [];
  const pdfSeeds = [];
  walk(units, (node, unit) => {
    if (!ts.isCallExpression(node)) return;
    if (!ts.isIdentifier(node.expression)) return;
    if (node.expression.text !== "useState") return;
    const initial = node.arguments[0];
    if (!initial || !ts.isArrayLiteralExpression(initial)) return;
    const typeArg = node.typeArguments?.[0];
    const isStringArray =
      !!typeArg && collapse(typeArg.getText()) === "string[]";
    if (isStringArray && initial.elements.length === 0) {
      emptyStringArrays.push(unit.file);
    }
    for (const element of initial.elements) {
      if (ts.isStringLiteralLike(element) && /\.pdf$/i.test(element.text)) {
        pdfSeeds.push(`${element.text} in ${unit.file}`);
      }
    }
  });
  assert.ok(
    emptyStringArrays.length > 0,
    "a string[] state starts from an empty array",
  );
  assert.deepEqual(pdfSeeds, [], "no state starts from a demo PDF name");
});

test("no removed demo file name survives anywhere in the workspace", () => {
  assert.doesNotMatch(workspaceSource, /Contract\.pdf/);
  assert.doesNotMatch(workspaceSource, /Contract-Tangier-2024\.pdf/);
  // The home page seed lives outside the workspace and is not production state.
  assert.doesNotMatch(workspaceSource, /My PDF\.pdf/);
});

test("the editor renders no demo document of its own", () => {
  const panel = read(PANEL);
  assert.doesNotMatch(panel, /Privacy Policy/);
  // No hard-coded article text: every paragraph must come from the file.
  assert.doesNotMatch(
    panel,
    /\u0647\u0630\u0647 \u0627\u0644\u0633\u064a\u0627\u0633\u0629/,
  ); // "هذه السياسة"
  assert.doesNotMatch(panel, /1\. Introduction|2\. Purpose of This Policy/);
});

test("with no file the panel shows only the upload state", () => {
  const panel = read(PANEL);
  // "No file selected yet" is the honest label of the empty state, not a demo file
  // name, so it is expected here and in the shell; only real file names are forbidden.
  assert.match(panel, /fileName === null/);
  assert.match(panel, /Upload a file to edit it here/);
  // No document element is rendered for the empty case: the pages block is guarded.
  assert.match(panel, /\{pdfPages\.length > 0 &&/);
});

test("opening the workspace without a file invents no file name", () => {
  // The shell used to substitute "My PDF.pdf" for the empty sentinel in three places,
  // so the header, the queue and the export menu all named a file nobody picked.
  // The sentinel itself is the empty state's own label and is allowed to pass through.
  const shell = read("src/features/shell/AppShell.tsx");
  assert.doesNotMatch(shell, /My PDF\.pdf/);
  assert.doesNotMatch(shell, /"No file selected yet"\s*\?\s*"/);
  // The sentinel travels through untouched.
  assert.match(shell, /goWorkspace\(fileName,/);
});

test("app.py is only a code-file detector, never demo content", () => {
  const lines = read(HOOK)
    .split("\n")
    .filter((l) => l.includes("app.py"));
  assert.equal(lines.length, 1);
  assert.match(lines[0], /isCodeFile/);
});

test("docRotate is a constant zero, with no state and no setter", () => {
  const hook = read(HOOK);
  assert.doesNotMatch(hook, /const \[docRotate/);
  assert.doesNotMatch(hook, /setDocRotate/);
  assert.match(hook, /docRotate:\s*0/);
});

test("the hook no longer returns setters no component calls", () => {
  const hook = read(HOOK);
  const returned = hook.slice(hook.lastIndexOf("return {"));
  for (const name of [
    "setPdfLoading",
    "setPdfError",
    "setLeftWidth",
    "setAutoFit",
    "setDocPage",
    "setWsNarrow",
    "consumedInitial",
  ]) {
    assert.doesNotMatch(
      returned,
      new RegExp(`^\\s{4}${name},?$`, "m"),
      `${name} is still returned`,
    );
  }
});

test("the workspace chat modes cannot reach cloud", () => {
  // Cloud was removed from the picker because nothing implements it: choosing it only
  // showed a PRO notice. Free and Local stay untouched.
  const composer = read("src/features/workspace/WorkspaceComposer.tsx");
  assert.match(composer, /isProPlan=\{false\}/);
  const picker = read("src/features/chat/ChatModeSelect.tsx");
  assert.doesNotMatch(picker, /"cloud"/);
  assert.doesNotMatch(picker, /Work via server/);
  // Nothing in the workspace or chat layer uploads or sends a document.
  const chatAndWorkspace = workspaceFiles
    .concat(
      readdirSync(join(repoRoot, "src/features/chat")).map(
        (f) => `src/features/chat/${f}`,
      ),
    )
    .map(read)
    .join("\n");
  assert.doesNotMatch(chatAndWorkspace, /\bfetch\(/);
  assert.doesNotMatch(chatAndWorkspace, /new FormData\(/);
  assert.doesNotMatch(chatAndWorkspace, /XMLHttpRequest/);
});

test("local and free modes are untouched", () => {
  const composer = read("src/features/workspace/WorkspaceComposer.tsx");
  assert.match(composer, /<ChatModeSelect/);
  const picker = read("src/features/chat/ChatModeSelect.tsx");
  assert.match(
    picker,
    /setNotice\(tier === "strong" \? LOCAL_NOTICE : SLOW_DEVICE_MESSAGE\)/,
  );
});

test("the free guest path gained no sign-in requirement", () => {
  // `signedIn` already switches the top-bar wording; what must not appear is a new
  // gate in the files this change touches.
  const touched = [
    "src/features/workspace/useWorkspace.ts",
    "src/features/workspace/Workspace.tsx",
    "src/features/workspace/WorkspaceChatPanel.tsx",
    "src/features/workspace/WorkspaceQueuePanel.tsx",
    "src/features/workspace/WorkspaceDocumentPanel.tsx",
  ];
  // Checked against the files themselves rather than a diff: CI checks out the branch
  // without an origin/main ref, and a test must not depend on the clone's git state.
  for (const file of touched) {
    const source = read(file);
    const gated = source
      .split("\n")
      .filter((line) => /signedIn\s*&&|askToSignIn|requireSignIn/.test(line));
    assert.deepEqual(gated, [], `${file} gates the free guest path`);
  }
});

test("the workspace modules import each other without a cycle", () => {
  const graph = new Map();
  for (const file of workspaceFiles) {
    const dir = file.split("/").slice(0, -1).join("/");
    const deps = [];
    walk(loadSource(file), (node) => {
      if (!ts.isImportDeclaration(node)) return;
      const spec = node.moduleSpecifier.getText().replace(/["']/g, "");
      if (!spec.startsWith(".")) return;
      const resolved = [".ts", ".tsx", "/index.ts", "/index.tsx"]
        .map(
          (ext) =>
            new URL(spec + ext, `file://${join(repoRoot, dir)}/x`).pathname,
        )
        .find((p) =>
          workspaceFiles.includes(p.replace(repoRoot, "").replace(/^\//, "")),
        );
      if (resolved)
        deps.push(resolved.replace(repoRoot, "").replace(/^\//, ""));
    });
    graph.set(file, deps);
  }
  const state = new Map();
  const cycles = [];
  const visit = (node, path) => {
    if (state.get(node) === "done") return;
    if (state.get(node) === "open") {
      cycles.push([...path, node].join(" -> "));
      return;
    }
    state.set(node, "open");
    for (const dep of graph.get(node) ?? []) visit(dep, [...path, node]);
    state.set(node, "done");
  };
  for (const file of workspaceFiles) visit(file, []);
  assert.deepEqual(cycles, []);
});
