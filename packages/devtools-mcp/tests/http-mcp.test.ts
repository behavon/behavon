import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, onTestFinished } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import Behavon from "behavon";
import {
  connectInspectionBridge,
  prepareBridgeConnectUrl,
  type ExportedInspectionSession,
  type InspectionBridgeSocket,
} from "behavon/inspector";
import { createDevToolsMcpHttpServer, createDevToolsSessionManager } from "../src/index.js";

const mcpHostOnly = (mcpHostUrl: string) => {
  const expectedWireUrl = prepareBridgeConnectUrl(mcpHostUrl).connectUrl;
  return (url: string): InspectionBridgeSocket => {
    if (url !== expectedWireUrl) throw new Error("UI host is not running");
    return new WebSocket(url) as unknown as InspectionBridgeSocket;
  };
};

function parseToolJson<T = Record<string, unknown>>(result: Awaited<ReturnType<Client["callTool"]>>): T {
  expect(result.isError).not.toBe(true);
  const first = (result.content as ReadonlyArray<{ type: string; text?: string }>)[0];
  expect(first?.type).toBe("text");
  return JSON.parse(first?.text ?? "{}") as T;
}

async function waitForCondition(predicate: () => boolean, timeoutMs = 4000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) {
      throw new Error("Timed out waiting for condition");
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

describe("behavon-devtools-mcp Streamable HTTP (/mcp) + shared WS bridge", () => {
  it("coexists with live PQC v2 WS bridge on the same port, serves multiple HTTP MCP sessions, and isolates DELETE /mcp", async () => {
    const server = createDevToolsMcpHttpServer({
      host: "127.0.0.1",
      port: 0,
      token: "http-mcp-secret-token",
    });
    const started = await server.start();
    expect(started.httpUrl).toBe(`http://127.0.0.1:${started.port}/mcp`);
    expect(started.bridgeUrl).toBe(`ws://127.0.0.1:${started.port}/?token=http-mcp-secret-token`);

    const CounterModel = () => {
      const [count] = Behavon.useState(42);
      return count;
    };
    const model = Behavon.createModel(CounterModel, undefined);
    const bridge = connectInspectionBridge({
      mcpHostUrl: started.bridgeUrl!,
      uiHostUrl: undefined,
      sessionLabel: "http-coexist-app",
      createSocket: mcpHostOnly(started.bridgeUrl!),
    });

    const authHeaders = { Authorization: `Bearer ${started.token}` };
    const transportA = new StreamableHTTPClientTransport(new URL(started.httpUrl), {
      requestInit: { headers: authHeaders },
    });
    const transportB = new StreamableHTTPClientTransport(new URL(started.httpUrl), {
      requestInit: { headers: authHeaders },
    });
    const clientA = new Client({ name: "agent-a", version: "1.0.0" });
    const clientB = new Client({ name: "agent-b", version: "1.0.0" });

    try {
      await waitForCondition(() => server.sessionManager.listSessions().some((s) => s.label === "http-coexist-app"));

      await clientA.connect(transportA);
      await clientB.connect(transportB);
      expect(server.activeHttpSessionCount).toBe(2);

      // Both sessions see the shared live Behavon session
      const sessionsA = parseToolJson<{ sessionCount: number; sessions: Array<{ label?: string }> }>(
        await clientA.callTool({ name: "list_sessions", arguments: {} }),
      );
      expect(sessionsA.sessionCount).toBe(1);
      expect(sessionsA.sessions[0]?.label).toBe("http-coexist-app");

      // Resources and prompts also work over Streamable HTTP
      const resources = await clientA.listResources();
      expect(resources.resources.some((r) => r.uri === "behavon://sessions")).toBe(true);
      const prompts = await clientA.listPrompts();
      expect(prompts.prompts.length).toBeGreaterThan(0);

      // Terminate session A explicitly (DELETE /mcp) -> must NOT close shared sessionManager or session B (E8 / E22)
      await transportA.terminateSession();
      await clientA.close();
      await waitForCondition(() => server.activeHttpSessionCount === 1);

      const modelsB = parseToolJson<{ data: { models: Array<{ name: string }> } }>(
        await clientB.callTool({ name: "list_models", arguments: {} }),
      );
      expect(modelsB.data.models.some((m) => m.name === "CounterModel")).toBe(true);
      expect(server.sessionManager.listSessions().length).toBe(1);
    } finally {
      await clientB.close().catch(() => {});
      bridge.close();
      model.dispose();
      await server.stop();
    }
  });

  it("enforces Bearer auth (401), blocks cross-origin & OPTIONS (403), and validates session IDs (400/404)", async () => {
    const server = createDevToolsMcpHttpServer({
      host: "127.0.0.1",
      port: 0,
      token: "auth-guard-token",
    });
    const started = await server.start();
    try {
      // Unknown route -> 404
      const notFound = await fetch(`http://127.0.0.1:${started.port}/`);
      expect(notFound.status).toBe(404);

      // Missing token -> 401 + WWW-Authenticate: Bearer (E6)
      const noAuth = await fetch(started.httpUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      expect(noAuth.status).toBe(401);
      expect(noAuth.headers.get("www-authenticate")).toBe("Bearer");

      // Wrong token -> 401
      const wrongAuth = await fetch(started.httpUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer wrong-token-1234",
        },
        body: "{}",
      });
      expect(wrongAuth.status).toBe(401);

      // Cross-origin -> 403 and no CORS headers (E7)
      const crossOrigin = await fetch(started.httpUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${started.token}`,
          Origin: "https://evil.example.com",
        },
        body: "{}",
      });
      expect(crossOrigin.status).toBe(403);
      expect(crossOrigin.headers.get("access-control-allow-origin")).toBeNull();

      // OPTIONS preflight -> 403 and no CORS headers (E7)
      const preflight = await fetch(started.httpUrl, {
        method: "OPTIONS",
        headers: { Authorization: `Bearer ${started.token}` },
      });
      expect(preflight.status).toBe(403);
      expect(preflight.headers.get("access-control-allow-origin")).toBeNull();

      // Missing session ID on GET / DELETE / non-initialize POST -> 400 (E23)
      const getNoSid = await fetch(started.httpUrl, {
        method: "GET",
        headers: { "X-Behavon-Token": started.token },
      });
      expect(getNoSid.status).toBe(400);

      const delNoSid = await fetch(started.httpUrl, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${started.token}` },
      });
      expect(delNoSid.status).toBe(400);

      const nonInitPost = await fetch(started.httpUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${started.token}`,
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
      });
      expect(nonInitPost.status).toBe(400);

      // Unknown session ID -> 404 (E23)
      const unknownSid = await fetch(started.httpUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${started.token}`,
          "mcp-session-id": "non-existent-session",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
      });
      expect(unknownSid.status).toBe(404);
    } finally {
      await server.stop();
    }
  });

  it("runs compiled CLI in default HTTP mode with --json-ready, --exit-on-stdin-eof, --no-bridge --session, and rejects --stdio conflicts", async () => {
    const cliPath = fileURLToPath(new URL("../dist/cli.js", import.meta.url));

    // 1. --stdio + --json-ready must fail immediately (E12)
    const conflictExit = await new Promise<number | null>((resolve) => {
      const bad = spawn(process.execPath, [cliPath, "--stdio", "--json-ready"], {
        stdio: ["pipe", "pipe", "pipe"],
      });
      bad.once("exit", (code) => resolve(code));
    });
    expect(conflictExit).not.toBe(0);

    // 2. --no-bridge --session offline HTTP mode + --json-ready + --exit-on-stdin-eof (E11 / E13)
    const tempDir = await mkdtemp(path.join(os.tmpdir(), "behavon-mcp-http-cli-"));
    const sessionPath = path.join(tempDir, "offline.json");
    const offlineSession: ExportedInspectionSession = {
      schemaVersion: 1,
      runtimeId: "offline-http-runtime",
      exportedAt: Date.now(),
      models: [],
      relations: [],
      events: [],
      drops: [],
    };
    await writeFile(sessionPath, JSON.stringify(offlineSession), "utf8");

    const child = spawn(
      process.execPath,
      [
        cliPath,
        "--host",
        "127.0.0.1",
        "--port",
        "0",
        "--token",
        "cli-http-token-123",
        "--no-bridge",
        "--session",
        sessionPath,
        "--json-ready",
        "--exit-on-stdin-eof",
      ],
      { stdio: ["pipe", "pipe", "pipe"] },
    );

    const client = new Client({ name: "cli-http-client", version: "1.0.0" });
    try {
      const readyLine = await new Promise<string>((resolve, reject) => {
        let buf = "";
        let errBuf = "";
        const timer = setTimeout(() => reject(new Error(`CLI ready timeout. stderr: ${errBuf}`)), 8000);
        child.stderr.on("data", (c: Buffer) => {
          errBuf += c.toString("utf8");
        });
        child.stdout.on("data", (c: Buffer) => {
          buf += c.toString("utf8");
          const nl = buf.indexOf("\n");
          if (nl !== -1) {
            clearTimeout(timer);
            resolve(buf.slice(0, nl));
          }
        });
        child.once("exit", (code) => {
          clearTimeout(timer);
          reject(new Error(`CLI exited early (${String(code)}). stderr: ${errBuf}`));
        });
      });

      const ready = JSON.parse(readyLine) as {
        ready: boolean;
        httpUrl: string;
        bridgeUrl: string;
        port: number;
        token: string;
      };
      expect(ready.ready).toBe(true);
      expect(ready.httpUrl).toBe(`http://127.0.0.1:${ready.port}/mcp`);
      expect(ready.bridgeUrl).toBe("");
      expect(ready.token).toBe("cli-http-token-123");

      const transport = new StreamableHTTPClientTransport(new URL(ready.httpUrl), {
        requestInit: { headers: { Authorization: `Bearer ${ready.token}` } },
      });
      await client.connect(transport);
      const list = parseToolJson<{ sessionCount: number; sessions: Array<{ kind: string; runtimeId: string }> }>(
        await client.callTool({ name: "list_sessions", arguments: {} }),
      );
      expect(list.sessionCount).toBe(1);
      expect(list.sessions[0]?.kind).toBe("offline");
      expect(list.sessions[0]?.runtimeId).toBe("offline-http-runtime");

      // Closing stdin while HTTP client/SSE is still open must cleanly shut down the server (E9)
      const exitCode = await new Promise<number | null>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("HTTP CLI did not exit on stdin EOF")), 5000);
        child.once("exit", (code) => {
          clearTimeout(timer);
          resolve(code);
        });
        child.stdin.end();
      });
      expect(exitCode).toBe(0);
    } finally {
      await client.close().catch(() => {});
      if (child.exitCode === null) child.kill();
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it("REVIEW-098 & REVIEW-091: reports package.json version in MCP serverInfo, marks export_session destructiveHint: true, and makes start() idempotent without leaking timers", async () => {
    const pkgJson = JSON.parse(
      await (await import("node:fs/promises")).readFile(
        fileURLToPath(new URL("../package.json", import.meta.url)),
        "utf8",
      ),
    ) as { version: string };
    const server = createDevToolsMcpHttpServer({
      host: "127.0.0.1",
      port: 0,
      enableBridge: false,
      token: "version-check-token",
    });
    const first = await server.start();
    const second = await server.start();
    expect(second).toEqual(first);

    const transport = new StreamableHTTPClientTransport(new URL(first.httpUrl), {
      requestInit: { headers: { Authorization: `Bearer ${first.token}` } },
    });
    const client = new Client({ name: "version-probe", version: "1.0.0" });
    try {
      await client.connect(transport);
      expect(client.getServerVersion()?.version).toBe(pkgJson.version);
      const tools = await client.listTools();
      const exportTool = tools.tools.find((t) => t.name === "export_session");
      expect(exportTool?.annotations?.destructiveHint).toBe(true);
    } finally {
      await client.close().catch(() => {});
      await server.stop();
    }
  });
});

