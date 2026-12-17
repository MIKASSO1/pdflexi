// PDF Pro tasks (summarize, document QA, extract tables) through the platform
// proxy with a real PDF fixture: the fixture is parsed with the same readPdfText
// the workspace uses, sent as document pages, answered by the real Lexi Big
// mock server, and the answers carry page markers and structure.

import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { readPdfText } from "../src/core/engines/pdfEngine.ts";
import { classifyDocumentTask } from "../src/core/router/chatIntent.ts";
import {
  PLATFORM_PROXY_ROUTE,
  proHealth,
  proRun,
  resetProState,
} from "../src/core/engines/proEngine.ts";
import { runChatTurn } from "../src/core/engines/setup.ts";
import {
  resetRouteContext,
  setRouteContext,
} from "../src/core/router/routeContext.ts";
import { resetInFlight } from "../src/core/router/runGate.ts";
import { createNodeHandler } from "../server/nodeProxy.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const makePdf = async (pages) => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const text of pages) {
    const page = doc.addPage([612, 792]);
    page.drawText(text, { x: 40, y: 720, size: 11, font });
  }
  return new Uint8Array(await doc.save());
};

test("classifyDocumentTask reads the message's own words: summarize, tables, QA, or none", () => {
  assert.equal(
    classifyDocumentTask("please summarize this invoice"),
    "summarize",
  );
  assert.equal(
    classifyDocumentTask("give me a TL;DR of the contract"),
    "summarize",
  );
  assert.equal(classifyDocumentTask("لخص لي هذه الفاتورة"), "summarize");
  assert.equal(
    classifyDocumentTask("extract the tables from page 2"),
    "extract_tables",
  );
  assert.equal(
    classifyDocumentTask("استخرج الجداول من الملف"),
    "extract_tables",
  );
  assert.equal(
    classifyDocumentTask("what is the total amount due?"),
    "document_qa",
  );
  assert.equal(
    classifyDocumentTask("ماذا يقول الملف عن الدفع؟"),
    "document_qa",
  );
  assert.equal(classifyDocumentTask("مرحبا كيف حالك"), null);
  assert.equal(classifyDocumentTask(""), null);
  // A greeting is not a document task even when the word "table" never appears.
  assert.equal(classifyDocumentTask("thanks, that is all"), null);
});

const freePort = () =>
  new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

const waitForHealth = async (url, tries = 80) => {
  for (let i = 0; i < tries; i += 1) {
    try {
      const res = await fetch(`${url}/healthz`);
      if (res.ok) return true;
    } catch {
      // still starting
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return false;
};

test("PDF fixture: summarize, document QA and extract tables flow browser seam -> Node proxy -> mock server", async (t) => {
  const pdfBytes = await makePdf([
    "Invoice 2026-014. Total due 1,240.00 USD. Payment is due on 30 March 2026.",
    "Line items: consulting hours, support plan. VAT is included in the total.",
  ]);
  const read = await readPdfText(pdfBytes);
  assert.equal(read.ok, true);
  const pages = read.pages.map((p) => ({ page: p.number, text: p.text }));
  assert.equal(pages.length, 2);
  assert.match(pages[0].text, /Invoice 2026-014/);
  assert.match(pages[1].text, /consulting hours/);

  // 1. Lexi Big server (mock backend) with its own bearer token.
  const apiPort = await freePort();
  const apiBase = `http://127.0.0.1:${apiPort}`;
  const token = "pdf-task-token";
  const api = spawn("python3", ["server.py"], {
    cwd: ROOT,
    env: {
      ...process.env,
      INFERENCE_BACKEND: "mock",
      LEXI_BIG_API_TOKEN: token,
      PORT: String(apiPort),
      HOST: "127.0.0.1",
    },
    stdio: "ignore",
  });
  t.after(() => api.kill("SIGTERM"));
  assert.equal(await waitForHealth(apiBase), true, "mock server did not start");

  // 2. Platform Node proxy, same handler the Vercel function and Vite use.
  const proxyHandler = createNodeHandler(
    { LEXI_BIG_ENDPOINT_URL: apiBase, LEXI_BIG_BEARER_TOKEN: token },
    () => {},
  );
  const proxyServer = http.createServer((req, res) => {
    void proxyHandler(req, res);
  });
  await new Promise((resolve) => proxyServer.listen(0, "127.0.0.1", resolve));
  t.after(() => proxyServer.close());
  const proxyPort = proxyServer.address().port;

  // 3. Point the browser seam's relative proxy route at this proxy.
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (url, init) => {
    const target =
      typeof url === "string" && url.startsWith(PLATFORM_PROXY_ROUTE)
        ? `http://127.0.0.1:${proxyPort}${url}`
        : url;
    return originalFetch(target, init);
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
    resetProState();
    resetRouteContext();
    resetInFlight();
  });

  assert.equal(await proHealth(), "ok");
  setRouteContext({
    plan: "pro",
    mode: "server",
    device: "unknown",
    credits: 10,
  });

  // Summarize through the streaming chat turn.
  const tokens = [];
  const summary = await runChatTurn(
    "summarize this invoice",
    "chat-pdf",
    undefined,
    {
      task: classifyDocumentTask("summarize this invoice"),
      document: { pages },
      onToken: (text) => tokens.push(text),
    },
  );
  assert.equal(summary.ok, true);
  assert.equal(summary.text, tokens.join(""));
  assert.match(summary.text, /\[page 1\] Invoice 2026-014\./);
  assert.match(summary.text, /\[page 2\] Line items:/);
  assert.equal(summary.text.includes("(empty page)"), false);

  // Document QA: grounded on the matching page with its marker.
  const qa = await runChatTurn(
    "What is the invoice total?",
    "chat-pdf",
    undefined,
    {
      task: classifyDocumentTask("What is the invoice total?"),
      document: { pages },
    },
  );
  assert.equal(qa.ok, true);
  assert.match(qa.text, /\[page 1\]/);
  assert.match(qa.text, /Invoice 2026-014/);

  // Extract tables: contract structure, no fabricated or empty cells.
  const tables = await proRun({
    task: classifyDocumentTask("extract the tables") ?? "extract_tables",
    user: "extract the tables",
    document: { pages },
  });
  assert.equal(tables.ok, true);
  assert.ok(tables.ok === true && Array.isArray(tables.data?.tables));
  assert.equal(typeof tables.markdown, "string");
  assert.ok((tables.markdown ?? "").trim().length > 0);
  for (const table of tables.data.tables) {
    assert.ok(Array.isArray(table.rows));
    for (const row of table.rows)
      for (const cell of row) assert.ok(String(cell).trim().length > 0);
  }

  // A document task without a document is refused before any upstream call.
  const noDoc = await runChatTurn("summarize this", "chat-pdf", undefined, {
    task: "summarize",
  });
  assert.equal(noDoc.ok, true === false);
  assert.match(noDoc.text, /Attach or open a document first/);
});
