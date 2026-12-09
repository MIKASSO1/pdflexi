import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { relative } from "node:path";
import * as ast from "./helpers/source-ast.mjs";
import ts from "typescript";

// Task 4: the site shell lives in units. App.tsx is a wrapper that mounts the
// providers and the shell; the shell itself is a set of hooks plus one element
// builder, and none of the consumers below may lose a prop they already receive.

const NEW_UNITS = [
  "src/providers/AppProviders.tsx",
  "src/ui/ThemeProvider.tsx",
  "src/features/billing/PlanProvider.tsx",
  "src/features/shell/AppShell.tsx",
  "src/features/shell/AppRoutes.tsx",
  "src/features/shell/shellElements.tsx",
  "src/features/shell/sidebarElements.tsx",
  "src/features/shell/shellOverlays.tsx",
  "src/features/shell/useChrome.ts",
  "src/features/shell/shellTypes.ts",
  "src/features/shell/useNotifications.ts",
  "src/features/auth/useAuthFlow.ts",
  "src/features/home/useTypewriter.ts",
  "src/lib/fileIntake.ts",
];

const shellUnits = ast.loadSource("src/features/shell");
const authFlow = ast.loadSource("src/features/auth/useAuthFlow.ts");
const appUnits = ast.loadSource("src/App.tsx");

const hookCalls = (units, name) => ast.callsEndingWith(units, name).length;

function jsxAttributes(units, tag) {
  const names = new Set();
  ast.walk(units, (node) => {
    if (!ts.isJsxOpeningElement(node) && !ts.isJsxSelfClosingElement(node))
      return;
    if (node.tagName.getText() !== tag) return;
    for (const attr of node.attributes.properties) {
      if (ts.isJsxAttribute(attr)) names.add(attr.name.getText());
    }
  });
  return names;
}

test("App.tsx is a thin wrapper: providers and the shell, no shell state of its own", () => {
  assert.equal(hookCalls(appUnits, "useState"), 0);
  assert.equal(hookCalls(appUnits, "useRef"), 0);
  assert.equal(hookCalls(appUnits, "useEffect"), 0);
  const tags = new Set();
  ast.walk(appUnits, (node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node))
      tags.add(node.tagName.getText());
  });
  assert.ok(tags.has("AppProviders"), "App.tsx mounts the providers");
  assert.ok(tags.has("AppShell"), "App.tsx mounts the shell");
});

test("the session effects moved to useAuthFlow", () => {
  assert.equal(hookCalls(authFlow, "useEffect"), 9);
  assert.equal(hookCalls(appUnits, "useEffect"), 0);
  const source = readFileSync(
    new URL("../src/features/auth/useAuthFlow.ts", import.meta.url),
    "utf8",
  );
  for (const marker of [
    "ACCOUNT_VIEWS.has(view)",
    "oauthError || accountBlocked",
    "hasAuthCallback()",
    "if (signingIn)",
    "if (needsOnboarding) return;",
    "auth-booting",
    "const usableSession = Boolean(session) && !needsOnboarding;",
    "setProfileEdit(false)",
    "root.inert = true",
    "window.location.hash",
  ]) {
    assert.ok(source.includes(marker), `useAuthFlow keeps ${marker}`);
  }
});

