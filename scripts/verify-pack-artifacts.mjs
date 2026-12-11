import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isMainModulePath } from "./run-vitest.mjs";

const rootDir = fileURLToPath(new URL("..", import.meta.url));

// The CLIs keep a block list, a connection log, and peer keys in the config folder. Run them against a
// temporary one so the check never writes to the user's real folder.
async function withIsolatedConfigDir(run) {
  const dir = mkdtempSync(path.join(tmpdir(), "behavon-verify-pack-cfg-"));
  try {
    await run({ ...process.env, BEHAVON_DEVTOOLS_CONFIG_DIR: dir });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function runPackDryRun(pkgDir) {
  const npmExecPath = process.env.npm_execpath;
  const raw = npmExecPath
    ? execFileSync(process.execPath, [npmExecPath, "pack", "--dry-run", "--json"], {
        cwd: pkgDir,
        encoding: "utf8",
      })
    : execFileSync(process.platform === "win32" ? "cmd.exe" : "npm", process.platform === "win32" ? ["/c", "npm", "pack", "--dry-run", "--json"] : ["pack", "--dry-run", "--json"], {
        cwd: pkgDir,
        encoding: "utf8",
      });
  const parsed = JSON.parse(raw);
  const entry = Array.isArray(parsed) ? parsed[0] : parsed;
  return new Set((entry.files ?? []).map((f) => f.path.replaceAll("\\", "/")));
}

const RELATIVE_SPECIFIER_PATTERN = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["'](\.{1,2}\/[^"']+)["']/g;

// Follows relative imports from the entry declaration files (and from the declarations they import) and returns
// every declaration file the entries need, as package-relative paths such as "dist/internal/rules.d.ts".
// Throws when a relative import resolves to no declaration file on disk.
export function collectReferencedDeclarations(pkgDir, entryPaths) {
  const found = new Set();
  const pending = [...entryPaths];
  while (pending.length > 0) {
    const relPath = pending.pop();
    if (found.has(relPath)) continue;
    found.add(relPath);
    const source = readFileSync(path.join(pkgDir, relPath), "utf8");
    for (const match of source.matchAll(RELATIVE_SPECIFIER_PATTERN)) {
      const target = resolveDeclarationSpecifier(pkgDir, relPath, match[1]);
      if (target === undefined) {
        throw new Error(`${relPath} imports ${match[1]}, which resolves to no declaration file`);
      }
      if (!found.has(target)) pending.push(target);
    }
  }
  return found;
}

function resolveDeclarationSpecifier(pkgDir, fromRelPath, specifier) {
  const base = path.posix.join(path.posix.dirname(fromRelPath), specifier);
  const stem = base.replace(/\.(?:d\.ts|ts|js|mjs|cjs)$/, "");
  const candidates = [`${stem}.d.ts`, `${base}/index.d.ts`];
  return candidates.find((candidate) => existsSync(path.join(pkgDir, candidate)));
}

const ROOT_DECLARATION_ENTRIES = ["dist/index.d.ts", "dist/inspector.d.ts", "dist/time.d.ts", "dist/testing.d.ts"];

function assertPackContents(label, pkgDir, requiredPaths, forbiddenPrefixes) {
  const files = runPackDryRun(pkgDir);
  for (const req of requiredPaths) {
    if (!files.has(req)) {
      throw new Error(`[${label}] Missing required file in npm pack tarball: ${req}`);
    }
  }
  for (const file of files) {
    if (file.endsWith(".js.map") && (file.startsWith("dist/prod/") || file.startsWith("dist/client/"))) {
      throw new Error("Unexpected release source map: " + file);
    }
    for (const prefix of forbiddenPrefixes) {
      if (file.startsWith(prefix)) {
        throw new Error(`[${label}] Forbidden file included in npm pack tarball: ${file}`);
      }
    }
  }
  console.log(`[pack:verify] ${label}: OK (${files.size} files)`);
}

export async function verifyDevtoolsUiCliProcess(options = {}) {
  const {
    spawnProcess,
    fetchImpl = fetch,
    timeoutMs = 15_000,
    onSuccess = () => console.log("[cli:verify] behavon-devtools-ui dist/server/cli.js: OK"),
  } = options;

  await new Promise((resolve, reject) => {
    const child = spawnProcess();
    let stdoutLog = "";
    let pendingLine = "";
    let stderr = "";
    let settled = false;
    let readyReceived = false;
    let htmlVerified = false;
    let stdinClosed = false;

    const fail = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        child.kill();
      } catch {
        // Ignore if already exited.
      }
      reject(err);
    };

    const timer = setTimeout(() => {
      fail(new Error(`devtools-ui CLI bin timed out. stdout=${stdoutLog} stderr=${stderr}`));
    }, timeoutMs);

    const handleCompleteLine = async (rawLine) => {
      const line = rawLine.replace(/\r$/, "");
      if (line.length === 0 || !line.startsWith("{")) return;
      if (readyReceived || settled) return;
      let ready;
      try {
        ready = JSON.parse(line);
      } catch (err) {
        fail(err);
        return;
      }
      if (typeof ready?.httpUrl !== "string" && typeof ready?.url !== "string" && typeof ready?.port !== "number") return;
      readyReceived = true;
      try {
        const url = typeof ready.httpUrl === "string"
          ? ready.httpUrl
          : typeof ready.url === "string"
            ? ready.url
            : `http://127.0.0.1:${ready.port}`;
        const res = await fetchImpl(url);
        if (!res.ok) {
          throw new Error(`Expected 200 from ${url}, got ${res.status}`);
        }
        const html = await res.text();
        if (!html.includes("<!doctype html") && !html.includes("<!DOCTYPE html")) {
          throw new Error(`Expected HTML index from ${url}`);
        }
        if (settled) return;
        htmlVerified = true;
        // Close stdin to verify --exit-on-stdin-eof
        stdinClosed = true;
        child.stdin.end();
      } catch (err) {
        fail(err);
      }
    };

    child.stdout.on("data", (chunk) => {
      if (settled) return;
      const text = chunk.toString("utf8");
      stdoutLog += text;
      pendingLine += text;
      const parts = pendingLine.split("\n");
      pendingLine = parts.pop() ?? "";
      for (const line of parts) {
        void handleCompleteLine(line);
      }
    });

    child.stdout.on("end", () => {
      if (settled || pendingLine.length === 0) return;
      const trailing = pendingLine;
      pendingLine = "";
      void handleCompleteLine(trailing);
    });

    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
    });

    child.on("error", (err) => {
      fail(err);
    });

    child.on("exit", (code) => {
      if (settled) return;
      if (code !== 0) {
        fail(new Error(`devtools-ui CLI bin exited with code ${code}. stderr=${stderr}`));
        return;
      }
      if (!readyReceived) {
        fail(new Error(`devtools-ui CLI bin exited with code 0 before emitting ready JSON. stdout=${stdoutLog} stderr=${stderr}`));
        return;
      }
      if (!htmlVerified) {
        fail(new Error(`devtools-ui CLI bin exited with code 0 before HTML response was verified. stdout=${stdoutLog} stderr=${stderr}`));
        return;
      }
      if (!stdinClosed) {
        fail(new Error(`devtools-ui CLI bin exited with code 0 before stdin EOF shutdown was requested. stdout=${stdoutLog} stderr=${stderr}`));
        return;
      }
      settled = true;
      clearTimeout(timer);
      onSuccess();
      resolve();
    });
  });
}

