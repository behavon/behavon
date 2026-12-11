import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmdirSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMainModulePath, normalizeWindowsDriveLetter, resolveVitestCliPath } from "./run-vitest.mjs";

const rootDir = fileURLToPath(new URL("..", import.meta.url));

test("the runner consumes --qa and forwards the mode, remaining arguments and exact exit code", t => {
  const cwd = mkdtempSync(path.join(tmpdir(), "behavon-runner-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const cli = path.join(cwd, "node_modules", "vitest", "vitest.mjs");
  mkdirSync(path.dirname(cli), { recursive: true });
  // Observe the child directly. The real suite branches on the same variable as vitest.config.ts.
  writeFileSync(cli, `
    console.log(JSON.stringify({ mode: process.env.BEHAVON_TEST_QA, args: process.argv.slice(2) }));
    process.exitCode = 17;
  `);
  const args = ["run", "tests/core/inspection-", "-t", "two words"];
  for (const qa of [false, true]) {
    const result = spawnSync(process.execPath, [
      path.join(rootDir, "scripts", "run-vitest.mjs"), ...(qa ? ["--qa"] : []), ...args,
    ], { cwd, encoding: "utf8", env: { ...process.env, BEHAVON_TEST_QA: "0" } });
    assert.equal(result.status, 17, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), { mode: qa ? "1" : "0", args });
  }
});

test("BUG-144: the runner still runs when launched through a junction or symlink path", t => {
  const cwd = mkdtempSync(path.join(tmpdir(), "behavon-runner-link-"));
  const link = path.join(cwd, "repo-link");
  symlinkSync(rootDir, link, process.platform === "win32" ? "junction" : "dir");
  t.after(() => {
    // Remove the link itself first so the recursive removal never walks into the repository.
    if (process.platform === "win32") rmdirSync(link);
    else unlinkSync(link);
    rmSync(cwd, { recursive: true, force: true });
  });
  const cli = path.join(cwd, "node_modules", "vitest", "vitest.mjs");
  mkdirSync(path.dirname(cli), { recursive: true });
  writeFileSync(cli, `
    console.log(JSON.stringify({ args: process.argv.slice(2) }));
    process.exitCode = 17;
  `);
  const linkedRunner = path.join(link, "scripts", "run-vitest.mjs");
  for (const nodeArgs of [[], ["--preserve-symlinks-main"]]) {
    const result = spawnSync(process.execPath, [...nodeArgs, linkedRunner, "run", "x"], { cwd, encoding: "utf8" });
    assert.equal(result.status, 17, `${nodeArgs.join(" ")}: ${result.stderr}`);
    assert.deepEqual(JSON.parse(result.stdout), { args: ["run", "x"] });
  }

  // verify-pack-artifacts.mjs guards its main block with the same function.
  const realRunnerUrl = pathToFileURL(path.join(rootDir, "scripts", "run-vitest.mjs")).href;
  assert.equal(isMainModulePath(linkedRunner, realRunnerUrl), true);
  assert.equal(isMainModulePath(path.join(rootDir, "scripts", "run-vitest.mjs"), realRunnerUrl), true);
  assert.equal(isMainModulePath(path.join(link, "scripts", "run-vitest.test.mjs"), realRunnerUrl), false);
  assert.equal(isMainModulePath(undefined, realRunnerUrl), false);
});

test("normalizeWindowsDriveLetter uppercases lowercase Windows drive prefixes only on win32", () => {
  assert.equal(normalizeWindowsDriveLetter("c:\\workspace2024\\behavon", "win32"), "C:\\workspace2024\\behavon");
  assert.equal(normalizeWindowsDriveLetter("z:/repo/node_modules/vitest/vitest.mjs", "win32"), "Z:/repo/node_modules/vitest/vitest.mjs");
  assert.equal(normalizeWindowsDriveLetter("C:\\workspace2024\\behavon", "win32"), "C:\\workspace2024\\behavon");
  assert.equal(normalizeWindowsDriveLetter("\\\\server\\share\\behavon", "win32"), "\\\\server\\share\\behavon");
  assert.equal(normalizeWindowsDriveLetter("/home/user/behavon", "win32"), "/home/user/behavon");
  assert.equal(normalizeWindowsDriveLetter("c:\\workspace2024\\behavon", "linux"), "c:\\workspace2024\\behavon");
});

test("resolveVitestCliPath resolves from the caller cwd and uppercases the Windows drive letter", () => {
  const lowerRoot = rootDir.replace(/^[A-Z]:/, (m) => m.toLowerCase());
  const resolved = resolveVitestCliPath(lowerRoot);
  if (process.platform === "win32") {
    assert.match(resolved, /^[A-Z]:\\/);
  }
  assert.equal(path.basename(resolved), "vitest.mjs");
});

test("run-vitest.mjs succeeds from lowercase Windows cwd and propagates non-zero exit codes", () => {
  const runnerPath = path.join(rootDir, "scripts", "run-vitest.mjs");
  const lowerRoot = rootDir.replace(/^[A-Z]:/, (m) => m.toLowerCase());

  const passRun = spawnSync(
    process.execPath,
    [runnerPath, "run", "tests/core/flush-order.test.ts"],
    { cwd: lowerRoot, encoding: "utf8" },
  );
  assert.equal(passRun.status, 0, `Expected exit 0, got ${passRun.status}: ${passRun.stderr || passRun.stdout}`);

  const failRun = spawnSync(
    process.execPath,
    [runnerPath, "run", "tests/core/__nonexistent_vitest_target__.test.ts"],
    { cwd: lowerRoot, encoding: "utf8" },
  );
  assert.notEqual(failRun.status, 0, "Expected non-zero exit code for nonexistent test file");
});

test("vite.lib.config.ts fails fast on unknown BEHAVON_BUILD_MODE (REVIEW-098)", () => {
  const buildRun = spawnSync(
    process.execPath,
    [path.join(rootDir, "node_modules", "vite", "bin", "vite.js"), "build", "--config", "vite.lib.config.ts"],
    {
      cwd: rootDir,
      encoding: "utf8",
      env: { ...process.env, BEHAVON_BUILD_MODE: "typo-mode" },
    },
  );
  assert.notEqual(buildRun.status, 0, "Expected vite build to fail for unknown BEHAVON_BUILD_MODE");
  assert.match(`${buildRun.stderr}\n${buildRun.stdout}`, /Unsupported BEHAVON_BUILD_MODE "typo-mode"/);
});
