import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readShellSource } from "./helpers/shell-source.mjs";
import { loadSource, walk } from "./helpers/source-ast.mjs";
import ts from "typescript";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const homePage = read("src/features/home/HomePage.tsx");
const modeSelect = read("src/features/chat/ChatModeSelect.tsx");
const workspaceComposer = read("src/features/workspace/WorkspaceComposer.tsx");
const mobileCss = read("src/styles/mobile-homepage.css");

// Regression: the Free menu on the home chat must sit centred inside the chat box.
// It used to hang off the chevron and overflow the card on a phone. Only the home
// chat is centred — the workspace composer keeps its upward menu.
test("home chat centres the Free menu inside the chat box", () => {
  assert.match(homePage, /<ChatModeSelect[^>]*menuPlacement="center"/);
  assert.match(modeSelect, /menuPlacement === "center"/);
  assert.match(modeSelect, /closest\(".chatCard"\)/);
  assert.match(modeSelect, /cardRect\.left \+ cardRect\.width \/ 2 - wrapRect\.left - width \/ 2/);
  assert.match(modeSelect, /top: "calc\(100% \+ 8px\)"/);
  assert.match(modeSelect, /bottom: "calc\(100% \+ 8px\)"/);
});

test("workspace chat keeps the Free menu opening above", () => {
  const usage = workspaceComposer.match(/<ChatModeSelect[^>]*\/>/)?.[0] ?? "";
  assert.ok(usage, "workspace composer renders ChatModeSelect");
  assert.doesNotMatch(usage, /menuPlacement/);
});

// Regression: the phone suggestion row was replaced by fixed two-up pages driven
// by arrow buttons, so nothing could be dragged. It must be one small row again,
// scrolled horizontally by finger, with no paging arrows in the page.
test("phone suggestion pills are a single horizontally scrolled row", () => {
  assert.doesNotMatch(homePage, /Next suggestions/);
  assert.doesNotMatch(homePage, /Previous suggestions/);
  const row = mobileCss.match(/\.pillRowWrap \{[^}]*\}/)?.[0] ?? "";
  assert.match(row, /overflow-x: auto/);
  assert.match(row, /flex-wrap: nowrap/);
  assert.doesNotMatch(mobileCss, /\.pillArrows \{ display: flex/);
});

// Security guard: chat and document text is rendered as React children only.
// An HTML sink would turn AI or file content into script in the page.
test("the home chat renders text without an HTML injection sink", () => {
  for (const [name, source] of [
    ["HomePage.tsx", homePage],
    ["ChatModeSelect.tsx", modeSelect],
    ["WorkspaceComposer.tsx", workspaceComposer],
  ]) {
    assert.doesNotMatch(source, /dangerouslySetInnerHTML|innerHTML\s*=/, `${name} must not write raw HTML`);
  }
});

test("chat mode stays a closed set of modes", () => {
  assert.match(modeSelect, /export type ChatMode = "free" \| "local"/);
  assert.doesNotMatch(modeSelect, /"cloud"/);
});

// Regression: on a phone a task handed over from the homepage opened the Document
// tab because the narrow flag was still false on mount. The chat panel must win.
test("the editor opens on chat on a phone after a homepage hand-off", () => {
  const workspace = read("src/features/workspace/useWorkspace.ts");
  assert.match(workspace, /const isPhoneWidth = \(\) => window\.innerWidth < 900/);
  assert.match(
    workspace,
    /if \(layout\.wsNarrow \|\| isPhoneWidth\(\)\) layout\.setWsMobileTab\("lexi"\)/,
  );
  assert.match(
    workspace,
    /else if \(initialMsg !== undefined\) \{\s*if \(isPhoneWidth\(\)\) layout\.setWsMobileTab\("lexi"\)/,
  );
});

// Regression: the editor names itself on a phone too, and no page copy repeats the
// word, so the header's "Workspace" entry stays the only match on screen.
test("the workspace is named on the phone header", () => {
  // Read the expression through the AST so the label may come from the catalog
  // (toolShortLabel(wsTool)) without weakening what is checked: on a narrow screen the
  // header shows the file name, otherwise the active tool's short label.
  const units = loadSource("src/features/workspace/Workspace.tsx");
  let found = null;
  walk(units, (node) => {
    if (!ts.isTemplateExpression(node)) return;
    const head = node.head.text;
    if (!head.startsWith("Workspace • ")) return;
    if (node.templateSpans.length !== 1) return;
    const expr = node.templateSpans[0].expression;
    if (!ts.isConditionalExpression(expr)) return;
    const cond = expr.condition.getText();
    const whenTrue = expr.whenTrue.getText();
    const whenFalse = expr.whenFalse.getText();
    if (cond !== "wsNarrow") return;
    // On a narrow screen the header shows the file's label. Since the state is
    // string | null the label comes from fileLabel(fileName); a bare fileName would
    // print "null", so only the helper is accepted here.
    if (whenTrue !== "fileLabel(fileName)") return;
    if (!/^toolShortLabel\(wsTool\)$/.test(whenFalse)) return;
    found = `${head}\${${cond} ? ${whenTrue} : ${whenFalse}}`;
  });
  assert.equal(
    found,
    "Workspace • ${wsNarrow ? fileLabel(fileName) : toolShortLabel(wsTool)}",
  );
  const homePage = read("src/features/home/HomePage.tsx");
  assert.ok(!/into the workspace\./i.test(homePage));
});

// Regression: a cold editor chunk left the whole page blank. There must be a visible
// loading placeholder instead of an empty Suspense fallback.
test("the editor chunk shows a loading placeholder, never a blank page", () => {
  const app = readShellSource();
  assert.doesNotMatch(app, /<Suspense fallback=\{null\}>/);
  assert.match(app, /<Suspense[\s\S]*?fallback=\{[\s\S]*?<div[\s\S]*?Opening the workspace/);
});

// Regression: the SECTION 6 cards used plain green line icons, so they read as
// uncoloured next to the emoji icons in the other sections.
test("section 6 icons are coloured chips", () => {
  assert.equal((homePage.match(/className="sec6Badge"/g) ?? []).length, 3);
  assert.match(mobileCss, /\.sec6Badge \{[^}]*border-radius: 9px/);
  assert.match(mobileCss, /\.splitGrid \.glowCard:nth-child\(1\) \.sec6Badge \{ background: #DBEAFE; color: #2563EB/);
  assert.match(mobileCss, /\.splitGrid \.glowCard:nth-child\(3\) \.sec6Badge \{ background: #DCFCE7; color: #15803D/);
});
