import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  clearScreen: false,
  resolve: {
    // DesktopApp imports devtools-ui client sources by relative path; without dedupe the bundle gets
    // a second React copy from devtools-ui/node_modules and the first render throws (BUG-202).
    dedupe: ["react", "react-dom"],
  },
  server: {
    port: 1420,
    strictPort: true,
  },
  build: {
    outDir: "dist/frontend",
    emptyOutDir: true,
    sourcemap: false,
    // Tauri bundles frontend assets locally inside the desktop binary (no network transfer), so the
    // bundle stays a single chunk. It measured 742 kB (204 kB gzip) on 2026-12-24: React, the DevTools
    // UI, and Behavon core, with no heavy optional dependency. The warning limit leaves room above that.
    chunkSizeWarningLimit: 1500,
  },
});