function runCompiledCli(
  args: readonly string[],
  env: Readonly<Record<string, string>>,
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  const cliPath = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
  const childEnv: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && !key.startsWith("BEHAVON_DEVTOOLS_")) childEnv[key] = value;
  }
  // Keep the per-test config folder (tests/setup/isolated-config-dir.ts) so the child never uses the real one.
  childEnv.BEHAVON_DEVTOOLS_CONFIG_DIR = process.env.BEHAVON_DEVTOOLS_CONFIG_DIR!;
  Object.assign(childEnv, env);
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [cliPath, ...args], { stdio: ["pipe", "pipe", "pipe"], env: childEnv });
    // A failed or timed-out test must not leave the CLI running.
    onTestFinished(() => {
      if (child.exitCode === null && child.signalCode === null) child.kill();
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
      if (stdout.includes("\n")) child.stdin.end();
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    child.once("exit", (code) => resolve({ code, stdout, stderr }));
  });
}

describe("BUG-154: CLI environment variables are defaults for missing flags", () => {
  const flags = ["--host", "127.0.0.1", "--port", "0", "--no-bridge", "--json-ready", "--exit-on-stdin-eof"];

  it.each<Record<string, string>>([
    { BEHAVON_DEVTOOLS_PORT: "abc" },
    { BEHAVON_DEVTOOLS_PORT: "" },
    { BEHAVON_DEVTOOLS_TOKEN: "" },
  ])("starts with --port despite %o", async (env) => {
    const result = await runCompiledCli(flags, env);
    expect(result.stderr).not.toMatch(/Invalid|must be at least/);
    expect(result.stdout).toContain('"ready":true');
    expect(result.code).toBe(0);
  });

  it("names the variable when an invalid BEHAVON_DEVTOOLS_PORT is used without --port", async () => {
    const result = await runCompiledCli(
      ["--host", "127.0.0.1", "--no-bridge", "--json-ready", "--exit-on-stdin-eof"],
      { BEHAVON_DEVTOOLS_PORT: "abc" },
    );
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("Invalid BEHAVON_DEVTOOLS_PORT value: abc");
  });
});

