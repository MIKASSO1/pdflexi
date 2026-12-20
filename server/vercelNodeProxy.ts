// Vercel entry point for the Lexi Big proxy. @vercel/node transpiles each file
// under api/ and its TS dependencies to .js and runs them as unbundled Node
// ESM, so imports here use the post-build ".js" extension.

import type { IncomingMessage, ServerResponse } from "node:http";
import { PROXY_ROUTE, handleProxy } from "./lexiBigProxy.js";
import { createHandler } from "./nodeAdapter.js";
import type { NodeProxyEnv, ProxyLog } from "./nodeAdapter.js";

export type { NodeProxyEnv } from "./nodeAdapter.js";

export function createNodeHandler(env: NodeProxyEnv, log?: ProxyLog) {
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
