import { execFileSync } from "node:child_process";
import {
  closeSync,
  cpSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = fileURLToPath(new URL("..", import.meta.url));
const viteBin = fileURLToPath(new URL("../node_modules/vite/bin/vite.js", import.meta.url));
const tscBin = fileURLToPath(new URL("../node_modules/typescript/bin/tsc", import.meta.url));
const distDir = path.join(rootDir, "dist");
const lockFile = path.join(rootDir, ".dist-build.lock");

function runNode(scriptPath, args, extraEnv = {}) {
  execFileSync(process.execPath, [scriptPath, ...args], {
    cwd: rootDir,
    stdio: "inherit",
    env: { ...process.env, ...extraEnv },
  });
}

function acquireLock(timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs;
  while (true) {
    try {
      const fd = openSync(lockFile, "wx");
      writeFileSync(fd, JSON.stringify({ pid: process.pid, startedAt: Date.now() }));
      closeSync(fd);
      return;
    } catch (error) {
      if (error && error.code !== "EEXIST") throw error;
      // Clear stale locks older than 5 minutes or owned by a dead process.
      try {
        const raw = readFileSync(lockFile, "utf8");
        const parsed = JSON.parse(raw);
        const ageMs = Date.now() - (Number(parsed?.startedAt) || 0);
        let alive = true;
        if (typeof parsed?.pid === "number") {
          try {
            process.kill(parsed.pid, 0);
          } catch {
            alive = false;
          }
        }
        if (!alive || ageMs > 5 * 60_000) {
          unlinkSync(lockFile);
          continue;
        }
      } catch {
        // Lock disappeared or is being written; retry.
      }
      if (Date.now() >= deadline) {
        throw new Error(`Timed out waiting for build lock: ${lockFile}`);
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
  }
}

function releaseLock() {
  try {
    unlinkSync(lockFile);
  } catch {
    // Ignore if already removed.
  }
}

function listFilesRelative(dir, base = dir) {
  const result = [];
  if (!existsSync(dir)) return result;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      result.push(...listFilesRelative(full, base));
    } else if (entry.isFile()) {
      result.push(path.relative(base, full));
    }
  }
  return result;
}

function syncStagingToDist(stagingDir) {
  mkdirSync(distDir, { recursive: true });
  const stagedFiles = new Set(listFilesRelative(stagingDir));
  // Overwrite/add all staged files without ever emptying dist/ first.
  for (const rel of stagedFiles) {
    const src = path.join(stagingDir, rel);
    const dst = path.join(distDir, rel);
    mkdirSync(path.dirname(dst), { recursive: true });
    cpSync(src, dst, { force: true });
  }
  // Remove stale files from dist/ that are no longer produced by the build.
  for (const rel of listFilesRelative(distDir)) {
    if (!stagedFiles.has(rel)) {
      const dst = path.join(distDir, rel);
      try {
        if (statSync(dst).isFile()) unlinkSync(dst);
      } catch {
        // Ignore concurrent removal.
      }
    }
  }
}

const stagingName = `.dist-staging-${process.pid}-${Date.now()}`;
const stagingDir = path.join(rootDir, stagingName);

acquireLock();
try {
  mkdirSync(stagingDir, { recursive: true });
  runNode(viteBin, ["build", "--config", "vite.lib.config.ts"], {
    BEHAVON_BUILD_MODE: "default",
    BEHAVON_OUT_DIR: stagingName,
  });
  runNode(viteBin, ["build", "--config", "vite.lib.config.ts"], {
    BEHAVON_BUILD_MODE: "prod",
    BEHAVON_OUT_DIR: stagingName,
  });
  runNode(viteBin, ["build", "--config", "vite.lib.config.ts"], {
    BEHAVON_BUILD_MODE: "dev",
    BEHAVON_OUT_DIR: stagingName,
  });
  runNode(viteBin, ["build", "--config", "vite.lib.config.ts"], {
    BEHAVON_BUILD_MODE: "qa",
    BEHAVON_OUT_DIR: stagingName,
  });
  runNode(tscBin, ["-p", "tsconfig.build.json", "--outDir", stagingName]);
  rmSync(path.join(stagingDir, "internal", "machine"), { recursive: true, force: true });
  syncStagingToDist(stagingDir);
} finally {
  rmSync(stagingDir, { recursive: true, force: true });
  releaseLock();
}
