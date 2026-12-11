import { spawn, type ChildProcess } from "node:child_process";
import { describe, expect, it } from "vitest";

interface VerifyDevtoolsUiCliProcessOptions {
  readonly spawnProcess: () => ChildProcess;
  readonly fetchImpl?: typeof fetch;
  readonly timeoutMs?: number;
  readonly onSuccess?: () => void;
}

async function loadVerifiers(): Promise<{
  readonly verifyDevtoolsUiCliProcess: (
    options: VerifyDevtoolsUiCliProcessOptions,
  ) => Promise<void>;
  readonly verifyDevtoolsMcpCliProcess: (
    options: VerifyDevtoolsUiCliProcessOptions,
  ) => Promise<void>;
}> {
  return (await import(
    new URL("../../scripts/verify-pack-artifacts.mjs", import.meta.url).href
  )) as {
    readonly verifyDevtoolsUiCliProcess: (
      options: VerifyDevtoolsUiCliProcessOptions,
    ) => Promise<void>;
    readonly verifyDevtoolsMcpCliProcess: (
      options: VerifyDevtoolsUiCliProcessOptions,
    ) => Promise<void>;
  };
}

async function loadVerifier(): Promise<
  (options: VerifyDevtoolsUiCliProcessOptions) => Promise<void>
> {
  return (await loadVerifiers()).verifyDevtoolsUiCliProcess;
}

function spawnInlineNode(script: string): ChildProcess {
  return spawn(process.execPath, ["--input-type=module", "-e", script], {
    stdio: ["pipe", "pipe", "pipe"],
  });
}

const okHtmlFetch: typeof fetch = async () =>
  new Response("<!doctype html><html><body>ok</body></html>", { status: 200 });

describe("verifyDevtoolsUiCliProcess (BUG-077, BUG-078)", () => {
  it("passes when a single-chunk ready JSON line, HTML fetch, stdin EOF, and exit 0 occur in order", async () => {
    const verify = await loadVerifier();
    let fetchCount = 0;
    await verify({
      spawnProcess: () =>
        spawnInlineNode(`
          process.stdin.resume();
          process.stdin.on("end", () => process.exit(0));
          process.stdout.write(JSON.stringify({ url: "http://127.0.0.1:41234" }) + "\\n");
        `),
      fetchImpl: async (input) => {
        fetchCount += 1;
        return okHtmlFetch(input);
      },
      timeoutMs: 5_000,
      onSuccess: () => undefined,
    });
    expect(fetchCount).toBe(1);
  });

  it("passes when the ready JSON line arrives split across multiple stdout chunks (BUG-078)", async () => {
    const verify = await loadVerifier();
    let fetchCount = 0;
    await verify({
      spawnProcess: () =>
        spawnInlineNode(`
          const payload = JSON.stringify({ url: "http://127.0.0.1:41235" }) + "\\n";
          process.stdin.resume();
          process.stdin.on("end", () => process.exit(0));
          process.stdout.write(payload.slice(0, 5));
          setTimeout(() => process.stdout.write(payload.slice(5)), 60);
        `),
      fetchImpl: async (input) => {
        fetchCount += 1;
        return okHtmlFetch(input);
      },
      timeoutMs: 5_000,
      onSuccess: () => undefined,
    });
    expect(fetchCount).toBe(1);
  });

  it("rejects a complete malformed JSON line (BUG-078)", async () => {
    const verify = await loadVerifier();
    await expect(
      verify({
        spawnProcess: () =>
          spawnInlineNode(`
            process.stdin.resume();
            process.stdout.write('{"url": malformed}\\n');
          `),
        fetchImpl: okHtmlFetch,
        timeoutMs: 5_000,
        onSuccess: () => undefined,
      }),
    ).rejects.toThrow(SyntaxError);
  });

  it("rejects when the CLI exits with code 0 without emitting a ready message (BUG-077)", async () => {
    const verify = await loadVerifier();
    let fetchCalled = false;
    await expect(
      verify({
        spawnProcess: () => spawnInlineNode("process.exit(0);"),
        fetchImpl: async (input) => {
          fetchCalled = true;
          return okHtmlFetch(input);
        },
        timeoutMs: 5_000,
        onSuccess: () => undefined,
      }),
    ).rejects.toThrow(/before emitting ready JSON/);
    expect(fetchCalled).toBe(false);
  });

  it("rejects when the CLI exits with code 0 before HTML response verification finishes (BUG-077)", async () => {
    const verify = await loadVerifier();
    await expect(
      verify({
        spawnProcess: () =>
          spawnInlineNode(`
            process.stdout.write(JSON.stringify({ url: "http://127.0.0.1:41236" }) + "\\n");
            setTimeout(() => process.exit(0), 20);
          `),
        fetchImpl: async () => {
          await new Promise((resolve) => setTimeout(resolve, 120));
          return okHtmlFetch("http://127.0.0.1:41236");
        },
        timeoutMs: 5_000,
        onSuccess: () => undefined,
      }),
    ).rejects.toThrow(/before HTML response was verified/);
  });

  it("rejects when the CLI exits with a non-zero exit code", async () => {
    const verify = await loadVerifier();
    await expect(
      verify({
        spawnProcess: () => spawnInlineNode("process.exit(1);"),
        fetchImpl: okHtmlFetch,
        timeoutMs: 5_000,
        onSuccess: () => undefined,
      }),
    ).rejects.toThrow(/exited with code 1/);
  });
});

