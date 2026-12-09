import { readFileSync } from "node:fs";

// The site shell was split out of App.tsx into providers, hooks and an element
// builder. Source assertions about the shell read the whole shell, so each claim
// still points at the code that makes it without weakening what is asserted.
const SHELL_FILES = [
  "src/App.tsx",
  "src/features/shell/AppShell.tsx",
  "src/features/shell/AppRoutes.tsx",
  "src/features/shell/shellElements.tsx",
  "src/features/shell/sidebarElements.tsx",
  "src/features/shell/shellOverlays.tsx",
  "src/features/auth/useAuthFlow.ts",
  "src/lib/fileIntake.ts",
];

export function readShellSource() {
  return SHELL_FILES.map((path) =>
    readFileSync(new URL(`../../${path}`, import.meta.url), "utf8"),
  ).join("\n");
}
