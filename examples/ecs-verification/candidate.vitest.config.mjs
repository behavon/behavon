// Runs the verification tests against one experimental build made by build-candidates.mjs.
// ECS_VERIFY_VARIANT selects base, lazy, range, double or bitset.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, mergeConfig } from "vitest/config";
import base from "../vitest.config.ts";

const variant = process.env.ECS_VERIFY_VARIANT;
if (!["base", "lazy", "range", "double", "bitset"].includes(variant)) {
  throw new Error("ECS_VERIFY_VARIANT must be base, lazy, range, double or bitset");
}
const url = new URL(`../../test-results/ecs/verify-candidates/${variant}/prod/index.js`, import.meta.url);
const target = fileURLToPath(url).replaceAll("\\", "/");
const source = readFileSync(target, "utf8");
const sha256 = createHash("sha256").update(source).digest("hex");
const marker = JSON.stringify({ variant, sha256, url: url.href });

export default mergeConfig(base, defineConfig({
  resolve: { alias: [{ find: /^behavon$/, replacement: target }] },
  test: { server: { deps: { inline: [/\/test-results\/ecs\/verify-candidates\//] } } },
  plugins: [{
    name: "ecs-verify-candidate",
    enforce: "pre",
    transform(code, id) {
      if (id.replaceAll("\\", "/").toLowerCase() !== target.toLowerCase()) return;
      // The loaded module names itself, so a result can state which build produced it.
      return { code: `${code}\nglobalThis[Symbol.for("behavon.verify.artifact")] = Object.freeze(${marker});\n`, map: null };
    },
  }],
}));