async function verifyDevtoolsUiCliBin() {
  const cliPath = path.join(rootDir, "packages/devtools-ui/dist/server/cli.js");
  if (!existsSync(cliPath)) {
    throw new Error(`Missing built CLI bin: ${cliPath}`);
  }
  const firstLine = readFileSync(cliPath, "utf8").split(/\r?\n/, 1)[0];
  if (!firstLine.startsWith("#!/usr/bin/env node")) {
    throw new Error(`Expected shebang in ${cliPath}, got: ${firstLine}`);
  }

  await withIsolatedConfigDir((env) =>
    verifyDevtoolsUiCliProcess({
      spawnProcess: () =>
        spawn(
          process.execPath,
          [cliPath, "--port", "0", "--json-ready", "--exit-on-stdin-eof"],
          { stdio: ["pipe", "pipe", "pipe"], env },
        ),
    }),
  );
}

export async function verifyDevtoolsMcpCliProcess(options = {}) {
  const {
    spawnProcess,
    fetchImpl = fetch,
    timeoutMs = 15_000,
    onSuccess = () => console.log("[cli:verify] behavon-devtools-mcp dist/cli.js: OK"),
  } = options;

  await new Promise((resolve, reject) => {
    const child = spawnProcess();
    let stdoutLog = "";
    let pendingLine = "";
    let stderr = "";
    let settled = false;
    let readyReceived = false;
    let endpointVerified = false;
    let stdinClosed = false;

    const fail = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        child.kill();
      } catch {
        // Ignore if already exited.
      }
      reject(err);
    };

    const timer = setTimeout(() => {
      fail(new Error(`devtools-mcp CLI bin timed out. stdout=${stdoutLog} stderr=${stderr}`));
    }, timeoutMs);

    const handleCompleteLine = async (rawLine) => {
      const line = rawLine.replace(/\r$/, "");
      if (line.length === 0 || !line.startsWith("{")) return;
      if (readyReceived || settled) return;
      let ready;
      try {
        ready = JSON.parse(line);
      } catch (err) {
        fail(err);
        return;
      }
      const targetUrl =
        typeof ready?.httpUrl === "string"
          ? ready.httpUrl
          : typeof ready?.port === "number"
            ? `http://127.0.0.1:${ready.port}/mcp`
            : undefined;
      if (targetUrl === undefined || typeof ready?.token !== "string" || ready.token.length === 0) {
        return;
      }
      readyReceived = true;
      try {
        const res = await fetchImpl(targetUrl, { method: "GET" });
        if (res.status !== 401) {
          throw new Error(`Expected 401 from unauthenticated ${targetUrl}, got ${res.status}`);
        }
        if (settled) return;
        endpointVerified = true;
        stdinClosed = true;
        child.stdin.end();
      } catch (err) {
        fail(err);
      }
    };

    child.stdout.on("data", (chunk) => {
      if (settled) return;
      const text = chunk.toString("utf8");
      stdoutLog += text;
      pendingLine += text;
      const parts = pendingLine.split("\n");
      pendingLine = parts.pop() ?? "";
      for (const line of parts) {
        void handleCompleteLine(line);
      }
    });

    child.stdout.on("end", () => {
      if (settled || pendingLine.length === 0) return;
      const trailing = pendingLine;
      pendingLine = "";
      void handleCompleteLine(trailing);
    });

    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
    });

    child.on("error", (err) => {
      fail(err);
    });

    child.on("exit", (code) => {
      if (settled) return;
      if (code !== 0) {
        fail(new Error(`devtools-mcp CLI bin exited with code ${code}. stderr=${stderr}`));
        return;
      }
      if (!readyReceived) {
        fail(new Error(`devtools-mcp CLI bin exited with code 0 before emitting ready JSON. stdout=${stdoutLog} stderr=${stderr}`));
        return;
      }
      if (!endpointVerified) {
        fail(new Error(`devtools-mcp CLI bin exited with code 0 before HTTP endpoint was verified. stdout=${stdoutLog} stderr=${stderr}`));
        return;
      }
      if (!stdinClosed) {
        fail(new Error(`devtools-mcp CLI bin exited with code 0 before stdin EOF shutdown was requested. stdout=${stdoutLog} stderr=${stderr}`));
        return;
      }
      settled = true;
      clearTimeout(timer);
      onSuccess();
      resolve();
    });
  });
}

