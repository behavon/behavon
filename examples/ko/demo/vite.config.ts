import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { benchmarkPlugin } from "../../scripts/benchmark-plugin";

export default defineConfig({
  plugins: [benchmarkPlugin()],
  root: fileURLToPath(new URL(".", import.meta.url)),
  oxc: { jsx: { runtime: "automatic" } },
});