describe("verifyDevtoolsMcpCliProcess", () => {
  const unauthorizedFetch: typeof fetch = async () =>
    new Response("Unauthorized", { status: 401 });

  it("passes when split ready JSON, 401 auth check, stdin EOF, and exit 0 occur in order", async () => {
    const { verifyDevtoolsMcpCliProcess } = await loadVerifiers();
    let fetchCount = 0;
    await verifyDevtoolsMcpCliProcess({
      spawnProcess: () =>
        spawnInlineNode(`
          const payload = JSON.stringify({
            ready: true,
            httpUrl: "http://127.0.0.1:41237/mcp",
            port: 41237,
            token: "test-token-1234",
          }) + "\\n";
          process.stdin.resume();
          process.stdin.on("end", () => process.exit(0));
          process.stdout.write(payload.slice(0, 8));
          setTimeout(() => process.stdout.write(payload.slice(8)), 50);
        `),
      fetchImpl: async (input) => {
        fetchCount += 1;
        return unauthorizedFetch(input);
      },
      timeoutMs: 5_000,
      onSuccess: () => undefined,
    });
    expect(fetchCount).toBe(1);
  });

  it("rejects when the MCP CLI exits with code 0 before emitting ready JSON", async () => {
    const { verifyDevtoolsMcpCliProcess } = await loadVerifiers();
    await expect(
      verifyDevtoolsMcpCliProcess({
        spawnProcess: () => spawnInlineNode("process.exit(0);"),
        fetchImpl: unauthorizedFetch,
        timeoutMs: 5_000,
        onSuccess: () => undefined,
      }),
    ).rejects.toThrow(/before emitting ready JSON/);
  });

  it("rejects when unauthenticated MCP endpoint does not return 401", async () => {
    const { verifyDevtoolsMcpCliProcess } = await loadVerifiers();
    await expect(
      verifyDevtoolsMcpCliProcess({
        spawnProcess: () =>
          spawnInlineNode(`
            process.stdin.resume();
            process.stdout.write(JSON.stringify({
              ready: true,
              httpUrl: "http://127.0.0.1:41238/mcp",
              port: 41238,
              token: "test-token-1234",
            }) + "\\n");
          `),
        fetchImpl: async () => new Response("ok", { status: 200 }),
        timeoutMs: 5_000,
        onSuccess: () => undefined,
      }),
    ).rejects.toThrow(/Expected 401/);
  });
});
