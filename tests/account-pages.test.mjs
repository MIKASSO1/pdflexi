import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

const ACCOUNT_DIR = "src/features/account";

const PAGES = [
  "RecentFilesPage",
  "DownloadAppPage",
  "ProfilePage",
  "AccountSettingsPage",
  "BillingPage",
  "NotificationsPage",
  "CompanySettingsPage",
  "WorkspaceSettingsPage",
  "TeamMembersPage",
  "DeveloperApiPage",
  "WorkspaceAdminOnlyPage",
];

async function moduleFiles(dir) {
  const entries = await readdir(new URL(`../${dir}`, import.meta.url), {
    withFileTypes: true,
  });
  const files = [];
  for (const entry of entries) {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) files.push(...(await moduleFiles(path)));
    else if (/\.tsx?$/.test(entry.name)) files.push(path);
  }
  return files;
}

test("AccountPages remains a thin public entry point", async () => {
  const entry = await read(`${ACCOUNT_DIR}/AccountPages.tsx`);
  const lines = entry.split("\n").filter((line) => line.trim() !== "");
  assert.ok(
    lines.length <= 20,
    `AccountPages.tsx should stay a re-export barrel, found ${lines.length} lines`,
  );
  for (const page of PAGES) {
    assert.match(
      entry,
      new RegExp(`export \\{ ${page} \\} from "\\./pages/${page}";`),
      `missing re-export for ${page}`,
    );
  }
  assert.doesNotMatch(
    entry,
    /useState|useEffect|supabase\./,
    "the entry point must not hold page logic",
  );
});

test("every page lives in its own module and exports exactly one page", async () => {
  for (const page of PAGES) {
    const source = await read(`${ACCOUNT_DIR}/pages/${page}.tsx`);
    const exported = [...source.matchAll(/export function (\w+)/g)].map(
      (match) => match[1],
    );
    assert.deepEqual(
      exported,
      [page],
      `${page}.tsx should export only ${page}, found ${exported.join(", ") || "nothing"}`,
    );
    // A page keeps its own sections; no module may carry more than half of the
    // former 2293-line single file.
    assert.ok(
      source.split("\n").length <= 1200,
      `${page}.tsx should stay a bounded module`,
    );
  }
});

test("the account modules stay free of the banned patterns", async () => {
  for (const file of await moduleFiles(ACCOUNT_DIR)) {
    const source = await read(file);
    assert.doesNotMatch(source, /\bas any\b/, `${file} uses "as any"`);
    assert.doesNotMatch(
      source,
      /@ts-(ignore|nocheck|expect-error)/,
      `${file} silences the type checker`,
    );
    assert.doesNotMatch(
      source,
      /dangerouslySetInnerHTML/,
      `${file} injects raw HTML`,
    );
    assert.doesNotMatch(
      source,
      /service_role/i,
      `${file} references the service-role key`,
    );
    assert.doesNotMatch(
      source,
      /localStorage\.setItem\([^)]*(token|api[_-]?key|session)/i,
      `${file} persists a secret in localStorage`,
    );
  }
});
