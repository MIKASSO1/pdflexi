// The sign-in sheet is split into flow files; the source-driven tests read the
// whole module so a block moved between its files is still found by the same
// assertion. Order is stable: shell first, then modal/, then hooks/.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const authDir = fileURLToPath(
  new URL("../../src/features/auth/", import.meta.url),
);

export function readAuthModalSource() {
  const files = ["AuthModal.tsx", "authValidation.ts"];
  for (const dir of ["modal", "hooks"]) {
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
