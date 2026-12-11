import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = fileURLToPath(new URL("..", import.meta.url));
const args = new Set(process.argv.slice(2));
const forbidFileDeps = args.has("--forbid-file-deps");
const checkTrackedDeps = args.has("--check-tracked-deps");

function readJson(relPath) {
  return JSON.parse(readFileSync(path.join(rootDir, relPath), "utf8"));
}

function readCargoVersion(relPath) {
  const text = readFileSync(path.join(rootDir, relPath), "utf8");
  const match = /^\[package\][\s\S]*?^version\s*=\s*"([^"]+)"/m.exec(text);
  if (!match) {
    throw new Error(`Could not find [package] version in ${relPath}`);
  }
  return match[1];
}

// Reads only the version of the named crate's [[package]] block, not other crates' versions.
function readCargoLockVersion(relPath, crateName) {
  const text = readFileSync(path.join(rootDir, relPath), "utf8");
  for (const block of text.split(/^\[\[package\]\]\s*$/m).slice(1)) {
    const name = /^name\s*=\s*"([^"]+)"/m.exec(block)?.[1];
    if (name !== crateName) continue;
    const version = /^version\s*=\s*"([^"]+)"/m.exec(block)?.[1];
    if (version === undefined) break;
    return version;
  }
  throw new Error(`Could not find [[package]] name = "${crateName}" version in ${relPath}`);
}

const errors = [];

// 1. Version synchronization across all 4 packages + Tauri config + Cargo.toml
const versionSources = [
  { file: "package.json", version: readJson("package.json").version },
  { file: "packages/devtools-mcp/package.json", version: readJson("packages/devtools-mcp/package.json").version },
  { file: "packages/devtools-ui/package.json", version: readJson("packages/devtools-ui/package.json").version },
  { file: "packages/devtools-app/package.json", version: readJson("packages/devtools-app/package.json").version },
  { file: "packages/devtools-app/src-tauri/tauri.conf.json", version: readJson("packages/devtools-app/src-tauri/tauri.conf.json").version },
  { file: "packages/devtools-app/src-tauri/Cargo.toml", version: readCargoVersion("packages/devtools-app/src-tauri/Cargo.toml") },
];

// npm lock files record the same versions; a stale lock ships a mismatched release.
const lockVersionFields = [
  { file: "package-lock.json", fields: [["version"], ["packages", ""]] },
  { file: "examples/package-lock.json", fields: [["packages", ".."]] },
  ...["mcp", "ui", "app"].map((name) => ({
    file: `packages/devtools-${name}/package-lock.json`,
    fields: [["version"], ["packages", ""], ["packages", "../.."]],
  })),
];
// A linked behavon ("file:../..") records its version under "../..". Once the dependency
// is switched to the published package, only "node_modules/behavon" carries the version.
function resolveLockKey(lock, key) {
  return key === "../.." && lock.packages?.[key] === undefined ? "node_modules/behavon" : key;
}
const lockVersionSources = [];
for (const { file, fields } of lockVersionFields) {
  const lock = readJson(file);
  for (const [name, declaredKey] of fields) {
    const key = declaredKey === undefined ? undefined : resolveLockKey(lock, declaredKey);
    const version = key === undefined ? lock[name] : lock[name]?.[key]?.version;
    const label = key === undefined ? name : `${name}["${key}"].version`;
    lockVersionSources.push({ file: `${file} ${label}`, version });
  }
}
const cargoLockFile = "packages/devtools-app/src-tauri/Cargo.lock";
lockVersionSources.push({
  file: `${cargoLockFile} behavon-devtools-app version`,
  version: readCargoLockVersion(cargoLockFile, "behavon-devtools-app"),
});

const expectedVersion = versionSources[0].version;
for (const entry of [...versionSources, ...lockVersionSources]) {
  if (entry.version !== expectedVersion) {
    errors.push(`Version mismatch: ${entry.file} has "${entry.version}", expected "${expectedVersion}" (from package.json)`);
  }
}

// 2. Forbid file: dependencies in publishable packages (used in prepublishOnly / release gate)
if (forbidFileDeps) {
  const publishablePackages = [
    "package.json",
    "packages/devtools-mcp/package.json",
    "packages/devtools-ui/package.json",
  ];
  for (const relPath of publishablePackages) {
    const pkg = readJson(relPath);
    for (const field of ["dependencies", "optionalDependencies", "peerDependencies"]) {
      const deps = pkg[field];
      if (!deps || typeof deps !== "object") continue;
      for (const [depName, depSpec] of Object.entries(deps)) {
        if (typeof depSpec === "string" && depSpec.startsWith("file:")) {
          errors.push(
            `Publishable package ${relPath} has local file dependency "${depName}": "${depSpec}" in ${field}. Replace with a published version before publishing.`,
          );
        }
      }
    }
  }
}

