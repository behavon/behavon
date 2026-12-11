import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeEach } from "vitest";

// The hosts write a block list and a connection log under BEHAVON_DEVTOOLS_CONFIG_DIR (FEAT-046,
// FEAT-047). Tests fail handshakes from 127.0.0.1 on purpose, so each test gets a folder of its own and
// never blocks 127.0.0.1 in the user's real config folder or for the next test. A test that sets the
// variable itself keeps its own value.
const created: string[] = [];
const fresh = (): string => {
  const dir = mkdtempSync(path.join(tmpdir(), "behavon-devtools-test-"));
  created.push(dir);
  return dir;
};
let assigned = fresh();
process.env.BEHAVON_DEVTOOLS_CONFIG_DIR = assigned;
beforeEach(() => {
  if (process.env.BEHAVON_DEVTOOLS_CONFIG_DIR === assigned) {
    assigned = fresh();
    process.env.BEHAVON_DEVTOOLS_CONFIG_DIR = assigned;
  }
});
afterAll(() => {
  for (const dir of created) rmSync(dir, { recursive: true, force: true });
});
