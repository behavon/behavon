// Builds repomix-output.xml, a narrow pack an AI coding agent can read in one pass: the English
// docs (docs/en), README.md, the skills, and the public entry points (src/index.ts, src/inspector.ts,
// src/time.ts, src/testing.ts) compressed to their declarations. The settings are in repomix.config.json.
// The pack is tracked by git and left out of the npm package.
// `--check` writes nothing and fails when the pack differs from what this script would write.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const check = process.argv.includes("--check");
const output = "repomix-output.xml";
// repomix exports only its library entry (lib/index.js); its command line is bin/repomix.cjs beside lib/.
const repomix = path.join(path.dirname(fileURLToPath(import.meta.resolve("repomix"))), "..", "bin", "repomix.cjs");

function read(file) {
  return readFileSync(file, "utf8").replace(/\r\n/g, "\n");
}

function runRepomix(outputPath) {
  execFileSync(process.execPath, [repomix, "--quiet", "--output", outputPath], { cwd: root, stdio: "inherit" });
}

if (!check) {
  runRepomix(output);
  console.log(`[docs:repomix] wrote ${output}`);
} else {
  const dir = mkdtempSync(path.join(tmpdir(), "behavon-repomix-"));
  try {
    const fresh = path.join(dir, output);
    runRepomix(fresh);
    const target = path.join(root, output);
    if (!existsSync(target) || read(target) !== read(fresh)) {
      console.error(`[docs:repomix] ${output} is out of date; run npm run docs:repomix`);
      process.exitCode = 1;
    } else {
      console.log(`[docs:repomix] ${output} is up to date`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
