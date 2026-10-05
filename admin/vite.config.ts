import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { localCatalogPlugin } from "./server/plugin";

export default defineConfig({
  plugins: [react(), localCatalogPlugin()],
  server: {
    host: "127.0.0.1",
    port: 5174,
    strictPort: true,
  },
});