describe("REVIEW-134: CLI rejects unknown arguments and flags without a value", () => {
  const flags = ["--host", "127.0.0.1", "--port", "0", "--no-bridge", "--json-ready", "--exit-on-stdin-eof"];

  it.each([
    [["--tokn", "fixed-token-123"], "Unknown argument: --tokn"],
    [["--sesion", "nope.json"], "Unknown argument: --sesion"],
    [["nope.json"], "Unknown argument: nope.json"],
    [["--token"], "--token requires a value"],
    [["--session"], "--session requires a value"],
    [["--tokn", "fixed-token-123"], "Unknown argument: --tokn (did you mean --token?)"],
    [["--sesion", "nope.json"], "Unknown argument: --sesion (did you mean --session?)"],
    [["--token", "--host", "127.0.0.1"], "--token requires a value"],
    [["--token", "--no-bridge"], "--token requires a value"],
    [["--token", "--json-ready"], "--token requires a value"],
    [["--token="], "--token requires a value"],
    [["--json-ready=1"], "--json-ready does not take a value"],
    [["--tokn=fixed-token-123"], "Unknown argument: --tokn (did you mean --token?)"],
  ])("%j exits 1 naming the argument", async (extra, message) => {
    const result = await runCompiledCli([...flags, ...extra], {});
    expect(result.stdout).not.toContain('"ready":true');
    expect(result.stderr).toContain(message);
    expect(result.code).toBe(1);
  });

  it("accepts a fixed token and still reads BEHAVON_DEVTOOLS_TOKEN", async () => {
    const fixed = await runCompiledCli([...flags, "--token", "fixed-token-123"], {});
    expect(fixed.stdout).toContain('"token":"fixed-token-123"');
    expect(fixed.code).toBe(0);
    const fromEnv = await runCompiledCli(flags, { BEHAVON_DEVTOOLS_TOKEN: "env-token-12345" });
    expect(fromEnv.stdout).toContain('"token":"env-token-12345"');
    expect(fromEnv.code).toBe(0);
  });

  it("--opt=value accepts a value that starts with --", async () => {
    const result = await runCompiledCli([...flags, "--token=--abcdefgh"], {});
    expect(result.stdout).toContain('"token":"--abcdefgh"');
    expect(result.code).toBe(0);
  });

  it("accepts every argument the Devtools app sidecar passes (sidecar.rs)", async () => {
    const result = await runCompiledCli(
      [
        "--host", "127.0.0.1", "--port", "0", "--json-ready", "--exit-on-stdin-eof",
        "--peer-role", "host", "--peer-listen", "127.0.0.1:0", "--peer-await-pairing", "--peer-label", "-my label",
      ],
      { BEHAVON_DEVTOOLS_TOKEN: "app-token-12345", BEHAVON_DEVTOOLS_PEER_TOKEN: "" },
    );
    expect(result.stderr).not.toMatch(/Unknown argument|requires a value/);
    expect(result.stdout).toContain('"ready":true');
    expect(result.code).toBe(0);
  });
});

