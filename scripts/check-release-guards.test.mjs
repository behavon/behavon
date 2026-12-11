import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

const lockFiles = {
  "package-lock.json": version => ({ version, packages: { "": { version } } }),
  "examples/package-lock.json": version => ({ version: "0.0.0", packages: { "": { version: "0.0.0" }, "..": { version } } }),
  ...Object.fromEntries(["mcp", "ui", "app"].map(name => [
    `packages/devtools-${name}/package-lock.json`,
    version => ({ version, packages: {
      "": { version },
      "../..": { version },
      "node_modules/behavon": { resolved: "../..", link: true },
    } }),
  ])),
};

const cargoLockFile = "packages/devtools-app/src-tauri/Cargo.lock";
const cargoLock = version =>
  `version = 4\n\n[[package]]\nname = "aaa-dep"\nversion = "7.7.7"\n\n[[package]]\nname = "behavon-devtools-app"\nversion = "${version}"\ndependencies = [\n "aaa-dep",\n]\n\n[[package]]\nname = "zzz-dep"\nversion = "8.8.8"\n`;

function writeLocks(write, version) {
  for (const [file, make] of Object.entries(lockFiles)) write(file, JSON.stringify(make(version)));
  write(cargoLockFile, cargoLock(version));
}

// Copies the guard into a temporary tree at version 1.0.0; it stays under the project so Babel resolves.
function createTree(t) {
  const cwd = mkdtempSync(path.join(import.meta.dirname, "../node_modules/guard-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const write = (file, text) => {
    mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
    writeFileSync(path.join(cwd, file), text);
  };
  const run = (flags = [], env = process.env) =>
    spawnSync(process.execPath, ["scripts/check-release-guards.mjs", ...flags], { cwd, env, encoding: "utf8" });
  mkdirSync(path.join(cwd, "scripts"));
  copyFileSync(new URL("./check-release-guards.mjs", import.meta.url), path.join(cwd, "scripts/check-release-guards.mjs"));
  const manifest = '{"version":"1.0.0"}';
  write("package.json", manifest);
  for (const pkg of ["app", "mcp", "ui"]) write("packages/devtools-" + pkg + "/package.json", manifest);
  write("packages/devtools-app/src-tauri/tauri.conf.json", manifest);
  write("packages/devtools-app/src-tauri/Cargo.toml", '[package]\nversion = "1.0.0"');
  writeLocks(write, "1.0.0");
  return { cwd, write, run };
}

const publishableManifests = ["package.json", "packages/devtools-mcp/package.json", "packages/devtools-ui/package.json"];
const devtoolsLocks = ["mcp", "ui", "app"].map(name => `packages/devtools-${name}/package-lock.json`);
const manifestWith = fields => JSON.stringify({ version: "1.0.0", ...fields });
const violations = result => result.stderr.split(/\r?\n/).filter(line => line.startsWith("  - "));

function assertAccepted(result, message) {
  assert.equal(result.status, 0, `${message}\n${result.stderr}`);
  assert.match(result.stdout, /no file: dependencies/, message);
}

function assertFileDependency(line, file, field) {
  for (const part of [` ${file} `, '"local-dep": "file:../x"', ` in ${field}.`]) assert.ok(line.includes(part), line);
}

function assertLockMismatch(result, file, key, version) {
  assert.equal(result.status, 1, file);
  const lines = violations(result);
  assert.equal(lines.length, 1, result.stderr);
  assert.ok(lines[0].includes(`Version mismatch: ${file} packages["${key}"].version has "${version}", expected "1.0.0"`), lines[0]);
}

test("version check fails when an npm lock file records another version", t => {
  const { write, run } = createTree(t);
  const ok = run();
  assert.equal(ok.status, 0, ok.stderr);
  for (const [file, make] of Object.entries(lockFiles)) {
    write(file, JSON.stringify(make("9.9.9")));
    const mismatch = run();
    assert.equal(mismatch.status, 1, file);
    assert.ok(mismatch.stderr.includes(`Version mismatch: ${file} `), mismatch.stderr);
    write(file, JSON.stringify(make("1.0.0")));
  }
  write(cargoLockFile, cargoLock("9.9.9"));
  const cargoMismatch = run();
  assert.equal(cargoMismatch.status, 1, cargoLockFile);
  assert.ok(cargoMismatch.stderr.includes(`Version mismatch: ${cargoLockFile} `), cargoMismatch.stderr);
});

test("tracked examples distinguish literal dependencies from text and computed imports", t => {
  // Isolate the Git index as well as the working tree.
  const { cwd, write, run: runGuard } = createTree(t);
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith("GIT_")) delete env[key];
  const git = (...args) => execFileSync("git", args, { cwd, env });
  const run = () => runGuard(["--check-tracked-deps"], env);
  git("init", "-q");
  git("config", "core.autocrlf", "false");
  const files = ["main.tsx", "types.ts", "한글/index.ts", "static.ts", "other.tsx", "states.csv", "nodes.json"];
  for (const lang of ["ko", "en"]) {
    const dir = "examples/" + lang + "/";
    write(dir + "entry.tsx", `
      import "./static";
      import csv from "./states.csv?raw";
      import json from "./nodes.json?raw";
      export * from "./other.js";
      type T = typeof import('./types');
      void import(/* chunk */
        "./main");
      void import('./한글');
      void import(name);
      import "external";
    `);
    for (const file of files) write(dir + file, "export {};");
  }
  git("add", "-f", "examples");
  const ok = run();
  assert.equal(ok.status, 0, ok.stderr);
  git("update-index", "--force-remove", "--", ...files.map(file => "examples/ko/" + file));
  const missing = run();
  assert.equal(missing.status, 1);
  for (const spec of ["./main", "./types", "./한글", "./static", "./other.js", "./states.csv?raw", "./nodes.json?raw"]) {
    assert.ok(missing.stderr.includes('examples/ko/entry.tsx imports "' + spec + '"'), missing.stderr);
  }
  assert.doesNotMatch(missing.stderr, /examples\/en/);
  git("add", "-f", "examples");
  rmSync(path.join(cwd, "examples/ko/main.tsx"));
  const deleted = run();
  assert.equal(deleted.status, 1);
  assert.match(deleted.stderr, /ENOENT.*main\.tsx/);
  write("examples/ko/main.tsx", "export {};");
  write("examples/ko/entry.tsx", `
    // import "./comment"
    const text = 'export * from "./string"';
    const view = <div>import "./jsx"</div>;
    void import("./computed/" + name);
  `);
  const ignored = run();
  assert.equal(ignored.status, 0, ignored.stderr);
  write("examples/ko/entry.tsx", "import {");
  const invalid = run();
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /examples[\\/]ko[\\/]entry\.tsx/);
});

