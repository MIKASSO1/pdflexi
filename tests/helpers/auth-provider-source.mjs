// The auth provider is split into session/, guards/ and actions/ modules; the
// source-driven tests read the whole provider module so a block moved between its
// files is still found by the same assertion. Order is stable: shell first, then
// the module root files, then the subdirectories in provider order, each sorted.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const authDir = fileURLToPath(
  new URL("../../src/features/auth/", import.meta.url),
);

export function readAuthProviderSource() {
  const files = ["AuthProvider.tsx", "authErrors.ts", "authTypes.ts"];
  for (const dir of ["session", "guards", "actions"]) {
    let names = [];
    try {
      names = readdirSync(join(authDir, dir));
    } catch {
      names = [];
    }
    for (const name of names.sort()) files.push(`${dir}/${name}`);
  }
  return files
    .map((file) => readFileSync(join(authDir, file), "utf8"))
    .join("\n");
}
