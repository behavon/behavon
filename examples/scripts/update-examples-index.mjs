// Regenerates the catalog index sections of examples/ko/README.md and examples/en/README.md
// from examples/catalog.ts by running ko/demo/readme-guide.test.ts in EXAMPLES_INDEX_WRITE mode.
import { spawnSync } from "node:child_process";

const result = spawnSync(
  process.execPath,
  ["../scripts/run-vitest.mjs", "run", "ko/demo/readme-guide.test.ts"],
  {
    stdio: "inherit",
    env: { ...process.env, EXAMPLES_INDEX_WRITE: "1" },
  },
);
process.exit(result.status ?? 1);
