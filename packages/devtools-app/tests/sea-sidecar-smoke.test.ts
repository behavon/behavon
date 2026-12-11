// @vitest-environment node
import { execFileSync, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { connectInspectionBridge } from "behavon/inspector";

const appDir = fileURLToPath(new URL("..", import.meta.url));
const requireSidecars = process.env.BEHAVON_REQUIRE_SEA_SIDECARS === "1";

function findBuiltSidecar(name: string): string | null {
  try {
    const out = execFileSync("rustc", ["-vV"], { encoding: "utf8" });
    const match = out.match(/^host:\s*(\S+)/m);
    if (!match) return null;
    const ext = process.platform === "win32" ? ".exe" : "";
    const candidate = path.join(appDir, "src-tauri", "binaries", `${name}-${match[1]}${ext}`);
    return existsSync(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

async function readFirstStdoutLine(child: ReturnType<typeof spawn>, timeoutMs = 10_000): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    let buf = "";
    let errBuf = "";
    const timer = setTimeout(() => reject(new Error(`SEA sidecar ready timeout. stderr: ${errBuf}`)), timeoutMs);
    child.stderr?.on("data", (chunk: Buffer) => {
      errBuf += chunk.toString("utf8");
    });
    child.stdout?.on("data", (chunk: Buffer) => {
      buf += chunk.toString("utf8");
      const nl = buf.indexOf("\n");
      if (nl !== -1) {
        clearTimeout(timer);
        resolve(buf.slice(0, nl));
      }
    });
    child.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`SEA sidecar exited early (${String(code)}). stderr: ${errBuf}`));
    });
  });
}

async function waitForCleanStdinEofExit(child: ReturnType<typeof spawn>): Promise<number | null> {
  return new Promise<number | null>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("SEA sidecar did not exit on stdin EOF")), 5000);
    child.once("exit", (code) => {
      clearTimeout(timer);
      resolve(code);
    });
    child.stdin?.end();
  });
}

