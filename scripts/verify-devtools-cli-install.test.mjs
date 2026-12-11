import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { checkInstalledSources, resolveLocalDependency, runInstalledCommand } from "./verify-devtools-cli-install.mjs";
import { verifyDevtoolsUiCliProcess } from "./verify-pack-artifacts.mjs";

async function withTempDir(run) {
  // The space checks the quoting of the command path.
  const dir = mkdtempSync(path.join(tmpdir(), "behavon-cli install-test-"));
  try {
    await run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

test("REVIEW-194: only a file: dependency on behavon is replaced", () => {
  const local = { name: "x", dependencies: { behavon: "file:../..", ws: "^8.0.0" } };
  assert.deepEqual(resolveLocalDependency(local, "1.2.3").dependencies, { behavon: "1.2.3", ws: "^8.0.0" });
  assert.equal(local.dependencies.behavon, "file:../..");
  assert.equal(resolveLocalDependency({ dependencies: { behavon: "0.1.0" } }, "1.2.3").dependencies.behavon, "0.1.0");
});

test("REVIEW-194: rejects a link, a second behavon, another tarball, and an empty installation", () =>
  withTempDir((dir) => {
    const tarball = path.join(dir, "behavon.tgz");
    writeFileSync(tarball, "packed");
    const integrity = "sha512-" + createHash("sha512").update("packed").digest("base64");
    const check = (packages) => {
      writeFileSync(path.join(dir, "node_modules/.package-lock.json"), JSON.stringify({ packages }));
      checkInstalledSources(dir, { behavon: tarball });
    };
    assert.throws(() => checkInstalledSources(dir, { behavon: tarball }), { code: "WRONG_SOURCE", message: /wrote no/ });
    mkdirSync(path.join(dir, "node_modules/behavon"), { recursive: true });
    const good = { version: "1.0.0", integrity };
    check({ "node_modules/behavon": good });
    assert.throws(() => check({}), { code: "WRONG_SOURCE", message: /got: none/ });
    assert.throws(() => check({ "node_modules/behavon": { link: true } }), { code: "WRONG_SOURCE", message: /as a link/ });
    assert.throws(() => check({ "node_modules/behavon": { ...good, integrity: "sha512-other" } }), { code: "WRONG_SOURCE", message: /integrity/ });
    assert.throws(
      () => check({ "node_modules/behavon": good, "node_modules/x/node_modules/behavon": { version: "0.3.0" } }),
      { code: "WRONG_SOURCE", message: /Expected one installed behavon/ },
    );
  }));

test("REVIEW-194: a missing command and a command that does not answer are reported differently", () =>
  withTempDir(async (dir) => {
    const target = { name: "behavon-fake", args: [], verify: verifyDevtoolsUiCliProcess };
    await assert.rejects(runInstalledCommand(dir, target), { code: "COMMAND_MISSING" });

    // The fake CLI ignores stdin, writes its pid, and never prints the ready line.
    const bin = path.join(dir, "node_modules/.bin");
    const pidFile = path.join(dir, "pid");
    mkdirSync(bin, { recursive: true });
    const script = path.join(bin, "behavon-fake");
    writeFileSync(script, `#!/usr/bin/env node\nrequire("node:fs").writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));\nsetInterval(() => {}, 1000);\n`);
    chmodSync(script, 0o755);
    writeFileSync(script + ".cmd", '@node "%~dp0behavon-fake" %*\r\n');
    await assert.rejects(runInstalledCommand(dir, target, { timeoutMs: 3000 }), { code: "CLI_FAILED", message: /timed out/ });

    // The process behind the command must be gone too, not only the shell that started it.
    assert(existsSync(pidFile));
    const pid = Number(readFileSync(pidFile, "utf8"));
    const alive = () => {
      try {
        process.kill(pid, 0);
        return true;
      } catch {
        return false;
      }
    };
    for (let i = 0; i < 50 && alive(); i++) await delay(100);
    assert.equal(alive(), false);
  }));