// Commits nothing: the guard reads the index, so staging a file is enough to track it.
function createTrackedTree(t) {
  const tree = createTree(t);
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith("GIT_")) delete env[key];
  const git = (...args) => execFileSync("git", args, { cwd: tree.cwd, env });
  git("init", "-q");
  git("config", "core.autocrlf", "false");
  return {
    write: tree.write,
    track: () => git("add", "-f", "."),
    untrack: (...files) => git("update-index", "--force-remove", "--", ...files),
    run: () => tree.run(["--check-tracked-deps"], env),
  };
}

function assertTracked(result) {
  assert.equal(result.status, 0, result.stderr);
}

function assertUntracked(result, expected) {
  assert.equal(result.status, 1, result.stdout);
  assert.deepEqual(violations(result).map(line => line.slice(4)).sort(), [...expected].sort());
}

const untrackedImport = (file, spec) => `Tracked file ${file} imports "${spec}" which is not tracked by git.`;

test("tracked scripts and sources outside examples must import tracked files", t => {
  const { write, track, untrack, run } = createTrackedTree(t);
  write("scripts/a.mjs", 'import "./b.mjs"; import "./typed.mjs";');
  write("src/a.ts", 'import "./b.js"; const cast = <T>(value: unknown) => <T>value;');
  write("packages/devtools-ui/src/a.tsx", 'import { B } from "./b.js"; export const view = <B />;');
  const targets = ["scripts/b.mjs", "scripts/typed.mts", "src/b.ts", "packages/devtools-ui/src/b.tsx"];
  for (const file of targets) write(file, "export {};");
  track();
  assertTracked(run());
  untrack(...targets);
  assertUntracked(run(), [
    untrackedImport("scripts/a.mjs", "./b.mjs"),
    untrackedImport("scripts/a.mjs", "./typed.mjs"),
    untrackedImport("src/a.ts", "./b.js"),
    untrackedImport("packages/devtools-ui/src/a.tsx", "./b.js"),
  ]);
});

