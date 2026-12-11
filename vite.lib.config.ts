import { readFileSync } from "node:fs";
import { defineConfig } from "vite";

type BuildMode = "default" | "prod" | "dev" | "qa";

const requested = process.env.BEHAVON_BUILD_MODE;
if (
  requested !== undefined &&
  requested !== "" &&
  requested !== "default" &&
  requested !== "prod" &&
  requested !== "dev" &&
  requested !== "qa"
) {
  throw new Error(
    `Unsupported BEHAVON_BUILD_MODE "${requested}". Expected "default", "prod", "dev", or "qa".`,
  );
}
const buildMode: BuildMode = requested === "prod" || requested === "dev" || requested === "qa"
  ? requested
  : "default";

const DEFAULT_DEV_BANNER =
  "const __BEHAVON_DEV__=(()=>{try{return process.env.NODE_ENV!=='production'}catch{return!0}})();";

// The adaptive entry keeps its existing NODE_ENV fallback. QA is an explicit export condition only.
const define: Record<string, string> = buildMode === "default"
  ? {
      __BEHAVON_DEVELOPMENT__: "__BEHAVON_DEV__",
      __BEHAVON_INSPECTOR__: "__BEHAVON_DEV__",
      "process.env.NODE_ENV": "process.env.NODE_ENV",
    }
  : {
      __BEHAVON_DEVELOPMENT__: String(buildMode === "dev"),
      __BEHAVON_INSPECTOR__: String(buildMode === "dev" || buildMode === "qa"),
    };

define.__BEHAVON_BUILD_INFO__ = JSON.stringify({ mode: buildMode, version: JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")).version });

const baseOutDir = process.env.BEHAVON_OUT_DIR || "dist";
const outDir = buildMode === "default" ? baseOutDir : `${baseOutDir}/${buildMode}`;

export default defineConfig({
  define,
  build: {
    lib: {
      entry: {
        index: "src/index.ts",
        time: "src/time.ts",
        inspector: "src/inspector.ts",
        testing: "src/testing.ts",
      },
      formats: ["es"],
    },
    outDir,
    emptyOutDir: buildMode === "default" && !process.env.BEHAVON_KEEP_OUT_DIR,
    sourcemap: buildMode !== "prod",
    rollupOptions: {
      // Keep the time and testing entries on the same condition-specific runtime.
      external: (id, importer) => ["react", "react-dom", "react-dom/client"].includes(id)
        || (id === "./index.js" && (importer?.endsWith("time.ts") === true || importer?.endsWith("testing.ts") === true)),
      output: {
        entryFileNames: "[name].js",
        chunkFileNames: "internal/[name].js",
        ...(buildMode === "default" ? { banner: DEFAULT_DEV_BANNER } : {}),
      },
    },
  },
});
