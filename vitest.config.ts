import { readFileSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  define: {
    __BEHAVON_DEVELOPMENT__: process.env.BEHAVON_TEST_QA === "1" ? "false" : "true",
    __BEHAVON_INSPECTOR__: "true",
    __BEHAVON_BUILD_INFO__: JSON.stringify({ mode: process.env.BEHAVON_TEST_QA === "1" ? "qa" : "dev", version: JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")).version }),
  },
  resolve: {
    alias: [
      { find: /^behavon\/time$/, replacement: fileURLToPath(new URL("./src/time.ts", import.meta.url)) },
      { find: /^behavon\/testing$/, replacement: fileURLToPath(new URL("./src/testing.ts", import.meta.url)) },
      {
        find: /^behavon\/inspector$/,
        replacement: fileURLToPath(new URL("./src/inspector.ts", import.meta.url)),
      },
      {
        find: /^behavon$/,
        replacement: fileURLToPath(new URL("./src/index.ts", import.meta.url)),
      },
    ],
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
    restoreMocks: true,
    clearMocks: true,
  },
});
