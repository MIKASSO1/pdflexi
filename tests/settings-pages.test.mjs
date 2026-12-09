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

test("Company Settings exposes every requested section and control", async () => {
  const source = await readAccountSource();
  const company = source.slice(source.indexOf("const COMPANY_SECTIONS"), source.indexOf("const WORKSPACE_SECTIONS"));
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
  const workspace = source.slice(source.indexOf("const WORKSPACE_SECTIONS"), source.indexOf("PLAN_SEATS"));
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
