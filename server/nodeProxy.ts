// Node adapter for the Lexi Big platform proxy: turns an IncomingMessage into a
// Web Request, runs handleProxy, and streams the Web Response back. Used by the
// Vercel function in api/lexi-big/[...path].ts and by the Vite dev middleware.

import type { IncomingMessage, ServerResponse } from "node:http";
import { PROXY_ROUTE, handleProxy } from "./lexiBigProxy.ts";
import { createHandler } from "./nodeAdapter.ts";

export type NodeProxyEnv = Record<string, string | undefined>;

export function createNodeHandler(
  env: NodeProxyEnv,
  log?: Parameters<typeof createHandler>[2],
) {
  return createHandler(env, handleProxy, log);
}

// Vite plugin: mounts the same handler on the dev and preview servers so the
// browser's same-origin /api/lexi-big/* calls work locally too.
export function lexiBigProxyPlugin(env: NodeProxyEnv) {
  const handler = createNodeHandler(env);
  const mount = (middlewares: {
    use: (
      fn: (req: IncomingMessage, res: ServerResponse, next: () => void) => void,
    ) => void;
  }) => {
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
    configurePreviewServer(server: {
      middlewares: Parameters<typeof mount>[0];
    }) {
      mount(server.middlewares);
    },
  };
}
