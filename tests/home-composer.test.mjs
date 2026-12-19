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

// The mode picker used to be a chevron that opened a menu holding one other
// option; on a phone that meant two taps and a menu that overflowed the card.
// Both modes are now on screen together — one selected, the other one tap away.
test("home chat shows both modes together, one selected", () => {
  assert.match(homePage, /<ChatModeSelect/);
  assert.match(modeSelect, /role="group"/);
  assert.match(modeSelect, /aria-pressed=\{isSelected\}/);
  assert.match(modeSelect, /label: "Server"/);
  assert.match(modeSelect, /label: "Local"/);
  assert.doesNotMatch(modeSelect, /aria-haspopup|role="listbox"/);
});

test("workspace chat renders the same two-mode control", () => {
  const usage = workspaceComposer.match(/<ChatModeSelect[^>]*\/>/)?.[0] ?? "";
  assert.ok(usage, "workspace composer renders ChatModeSelect");
  assert.doesNotMatch(usage, /menuPlacement/);
});

// Regression: the absolutely positioned mode notice covered the owner-test row
// ("Owner test unlocked" / Clear) at 390px, so Clear could not be seen or tapped.
test("workspace mode notice renders in flow so it never covers the owner-test row", () => {
  const usage = workspaceComposer.match(/<ChatModeSelect[^>]*\/>/)?.[0] ?? "";
  assert.match(usage, /noticeInline/);
  assert.match(modeSelect, /position: noticeInline \? "static" : "absolute"/);
  assert.match(modeSelect, /className="modeSelectStack"/);
  assert.match(modeSelect, /\{noticeNode\}\s*\{control\}/);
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
  assert.match(modeSelect, /export type ChatMode = "server" \| "local"/);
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

// Regression: Enter in the home composer did nothing, so the message never reached
// the workspace hand-off at all.
test("Enter in the home composer sends the message", () => {
  assert.match(
    homePage,
    /onKeyDown=\{e => \{ if \(e\.key === "Enter" && !e\.shiftKey && !e\.nativeEvent\.isComposing\) \{ e\.preventDefault\(\); handleSend\(\); \} \}\}/,
  );
});

// Regression: a message sent from the homepage opens the workspace with initialMsg
// but never ran it through the chat router, so a greeting got no reply at all.
test("a homepage hand-off message runs through the chat router", () => {
  const workspace = read("src/features/workspace/useWorkspace.ts");
  assert.match(workspace, /import \{ runChatTurn \} from "\.\.\/\.\.\/core\/engines\/setup\.ts"/);
  assert.match(
    workspace,
    /if \(initialMsg\) \{\s*chat\.setWsMsgs\(\(p\) => \[\.\.\.p, \{ role: "user" as const, text: initialMsg \}\]\);\s*replyToInitialMsg\(initialMsg\);/,
  );
  assert.match(
    workspace,
    /if \(initialMsg\) replyToInitialMsg\(initialMsg\);/,
  );
  assert.match(workspace, /void runChatTurn\(text\)\.then\(\(turn\) =>/);
});

// Regression: the SECTION 6 cards used plain green line icons, so they read as
// uncoloured next to the emoji icons in the other sections.
test("section 6 icons are coloured chips", () => {
  assert.equal((homePage.match(/className="sec6Badge"/g) ?? []).length, 3);
  assert.match(mobileCss, /\.sec6Badge \{[^}]*border-radius: 9px/);
  assert.match(mobileCss, /\.splitGrid \.glowCard:nth-child\(1\) \.sec6Badge \{ background: #DBEAFE; color: #2563EB/);
  assert.match(mobileCss, /\.splitGrid \.glowCard:nth-child\(3\) \.sec6Badge \{ background: #DCFCE7; color: #15803D/);
});

// Regression: the Owner test entry vanished in the Preview workspace. It must
// depend only on the owner-test availability flags, never on an uploaded or
// editing document, and those flags must be read once when the composer mounts.
test("workspace Owner test entry renders whenever available, with or without a document", () => {
  const composer = read("src/features/workspace/WorkspaceComposer.tsx");
  assert.match(composer, /\{\(owner\.available \|\| owner\.unlocked\) && \(/);
  assert.match(
    composer,
    /useEffect\(\(\) => \{\s*void proHealthDetailed\(\)\.then\(\(\) => setOwner\(ownerTestStatus\(\)\)\);\s*\}, \[\]\);/,
  );
  assert.doesNotMatch(
    composer,
    /\{\((?:wsFiles\.length|queueFiles\.length|editing|pdfFile)[^)]*\) && \(owner\.available/,
  );
});
