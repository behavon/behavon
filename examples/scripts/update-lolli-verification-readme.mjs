// Writes the generated context tables into the lolli-verification READMEs (ko and en) by running their check
// test in write mode.
import { spawnSync } from "node:child_process";

const result = spawnSync(process.execPath, ["../scripts/run-vitest.mjs", "run", "ko/lolli-verification/readme.test.ts"], {
  stdio: "inherit",
  env: { ...process.env, LOLLI_VERIFICATION_WRITE_README: "1" },
});
process.exit(result.status ?? 1);