test("every consumer still receives the same prop names", () => {
  const expected = {
    Header: [
      "isSun",
      "isCanvasSun",
      "setTheme",
      "headerBg",
      "headerBorder",
      "sideBg",
      "sideBorder",
      "sideText",
      "sideMuted",
      "isLoggedIn",
      "authReady",
      "userName",
      "userAvatar",
      "onAuthRequest",
      "view",
      "handleUserClick",
      "navTo",
      "userMenuOpen",
      "setUserMenuOpen",
      "setMobileMenuOpen",
      "circleOpen",
      "setCircleOpen",
      "rightActive",
      "setRightActive",
      "rightHover",
      "setRightHover",
      "setShowHelpPopup",
      "setShowSettingsPopup",
    ],
    UserMenu: [
      "userMenuOpen",
      "setUserMenuOpen",
      "isSun",
      "sideText",
      "sideMuted",
      "sideCard",
      "sideCardBorder",
      "name",
      "email",
      "plan",
      "accountType",
      "profilePending",
      "onFinishSetup",
      "unread",
      "fileCount",
      "onClose",
      "onProfile",
      "onAccountSettings",
      "onRecentFiles",
      "onBilling",
      "onNotifications",
      "onPrivacy",
      "onCompanySettings",
      "onDownloadApp",
      "isWorkspaceAdmin",
      "onWorkspaceSettings",
      "onTeamMembers",
      "onDeveloperApi",
      "onHelp",
      "onLogout",
    ],
    Sidebar: [
      "isSun",
      "sideText",
      "sideMuted",
      "sideFaint",
      "sideCard",
      "sideCardBorder",
      "setMobileMenuOpen",
      "accountType",
      "setAccountType",
      "setChat",
      "freeOpen",
      "setFreeOpen",
      "proOpen",
      "setProOpen",
      "handleToolClick",
      "goWorkspace",
      "navTo",
      "sidebarRecentOpen",
      "setSidebarRecentOpen",
      "activeTool",
    ],
    RightBar: [
      "sideBg",
      "sideBorder",
      "isSun",
      "isCanvasSun",
      "isLight",
      "rightActive",
      "setRightActive",
      "rightHover",
      "setRightHover",
      "setTheme",
      "setShowSettingsPopup",
      "setShowHelpPopup",
      "setUserMenuOpen",
      "copiedEmail",
      "setCopiedEmail",
      "settingsLang",
      "setSettingsLang",
      "settingsNotifications",
      "setSettingsNotifications",
      "middleCard",
      "middleCardBorder",
      "middleBg",
      "middleText",
      "middleMuted",
      "showSettingsPopup",
      "showHelpPopup",
      "navTo",
      "view",
    ],
    Workspace: [
      "ref",
      "activeTool",
      "fileName",
      "setFileName",
      "setView",
      "initialFile",
      "initialMsg",
      "onConsumed",
      "onLogout",
      "signedIn",
      "onRequireSignIn",
    ],
  };
  for (const [tag, names] of Object.entries(expected)) {
    const received = jsxAttributes([...shellUnits, ...appUnits], tag);
    for (const name of names)
      assert.ok(
        received.has(name),
        `<${tag}> still receives ${name} (has: ${[...received].join(", ")})`,
      );
  }
  const home = jsxAttributes(shellUnits, "HomePage");
  for (const name of [
    "isSun",
    "isLight",
    "outerBg",
    "middleBg",
    "middleText",
    "middleMuted",
    "middleFaint",
    "middleCard",
    "middleCardBorder",
    "sideBg",
    "header",
    "sidebarContent",
    "mobileSidebarContent",
    "mobileSideBg",
    "rightBar",
    "userMenu",
    "footer",
    "leftSidebarStyle",
    "mobileMenuOpen",
    "setMobileMenuOpen",
    "navTo",
    "fileName",
    "hasFiles",
    "fileInfo",
    "fileRef",
    "chatFileRef",
    "dragOver",
    "setDragOver",
    "homePickerLoading",
    "openHomePicker",
    "handleDrop",
    "handleFile",
    "chat",
    "setChat",
    "chatAttached",
    "setChatAttached",
    "isProPlan",
    "typedText",
    "handleSend",
    "handleToolClick",
    "goWorkspace",
    "mobileAdCard",
    "faqOpen",
    "setFaqOpen",
    "showAllPdfs",
    "setShowAllPdfs",
  ])
    assert.ok(home.has(name), `<HomePage> still receives ${name}`);
});

test("the new units add no logging, storage or `as any`", () => {
  const units = NEW_UNITS.flatMap((path) => ast.loadSource(path));
  const forbidden = [];
  ast.walk(units, (node) => {
    const file = relative(process.cwd(), node.getSourceFile().fileName);
    if (ts.isAsExpression(node) && node.type.kind === ts.SyntaxKind.AnyKeyword)
      forbidden.push(`${file}: as any`);
    if (ts.isCallExpression(node)) {
      const callee = node.expression.getText();
      if (
        callee === "console.log" ||
        callee === "console.warn" ||
        callee === "console.error"
      )
        forbidden.push(`${file}: ${callee}`);
    }
    if (ts.isIdentifier(node)) {
      if (node.text === "localStorage" || node.text === "sessionStorage")
        forbidden.push(`${file}: ${node.text}`);
    }
  });
  assert.deepEqual(forbidden, []);
});

test("the new units do not import in a cycle", () => {
  const graph = new Map();
  for (const path of NEW_UNITS) {
    const unit = ast.loadSource(path)[0];
    const deps = [];
    ast.walk([unit], (node) => {
      if (!ts.isImportDeclaration(node) || !node.moduleSpecifier) return;
      const spec = node.moduleSpecifier.text;
      if (!spec.startsWith(".")) return;
      const resolved = relative(
        process.cwd(),
        new URL(spec, `file://${unit.file}`).pathname,
      );
      const candidate = [resolved + ".tsx", resolved + ".ts", resolved];
      const hit = candidate.find((name) => NEW_UNITS.includes(name));
      if (hit) deps.push(hit);
    });
    graph.set(path, deps);
  }
  const state = new Map();
  const walkGraph = (node, trail) => {
    if (state.get(node) === "done") return;
    assert.notEqual(
      state.get(node),
      "visiting",
      `cycle: ${[...trail, node].join(" -> ")}`,
    );
    state.set(node, "visiting");
    for (const dep of graph.get(node) ?? []) walkGraph(dep, [...trail, node]);
    state.set(node, "done");
  };
  for (const path of NEW_UNITS) walkGraph(path, []);
});

test("file size budget: App.tsx stays a wrapper and every unit stays readable", () => {
  const lines = (path) =>
    readFileSync(new URL(`../${path}`, import.meta.url), "utf8").split("\n")
      .length;
  assert.ok(lines("src/App.tsx") <= 150, "App.tsx is at most 150 lines");
  for (const path of NEW_UNITS)
    assert.ok(lines(path) < 400, `${path} is under 400 lines`);
});

test("App.tsx holds no direct state: all of it lives in the units", () => {
  assert.ok(hookCalls(appUnits, "useState") < 8);
});
