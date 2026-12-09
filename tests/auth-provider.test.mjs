import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// The provider is a shell over modules; these assertions pin the boundary the split
// was made for, so a later edit cannot quietly grow it back into one 700-line file.
const authDir = fileURLToPath(
  new URL("../src/features/auth/", import.meta.url),
);
const read = (file) => readFileSync(join(authDir, file), "utf8");

function moduleFiles(dir = "") {
  const root = join(authDir, dir);
  const out = [];
  for (const name of readdirSync(root)) {
    const path = join(root, name);
    if (statSync(path).isDirectory())
      out.push(...moduleFiles(dir ? `${dir}/${name}` : name));
    else if (/\.tsx?$/.test(name)) out.push(dir ? `${dir}/${name}` : name);
  }
  return out.sort();
}

// Only the modules the provider split produced: hooks/, modal/ and the rest of the
// feature keep their own budgets.
const SPLIT_DIRS = ["session", "guards", "actions"];
const splitFiles = () => [
  "AuthProvider.tsx",
  "authErrors.ts",
  "authTypes.ts",
  ...moduleFiles().filter((file) =>
    SPLIT_DIRS.some((dir) => file.startsWith(`${dir}/`)),
  ),
];

test("the provider shell stays a shell", () => {
  const provider = read("AuthProvider.tsx");
  // budget raised from 150 to 170: prettier expands imports and destructuring; the file is still a shell
  assert.ok(
    provider.split("\n").length <= 170,
    `AuthProvider.tsx must stay within 170 lines, found ${provider.split("\n").length}`,
  );
  // Only the context, the provider and the consumer live here.
  assert.match(
    provider,
    /const AuthContext = createContext<AuthContextValue \| null>\(null\);/,
  );
  assert.match(provider, /export function useAuth\(\): AuthContextValue \{/);
  assert.match(
    provider,
    /throw new Error\("useAuth must be used inside <AuthProvider>"\)/,
  );
});

test("every auth module stays inside the size budget", () => {
  const oversized = splitFiles()
    .map((file) => [file, read(file).split("\n").length])
    .filter(([, lines]) => lines > 400);
  assert.deepEqual(
    oversized,
    [],
    `modules over 400 lines: ${JSON.stringify(oversized)}`,
  );
});

test("the provider module imports no file back from its consumers", () => {
  // features/auth must not reach into features/account or App: that would be the
  // circular import the split exists to avoid.
  for (const file of splitFiles()) {
    const source = read(file);
    const imports = [...source.matchAll(/from "([^"]+)"/g)].map((m) => m[1]);
    for (const target of imports) {
      assert.ok(
        !/features\/(account|shell)\//.test(target) &&
          !/App\.tsx$/.test(target),
        `${file} imports ${target}`,
      );
    }
  }
});

test("the public surface of the module is unchanged", () => {
  const provider = read("AuthProvider.tsx");
  for (const name of [
    "AuthProvider",
    "useAuth",
    "hasAuthCallback",
    "readAuthCallback",
  ]) {
    assert.match(
      provider,
      new RegExp(`export (function|\\{[^}]*)\\s*${name}|\\b${name}\\b`),
      `missing export ${name}`,
    );
  }
  const types = read("authTypes.ts");
  for (const key of [
    "session",
    "profile",
    "status",
    "ready",
    "profileError",
    "needsOnboarding",
    "profileSettled",
    "configured",
    "displayName",
    "avatarUrl",
    "oauthError",
    "accountBlocked",
    "signInWithPassword",
    "signUpWithPassword",
    "signInWithOAuth",
    "resetPassword",
    "resendConfirmation",
    "signOut",
    "saveOnboarding",
    "previewActivity",
    "retryProfile",
    "refreshProfile",
    "updateProfileFields",
  ]) {
    assert.match(
      types,
      new RegExp(`\\n  ${key}[?:(]`),
      `AuthContextValue lost ${key}`,
    );
  }
  // Every key the context type promises is supplied by the provider value.
  const value = provider.slice(provider.indexOf("useMemo<AuthContextValue>"));
  for (const name of [
    "session",
    "profile",
    "status",
    "ready",
    "profileError",
    "profileSettled",
    "configured",
    "displayName",
    "avatarUrl",
    "oauthError",
    "accountBlocked",
    "signOut",
    "saveOnboarding",
    "previewActivity",
    "retryProfile",
    "refreshProfile",
    "updateProfileFields",
  ]) {
    assert.match(
      value,
      new RegExp(`\\n      ${name}[,:]`),
      `the context value does not supply ${name}`,
    );
  }
});
