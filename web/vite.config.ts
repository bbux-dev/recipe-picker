import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { SECURITY_HEADERS } from "./security-headers";

// The local API (`pnpm api` at the repository root). The proxy signs in with the local
// development login so the browser is not prompted; production has no such shortcut.
const apiProxy = Object.fromEntries(
  ["/api", "/media"].map((path) => [
    path,
    {
      target: process.env.API_URL || "http://127.0.0.1:8787",
      auth: `${process.env.HOUSEHOLD_USER || "household"}:${process.env.HOUSEHOLD_PASSWORD || "changeme"}`,
    },
  ]),
);

export default defineConfig({
  base: "/",
  plugins: [react()],
  // Not applied to the dev server, which relies on inline scripts for HMR.
  preview: {
    headers: { ...SECURITY_HEADERS },
    proxy: apiProxy,
  },
  server: {
    proxy: apiProxy,
    // `shared/` sits beside this app, outside its own pnpm workspace root.
    fs: { allow: [fileURLToPath(new URL("..", import.meta.url))] },
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL(".", import.meta.url)),
      "@shared": fileURLToPath(new URL("../shared", import.meta.url)),
    },
  },
});