describe("REVIEW-170: empty --host is an error and a non-loopback bind warns on stderr", () => {
  const rest = ["--port", "0", "--no-bridge", "--json-ready", "--exit-on-stdin-eof"];

  it.each([[["--host", ""]], [["--host="]], [["--host", "   "]]])("%j exits 1 without starting", async (hostArgs) => {
    const result = await runCompiledCli([...hostArgs, ...rest], {});
    expect(result.stdout).not.toContain('"ready":true');
    expect(result.stderr).toContain("--host requires a value");
    expect(result.code).toBe(1);
  });

  it.each(["", "   "])("BEHAVON_DEVTOOLS_HOST=%j listens on 127.0.0.1", async (value) => {
    const result = await runCompiledCli(rest, { BEHAVON_DEVTOOLS_HOST: value });
    const ready = JSON.parse(result.stdout.trim()) as { httpUrl: string };
    expect(new URL(ready.httpUrl).hostname).toBe("127.0.0.1");
    expect(result.code).toBe(0);
  });

  it("--host 0.0.0.0 --json-ready warns on stderr and keeps stdout to the JSON ready line", async () => {
    const result = await runCompiledCli(["--host", "0.0.0.0", ...rest], {});
    expect(result.stderr).toContain("Warning: binding to non-loopback host '0.0.0.0'");
    expect(result.stderr).toContain("unencrypted HTTP");
    expect(result.stderr).toContain("--peer-listen/--peer-connect");
    const lines = result.stdout.split("\n").filter((line) => line.length > 0);
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0]!)).toMatchObject({ ready: true });
    expect(result.code).toBe(0);
  });

  it("--host 127.0.0.1 --json-ready does not warn", async () => {
    const result = await runCompiledCli(["--host", "127.0.0.1", ...rest], {});
    expect(result.stdout).toContain('"ready":true');
    expect(result.stderr).not.toContain("Warning");
    expect(result.code).toBe(0);
  });
});