// 3. Optional check: tracked files should not depend on untracked files. It covers relative
// string-literal imports, files that package.json scripts run, and sources of the root exports.
if (checkTrackedDeps) {
  const { parseSync, traverse } = await import("@babel/core");
  const tracked = new Set(
    execFileSync("git", ["ls-files", "-z"], { cwd: rootDir, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
      .split("\0")
      .filter(Boolean),
  );
  // Scripts write these folders before anything imports them. Other ignored paths are not
  // skipped: a fresh checkout does not have them either.
  const generatedDirs = ["examples/.generated/", "tests/docs/.generated/", "tests/types/package-consumer/.generated/"];
  for (const relPath of tracked) {
    const extension = /\.([cm]?[jt]s|[jt]sx)$/.exec(relPath)?.[1];
    if (extension === undefined) continue;
    const full = path.join(rootDir, relPath);
    const content = readFileSync(full, "utf8");
    const ast = parseSync(content, {
      filename: full, configFile: false, babelrc: false,
      parserOpts: {
        createImportExpressions: true,
        plugins: [...(extension.includes("t") ? ["typescript"] : []), ...(extension.endsWith("x") ? ["jsx"] : [])],
      },
    });
    const dir = path.posix.dirname(relPath);
    function check(source) {
      if (source?.type !== "StringLiteral" || !source.value.startsWith(".")) return;
      const spec = source.value;
      // Vite's ?raw resolves the asset itself, including its extension.
      const raw = spec.endsWith("?raw");
      const base = path.posix.join(dir, raw ? spec.slice(0, -4) : spec);
      if (generatedDirs.some((generated) => base.startsWith(generated))) return;
      const baseNoJs = base.endsWith(".js") ? base.slice(0, -3) : base;
      const candidates = raw ? [base] : [
        base,
        `${baseNoJs}.ts`,
        `${baseNoJs}.tsx`,
        base.replace(/\.([cm])js$/, ".$1ts"),
        `${base}.ts`,
        `${base}.tsx`,
        `${base}.js`,
        `${base}/index.ts`,
        `${base}/index.tsx`,
      ];
      if (!candidates.some((c) => tracked.has(c))) {
        errors.push(`Tracked file ${relPath} imports "${spec}" which is not tracked by git.`);
      }
    }
    traverse(ast, {
      noScope: true,
      "ImportDeclaration|ExportNamedDeclaration|ExportAllDeclaration|ImportExpression"({ node }) {
        check(node.source);
      },
      TSImportType({ node }) { check(node.argument); },
      TSExternalModuleReference({ node }) { check(node.expression); },
    });
  }

  for (const relPath of tracked) {
    if (path.posix.basename(relPath) !== "package.json") continue;
    for (const [name, command] of Object.entries(readJson(relPath).scripts ?? {})) {
      // A file name directly after node, -p or --config. Globs and folders do not match.
      for (const [, target] of command.matchAll(/(?:^|\s)(?:node|-p|--config)\s+([\w@./-]+\.\w+)(?=\s|$)/g)) {
        if (path.posix.normalize(target).startsWith("dist/")) continue; // build output
        if (!tracked.has(path.posix.join(path.posix.dirname(relPath), target))) {
          errors.push(`Script "${name}" in ${relPath} uses "${target}" which is not tracked by git.`);
        }
      }
    }
  }

  for (const [name, conditions] of Object.entries(readJson("package.json").exports ?? {})) {
    const entry = /^\.\/dist\/(.+)\.d\.ts$/.exec(conditions.types)?.[1];
    if (entry !== undefined && !tracked.has(`src/${entry}.ts`)) {
      errors.push(`Export "${name}" in package.json is built from "src/${entry}.ts" which is not tracked by git.`);
    }
  }
}

if (errors.length > 0) {
  console.error("Release guard check failed:");
  for (const err of errors) console.error(`  - ${err}`);
  process.exit(1);
}

console.log(
  `Release guard passed: all ${versionSources.length} version manifests and ${lockVersionSources.length - 1} npm lock version fields and the Cargo.lock app version match (${expectedVersion})` +
  (forbidFileDeps ? ", no file: dependencies in publishable packages" : "") +
  (checkTrackedDeps ? ", relative string-literal imports, package.json script files and export sources are tracked" : ""),
);
