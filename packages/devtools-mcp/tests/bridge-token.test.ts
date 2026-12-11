import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { prepareBridgeConnectUrl } from "behavon/inspector";
import { createDevToolsSessionManager } from "../src/index.js";

function openSocket(url: string): Promise<"open" | number> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    socket.once("open", () => {
      socket.close();
      resolve("open");
    });
    socket.once("unexpected-response", (_req, res) => {
      resolve(res.statusCode ?? 0);
      socket.terminate();
    });
    socket.once("error", (error) => {
      if (socket.readyState !== WebSocket.CLOSED) reject(error);
    });
  });
}

describe("MCP bridge token", () => {
  it("rejects raw ?token= at Upgrade and authenticates via post-connect PQC v2 handshake without ?tokenId=", async () => {
    const manager = createDevToolsSessionManager();
    try {
      const endpoint = await manager.startBridge({ host: "127.0.0.1", port: 0 });
      expect(endpoint.url).toContain(`token=${encodeURIComponent(endpoint.token)}`);
      const wireUrl = prepareBridgeConnectUrl(endpoint.url).connectUrl;
      expect(wireUrl).not.toContain("token=");
      expect(wireUrl).not.toContain("tokenId=");
      // Raw ?token= is never accepted on the wire at Upgrade.
      await expect(openSocket(endpoint.url)).resolves.toBe(400);
      await expect(openSocket(wireUrl)).resolves.toBe("open");
    } finally {
      await manager.stopBridge();
    }
  });

  it("uses a given token (>= 8 chars) and rejects an empty or short one", async () => {
    const manager = createDevToolsSessionManager();
    try {
      const endpoint = await manager.startBridge({ host: "127.0.0.1", port: 0, token: "fixed-token" });
      expect(endpoint.token).toBe("fixed-token");
      await expect(openSocket(prepareBridgeConnectUrl(endpoint.url).connectUrl)).resolves.toBe("open");
    } finally {
      await manager.stopBridge();
    }
    await expect(createDevToolsSessionManager().startBridge({ port: 0, token: "" })).rejects.toThrow(/at least 8 characters/);
    await expect(createDevToolsSessionManager().startBridge({ port: 0, token: "short77" })).rejects.toThrow(/at least 8 characters/);
  });

  it("brackets IPv6 hosts in the bridge URL", async () => {
    const manager = createDevToolsSessionManager();
    try {
      let endpoint;
      try {
        endpoint = await manager.startBridge({ host: "::1", port: 0, token: "ipv6-token" });
      } catch (error) {
        const code = (error as NodeJS.ErrnoException)?.code;
        if (code === "EADDRNOTAVAIL" || code === "EAFNOSUPPORT") return;
        throw error;
      }
      expect(endpoint.host).toBe("::1");
      expect(endpoint.url).toMatch(/^ws:\/\/\[::1\]:\d+\/\?token=ipv6-token$/);
      expect(() => new URL(endpoint.url)).not.toThrow();
    } finally {
      await manager.stopBridge();
    }
  });

  it("exits the MCP CLI (--stdio) cleanly when stdin reaches EOF while the bridge is open", async () => {
    const cliPath = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
    const child = spawn(process.execPath, [cliPath, "--stdio", "--host", "127.0.0.1", "--port", "0"], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    try {
      await new Promise<void>((resolve, reject) => {
        let stderr = "";
        const timer = setTimeout(() => reject(new Error(`MCP CLI did not start listening. stderr: ${stderr}`)), 8000);
        child.stderr.on("data", (chunk: Buffer) => {
          stderr += chunk.toString("utf8");
          if (stderr.includes("Live bridge listening")) {
            clearTimeout(timer);
            resolve();
          }
        });
        child.once("exit", (code) => {
          clearTimeout(timer);
          reject(new Error(`MCP CLI exited early with code ${String(code)}. stderr: ${stderr}`));
        });
      });

      const exitCode = await new Promise<number | null>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("MCP CLI did not exit on stdin EOF")), 5000);
        child.once("exit", (code) => {
          clearTimeout(timer);
          resolve(code);
        });
        child.stdin.end();
      });
      expect(exitCode).toBe(0);
    } finally {
      if (child.exitCode === null) child.kill();
    }
  });
});