it.each([false, true])("restricts remote HTTP session files (directory supplied: %s)", async (enabled) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "mcp-files-"));
  const server = createDevToolsMcpHttpServer({
    host: "0.0.0.0", port: 0, enableBridge: false, ...(enabled ? { sessionDir: dir } : {}),
  });
  const client = new Client({ name: "files", version: "1" });
  try {
    await writeFile(path.join(dir, "input.json"), JSON.stringify({
      schemaVersion: 1, runtimeId: "files", exportedAt: Date.now(), models: [], events: [], relations: [], drops: [],
    }));
    const endpoint = await server.start();
    await client.connect(new StreamableHTTPClientTransport(new URL("http://127.0.0.1:" + endpoint.port + "/mcp"), {
      requestInit: { headers: { Authorization: "Bearer " + endpoint.token } },
    }));
    const load = (filePath: string) => client.callTool({ name: "load_offline_session", arguments: { filePath } });
    const save = (outputPath: string) => client.callTool({ name: "export_session", arguments: { outputPath } });
    expect((await load(path.join(dir, "input.json"))).isError).toBe(true);
    expect((await load("../input.json")).isError).toBe(true);
    expect(server.sessionManager.listSessions()).toHaveLength(0);
    expect(Boolean((await load("input.json")).isError)).toBe(!enabled);
    expect((await save("input.json")).isError).toBe(true);
    expect(Boolean((await save("output.json")).isError)).toBe(!enabled);
    if (enabled) {
      expect((await save("output.json")).isError).toBe(true);
      expect((await load("output.json")).isError).not.toBe(true);
    }
  } finally {
    await client.close();
    await server.stop();
    await rm(dir, { recursive: true, force: true });
  }
});

