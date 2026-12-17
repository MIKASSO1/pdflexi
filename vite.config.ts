import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { lexiBigProxyPlugin } from "./server/nodeProxy.ts";

// Supabase config comes from the Vault, never from a committed file:
// VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY, falling back to the
// NEXT_PUBLIC_SUPABASE_ANON_KEY that the Vault exposes to the build.
// The anon key is the publishable client key - the service role key is never used here.
export default defineConfig(({ mode }) => {
  const fileEnv = loadEnv(mode, process.cwd(), "");
  // A runner can hand over the Vault reference itself ("{{vault.NAME}}") when it does not
  // resolve secrets; treating that as a real URL points the app at a host that cannot exist.
  const resolve = (...values: (string | undefined)[]) =>
    values.find((value) => value && !value.trim().startsWith("{{")) ?? "";
  const url = resolve(fileEnv.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_URL);
  const anonKey = resolve(
    fileEnv.VITE_SUPABASE_ANON_KEY,
    process.env.VITE_SUPABASE_ANON_KEY,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );

  // Server-side only: the Lexi Big proxy reads these on the dev/preview server and
  // never puts them in the client bundle.
  const proxyEnv = {
    LEXI_BIG_ENDPOINT_URL: resolve(process.env.LEXI_BIG_ENDPOINT_URL, fileEnv.LEXI_BIG_ENDPOINT_URL),
    LEXI_BIG_BEARER_TOKEN: resolve(process.env.LEXI_BIG_BEARER_TOKEN, fileEnv.LEXI_BIG_BEARER_TOKEN),
    LEXI_BIG_OWNER_TEST_TOKEN: resolve(process.env.LEXI_BIG_OWNER_TEST_TOKEN, fileEnv.LEXI_BIG_OWNER_TEST_TOKEN),
    LEXI_BIG_PROXY_MAX_BODY_BYTES: resolve(process.env.LEXI_BIG_PROXY_MAX_BODY_BYTES, fileEnv.LEXI_BIG_PROXY_MAX_BODY_BYTES),
    LEXI_BIG_PROXY_TIMEOUT_MS: resolve(process.env.LEXI_BIG_PROXY_TIMEOUT_MS, fileEnv.LEXI_BIG_PROXY_TIMEOUT_MS),
  };

  return {
    plugins: [react(), lexiBigProxyPlugin(proxyEnv)],
    base: "./",
    server: { port: 3000, host: true, allowedHosts: true },
    build: { sourcemap: false },
    define: {
      __SUPABASE_ENV__: JSON.stringify({ url, anonKey }),
    },
  };
});
