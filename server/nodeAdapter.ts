// Shared Node adapter for the Lexi Big platform proxy: turns an
// IncomingMessage into a Web Request, runs the injected handleProxy, and
// streams the Web Response back. Each runtime wires its own import specifier
// (".ts" for Node/Vite locally, ".js" for Vercel's transpiled function).

import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";

export type NodeProxyEnv = Record<string, string | undefined>;
export type ProxyLog = (entry: {
  route: string;
  method: string;
  status: number;
  task?: string;
  durationMs: number;
}) => void;

const DEFAULT_LOG: ProxyLog = (entry) => {
  // Metadata only: never headers, token or prompt text.
  console.log(
    `[lexi-big-proxy] ${entry.method} ${entry.route} -> ${entry.status}${entry.task ? ` task=${entry.task}` : ""} ${entry.durationMs}ms`,
  );
};

const JSON_ERROR_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};

export function createHandler(
  env: NodeProxyEnv,
  handleProxy: (
    request: Request,
    options: { env: NodeProxyEnv; log?: ProxyLog },
  ) => Promise<Response>,
  log: ProxyLog = DEFAULT_LOG,
) {
  return async function lexiBigProxy(
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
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
      if (Array.isArray(value))
        value.forEach((item) => headers.append(key, item));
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
      const path = (req.url ?? "/").split("?")[0].replace(/\/+$/, "");
      const isHealth = path.endsWith("/healthz");
      response = new Response(
        JSON.stringify({
          ok: false,
          ...(isHealth ? { configured: false } : {}),
          error: {
            code: isHealth ? "proxy_error" : "proxy_error",
            message: "The platform proxy could not answer.",
          },
        }),
        { status: isHealth ? 200 : 500, headers: JSON_ERROR_HEADERS },
      );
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
        if (!res.write(value))
          await new Promise<void>((resolve) =>
            res.once("drain", () => resolve()),
          );
      }
    } catch {
      // client went away mid-stream: the read was already cancelled upstream
    } finally {
      finished = true;
      res.end();
    }
  };
}
