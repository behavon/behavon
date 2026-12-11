// @vitest-environment node
import { spawn } from "node:child_process";
import { mkdtempSync, rmdirSync, rmSync, symlinkSync, unlinkSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, onTestFinished } from "vitest";
import { createDevToolsUiServer } from "../src/server/bridge-server.js";
import { parseCliArgs } from "../src/server/cli.js";

const cliPath = fileURLToPath(new URL("../dist/server/cli.js", import.meta.url));

describe("devtools-ui sidecar CLI flags (--no-static, --json-ready, --exit-on-stdin-eof)", () => {
  it("emits a single JSON ready line, disables static serving, and exits cleanly when stdin closes", async () => {
    const child = spawn(
      process.execPath,
      [
        cliPath,
        "--host",
        "127.0.0.1",
        "--port",
        "0",
        "--token",
        "sidecar-test-token",
        "--no-static",
        "--json-ready",
        "--exit-on-stdin-eof",
        "--server-name",
        "Behavon DevTools",
      ],
      { stdio: ["pipe", "pipe", "pipe"] },
    );

    try {
      const readyLine = await new Promise<string>((resolve, reject) => {
        let buf = "";
        let errBuf = "";
        const timer = setTimeout(() => reject(new Error(`Timed out waiting for ready line. stderr: ${errBuf}`)), 8000);
        child.stderr.on("data", (chunk: Buffer) => {
          errBuf += chunk.toString("utf8");
        });
        child.stdout.on("data", (chunk: Buffer) => {
          buf += chunk.toString("utf8");
          const nl = buf.indexOf("\n");
          if (nl !== -1) {
            clearTimeout(timer);
            resolve(buf.slice(0, nl));
          }
        });
        child.once("exit", (code) => {
          clearTimeout(timer);
          reject(new Error(`Sidecar exited early with code ${String(code)}. stderr: ${errBuf}`));
        });
      });

      const info = JSON.parse(readyLine) as {
        ready: boolean;
        httpUrl: string;
        bridgeUrl: string;
        port: number;
        token: string;
      };
      expect(info.ready).toBe(true);
      expect(info.port).toBeGreaterThan(0);
      expect(info.token).toBe("sidecar-test-token");
      expect(info.bridgeUrl).toContain("token=sidecar-test-token");

      const unauthRes = await fetch(`${info.httpUrl}/api/sessions`);
      expect(unauthRes.status).toBe(401);
      const apiRes = await fetch(`${info.httpUrl}/api/sessions`, {
        headers: { Authorization: `Bearer ${info.token}` },
      });
      expect(apiRes.status).toBe(200);
      const staticRes = await fetch(`${info.httpUrl}/`);
      expect(staticRes.status).toBe(404);

      const exitCode = await new Promise<number | null>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("Sidecar did not exit on stdin EOF")), 5000);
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

  it("BUG-151: starts the server when the CLI is launched through a symlink or junction path", async () => {
    const tmp = mkdtempSync(path.join(tmpdir(), "behavon-ui-cli-link-"));
    // npm's POSIX .bin entry is a file symlink. Windows needs no privilege for a directory junction.
    const linkPath = path.join(tmp, process.platform === "win32" ? "server" : "behavon-devtools-ui");
    let linkedCli: string;
    if (process.platform === "win32") {
      symlinkSync(path.dirname(cliPath), linkPath, "junction");
      linkedCli = path.join(linkPath, "cli.js");
    } else {
      symlinkSync(cliPath, linkPath);
      linkedCli = linkPath;
    }
    const child = spawn(
      process.execPath,
      [linkedCli, "--host", "127.0.0.1", "--port", "0", "--no-static", "--json-ready", "--exit-on-stdin-eof"],
      { stdio: ["pipe", "pipe", "pipe"] },
    );
    try {
      const readyLine = await new Promise<string>((resolve, reject) => {
        let buf = "";
        let errBuf = "";
        const timer = setTimeout(() => reject(new Error(`Timed out waiting for ready line. stderr: ${errBuf}`)), 8000);
        child.stderr.on("data", (chunk: Buffer) => {
          errBuf += chunk.toString("utf8");
        });
        child.stdout.on("data", (chunk: Buffer) => {
          buf += chunk.toString("utf8");
          const nl = buf.indexOf("\n");
          if (nl !== -1) {
            clearTimeout(timer);
            resolve(buf.slice(0, nl));
          }
        });
        child.once("exit", (code) => {
          clearTimeout(timer);
          reject(new Error(`CLI exited with code ${String(code)} before the ready line. stderr: ${errBuf}`));
        });
      });
      expect((JSON.parse(readyLine) as { ready: boolean }).ready).toBe(true);

      const exitCode = await new Promise<number | null>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("CLI did not exit on stdin EOF")), 5000);
        child.once("exit", (code) => {
          clearTimeout(timer);
          resolve(code);
        });
        child.stdin.end();
      });
      expect(exitCode).toBe(0);
    } finally {
      if (child.exitCode === null) child.kill();
      // Remove the link itself first so the recursive removal never walks into dist/server.
      if (process.platform === "win32") rmdirSync(linkPath);
      else unlinkSync(linkPath);
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it.each([
    ["non-numeric", ["--port", "abc"]],
    ["out of range", ["--port", "70000"]],
    ["empty string", ["--port", ""]],
    ["missing value", ["--port"]],
  ])("exits non-zero on invalid --port (%s)", async (_label, extraArgs) => {
    const child = spawn(process.execPath, [cliPath, ...extraArgs], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    try {
      const result = await new Promise<{ code: number | null; stderr: string }>((resolve, reject) => {
        let stderr = "";
        const timer = setTimeout(() => reject(new Error("CLI did not exit for invalid --port")), 5000);
        child.stderr.on("data", (chunk: Buffer) => {
          stderr += chunk.toString("utf8");
        });
        child.once("exit", (code) => {
          clearTimeout(timer);
          resolve({ code, stderr });
        });
      });
      expect(result.code).toBe(1);
      expect(result.stderr).toMatch(/Invalid --port value/);
    } finally {
      if (child.exitCode === null) child.kill();
    }
  });

  it("closes idle HTTP/1.1 keep-alive connections promptly on server.stop() (BUG-068)", async () => {
    const server = createDevToolsUiServer({
      host: "127.0.0.1",
      port: 0,
      serveStatic: false,
      token: "keepalive-test-token",
    });
    const agent = new http.Agent({ keepAlive: true, keepAliveMsecs: 30_000 });
    try {
      const started = await server.start();
      const status = await new Promise<number>((resolve, reject) => {
        const req = http.get(
          `${started.httpUrl}/api/sessions`,
          { agent, headers: { Authorization: `Bearer ${server.token}` } },
          (res) => {
            res.resume();
            res.once("end", () => resolve(res.statusCode ?? 0));
          },
        );
        req.once("error", reject);
      });
      expect(status).toBe(200);

      const startMs = Date.now();
      await server.stop();
      expect(Date.now() - startMs).toBeLessThan(1500);
    } finally {
      agent.destroy();
      await server.stop();
    }
  });

  it("BUG-154: an invalid BEHAVON_DEVTOOLS_PORT is ignored when --port is given and named when it is not", () => {
    expect(parseCliArgs(["--port", "0"], { BEHAVON_DEVTOOLS_PORT: "abc" }).port).toBe(0);
    expect(parseCliArgs(["--port=0"], { BEHAVON_DEVTOOLS_PORT: "abc" }).port).toBe(0);
    expect(() => parseCliArgs([], { BEHAVON_DEVTOOLS_PORT: "abc" })).toThrow(/Invalid BEHAVON_DEVTOOLS_PORT value: abc/);
  });

  it("REVIEW-101: reads BEHAVON_DEVTOOLS_HOST and BEHAVON_DEVTOOLS_PORT env defaults and lets explicit CLI flags override them", () => {
    const fromEnv = parseCliArgs([], {
      BEHAVON_DEVTOOLS_HOST: "0.0.0.0",
      BEHAVON_DEVTOOLS_PORT: "9333",
      BEHAVON_DEVTOOLS_TOKEN: "env-tok-1234",
    });
    expect(fromEnv.host).toBe("0.0.0.0");
    expect(fromEnv.port).toBe(9333);
    expect(fromEnv.token).toBe("env-tok-1234");

    const overridden = parseCliArgs(["--host", "127.0.0.1", "--port", "9444"], {
      BEHAVON_DEVTOOLS_HOST: "0.0.0.0",
      BEHAVON_DEVTOOLS_PORT: "9333",
    });
    expect(overridden.host).toBe("127.0.0.1");
    expect(overridden.port).toBe(9444);

    expect(() => parseCliArgs([], { BEHAVON_DEVTOOLS_PORT: "99999" })).toThrow(/Invalid BEHAVON_DEVTOOLS_PORT/);
  });

  it.each([
    [["--tokn", "fixed-token-123"], "Unknown argument: --tokn"],
    [["--sesion", "nope.json"], "Unknown argument: --sesion"],
    [["nope.json"], "Unknown argument: nope.json"],
    [["--token"], "--token requires a value"],
    [["--offline"], "--offline requires a value"],
    [["-f"], "-f requires a value"],
    [["--tokn", "fixed-token-123"], "Unknown argument: --tokn (did you mean --token?)"],
    [["--offlin", "a.json"], "Unknown argument: --offlin (did you mean --offline?)"],
    [["--token", "--host", "127.0.0.1"], "--token requires a value"],
    [["--token", "--no-bridge"], "--token requires a value"],
    [["--token", "--json-ready"], "--token requires a value"],
    [["--offline", "--no-static"], "--offline requires a value"],
    [["--token="], "--token requires a value"],
    [["--json-ready=1"], "--json-ready does not take a value"],
    [["--tokn=fixed-token-123"], "Unknown argument: --tokn (did you mean --token?)"],
  ])("REVIEW-134: parseCliArgs(%j) throws naming the argument", (argv, message) => {
    expect(() => parseCliArgs(argv, {})).toThrow(message);
  });

  it("REVIEW-134: accepts every argument the Devtools app sidecar passes (sidecar.rs) and keeps env values", () => {
    const parsed = parseCliArgs(
      [
        "--host", "127.0.0.1", "--port", "0", "--json-ready", "--exit-on-stdin-eof",
        "--no-static", "--server-name", "Behavon DevTools",
        "--peer-role", "consumer", "--peer-connect", "ws://10.0.0.2:9231/peer",
        "--peer-label", "-my label",
      ],
      { BEHAVON_DEVTOOLS_TOKEN: "app-token-12345" },
    );
    expect(parsed).toMatchObject({
      host: "127.0.0.1", port: 0, token: "app-token-12345", jsonReady: true, exitOnStdinEof: true,
      serveStatic: false, serverName: "Behavon DevTools",
    });
    expect(parsed.peerInput).toMatchObject({ role: "consumer", connect: "ws://10.0.0.2:9231/peer", label: "-my label" });
    const listen = parseCliArgs(["--peer-role", "host", "--peer-listen", "0.0.0.0:9231", "--peer-await-pairing"], {});
    expect(listen.peerInput).toMatchObject({ role: "host", listen: "0.0.0.0:9231", awaitPairing: true });
    expect(parseCliArgs(["--token", "fixed-token-123", "--offline", "a.json", "-f", "b.json"], {})).toMatchObject({
      token: "fixed-token-123", offlineFiles: ["a.json", "b.json"],
    });
  });

  it("REVIEW-134: --opt=value accepts values that start with --", () => {
    const parsed = parseCliArgs(
      ["--token=--abcdefgh", "--peer-label=--x", "--port=0", "--server-name=a=b", "--offline=--f.json"],
      {},
    );
    expect(parsed).toMatchObject({ token: "--abcdefgh", port: 0, serverName: "a=b", offlineFiles: ["--f.json"] });
    expect(parsed.peerInput.label).toBe("--x");
  });
});

function runUiCli(
  args: readonly string[],
  env: Readonly<Record<string, string>>,
): Promise<{ code: number | null; stdout: string; stderr: string }> {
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

describe("REVIEW-170: empty --host is an error and a non-loopback bind warns on stderr", () => {
  const rest = ["--port", "0", "--no-static", "--json-ready", "--exit-on-stdin-eof"];

  it.each([[["--host", ""]], [["--host="]], [["--host", "   "]]])("%j exits 1 without starting", async (hostArgs) => {
    const result = await runUiCli([...hostArgs, ...rest], {});
    expect(result.stdout).not.toContain('"ready":true');
    expect(result.stderr).toContain("--host requires a value");
    expect(result.code).toBe(1);
  });

  it.each(["", "   "])("BEHAVON_DEVTOOLS_HOST=%j listens on 127.0.0.1", async (value) => {
    const result = await runUiCli(rest, { BEHAVON_DEVTOOLS_HOST: value });
    const ready = JSON.parse(result.stdout.trim()) as { httpUrl: string };
    expect(new URL(ready.httpUrl).hostname).toBe("127.0.0.1");
    expect(result.code).toBe(0);
  });

  it("--host 0.0.0.0 --json-ready warns on stderr and keeps stdout to the JSON ready line", async () => {
    const result = await runUiCli(["--host", "0.0.0.0", ...rest], {});
    expect(result.stderr).toContain("Warning: binding to non-loopback host '0.0.0.0'");
    expect(result.stderr).toContain("unencrypted HTTP");
    expect(result.stderr).toContain("--peer-listen/--peer-connect");
    const lines = result.stdout.split("\n").filter((line) => line.length > 0);
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0]!)).toMatchObject({ ready: true });
    expect(result.code).toBe(0);
  });

  it("--host 127.0.0.1 --json-ready does not warn", async () => {
    const result = await runUiCli(["--host", "127.0.0.1", ...rest], {});
    expect(result.stdout).toContain('"ready":true');
    expect(result.stderr).not.toContain("Warning");
    expect(result.code).toBe(0);
  });
});

describe("REVIEW-170: createDevToolsUiServer rejects a blank host before listen()", () => {
  it.each(["", "   "])("createDevToolsUiServer({ host: %j }) throws a TypeError", (host) => {
    expect(() => createDevToolsUiServer({ host, port: 0, serveStatic: false })).toThrow(TypeError);
    expect(() => createDevToolsUiServer({ host, port: 0, serveStatic: false })).toThrow(
      /createDevToolsUiServer\(\{ host \}\).*127\.0\.0\.1 or 0\.0\.0\.0/,
    );
  });
});