describe("Node 24 SEA UI & MCP sidecar standalone E2E smoke tests", () => {
  const uiSidecarPath = findBuiltSidecar("behavon-devtools-ui-sidecar");
  const mcpSidecarPath = findBuiltSidecar("behavon-devtools-mcp-sidecar");

  it.skipIf(!requireSidecars && uiSidecarPath === null)(
    "runs the standalone UI SEA binary, accepts a live Behavon bridge, serves API queries, and exits on stdin EOF",
    async () => {
      expect(uiSidecarPath, "UI SEA sidecar missing — run `npm --prefix packages/devtools-app run build:sidecars`").not.toBeNull();
      const child = spawn(
        uiSidecarPath!,
        [
          "--host",
          "127.0.0.1",
          "--port",
          "0",
          "--token",
          "sea-smoke-token",
          "--no-static",
          "--json-ready",
          "--exit-on-stdin-eof",
          "--server-name",
          "Behavon DevTools",
        ],
        { stdio: ["pipe", "pipe", "pipe"] },
      );

      const SmokeModel = () => {
        const [value] = Behavon.useState("hello-sea");
        return value;
      };
      let bridge: ReturnType<typeof connectInspectionBridge> | undefined;
      let model: ReturnType<typeof Behavon.createModel> | undefined;

      try {
        const readyLine = await readFirstStdoutLine(child);
        const ready = JSON.parse(readyLine) as {
          ready: boolean;
          httpUrl: string;
          bridgeUrl: string;
          port: number;
          token: string;
        };
        expect(ready.ready).toBe(true);
        expect(ready.port).toBeGreaterThan(0);

        model = Behavon.createModel(SmokeModel, undefined);
        bridge = connectInspectionBridge({
          uiHostUrl: ready.bridgeUrl,
          mcpHostUrl: undefined,
          sessionLabel: "sea-smoke-app",
        });

        let sessionId: string | undefined;
        for (let attempt = 0; attempt < 30; attempt += 1) {
          const res = await fetch(`${ready.httpUrl}/api/sessions`, {
            headers: { Authorization: `Bearer ${ready.token}` },
          });
          expect(res.status).toBe(200);
          const json = (await res.json()) as {
            sessions: { sessionId: string; label?: string; kind: string }[];
          };
          const live = json.sessions.find((s) => s.kind === "live" && s.label === "sea-smoke-app");
          if (live !== undefined) {
            sessionId = live.sessionId;
            break;
          }
          await new Promise((r) => setTimeout(r, 100));
        }
        expect(sessionId).toBeDefined();

        const queryRes = await fetch(`${ready.httpUrl}/api/query`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${ready.token}`,
          },
          body: JSON.stringify({ sessionId, method: "listModels", params: {} }),
        });
        expect(queryRes.status).toBe(200);
        const queryJson = (await queryRes.json()) as {
          ok: boolean;
          result: { data: { models: { name: string }[] } };
        };
        expect(queryJson.ok).toBe(true);
        expect(queryJson.result.data.models.some((m) => m.name === "SmokeModel")).toBe(true);

        const exitCode = await waitForCleanStdinEofExit(child);
        expect(exitCode).toBe(0);
      } finally {
        bridge?.close();
        model?.dispose();
        if (child.exitCode === null) child.kill();
      }
    },
    20_000,
  );

  it.skipIf(!requireSidecars && mcpSidecarPath === null)(
    "runs the standalone MCP SEA binary in Streamable HTTP mode, serves /mcp initialize + tool call, and exits on stdin EOF (E15)",
    async () => {
      expect(mcpSidecarPath, "MCP SEA sidecar missing — run `npm --prefix packages/devtools-app run build:sidecars`").not.toBeNull();
      const child = spawn(
        mcpSidecarPath!,
        [
          "--host",
          "127.0.0.1",
          "--port",
          "0",
          "--token",
          "sea-mcp-smoke-token",
          "--json-ready",
          "--exit-on-stdin-eof",
        ],
        { stdio: ["pipe", "pipe", "pipe"] },
      );

      const McpSmokeModel = () => {
        const [v] = Behavon.useState("hello-mcp-sea");
        return v;
      };
      let bridge: ReturnType<typeof connectInspectionBridge> | undefined;
      let model: ReturnType<typeof Behavon.createModel> | undefined;

      try {
        const readyLine = await readFirstStdoutLine(child);
        const ready = JSON.parse(readyLine) as {
          ready: boolean;
          httpUrl: string;
          bridgeUrl: string;
          port: number;
          token: string;
        };
        expect(ready.ready).toBe(true);
        expect(ready.httpUrl).toBe(`http://127.0.0.1:${ready.port}/mcp`);

        model = Behavon.createModel(McpSmokeModel, undefined);
        bridge = connectInspectionBridge({
          uiHostUrl: undefined,
          mcpHostUrl: ready.bridgeUrl,
          sessionLabel: "sea-mcp-app",
        });

        // Streamable HTTP initialize handshake
        const initRes = await fetch(ready.httpUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json, text/event-stream",
            Authorization: `Bearer ${ready.token}`,
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "initialize",
            params: {
              protocolVersion: "2025-03-26",
              capabilities: {},
              clientInfo: { name: "sea-smoke-client", version: "1.0.0" },
            },
          }),
        });
        expect(initRes.status).toBe(200);
        const sessionId = initRes.headers.get("mcp-session-id");
        expect(sessionId).toBeTruthy();
        await initRes.text();

        // Wait until live session registers, then call list_sessions over Streamable HTTP
        let foundLive = false;
        for (let attempt = 0; attempt < 30; attempt += 1) {
          const toolRes = await fetch(ready.httpUrl, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Accept: "application/json, text/event-stream",
              Authorization: `Bearer ${ready.token}`,
              "mcp-session-id": sessionId!,
            },
            body: JSON.stringify({
              jsonrpc: "2.0",
              id: 2 + attempt,
              method: "tools/call",
              params: { name: "list_sessions", arguments: {} },
            }),
          });
          expect(toolRes.status).toBe(200);
          const bodyText = await toolRes.text();
          if (bodyText.includes("sea-mcp-app")) {
            foundLive = true;
            break;
          }
          await new Promise((r) => setTimeout(r, 100));
        }
        expect(foundLive).toBe(true);

        const exitCode = await waitForCleanStdinEofExit(child);
        expect(exitCode).toBe(0);
      } finally {
        bridge?.close();
        model?.dispose();
        if (child.exitCode === null) child.kill();
      }
    },
    20_000,
  );
});
