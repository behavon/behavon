// Dev convenience: start both devtools-ui and devtools-mcp servers separately and then `tauri dev`,
// wired together so the app attaches to those running servers instead of spawning its own.
//
// Usage: npm run dev:all   (from packages/devtools-app)
// Build both servers first:
//   npm --prefix ../devtools-ui run build
//   npm --prefix ../devtools-mcp run build

import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const appDir = fileURLToPath(new URL("..", import.meta.url));
const uiServerCli = path.resolve(appDir, "../devtools-ui/dist/server/cli.js");
const mcpServerCli = path.resolve(appDir, "../devtools-mcp/dist/cli.js");

if (!existsSync(uiServerCli)) {
  console.error(`DevTools UI server not built: ${uiServerCli}\nRun: npm --prefix ../devtools-ui run build`);
  process.exit(1);
}
if (!existsSync(mcpServerCli)) {
  console.error(`DevTools MCP server not built: ${mcpServerCli}\nRun: npm --prefix ../devtools-mcp run build`);
  process.exit(1);
}

const host = "127.0.0.1";
const uiPort = process.env.BEHAVON_DEVTOOLS_UI_PORT ?? "9229";
const mcpPort = process.env.BEHAVON_DEVTOOLS_MCP_PORT ?? "9228";
const uiToken = randomBytes(24).toString("base64url");
const mcpToken = randomBytes(24).toString("base64url");
const uiHttpUrl = `http://${host}:${uiPort}`;
const mcpHttpUrl = `http://${host}:${mcpPort}/mcp`;

const children = [];
let shuttingDown = false;

// Ends the whole process tree of a child by the PID received at spawn. On Windows `child.kill()` ends
// only the shell that `shell: true` started and leaves what it launched (app exe, vite, cargo) running.
// Elsewhere the Tauri child is started in its own process group (`detached`) so the group can be ended.
function killTree(child) {
  if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  } else {
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {
      child.kill();
    }
  }
}

function shutdown(code) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) killTree(child);
  process.exit(code ?? 0);
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

const uiServer = spawn(
  process.execPath,
  // The token goes through the environment: a base64url token may start with "--", which the CLI refuses as a value.
  [uiServerCli, "--host", host, "--port", String(uiPort), "--no-static", "--exit-on-stdin-eof"],
  { stdio: ["pipe", "inherit", "inherit"], env: { ...process.env, BEHAVON_DEVTOOLS_TOKEN: uiToken } },
);
children.push(uiServer);
uiServer.on("error", (err) => {
  console.error(`Failed to start DevTools UI server: ${err.message}`);
  shutdown(1);
});
uiServer.on("exit", (code) => {
  console.error(`DevTools UI server exited (${String(code)})`);
  shutdown(code ?? 1);
});

const mcpServer = spawn(
  process.execPath,
  [mcpServerCli, "--host", host, "--port", String(mcpPort), "--exit-on-stdin-eof"],
  { stdio: ["pipe", "inherit", "inherit"], env: { ...process.env, BEHAVON_DEVTOOLS_TOKEN: mcpToken } },
);
children.push(mcpServer);
mcpServer.on("error", (err) => {
  console.error(`Failed to start DevTools MCP server: ${err.message}`);
  shutdown(1);
});
mcpServer.on("exit", (code) => {
  console.error(`DevTools MCP server exited (${String(code)})`);
  shutdown(code ?? 1);
});

setTimeout(() => {
  if (shuttingDown) return;
  console.log(`Attaching app to UI ${uiHttpUrl} and MCP ${mcpHttpUrl}`);
  const tauri = spawn(process.platform === "win32" ? "npm.cmd" : "npm", ["run", "tauri:dev"], {
    stdio: "inherit",
    shell: process.platform === "win32",
    detached: process.platform !== "win32",
    env: {
      ...process.env,
      BEHAVON_DEVTOOLS_ATTACH_UI_URL: uiHttpUrl,
      BEHAVON_DEVTOOLS_ATTACH_UI_TOKEN: uiToken,
      BEHAVON_DEVTOOLS_ATTACH_MCP_URL: mcpHttpUrl,
      BEHAVON_DEVTOOLS_ATTACH_MCP_TOKEN: mcpToken,
    },
  });
  children.push(tauri);
  tauri.on("error", (err) => {
    console.error(`Failed to start Tauri dev process: ${err.message}`);
    shutdown(1);
  });
  tauri.on("exit", (code) => shutdown(code ?? 0));
}, 1500);
