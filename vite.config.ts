import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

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

  return {
    plugins: [react()],
    base: "./",
    server: { port: 3000, host: true, allowedHosts: true },
    build: { sourcemap: false },
    define: {
      __SUPABASE_ENV__: JSON.stringify({ url, anonKey }),
    },
  };
});