describe("REVIEW-170: server factories reject a blank host before listen()", () => {
  it.each(["", "   "])("createDevToolsMcpHttpServer({ host: %j }) throws a TypeError", (host) => {
    expect(() => createDevToolsMcpHttpServer({ host, port: 0, enableBridge: false })).toThrow(TypeError);
    expect(() => createDevToolsMcpHttpServer({ host, port: 0, enableBridge: false })).toThrow(
      /createDevToolsMcpHttpServer\(\{ host \}\).*127\.0\.0\.1 or 0\.0\.0\.0/,
    );
  });

  it.each(["", "   "])("startBridge({ host: %j }) rejects and leaves no endpoint", async (host) => {
    const manager = createDevToolsSessionManager();
    await expect(manager.startBridge({ host, port: 0 })).rejects.toThrow(/startBridge\(\{ host \}\).*127\.0\.0\.1 or 0\.0\.0\.0/);
    expect(manager.bridgeEndpoint).toBeUndefined();
  });
});

describe("REVIEW-170: --stdio warns about a non-loopback bridge host on stderr only", () => {
  function runStdio(host: string): Promise<{ code: number | null; stdout: string; stderr: string }> {
    const cliPath = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
    const childEnv: Record<string, string> = {};
    for (const [key, value] of Object.entries(process.env)) {
      if (value !== undefined && !key.startsWith("BEHAVON_DEVTOOLS_")) childEnv[key] = value;
    }
    // Keep the per-test config folder (tests/setup/isolated-config-dir.ts) so the child never uses the real one.
    childEnv.BEHAVON_DEVTOOLS_CONFIG_DIR = process.env.BEHAVON_DEVTOOLS_CONFIG_DIR!;
    return new Promise((resolve) => {
      const child = spawn(process.execPath, [cliPath, "--stdio", "--host", host, "--port", "0"], {
        stdio: ["pipe", "pipe", "pipe"],
        env: childEnv,
      });
      // A failed or timed-out test must not leave the CLI running.
      onTestFinished(() => {
        if (child.exitCode === null && child.signalCode === null) child.kill();
      });
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (chunk: Buffer) => {
        stdout += chunk.toString("utf8");
      });
      child.stderr.on("data", (chunk: Buffer) => {
        stderr += chunk.toString("utf8");
        if (stderr.includes("Live bridge listening")) child.stdin.end();
      });
      child.once("exit", (code) => resolve({ code, stdout, stderr }));
    });
  }

  it("0.0.0.0 warns on stderr and writes nothing to stdout", async () => {
    const result = await runStdio("0.0.0.0");
    expect(result.stderr).toContain("Warning: binding to non-loopback host '0.0.0.0'");
    expect(result.stderr).toContain("unencrypted HTTP");
    expect(result.stdout).toBe("");
    expect(result.code).toBe(0);
  });

  it("127.0.0.1 does not warn", async () => {
    const result = await runStdio("127.0.0.1");
    expect(result.stderr).toContain("Live bridge listening");
    expect(result.stderr).not.toContain("Warning");
    expect(result.code).toBe(0);
  });
});
