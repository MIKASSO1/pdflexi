// Node adapter for the Lexi Big platform proxy: turns an IncomingMessage into a
// Web Request, runs handleProxy, and streams the Web Response back. Used by the
// Vercel function in api/lexi-big/[...path].ts and by the Vite dev middleware.

import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { PROXY_ROUTE, handleProxy } from "./lexiBigProxy.ts";

export type NodeProxyEnv = Record<string, string | undefined>;

const DEFAULT_LOG = (entry: { route: string; method: string; status: number; task?: string; durationMs: number }) => {
  // Metadata only: never headers, token or prompt text.
  console.log(
    `[lexi-big-proxy] ${entry.method} ${entry.route} -> ${entry.status}${entry.task ? ` task=${entry.task}` : ""} ${entry.durationMs}ms`,
  );
};

export function createNodeHandler(env: NodeProxyEnv, log = DEFAULT_LOG) {
  return async function lexiBigProxy(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const controller = new AbortController();
    let finished = false;
    res.on("close", () => {
      if (!finished) controller.abort();
    });
    const host = req.headers.host ?? "localhost";
    const url = `http://${host}${req.url ?? "/"}`;
    const method = req.method ?? "GET";
    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) {
      if (value === undefined) continue;
      if (Array.isArray(value)) value.forEach((item) => headers.append(key, item));
      else headers.set(key, value);
    }
    const init: RequestInit & { duplex?: "half" } = {
      method,
      headers,
      signal: controller.signal,
    };
    if (method !== "GET" && method !== "HEAD") {
      init.body = Readable.toWeb(req) as unknown as BodyInit;
      init.duplex = "half";
    }
    let response: Response;
    try {
      response = await handleProxy(new Request(url, init), { env, log });
    } catch {
      response = new Response(JSON.stringify({ ok: false, error: { code: "proxy_error", message: "The platform proxy could not answer." } }), {
        status: 500,
        headers: { "Content-Type": "application/json; charset=utf-8" },
      });
    }
    res.statusCode = response.status;
    response.headers.forEach((value, key) => res.setHeader(key, value));
    if (!response.body) {
      finished = true;
      res.end();
      return;
    }
    const reader = response.body.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!res.write(value)) await new Promise<void>((resolve) => res.once("drain", () => resolve()));
      }
    } catch {
      // client went away mid-stream: the read was already cancelled upstream
    } finally {
      finished = true;
      res.end();
    }
  };
}

// Vite plugin: mounts the same handler on the dev and preview servers so the
// browser's same-origin /api/lexi-big/* calls work locally too.
export function lexiBigProxyPlugin(env: NodeProxyEnv) {
  const handler = createNodeHandler(env);
  const mount = (middlewares: { use: (fn: (req: IncomingMessage, res: ServerResponse, next: () => void) => void) => void }) => {
    middlewares.use((req, res, next) => {
      const path = (req.url ?? "").split("?")[0];
      if (path === PROXY_ROUTE || path.startsWith(`${PROXY_ROUTE}/`)) {
        void handler(req, res);
        return;
      }
      next();
    });
  };
  return {
    name: "lexi-big-proxy",
    configureServer(server: { middlewares: Parameters<typeof mount>[0] }) {
      mount(server.middlewares);
    },
    configurePreviewServer(server: { middlewares: Parameters<typeof mount>[0] }) {
      mount(server.middlewares);
    },
  };
}
