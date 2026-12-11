// Installs the packed behavon, behavon-devtools-ui, and behavon-devtools-mcp tarballs in an empty folder and runs the
// commands npm created there. Packs the current dist folders, so build the three packages first.
//
//   node scripts/verify-devtools-cli-install.mjs                the check
//   node scripts/verify-devtools-cli-install.mjs --self-check   also installs broken packages and expects each to fail
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isMainModulePath } from "./run-vitest.mjs";
import { verifyDevtoolsMcpCliProcess, verifyDevtoolsUiCliProcess } from "./verify-pack-artifacts.mjs";

const rootDir = fileURLToPath(new URL("..", import.meta.url));
const windows = process.platform === "win32";

// Any published behavon version other than the current one, for the dependency control.
const OTHER_BEHAVON_VERSION = "0.3.0";

const ROOT = { name: "behavon", dir: rootDir, built: ["dist/index.js", "dist/inspector.js"], build: "npm run build:lib" };
const UI = {
  name: "behavon-devtools-ui",
  dir: path.join(rootDir, "packages/devtools-ui"),
  built: ["dist/server/cli.js", "dist/client/index.html"],
  build: "npm --prefix packages/devtools-ui run build",
  cli: "dist/server/cli.js",
  args: ["--port", "0", "--json-ready", "--exit-on-stdin-eof"],
  verify: verifyDevtoolsUiCliProcess,
};
const MCP = {
  name: "behavon-devtools-mcp",
  dir: path.join(rootDir, "packages/devtools-mcp"),
  built: ["dist/cli.js"],
  build: "npm --prefix packages/devtools-mcp run build",
  cli: "dist/cli.js",
  args: ["--port", "0", "--no-bridge", "--json-ready", "--exit-on-stdin-eof"],
  verify: verifyDevtoolsMcpCliProcess,
};

function failure(code, message, cause) {
  return Object.assign(new Error(message, { cause }), { code });
}

function runNpm(args, cwd, extraEnv = {}) {
  const env = { ...process.env, ...extraEnv };
  // `npm publish --dry-run` passes this on. With it, pack and install report success without writing any file.
  for (const key of Object.keys(env)) {
    if (key.toLowerCase() === "npm_config_dry_run") delete env[key];
  }
  const cli = process.env.npm_execpath;
  const viaCmd = !cli && windows;
  return execFileSync(cli ? process.execPath : viaCmd ? "cmd.exe" : "npm",
    [...(cli ? [cli] : viaCmd ? ["/d", "/c", "npm"] : []), ...args],
    { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 });
}

function readJson(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}

function pack(packageDir, destination) {
  mkdirSync(destination, { recursive: true });
  const { name, version } = readJson(path.join(packageDir, "package.json"));
  try {
    // The destination goes through the environment because cmd.exe would split a path that contains spaces.
    runNpm(["pack", "--ignore-scripts"], packageDir, { npm_config_pack_destination: destination });
  } catch (err) {
    throw failure("PACK_FAILED", `[pack] npm pack failed for ${name}.\n${err.stderr ?? ""}`, err);
  }
  const tarball = path.join(destination, `${name}-${version}.tgz`);
  if (!existsSync(tarball)) throw failure("PACK_FAILED", `[pack] npm pack wrote no ${tarball}`);
  return tarball;
}

// Replaces a local `file:` dependency on behavon with the packed version. A dependency that already names a version
// stays, so that a wrong one is found after installation.
export function resolveLocalDependency(manifest, rootVersion) {
  if (!manifest.dependencies?.behavon?.startsWith("file:")) return manifest;
  return { ...manifest, dependencies: { ...manifest.dependencies, behavon: rootVersion } };
}

// Repacks a tarball after editing package.json in an extracted copy. The repository manifest is not touched.
function repack(tarball, workDir, edit) {
  const original = path.join(workDir, "original.tgz");
  mkdirSync(workDir, { recursive: true });
  copyFileSync(tarball, original);
  // Relative path: GNU tar reads "C:" as a host name.
  execFileSync("tar", ["-xzf", "original.tgz"], { cwd: workDir, stdio: ["ignore", "pipe", "pipe"] });
  const manifestPath = path.join(workDir, "package/package.json");
  writeFileSync(manifestPath, JSON.stringify(edit(readJson(manifestPath)), null, 2) + "\n");
  return pack(path.join(workDir, "package"), path.join(workDir, "out"));
}

