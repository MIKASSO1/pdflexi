import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

// The account pages used to live in one file; they are now split across modules,
// so this scan reads the whole feature directory in a stable order.
async function readAccountSource() {
  const root = "src/features/account";
  const files = [];
  const walk = async (dir) => {
    const entries = await readdir(new URL(`../${dir}`, import.meta.url), { withFileTypes: true });
    for (const entry of entries) {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory()) await walk(path);
      else if (/\.tsx?$/.test(entry.name)) files.push(path);
    }
  };
  await walk(root);
  files.sort();
  const parts = [];
  for (const file of files) parts.push(await read(file));
  return parts.join("\n");
}

// Slice out a top-level `const NAME = [...]` definition from wherever it lives in the
// merged source, instead of relying on alphabetical file order (e.g. stopping at
// PLAN_SEATS, whose file only happens to sort after WorkspaceSettingsPage today).
function extractArrayConst(source, name) {
  const start = source.indexOf(`const ${name}`);
  assert.notEqual(start, -1, `const ${name} not found in src/features/account`);
  // Skip a type annotation like `: SettingsSection[]` by starting at the `[` after `=`.
  const eq = source.indexOf("=", start);
  const open = source.indexOf("[", eq);
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === "[") depth++;
    else if (source[i] === "]") {
      depth--;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  assert.fail(`const ${name} array is never closed`);
}

test("Company Settings exposes every requested section and control", async () => {
  const source = await readAccountSource();
  const company = extractArrayConst(source, "COMPANY_SECTIONS");
  for (const label of ["Company Profile", "Team Members", "Billing & Subscription", "Security", "API & Integrations", "Usage & Limits"]) {
    assert.match(company, new RegExp(`label: "${label}"`));
  }
  for (const text of ["Invite Member", "Last login", "Resend Invite", "Remove", "seats used", "Upload logo", "Website", "Country", "Timezone", "Save changes", "Current plan", "Next billing date", "Payment method", "Invoices history", "Upgrade / Downgrade"]) {
    assert.ok(source.includes(text), `missing ${text}`);
  }
  for (const column of ["Name", "Email", "Role", "Status"]) {
    assert.match(source, new RegExp(`<th style=\\{headCellStyle\\}>${column}</th>`));
  }
});

test("Workspace Settings exposes every requested section and default", async () => {
  const source = await readAccountSource();
  const workspace = extractArrayConst(source, "WORKSPACE_SECTIONS");
  for (const label of ["General", "Members", "Default Settings", "File Settings", "Notifications"]) {
    assert.match(workspace, new RegExp(`label: "${label}"`));
  }
  for (const text of ["Can Edit", "Can View", "Can Comment", "Default language", "Default export", "OCR quality", "Arabic", "English", "French", "Word", "Excel", "Standard", "High"]) {
    assert.ok(source.includes(text), `missing ${text}`);
  }
});

test("the settings migration stores every field the pages save", async () => {
  const sql = await read("supabase/migrations/0019_company_workspace_settings.sql");
  for (const column of ["company_website", "company_country", "company_logo_url", "workspace_description", "workspace_icon", "workspace_color", "default_export", "ocr_quality", "permission"]) {
    assert.match(sql, new RegExp(`add column if not exists ${column}`));
  }
  assert.match(sql, /insert into storage\.buckets \(id, name, public\)/);
  assert.match(sql, /'company-logos'/);
});
