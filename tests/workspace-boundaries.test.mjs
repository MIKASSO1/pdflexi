// Task 6-b: the workspace is a set of focused hooks and components, the file name is
// a string or null, and the empty-state label lives in constants.ts only.
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { collapse, loadSource, walk } from "./helpers/source-ast.mjs";
import { fileLoadedMessage } from "../src/features/workspace/constants.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const WS = "src/features/workspace";
const read = (rel) => readFileSync(join(root, rel), "utf8");
const exists = (rel) => {
  try {
    return statSync(join(root, rel)).isFile();
  } catch {
    return false;
  }
};
const dirExists = (rel) => {
  try {
    return statSync(join(root, rel)).isDirectory();
  } catch {
    return false;
  }
};

const HOOKS = [
  "useWorkspaceDocument.ts",
  "useWorkspaceTools.ts",
  "useWorkspaceChat.ts",
  "useWorkspaceAnnotations.ts",
  "useWorkspaceExport.ts",
  "useWorkspaceQueue.ts",
  "useWorkspaceLayout.ts",
];

function stateCalls(file) {
  const units = loadSource(file);
  let count = 0;
  walk(units, (node) => {
    if (!ts.isCallExpression(node)) return;
    if (
      ts.isIdentifier(node.expression) &&
      node.expression.text === "useState"
    ) {
      count += 1;
    }
  });
  return count;
}

const hookFiles = readdirSync(join(root, WS, "hooks")).filter((f) =>
  f.endsWith(".ts"),
);
const componentDir = join(root, WS, "components");
const componentFiles = dirExists(`${WS}/components`)
  ? readdirSync(componentDir).filter((f) => f.endsWith(".tsx"))
  : [];

test("the workspace hook is a composer, not a state owner", () => {
  const composer = read(`${WS}/useWorkspace.ts`);
  assert.ok(
    composer.split("\n").length < 200,
    "useWorkspace.ts stays under 200 lines",
  );
  assert.ok(
    stateCalls(`${WS}/useWorkspace.ts`) <= 10,
    "useWorkspace.ts holds no state of its own",
  );
  assert.match(
    composer,
    /export type WorkspaceState = ReturnType<typeof useWorkspace>/,
  );
  for (const hook of HOOKS) {
    const file = `${WS}/hooks/${hook}`;
    assert.ok(exists(file), `${hook} exists`);
  }
});

test("every hook is imported by the composer and stays small", () => {
  const composer = read(`${WS}/useWorkspace.ts`);
  for (const hook of hookFiles) {
    const name = hook.replace(/\.ts$/, "");
    assert.match(
      composer,
      new RegExp(`from "\\./hooks/${name}"`),
      `${name} is composed by useWorkspace`,
    );
    assert.ok(
      read(`${WS}/hooks/${hook}`).split("\n").length <= 300,
      `${hook} stays under 300 lines`,
    );
  }
});

test("every extracted component is rendered and stays small", () => {
  const workspace = read(`${WS}/Workspace.tsx`);
  for (const file of componentFiles) {
    const name = file.replace(/\.tsx$/, "");
    assert.ok(
      workspace.includes(`./components/${name}`),
      `${name} is rendered by Workspace.tsx`,
    );
    assert.ok(
      read(`${WS}/components/${file}`).split("\n").length <= 350,
      `${file} stays under 350 lines`,
    );
  }
});

test("the file name is a string or null across the feature", () => {
  // The shell hands in the stored label (its own state is a string), so the boundary
  // keeps that prop type; inside the feature everything works with string | null.
  const types = collapse(read(`${WS}/workspaceTypes.ts`));
  assert.match(types, /fileName:string;/);
  const composer = read(`${WS}/useWorkspace.ts`);
  assert.match(composer, /const fileName = toFileRef\(storedFileName\)/);
  assert.match(composer, /const setFileName = \(name: string \| null\) =>/);
  const panel = read(`${WS}/WorkspaceDocumentPanel.tsx`);
  assert.match(panel, /fileName === null/);
});

test("the first chat line never shows a null file name", () => {
  assert.doesNotMatch(
    fileLoadedMessage(null),
    /\bnull\b/,
    "no file name means no null in the line",
  );
  assert.equal(fileLoadedMessage(null), "Ready to edit.");
  assert.match(fileLoadedMessage("a.pdf"), /a\.pdf/);
  assert.equal(
    fileLoadedMessage("a.pdf"),
    "File a.pdf loaded - Ready to edit.",
  );
  assert.match(
    read(`${WS}/useWorkspace.ts`),
    /text: fileLoadedMessage\(fileName\)/,
    "the initial message goes through the helper",
  );
});

test("the empty-state label lives in constants.ts only", () => {
  for (const dir of [WS, `${WS}/hooks`, `${WS}/components`]) {
    for (const file of readdirSync(join(root, dir))) {
      if (!/\.(ts|tsx)$/.test(file)) continue;
      const rel = `${dir}/${file}`;
      if (rel === `${WS}/constants.ts`) continue;
      assert.doesNotMatch(
        read(rel),
        /"No file selected yet"/,
        `${rel} compares the label instead of null`,
      );
    }
  }
  assert.match(
    read(`${WS}/constants.ts`),
    /EMPTY_FILE_LABEL = "No file selected yet"/,
  );
});

test("no workspace module reaches into a hook it does not own", () => {
  const files = [
    `${WS}/Workspace.tsx`,
    ...componentFiles.map((f) => `${WS}/components/${f}`),
  ];
  for (const file of files) {
    assert.doesNotMatch(
      read(file),
      /hooks\/useWorkspace/,
      `${file} uses the composer, not a hook`,
    );
  }
});

test("the extracted modules need no unsafe cast", () => {
  // The files created by task 6-b are typed on their own. The older inline JSX files
  // still carry their historic casts; this rule keeps the count from growing into
  // the new boundary, so a new `as any` there fails the build of this test.
  const fresh = [
    `${WS}/useWorkspace.ts`,
    `${WS}/constants.ts`,
    ...hookFiles.map((f) => `${WS}/hooks/${f}`),
    ...componentFiles.map((f) => `${WS}/components/${f}`),
  ];
  for (const file of fresh) {
    assert.doesNotMatch(read(file), /\bas any\b/, `${file} uses as any`);
  }
});
