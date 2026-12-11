import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const PAGE = "src/features/account/pages/DownloadAppPage.tsx";

test("the desktop panel offers Mac, Windows, Linux and the command line", async () => {
  const source = await read(PAGE);
  for (const label of ["Mac", "Windows", "Linux", "Command line"]) {
    assert.match(
      source,
      new RegExp(`label: "${label}"`),
      `missing desktop tab ${label}`,
    );
  }
  for (const cta of [
    "Download for Mac",
    "Download for Windows",
    "Download for Linux",
  ]) {
    assert.match(source, new RegExp(`cta: "${cta}"`), `missing button ${cta}`);
  }
});

test("the mobile panel offers iOS and Android", async () => {
  const source = await read(PAGE);
  assert.match(source, /label: "iOS"/);
  assert.match(source, /label: "Android"/);
  assert.match(source, /Download on the App Store/);
  assert.match(source, /Get it on Google Play/);
});

test("downloads stay honest: no invented links, the button opens the coming-soon sheet", async () => {
  const source = await read(PAGE);
  assert.doesNotMatch(
    source,
    /href=/,
    "no download URL is invented before a release exists",
  );
  assert.match(source, /setSoon\(desktopTab\.label\)/);
  assert.match(source, /setSoon\(mobileTab\.label\)/);
  assert.match(source, /Coming very soon/);
});

test("the reference layout is kept: eyebrow, headline and two panels", async () => {
  const source = await read(PAGE);
  assert.match(source, />DOWNLOAD</);
  assert.match(source, /on your computer\./);
  assert.match(source, /role="tablist"/);
  assert.match(source, /The desktop app/);
});
