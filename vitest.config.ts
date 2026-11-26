import { defineConfig } from "vitest/config";

// Root tests cover the framework-independent layers. `web/` and `admin/` keep their own suites.
export default defineConfig({
  test: {
    environment: "node",
    include: ["shared/**/*.test.ts", "server/**/*.test.ts", "tools/**/*.test.ts", "infra/cloudflare/*.test.ts"],
  },
});