// Installs { package name: tarball } together, as a user who installs the published packages would.
function install(consumerDir, tarballs) {
  mkdirSync(consumerDir, { recursive: true });
  writeFileSync(path.join(consumerDir, "package.json"), '{"private":true}\n');
  const files = Object.entries(tarballs).map(([name, tarball]) => {
    copyFileSync(tarball, path.join(consumerDir, name + ".tgz"));
    return `./${name}.tgz`;
  });
  try {
    runNpm(["install", "--prefer-offline", "--ignore-scripts", "--no-audit", "--no-fund", ...files], consumerDir);
  } catch (err) {
    throw failure("INSTALL_FAILED",
      "[install] npm install failed, so no CLI was run. Check the registry connection and the external dependencies first.\n" +
        (err.stderr ?? ""), err);
  }
}

// Every named package must come from its tarball, and behavon must be installed once, as a copy and not a link.
export function checkInstalledSources(consumerDir, tarballs) {
  const fail = (message) => {
    throw failure("WRONG_SOURCE", `[install] ${message}`);
  };
  const lockPath = path.join(consumerDir, "node_modules/.package-lock.json");
  if (!existsSync(lockPath)) fail("npm install reported success but wrote no node_modules/.package-lock.json");
  const { packages } = readJson(lockPath);
  const copies = Object.keys(packages).filter((key) => key === "node_modules/behavon" || key.endsWith("/node_modules/behavon"));
  if (copies.length !== 1) {
    fail(`Expected one installed behavon, got: ${copies.map((key) => `${key} (${packages[key].version ?? "link"})`).join(", ") || "none"}`);
  }
  for (const [name, tarball] of Object.entries(tarballs)) {
    const entry = packages[`node_modules/${name}`];
    if (entry === undefined) fail(`${name} is not installed at the top level`);
    if (entry.link || lstatSync(path.join(consumerDir, "node_modules", name)).isSymbolicLink()) {
      fail(`${name} is installed as a link`);
    }
    const expected = "sha512-" + createHash("sha512").update(readFileSync(tarball)).digest("base64");
    if (entry.integrity !== expected) fail(`${name} was not installed from the packed tarball (integrity ${entry.integrity})`);
  }
}

function commandPath(consumerDir, name) {
  return path.join(consumerDir, "node_modules", ".bin", windows ? name + ".cmd" : name);
}

function spawnCommand(file, args, env) {
  const options = { env, stdio: ["pipe", "pipe", "pipe"] };
  if (!windows) return spawn(file, args, options);
  // Node cannot spawn a .cmd file directly.
  const child = spawn("cmd.exe", ["/d", "/s", "/c", `""${file}" ${args.join(" ")}"`], { ...options, windowsVerbatimArguments: true });
  // Killing cmd.exe alone would leave the CLI running.
  child.kill = () => {
    if (child.pid === undefined || child.exitCode !== null) return false;
    try {
      execFileSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
      return true;
    } catch {
      return false; // Already exited.
    }
  };
  return child;
}

// Runs the command in node_modules/.bin by its absolute path. npx would hide a wrong bin name: it falls back to the
// only bin of the package, and it also finds commands in parent folders and global installs.
export async function runInstalledCommand(consumerDir, { name, args, verify }, options = {}) {
  const file = commandPath(consumerDir, name);
  try {
    await verify({
      onSuccess: () => console.log(`[cli:install] ${name}: OK`),
      ...options,
      spawnProcess: () =>
        spawnCommand(file, args, { ...process.env, BEHAVON_DEVTOOLS_CONFIG_DIR: path.join(consumerDir, "devtools-config") }),
    });
  } catch (err) {
    if (!existsSync(file)) {
      const binDir = path.dirname(file);
      const found = existsSync(binDir) ? readdirSync(binDir).filter((entry) => entry.startsWith("behavon")) : [];
      throw failure("COMMAND_MISSING",
        `[cli] npm created no ${name} command. Check the bin name and path in its package.json. behavon commands found: ${found.join(", ") || "none"}`, err);
    }
    throw failure("CLI_FAILED", `[cli] The installed ${name} command failed: ${err.message}`, err);
  }
}

