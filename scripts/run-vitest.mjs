import { spawn } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function normalizeWindowsDriveLetter(targetPath, platform = process.platform) {
  if (platform !== "win32" || typeof targetPath !== "string") {
    return targetPath;
  }
  return targetPath.replace(/^([a-z]):(?=[\\/])/, (_, drive) => `${drive.toUpperCase()}:`);
}

export function resolveVitestCliPath(cwd = process.cwd(), platform = process.platform) {
  const normalizedCwd = normalizeWindowsDriveLetter(cwd, platform);
  const directPath = path.resolve(normalizedCwd, "node_modules", "vitest", "vitest.mjs");
  if (existsSync(directPath)) {
    return normalizeWindowsDriveLetter(directPath, platform);
  }
  const req = createRequire(path.join(normalizedCwd, "package.json"));
  const pkgPath = req.resolve("vitest/package.json");
  return normalizeWindowsDriveLetter(path.resolve(path.dirname(pkgPath), "vitest.mjs"), platform);
}

function realPathOrResolved(targetPath) {
  const resolved = path.resolve(targetPath);
  try {
    return realpathSync(resolved);
  } catch {
    return resolved;
  }
}

// argv[1] keeps a junction or symlink path while import.meta.url is the real path.
// Resolve both sides so --preserve-symlinks-main (link path on both sides) still matches.
export function isMainModulePath(argvPath, moduleUrl) {
  return (
    typeof argvPath === "string" &&
    normalizeWindowsDriveLetter(realPathOrResolved(argvPath)) ===
      normalizeWindowsDriveLetter(realPathOrResolved(fileURLToPath(moduleUrl)))
  );
}

if (isMainModulePath(process.argv[1], import.meta.url)) {
  const rawArgs = process.argv.slice(2);
  const qaMode = rawArgs.includes("--qa");
  const vitestArgs = qaMode ? rawArgs.filter((arg) => arg !== "--qa") : rawArgs;
  const normalizedCwd = normalizeWindowsDriveLetter(process.cwd());
  const cliPath = resolveVitestCliPath(normalizedCwd);
  const child = spawn(process.execPath, [cliPath, ...vitestArgs], {
    cwd: normalizedCwd,
    stdio: "inherit",
    env: qaMode ? { ...process.env, BEHAVON_TEST_QA: "1" } : process.env,
  });

  child.on("error", (err) => {
    console.error(err);
    process.exit(1);
  });

  child.on("exit", (code, signal) => {
    if (signal) {
      process.kill(process.pid, signal);
      return;
    }
    process.exit(code ?? 1);
  });
}