async function verifyDevtoolsMcpCliBin() {
  const cliPath = path.join(rootDir, "packages/devtools-mcp/dist/cli.js");
  if (!existsSync(cliPath)) {
    throw new Error(`Missing built CLI bin: ${cliPath}`);
  }
  const firstLine = readFileSync(cliPath, "utf8").split(/\r?\n/, 1)[0];
  if (!firstLine.startsWith("#!/usr/bin/env node")) {
    throw new Error(`Expected shebang in ${cliPath}, got: ${firstLine}`);
  }

  await withIsolatedConfigDir((env) =>
    verifyDevtoolsMcpCliProcess({
      spawnProcess: () =>
        spawn(
          process.execPath,
          [cliPath, "--port", "0", "--no-bridge", "--json-ready", "--exit-on-stdin-eof"],
          { stdio: ["pipe", "pipe", "pipe"], env },
        ),
    }),
  );
}

if (isMainModulePath(process.argv[1], import.meta.url)) {
  // 1. Verify root behavon tarball
  assertPackContents(
    "behavon",
    rootDir,
    [
      "dist/index.js",
      "dist/index.d.ts",
      "dist/time.d.ts",
      "dist/time.js",
      "dist/dev/time.js",
      "dist/prod/time.js",
      "dist/qa/time.js",
      "dist/testing.d.ts",
      "dist/testing.js",
      "dist/testing.js.map",
      "dist/dev/testing.js",
      "dist/dev/testing.js.map",
      "dist/prod/testing.js",
      "dist/qa/testing.js",
      "dist/qa/testing.js.map",
      "dist/internal/report-error.js",
      "dist/dev/internal/report-error.js",
      "dist/prod/internal/report-error.js",
      "dist/qa/internal/report-error.js",
      "dist/inspector.js",
      "dist/inspector.d.ts",
      "dist/index.js.map",
      "dist/dev/index.js.map",
      "dist/qa/index.js.map",
      "dist/internal/runtime-inspection.js",
      // Every declaration file the public entry declarations import, followed transitively.
      ...collectReferencedDeclarations(rootDir, ROOT_DECLARATION_ENTRIES),
      "dist/prod/index.js",
      "dist/prod/inspector.js",
      "dist/prod/internal/runtime-inspection.js",
      "dist/qa/index.js",
      "dist/qa/inspector.js",
      "dist/qa/internal/runtime-inspection.js",
      "dist/dev/index.js",
      "dist/dev/inspector.js",
      "dist/dev/internal/runtime-inspection.js",
      "eslint.behavon-hooks.js",
      "eslint.behavon-hooks.d.ts",
      "README.md",
      "llms.txt",
      "llms-full.txt",
      "skills/behavon-authoring/SKILL.md",
      "skills/behavon-debugging/SKILL.md",
    ],
    ["src/", "tests/", "internal/", "plan/"],
  );

  // Vite sets NODE_ENV for production builds. Isolate that environment from the CLI checks.
  execFileSync(process.execPath, [path.join(rootDir, "scripts/verify-qa-package.mjs")], {
    cwd: rootDir, stdio: "inherit",
  });

  // 2. Verify behavon-devtools-mcp tarball
  assertPackContents(
    "behavon-devtools-mcp",
    path.join(rootDir, "packages/devtools-mcp"),
    ["dist/cli.js", "dist/index.js", "dist/index.d.ts"],
    ["src/", "tests/"],
  );

  // 3. Verify behavon-devtools-ui tarball
  assertPackContents(
    "behavon-devtools-ui",
    path.join(rootDir, "packages/devtools-ui"),
    ["dist/server/cli.js", "dist/server/index.js", "dist/server/index.d.ts", "dist/client/index.html"],
    ["src/", "tests/"],
  );

  // 4. Verify built exports of devtools-mcp and devtools-ui can be imported
  await import(new URL("../packages/devtools-mcp/dist/index.js", import.meta.url).href);
  await import(new URL("../packages/devtools-ui/dist/server/index.js", import.meta.url).href);
  console.log("[exports:verify] devtools-mcp & devtools-ui built exports: OK");

  // 5. Verify built behavon-devtools-ui CLI bin end-to-end
  await verifyDevtoolsUiCliBin();

  // 6. Verify built behavon-devtools-mcp CLI bin end-to-end
  await verifyDevtoolsMcpCliBin();

  // 7. Verify the commands npm creates when the three tarballs are installed together
  execFileSync(process.execPath, [path.join(rootDir, "scripts/verify-devtools-cli-install.mjs")], {
    cwd: rootDir, stdio: "inherit",
  });
}
