import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["**/*.test.ts", "**/*.test.tsx"],
    exclude: ["node_modules/**"],
    restoreMocks: true,
    // Limit worker concurrency so CPU-heavy Lolli verification tests do not contend
    // with 158 isolated jsdom/node worker spawns on high-core machines (BUG-076).
    maxWorkers: 4,
  },
});