test("imports of generated folders are not reported", t => {
  const { write, track, untrack, run } = createTrackedTree(t);
  write("tests/docs/a.test.ts", 'void import("./.generated/ko/a.js"); import "../../examples/.generated/b";');
  write("tests/types/package-consumer/a.ts", 'import "./.generated/c.js";');
  track();
  assertTracked(run());
  // An ignored folder that nothing generates is still missing from a fresh checkout.
  write(".gitignore", "plan/\n");
  write("plan/x.ts", "export {};");
  write("tests/docs/b.test.ts", 'import "../../plan/x.js";');
  track();
  untrack("plan/x.ts");
  assertUntracked(run(), [untrackedImport("tests/docs/b.test.ts", "../../plan/x.js")]);
});

test("package.json scripts must run tracked files", t => {
  const { write, track, untrack, run } = createTrackedTree(t);
  write("package.json", manifestWith({ scripts: {
    run: "npm run build && node scripts/x.mjs --check",
    types: "tsc -p tests/tsconfig.json --noEmit",
    glob: 'node --test "scripts/**/*.test.mjs"',
    built: "node ./dist/x.js",
  } }));
  write("packages/devtools-ui/package.json", manifestWith({ scripts: {
    dev: "vite --config vite.config.ts",
    shared: "node ../../scripts/x.mjs",
  } }));
  const targets = ["scripts/x.mjs", "tests/tsconfig.json", "packages/devtools-ui/vite.config.ts"];
  for (const file of targets) write(file, "");
  track();
  assertTracked(run());
  untrack(...targets);
  const untrackedScript = (file, name, target) => `Script "${name}" in ${file} uses "${target}" which is not tracked by git.`;
  assertUntracked(run(), [
    untrackedScript("package.json", "run", "scripts/x.mjs"),
    untrackedScript("package.json", "types", "tests/tsconfig.json"),
    untrackedScript("packages/devtools-ui/package.json", "dev", "vite.config.ts"),
    untrackedScript("packages/devtools-ui/package.json", "shared", "../../scripts/x.mjs"),
  ]);
});

test("published entries must have tracked sources", t => {
  const { write, track, untrack, run } = createTrackedTree(t);
  write("package.json", manifestWith({ exports: {
    "./x": { types: "./dist/x.d.ts", default: "./dist/x.js" },
    "./eslint": { types: "./rules.d.ts", import: "./rules.js" },
  } }));
  write("src/x.ts", "export {};");
  track();
  assertTracked(run());
  untrack("src/x.ts");
  assertUntracked(run(), ['Export "./x" in package.json is built from "src/x.ts" which is not tracked by git.']);
});

