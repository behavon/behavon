// Writes the "try it in the demo" sections of the example READMEs (ko and en) from the demo guides by
// running their check test in write mode.
import { spawnSync } from "node:child_process";

const result = spawnSync(process.execPath, ["../scripts/run-vitest.mjs", "run", "ko/demo/readme-guide.test.ts"], {
  stdio: "inherit",
  env: { ...process.env, DEMO_GUIDE_WRITE_README: "1" },
});
process.exit(result.status ?? 1);
