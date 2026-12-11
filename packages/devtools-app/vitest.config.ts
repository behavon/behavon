import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const here = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    dedupe: ["react", "react-dom", "behavon"],
    alias: {
      react: path.resolve(here, "node_modules/react"),
      "react-dom": path.resolve(here, "node_modules/react-dom"),
    },
  },
  test: {
    environment: "jsdom",
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
    // The sidecars write a block list and a connection log under BEHAVON_DEVTOOLS_CONFIG_DIR; each test
    // gets a temporary folder, and the spawned sidecars inherit it (same setup as devtools-ui and devtools-mcp).
    setupFiles: [path.resolve(here, "tests/setup/isolated-config-dir.ts")],
  },
});