async function expectFailure(label, code, run) {
  let error;
  try {
    await run();
  } catch (err) {
    error = err;
  }
  if (error === undefined) throw new Error(`[self-check] ${label}: expected ${code}, but the check passed`);
  if (error.code !== code) throw new Error(`[self-check] ${label}: expected ${code}, got: ${error.message}`, { cause: error });
  console.log(`[self-check] ${label}: rejected (${code})`);
}

async function selfCheck(workDir, tarballs) {
  // One installation covers both bin mistakes. npm accepts them without an error or a warning.
  const badBin = {
    ...tarballs,
    [UI.name]: repack(tarballs[UI.name], path.join(workDir, "bad-name"), (manifest) => ({
      ...manifest, bin: { "behavon-devtool-ui": manifest.bin[UI.name] },
    })),
    [MCP.name]: repack(tarballs[MCP.name], path.join(workDir, "bad-path"), (manifest) => ({
      ...manifest, bin: { [MCP.name]: "./dist/missing/cli.js" },
    })),
  };
  const badBinDir = path.join(workDir, "bad-bin-consumer");
  install(badBinDir, badBin);
  checkInstalledSources(badBinDir, badBin);
  for (const [label, target] of [["wrong bin name", UI], ["wrong bin path", MCP]]) {
    assert(existsSync(path.join(badBinDir, "node_modules", target.name, target.cli)), `${target.name} CLI file is missing`);
    await expectFailure(label, "COMMAND_MISSING", () => runInstalledCommand(badBinDir, target));
  }

  const badDependency = {
    [ROOT.name]: tarballs[ROOT.name],
    [UI.name]: repack(tarballs[UI.name], path.join(workDir, "bad-dependency"), (manifest) => ({
      ...manifest, dependencies: { ...manifest.dependencies, behavon: OTHER_BEHAVON_VERSION },
    })),
  };
  const badDependencyDir = path.join(workDir, "bad-dependency-consumer");
  install(badDependencyDir, badDependency);
  await expectFailure(`behavon ${OTHER_BEHAVON_VERSION} dependency`, "WRONG_SOURCE", () =>
    checkInstalledSources(badDependencyDir, badDependency));
}

async function main(withSelfCheck) {
  for (const target of [ROOT, UI, MCP]) {
    for (const file of target.built) {
      if (!existsSync(path.join(target.dir, file))) {
        throw new Error(`Missing ${path.join(target.dir, file)}. Build it first: ${target.build}`);
      }
    }
  }
  const workDir = mkdtempSync(path.join(tmpdir(), "behavon-cli-install-"));
  try {
    const { version } = readJson(path.join(rootDir, "package.json"));
    const tarballs = { [ROOT.name]: pack(ROOT.dir, path.join(workDir, "packed")) };
    for (const { name, dir } of [UI, MCP]) {
      const packed = pack(dir, path.join(workDir, "packed"));
      tarballs[name] = repack(packed, path.join(workDir, name), (manifest) => resolveLocalDependency(manifest, version));
    }
    const consumerDir = path.join(workDir, "consumer");
    install(consumerDir, tarballs);
    checkInstalledSources(consumerDir, tarballs);
    for (const target of [UI, MCP]) await runInstalledCommand(consumerDir, target);
    if (withSelfCheck) await selfCheck(workDir, tarballs);
  } finally {
    try {
      // Windows can hold files for a moment after a process exits.
      rmSync(workDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    } catch (err) {
      console.warn(`[cli:install] Could not remove ${workDir}: ${err.message}`);
    }
  }
}

if (isMainModulePath(process.argv[1], import.meta.url)) {
  const args = process.argv.slice(2);
  const unknown = args.filter((arg) => arg !== "--self-check");
  if (unknown.length > 0) throw new Error(`Unknown argument: ${unknown.join(" ")}`);
  await main(args.includes("--self-check"));
}