test("release check rejects a file: dependency in each publishable manifest and field", t => {
  const { write, run } = createTree(t);
  for (const file of publishableManifests) {
    for (const field of ["dependencies", "optionalDependencies", "peerDependencies"]) {
      write(file, manifestWith({ [field]: { "local-dep": "file:../x" } }));
      const rejected = run(["--forbid-file-deps"]);
      assert.equal(rejected.status, 1, `${file} ${field}`);
      const lines = violations(rejected);
      assert.equal(lines.length, 1, rejected.stderr);
      assertFileDependency(lines[0], file, field);
      write(file, manifestWith({ [field]: { "local-dep": "1.0.0" } }));
      assertAccepted(run(["--forbid-file-deps"]), `${file} ${field}`);
    }
    write(file, manifestWith({}));
  }
});

test("release check ignores local dependencies that are not published", t => {
  const { write, run } = createTree(t);
  const app = "packages/devtools-app/package.json";
  write(app, manifestWith({ dependencies: { behavon: "file:../.." } }));
  assertAccepted(run(["--forbid-file-deps"]), app);
  write(app, manifestWith({}));
  for (const file of publishableManifests) {
    write(file, manifestWith({ devDependencies: { "local-dep": "file:../x" } }));
    assertAccepted(run(["--forbid-file-deps"]), file);
    write(file, manifestWith({}));
  }
});

test("release check reports every file: dependency", t => {
  const { write, run } = createTree(t);
  const files = publishableManifests.slice(1);
  for (const file of files) write(file, manifestWith({ dependencies: { "local-dep": "file:../x" } }));
  const rejected = run(["--forbid-file-deps"]);
  assert.equal(rejected.status, 1);
  const lines = violations(rejected);
  assert.equal(lines.length, 2, rejected.stderr);
  files.forEach((file, index) => assertFileDependency(lines[index], file, "dependencies"));
});

test("version check alone allows file: dependencies", t => {
  const { write, run } = createTree(t);
  for (const file of publishableManifests) write(file, manifestWith({ dependencies: { "local-dep": "file:../x" } }));
  const accepted = run();
  assert.equal(accepted.status, 0, accepted.stderr);
  assert.doesNotMatch(accepted.stdout, /no file: dependencies/);
});

const lockWith = packages => JSON.stringify({ version: "1.0.0", packages: { "": { version: "1.0.0" }, ...packages } });
const registryLock = version => lockWith({
  "node_modules/behavon": { version, resolved: `https://registry.npmjs.org/behavon/-/behavon-${version}.tgz` },
});

test("version check compares the linked behavon version in DevTools locks", t => {
  const { write, run } = createTree(t);
  const linkedLock = version => lockWith({
    "../..": { version },
    "node_modules/behavon": { resolved: "../..", link: true },
  });
  for (const file of devtoolsLocks) {
    write(file, linkedLock("9.9.9"));
    assertLockMismatch(run(), file, "../..", "9.9.9");
    write(file, linkedLock("1.0.0"));
    const accepted = run();
    assert.equal(accepted.status, 0, accepted.stderr);
  }
});

test("release check accepts DevTools locks that resolve behavon from the registry", t => {
  const { write, run } = createTree(t);
  for (const name of ["mcp", "ui"]) {
    write(`packages/devtools-${name}/package.json`, manifestWith({ dependencies: { behavon: "1.0.0" } }));
    write(`packages/devtools-${name}/package-lock.json`, registryLock("1.0.0"));
  }
  assertAccepted(run(["--forbid-file-deps"]), "registry locks");
});

test("version check fails when a registry lock records another behavon version", t => {
  const { write, run } = createTree(t);
  for (const file of devtoolsLocks) {
    write(file, registryLock("9.9.9"));
    assertLockMismatch(run(), file, "node_modules/behavon", "9.9.9");
    write(file, registryLock("1.0.0"));
  }
});

test("version check fails when a DevTools lock records no behavon version", t => {
  const { write, run } = createTree(t);
  for (const file of devtoolsLocks) {
    for (const packages of [{}, { "node_modules/behavon": { resolved: "../..", link: true } }]) {
      write(file, lockWith(packages));
      assertLockMismatch(run(), file, "node_modules/behavon", "undefined");
    }
    write(file, registryLock("1.0.0"));
  }
});
