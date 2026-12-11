import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

const PAGE = "src/features/account/pages/ProfilePage.tsx";
const FRAME = "src/features/account/components/SettingsFrame.tsx";
const MIGRATION = "supabase/migrations/0023_profile_username_avatar.sql";

test("the account page saves the display name and the handle together", async () => {
  const source = await read(PAGE);
  assert.match(
    source,
    /updateProfileFields\(\{\s*full_name:[\s\S]*?username:/,
    "the Save changes action must send full_name and username in one update",
  );
  assert.match(source, /Your name shows on shared projects and comments\./);
  assert.match(source, /Save changes/);
});

test("a missing username column does not block saving the display name", async () => {
  const source = await read(PAGE);
  assert.match(
    source,
    /if \(\/username\/i\.test\(message\)\)/,
    "the save path must detect the missing username column",
  );
  assert.match(
    source,
    /await updateProfileFields\(\{ full_name: name\.trim\(\) \|\| null \}\)/,
    "and retry with the display name alone so the form still works",
  );
});

test("avatar uploads are limited to JPG, PNG and WebP under 5 MB", async () => {
  const source = await read(PAGE);
  assert.match(
    source,
    /\["image\/jpeg", "image\/png", "image\/webp"\]\.includes\(file\.type\)/,
    "the upload must reject formats the bucket does not accept",
  );
  assert.match(
    source,
    /5 \* 1024 \* 1024/,
    "the upload must enforce the 5 MB ceiling",
  );
  assert.match(
    source,
    /from\(AVATAR_BUCKET\)/,
    "the upload must go through the avatars bucket",
  );
  assert.match(source, /const AVATAR_BUCKET = "avatars"/);
  assert.match(
    source,
    /getPublicUrl\(path\)/,
    "the saved profile needs the public URL",
  );
});

test("the screen keeps the reference cards and their copy", async () => {
  const source = await read(PAGE);
  assert.match(source, />\s*Account\s*</, "the page heading stays Account");
  assert.match(source, /Your profile, sign-in email and account status\./);
  assert.match(source, /title="Profile"/);
  assert.match(source, /How you appear to your team and on shared work\./);
  assert.match(source, /title="Email"/);
  assert.match(
    source,
    /Used to sign in, for receipts and for account alerts\./,
  );
  assert.match(source, /Sign-in email/);
  assert.match(source, /Change email/);
});

test("the frame is a top bar with Billing & plan and Usage, not a side nav", async () => {
  const source = await read(FRAME);
  assert.match(source, /Billing &amp; plan/);
  assert.match(source, /Usage/);
  assert.match(source, /aria-label="Account"/);
  assert.match(
    source,
    /onNavigate\("billing"\)/,
    "Billing & plan opens the billing view",
  );
  assert.doesNotMatch(source, /Search settings/, "the settings column is gone");
  assert.doesNotMatch(source, /Customize/, "the settings column is gone");
});

test("the Usage link jumps to the account status card", async () => {
  const frame = await read(FRAME);
  const page = await read(PAGE);
  assert.match(frame, /getElementById\("account-usage"\)/);
  assert.match(page, /id="account-usage"/);
});

test("migration 0023 adds the handle, the avatar and the avatars bucket", async () => {
  const sql = await read(MIGRATION);
  assert.match(sql, /add column if not exists username text/);
  assert.match(sql, /add column if not exists avatar_url text/);
  assert.match(sql, /create unique index if not exists profiles_username_key/);
  assert.match(sql, /values \('avatars', 'avatars', true\)/);
  assert.match(sql, /avatars_owner_insert/);
  assert.match(
    sql,
    /\(storage\.foldername\(name\)\)\[1\] = auth\.uid\(\)::text/,
  );
});
