// @vitest-environment node
// Connection blocking on the bridge port and the peer port of the DevTools MCP server (FEAT-046, FEAT-047,
// REVIEW-112). The HTTP server attaches the bridge to its own HTTP server; the CLI (stdio) starts a
// standalone bridge through the session manager. The two refuse a blocked upgrade differently. Each test
// runs with its own BEHAVON_DEVTOOLS_CONFIG_DIR (tests/setup/isolated-config-dir.ts).
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { WebSocket, WebSocketServer } from "ws";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  createBridgePqcClientHandshake,
  inspectionBridgeHandshakeTimeoutMs,
  inspectionBridgeMaxFrameBytes,
  inspectionBridgePreAuthMaxFrameBytes,
  inspectionBridgePreAuthMaxTotalBytes,
  inspectionBridgeProtocol,
  prepareBridgeConnectUrl,
  type DevToolsPeerConfig,
  type PqcServerFinishMessage,
  type PqcServerInitMessage,
} from "behavon/inspector";
import { createDevToolsMcpHttpServer, createDevToolsSessionManager } from "../src/index.js";
import { createNodePeerTransportAdapter } from "../src/peer-transport.js";

const PEER_TOKEN = "blocking-mcp-peer-token";
const WRONG_TOKEN = "this-is-the-wrong-token";
const OTHER_VERSION = "behavon-devtools-bridge/v999";
const GARBAGE_VERSION = "not a protocol \u0000 at all";
const CLI_DIST = "../dist/cli.js";
const CLI_BASE_ARGS: readonly string[] = ["--host", "127.0.0.1", "--port", "0", "--json-ready", "--exit-on-stdin-eof"];

const peerConfig = (): DevToolsPeerConfig => ({
  mode: "host-listen",
  listenHost: "127.0.0.1",
  listenPort: 0,
  peerToken: PEER_TOKEN,
});

interface Counts {
  readonly blockAfterDelayedFailures?: number;
  readonly blockAfterPermanentFailures?: number;
}

interface Target {
  /** Bridge URL without `?token=`. */
  readonly bridgeUrl: string;
  readonly bridgeToken: string;
  readonly peerUrl: () => string;
  readonly reconfigurePeer: () => Promise<void>;
  readonly stop: () => Promise<void>;
  /** What a refused upgrade gets on each port, in a delayed block and in the block list. */
  readonly refused: Record<Port, { readonly delayed: string; readonly permanent: string }>;
  /** The session list as JSON, where the target exposes it. */
  readonly sessionsJson?: () => string;
}
type Start = (counts?: Counts) => Promise<Target>;

/** createDevToolsMcpHttpServer: bridge attached to the MCP HTTP server, plus a peer listener. */
const startTarget: Start = async (counts) => {
  const server = createDevToolsMcpHttpServer({
    host: "127.0.0.1",
    port: 0,
    token: "blocking-mcp-http-token",
    peer: peerConfig(),
    ...counts,
  });
  const started = await server.start();
  const prepared = prepareBridgeConnectUrl(started.bridgeUrl!);
  return {
    bridgeUrl: prepared.connectUrl,
    bridgeToken: prepared.token!,
    peerUrl: () => server.getPeerStatus().listenUrl!,
    reconfigurePeer: async () => {
      await server.configurePeer(peerConfig());
    },
    stop: () => server.stop(),
    refused: {
      // The attached bridge and the peer transport write the status line only.
      bridge: { delayed: "HTTP 429", permanent: "HTTP 403" },
      peer: { delayed: "HTTP 429", permanent: "HTTP 403" },
    },
  };
};

/** createDevToolsSessionManager().startBridge without httpServer: the standalone bridge the CLI starts. */
const startStandalone: Start = async (counts) => {
  const manager = createDevToolsSessionManager(counts);
  const endpoint = await manager.startBridge({ host: "127.0.0.1", port: 0 });
  await manager.configurePeer(peerConfig());
  return {
    bridgeUrl: prepareBridgeConnectUrl(endpoint.url).connectUrl,
    bridgeToken: endpoint.token,
    peerUrl: () => manager.getPeerStatus().listenUrl!,
    reconfigurePeer: async () => {
      await manager.configurePeer(peerConfig());
    },
    stop: () => manager.closeAll(),
    sessionsJson: () => JSON.stringify(manager.listSessions()),
    refused: {
      // ws verifyClient answers with a body.
      bridge: { delayed: "HTTP 429 Too many failed handshakes", permanent: "HTTP 403 Blocked" },
      peer: { delayed: "HTTP 429", permanent: "HTTP 403" },
    },
  };
};

const VARIANTS: ReadonlyArray<readonly [string, Start, Port]> = [
  ["MCP HTTP server bridge port (attached)", startTarget, "bridge"],
  ["MCP HTTP server peer port", startTarget, "peer"],
  ["session-manager standalone bridge port (CLI)", startStandalone, "bridge"],
  ["session-manager peer port (CLI)", startStandalone, "peer"],
];
const BRIDGE_VARIANTS: ReadonlyArray<readonly [string, Start]> = [
  ["MCP HTTP server bridge port (attached)", startTarget],
  ["session-manager standalone bridge port (CLI)", startStandalone],
];
const PEER_VARIANTS: ReadonlyArray<readonly [string, Start]> = [
  ["MCP HTTP server peer port", startTarget],
  ["session-manager peer port (CLI)", startStandalone],
];

// ---------------------------------------------------------------------------------------------
// Raw client. Every wait polls with setImmediate so it keeps working while setTimeout is faked.

interface Dialed {
  readonly ws: WebSocket;
  readonly received: unknown[];
  /** "OPEN", or "HTTP <status> <body>" for a refused upgrade, or "ERR <message>". */
  result: string;
  close?: { readonly code: number; readonly reason: string };
  /** The TCP socket and its bytesWritten right after the Upgrade response. */
  wire?: { readonly socket: net.Socket; readonly base: number };
}

const opened: WebSocket[] = [];
afterEach(() => {
  vi.useRealTimers();
  for (const ws of opened.splice(0)) ws.terminate();
});

const immediate = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
async function waitFor(check: () => boolean, ms = 5000): Promise<boolean> {
  const deadline = performance.now() + ms;
  while (!check() && performance.now() < deadline) await immediate();
  return check();
}
const hasKind = (d: Dialed, kind: string): boolean => d.received.some((m) => (m as { kind?: string }).kind === kind);
const findKind = <T>(d: Dialed, kind: string): T => d.received.find((m) => (m as { kind?: string }).kind === kind) as T;

function dial(url: string, headers?: Record<string, string>): Promise<Dialed> {
  return new Promise((resolve) => {
    const ws = new WebSocket(url, headers !== undefined ? { headers } : undefined);
    opened.push(ws);
    const d: Dialed = { ws, received: [], result: "" };
    const done = (result: string): void => {
      if (d.result !== "") return;
      d.result = result;
      resolve(d);
    };
    ws.on("message", (data) => {
      try {
        d.received.push(JSON.parse(String(data)));
      } catch {
        d.received.push(String(data));
      }
    });
    ws.on("close", (code, reason) => {
      d.close = { code, reason: reason.toString("utf8") };
    });
    ws.once("upgrade", (res) => {
      d.wire = { socket: res.socket as net.Socket, base: (res.socket as net.Socket).bytesWritten };
    });
    ws.once("open", () => done("OPEN"));
    ws.once("unexpected-response", (_req, res) => {
      let body = "";
      res.on("data", (chunk: Buffer) => {
        body += chunk.toString("utf8");
      });
      res.on("end", () => {
        ws.terminate();
        done(`HTTP ${res.statusCode} ${body}`.trimEnd());
      });
    });
    ws.on("error", (err) => done(`ERR ${err.message}`));
  });
}

/** Whether an upgrade is admitted; an admitted socket is dropped before it sends anything (not a failure). */
async function admitted(url: string, headers?: Record<string, string>): Promise<string> {
  const d = await dial(url, headers);
  if (d.result === "OPEN") {
    d.ws.terminate();
    await waitFor(() => d.close !== undefined);
  }
  return d.result;
}

async function closedBy(d: Dialed): Promise<string> {
  await waitFor(() => d.close !== undefined);
  return d.close === undefined ? "STILL-OPEN" : `${d.close.code} ${d.close.reason}`;
}

/** Opens a socket and waits for pqc-server-init. Throws if the upgrade is refused. */
async function openWithInit(url: string, headers?: Record<string, string>): Promise<Dialed> {
  const d = await dial(url, headers);
  if (d.result !== "OPEN") throw new Error(`expected OPEN, got ${d.result}`);
  await waitFor(() => hasKind(d, "pqc-server-init") || d.close !== undefined);
  if (!hasKind(d, "pqc-server-init")) throw new Error("no pqc-server-init");
  return d;
}

/** Completes the PQC handshake. Returns the channel, or the close it got instead. */
async function pqc(d: Dialed, token: string) {
  const pending = await createBridgePqcClientHandshake(token).processServerInit(
    findKind<PqcServerInitMessage>(d, "pqc-server-init"),
  );
  d.ws.send(JSON.stringify(pending.clientFinish));
  await waitFor(() => hasKind(d, "pqc-server-finish") || d.close !== undefined);
  if (!hasKind(d, "pqc-server-finish")) {
    pending.destroy();
    return { channel: undefined, closed: await closedBy(d) };
  }
  return { channel: pending.verifyServerFinish(findKind<PqcServerFinishMessage>(d, "pqc-server-finish")), closed: "" };
}

type Port = "bridge" | "peer";
const urlOf = (t: Target, port: Port): string => (port === "bridge" ? t.bridgeUrl : t.peerUrl());
const tokenOf = (t: Target, port: Port): string => (port === "bridge" ? t.bridgeToken : PEER_TOKEN);
const helloOf = (port: Port): object =>
  port === "bridge"
    ? { protocol: inspectionBridgeProtocol, kind: "hello", runtimeId: `rt-${Math.random()}` }
    : { protocol: "behavon-devtools-peer/v2", kind: "peer-hello", nodeId: `node-${Math.random()}`, role: "consumer" };

/** A correct client: PQC with the right token, then hello. Returns the open socket, or what stopped it. */
async function authenticate(t: Target, port: Port, headers?: Record<string, string>): Promise<Dialed | string> {
  const d = await dial(urlOf(t, port), headers);
  if (d.result !== "OPEN") return d.result;
  await waitFor(() => hasKind(d, "pqc-server-init") || d.close !== undefined);
  const { channel, closed } = await pqc(d, tokenOf(t, port));
  if (channel === undefined) return `CLOSED ${closed}`;
  d.ws.send(JSON.stringify(channel.encrypt(JSON.stringify(helloOf(port)))));
  // Give the server a moment to refuse the hello if it would.
  await waitFor(() => d.close !== undefined, 150);
  channel.destroy();
  if (d.close !== undefined) return `CLOSED ${d.close.code} ${d.close.reason}`;
  return d;
}

/** A correct client that closes again. Returns "AUTH" or what stopped it. */
async function correctClient(t: Target, port: Port, headers?: Record<string, string>): Promise<string> {
  const d = await authenticate(t, port, headers);
  if (typeof d === "string") return d;
  await new Promise<void>((resolve) => {
    d.ws.once("close", () => resolve());
    d.ws.close(1000, "done");
  });
  return "AUTH";
}

// ---------------------------------------------------------------------------------------------
// Failure kinds. Each one opens a socket, fails, and returns the close the server sent.

type Failure = (t: Target, port: Port, headers?: Record<string, string>) => Promise<string>;

/** Our protocol string, but a message other than pqc-client-finish before the handshake. */
const wrongFirstMessage: Failure = async (t, port, headers) => {
  const d = await openWithInit(urlOf(t, port), headers);
  d.ws.send(JSON.stringify({ protocol: inspectionBridgeProtocol, kind: "hello", runtimeId: "plain" }));
  return closedBy(d);
};

/** Something that is not our format at all: not JSON. */
const NOT_OUR_FORMAT = `GET /admin HTTP/1.1 ${"z".repeat(300)}`;
const notOurFormat: Failure = async (t, port, headers) => {
  const d = await openWithInit(urlOf(t, port), headers);
  d.ws.send(NOT_OUR_FORMAT);
  return closedBy(d);
};

const wrongToken: Failure = async (t, port, headers) => {
  const d = await openWithInit(urlOf(t, port), headers);
  return (await pqc(d, WRONG_TOKEN)).closed;
};

const malformedClientFinish: Failure = async (t, port) => {
  const d = await openWithInit(urlOf(t, port));
  d.ws.send(JSON.stringify({ protocol: inspectionBridgeProtocol, kind: "pqc-client-finish" }));
  return closedBy(d);
};

const tamperedFrameAfterAuth: Failure = async (t, port) => {
  const d = await openWithInit(urlOf(t, port));
  const { channel } = await pqc(d, tokenOf(t, port));
  if (channel === undefined) throw new Error("handshake failed");
  const frame = channel.encrypt(JSON.stringify({ protocol: inspectionBridgeProtocol, kind: "hello", runtimeId: "x" }));
  channel.destroy();
  d.ws.send(JSON.stringify({ ...frame, ciphertext: (frame.ciphertext[0] === "A" ? "B" : "A") + frame.ciphertext.slice(1) }));
  return closedBy(d);
};

const versionMismatch = (protocol: string): Failure => async (t, port) => {
  const d = await openWithInit(urlOf(t, port));
  d.ws.send(JSON.stringify({ protocol, kind: "hello", runtimeId: "old-app" }));
  // The bridge port answers with a notice and keeps the socket for 15 s; the client gives up.
  await waitFor(() => hasKind(d, "protocol-mismatch") || d.close !== undefined);
  const outcome = d.close !== undefined ? `${d.close.code} ${d.close.reason}` : `NOTICE ${JSON.stringify(findKind(d, "protocol-mismatch"))}`;
  d.ws.terminate();
  await waitFor(() => d.close !== undefined);
  return outcome;
};

/** A pqc-client-finish padded to exactly `bytes` UTF-8 bytes. */
function paddedClientFinish(bytes: number): string {
  const frame = (pad: string): string => JSON.stringify({ protocol: inspectionBridgeProtocol, kind: "pqc-client-finish", pad });
  const text = frame("x".repeat(bytes - frame("").length));
  if (Buffer.byteLength(text) !== bytes) throw new Error("padding");
  return text;
}

/** Sends one frame of `bytes` bytes before the PQC handshake and reads the close. */
const frameBeforeAuth = (bytes: number): Failure => async (t, port) => {
  const d = await openWithInit(urlOf(t, port));
  d.ws.send(paddedClientFinish(bytes));
  return closedBy(d);
};

/** Runs with setTimeout faked: open, advance past the handshake timeout, read the close. */
const handshakeTimeout: Failure = async (t, port) => {
  // Date is faked along with the timers, from where it stands, so a test's faked clock goes on.
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"], now: Date.now() });
  try {
    const d = await openWithInit(urlOf(t, port));
    vi.advanceTimersByTime(inspectionBridgeHandshakeTimeoutMs + 50);
    return await closedBy(d);
  } finally {
    vi.useRealTimers();
  }
};

async function withTargetOf(body: (t: Target) => Promise<void>, start: Start, counts?: Counts): Promise<void> {
  const t = await start(counts);
  try {
    await body(t);
  } finally {
    await t.stop();
  }
}

const guardDir = (): string => path.join(process.env.BEHAVON_DEVTOOLS_CONFIG_DIR!, "behavon-devtools");
const blockListPath = (): string => path.join(guardDir(), "blocked-ips.txt");
const logPath = (): string => path.join(guardDir(), "connection-log.jsonl");
const blockList = (): string => (existsSync(blockListPath()) ? readFileSync(blockListPath(), "utf8") : "");
const logLines = (): Array<Record<string, unknown>> =>
  existsSync(logPath())
    ? readFileSync(logPath(), "utf8").trim().split("\n").filter((l) => l.length > 0).map((l) => JSON.parse(l) as Record<string, unknown>)
    : [];

/** Fakes only Date, from now on; returns a function that moves it forward. */
function fakeClock(): (ms: number) => void {
  let now = Date.now();
  vi.useFakeTimers({ toFake: ["Date"], now });
  return (ms) => {
    now = Math.max(now, Date.now()) + ms;
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ["Date"], now });
  };
}

/** Claude's defaults (2026-12-24) in connection-guard.ts: the first and the second delayed block. */
const FIRST_DELAY_MS = 60_000;
const SECOND_DELAY_MS = 600_000;

const DELAYED_KINDS: ReadonlyArray<readonly [string, Failure, Record<Port, string>]> = [
  ["a client-finish made with the wrong token", wrongToken, {
    bridge: "1008 PQC handshake authentication failed",
    peer: "1008 Peer PQC handshake authentication failed",
  }],
  ["our protocol string with a message other than pqc-client-finish", wrongFirstMessage, {
    bridge: "1008 PQC handshake required",
    peer: "1008 PQC handshake required",
  }],
  ["a malformed client-finish", malformedClientFinish, {
    bridge: "1008 PQC handshake authentication failed",
    peer: "1008 Peer PQC handshake authentication failed",
  }],
  ["a handshake timeout (setTimeout faked)", handshakeTimeout, {
    bridge: "1008 PQC handshake timed out",
    peer: "1008 Peer PQC handshake timed out",
  }],
];

describe.each(VARIANTS)("%s: connection blocking (FEAT-047)", (_variant, start, port) => {
  it("a first message that is not our format puts the IP in the block list at once", async () => {
    await withTargetOf(async (t) => {
      expect(await notOurFormat(t, port)).toBe(port === "bridge" ? "1008 Bridge protocol not recognized" : "1008 Peer protocol not recognized");
      expect(blockList()).toBe("127.0.0.1\n");
      expect(await admitted(urlOf(t, port))).toBe(t.refused[port].permanent);
      // The correct token does not help, and the other port of the same host is blocked too.
      expect(await correctClient(t, port)).toBe(t.refused[port].permanent);
      const other: Port = port === "bridge" ? "peer" : "bridge";
      expect(await admitted(urlOf(t, other))).toBe(t.refused[other].permanent);
    }, start);
  }, 30_000);

  it("deleting the line from the block list file unblocks the IP", async () => {
    await withTargetOf(async (t) => {
      await notOurFormat(t, port);
      expect(await admitted(urlOf(t, port))).toBe(t.refused[port].permanent);
      writeFileSync(blockListPath(), "# blocked by Behavon DevTools\n10.1.2.3\n");
      expect(await correctClient(t, port)).toBe("AUTH");
    }, start);
  }, 30_000);

  it("the block list is a file: a new server instance still refuses the IP", async () => {
    await withTargetOf(async (t) => {
      await notOurFormat(t, port);
    }, start);
    await withTargetOf(async (t) => {
      expect(await correctClient(t, port)).toBe(t.refused[port].permanent);
    }, start);
  }, 30_000);

  it.each(DELAYED_KINDS)("%s is the delayed kind: blocked for a while, longer the second time, in the block list the third time", async (_name, failure, close) => {
    await withTargetOf(async (t) => {
      const advance = fakeClock();
      expect(await failure(t, port)).toBe(close[port]);
      expect(blockList()).toBe("");
      expect(await admitted(urlOf(t, port))).toBe(t.refused[port].delayed);
      advance(FIRST_DELAY_MS - 10_000);
      expect(await admitted(urlOf(t, port))).toBe(t.refused[port].delayed);
      // The handshake timeout itself moves the clock by 5 s, hence the margin.
      advance(20_000);
      expect(await failure(t, port)).toBe(close[port]);
      advance(FIRST_DELAY_MS + 10_000);
      expect(await admitted(urlOf(t, port))).toBe(t.refused[port].delayed);
      advance(SECOND_DELAY_MS);
      expect(await failure(t, port)).toBe(close[port]);
      expect(blockList()).toBe("127.0.0.1\n");
      advance(SECOND_DELAY_MS * 10);
      expect(await admitted(urlOf(t, port))).toBe(t.refused[port].permanent);
    }, start);
  }, 30_000);

  it("an authenticated connection from the IP clears its count: two failures, a success, two failures leave it unlisted", async () => {
    await withTargetOf(async (t) => {
      const advance = fakeClock();
      for (let round = 0; round < 2; round += 1) {
        await wrongToken(t, port);
        advance(FIRST_DELAY_MS + 1);
        await wrongToken(t, port);
        advance(SECOND_DELAY_MS + 1);
        expect(await correctClient(t, port)).toBe("AUTH");
      }
      expect(blockList()).toBe("");
    }, start);
  }, 30_000);

  it("the two counts come from the options: delayed 1 lists the IP on the first wrong token, permanent 2 needs two foreign messages", async () => {
    await withTargetOf(async (t) => {
      await wrongToken(t, port);
      expect(await admitted(urlOf(t, port))).toBe(t.refused[port].permanent);
    }, start, { blockAfterDelayedFailures: 1 });
    writeFileSync(blockListPath(), "");
    await withTargetOf(async (t) => {
      await notOurFormat(t, port);
      // The permanent kind below its count blocks nothing.
      expect(await admitted(urlOf(t, port))).toBe("OPEN");
      await notOurFormat(t, port);
      expect(await admitted(urlOf(t, port))).toBe(t.refused[port].permanent);
    }, start, { blockAfterPermanentFailures: 2 });
  }, 30_000);

  it.each([
    ["one byte over the frame limit", frameBeforeAuth(inspectionBridgePreAuthMaxFrameBytes + 1)],
    ["over the 32 MiB ceiling", frameBeforeAuth(inspectionBridgeMaxFrameBytes + 1)],
  ])("before authentication a frame %s is the permanent kind", async (_name, failure) => {
    await withTargetOf(async (t) => {
      await failure(t, port);
      expect(await admitted(urlOf(t, port))).toBe(t.refused[port].permanent);
    }, start);
  }, 60_000);

  it("before authentication a frame of exactly the limit is read and fails as a handshake: the delayed kind", async () => {
    await withTargetOf(async (t) => {
      expect(await frameBeforeAuth(inspectionBridgePreAuthMaxFrameBytes)(t, port)).toBe(
        port === "bridge" ? "1008 PQC handshake authentication failed" : "1008 Peer PQC handshake authentication failed",
      );
      expect(await admitted(urlOf(t, port))).toBe(t.refused[port].delayed);
    }, start);
  }, 30_000);

  it("a frame declared as 8 MiB is cut off after about 129 KiB, before it completes, and is the permanent kind", async () => {
    await withTargetOf(async (t) => {
      expect(await partialLargeFrame(urlOf(t, port))).toBe("CLOSED");
      expect(await admitted(urlOf(t, port))).toBe(t.refused[port].permanent);
    }, start);
  }, 60_000);

  it("the connection log has one line per refusal, folds repeats into a count, and leaves out listed IPs (FEAT-046)", async () => {
    await withTargetOf(async (t) => {
      const advance = fakeClock();
      await wrongToken(t, port, { Origin: "http://localhost:3000" });
      await admitted(urlOf(t, port));
      await admitted(urlOf(t, port));
      await admitted(urlOf(t, port));
      advance(FIRST_DELAY_MS + 1);
      await notOurFormat(t, port, { Origin: "http://localhost:3000" });
      const listed = logLines().length;
      for (let i = 0; i < 5; i += 1) await admitted(urlOf(t, port));
      expect(logLines().length).toBe(listed);
    }, start);
    const lines = logLines();
    expect(lines.map((l) => [l.port, l.ip, l.reason, l.count])).toEqual([
      [port, "127.0.0.1", port === "bridge" ? "PQC handshake authentication failed" : "Peer PQC handshake authentication failed", 1],
      [port, "127.0.0.1", "Refused during a delayed block", 1],
      [port, "127.0.0.1", "Refused during a delayed block", 2],
      [port, "127.0.0.1", port === "bridge" ? "Bridge protocol not recognized" : "Peer protocol not recognized", 1],
    ]);
    expect(lines[0]!.origin).toBe("http://localhost:3000");
    expect(typeof lines[0]!.time).toBe("string");
    expect(lines[2]!.since).toBe(lines[1]!.time);
    // What the other side sent: its first 128 characters and its full length.
    expect(lines[3]!.sample).toBe(NOT_OUR_FORMAT.slice(0, 128));
    expect(lines[3]!.length).toBe(Buffer.byteLength(NOT_OUR_FORMAT));
  }, 30_000);
});

describe.each(BRIDGE_VARIANTS)("%s: the block key is the IP (REVIEW-112)", (_variant, start) => {
  it("failures under different Origins count together, and an Origin-less client is refused too", async () => {
    await withTargetOf(async (t) => {
      const advance = fakeClock();
      for (const originPort of [3000, 3001, 3002]) {
        await wrongToken(t, "bridge", { Origin: `http://localhost:${originPort}` });
        advance(SECOND_DELAY_MS + 1);
      }
      expect(await admitted(t.bridgeUrl, { Origin: "http://localhost:3003" })).toBe(t.refused.bridge.permanent);
      expect(await admitted(t.bridgeUrl)).toBe(t.refused.bridge.permanent);
    }, start);
  }, 30_000);

  it("a delayed block under one Origin refuses another Origin", async () => {
    await withTargetOf(async (t) => {
      await wrongToken(t, "bridge", { Origin: "http://localhost:3000" });
      expect(await admitted(t.bridgeUrl, { Origin: "http://localhost:5173" })).toBe(t.refused.bridge.delayed);
      expect(await admitted(t.bridgeUrl)).toBe(t.refused.bridge.delayed);
    }, start);
  }, 30_000);

  it("refusals during a delayed block fold into one count whatever the Origin (BUG-209)", async () => {
    await withTargetOf(async (t) => {
      await wrongToken(t, "bridge", { Origin: "http://localhost:3000" });
      for (let i = 0; i < 5; i += 1) {
        expect(await admitted(t.bridgeUrl, { Origin: `http://localhost:${20000 + i}` })).toBe(t.refused.bridge.delayed);
      }
    }, start);
    const refusals = logLines().filter((l) => l.reason === "Refused during a delayed block");
    expect(refusals.map((l) => l.count)).toEqual([1, 4]);
    expect(refusals[0]!.origin).toBe("http://localhost:20000");
    // The folded line covers several Origins, so it names none.
    expect(refusals[1]!.origin).toBeUndefined();
  }, 30_000);

  it("a well-formed other version is the delayed kind and gets the mismatch notice", async () => {
    await withTargetOf(async (t) => {
      expect(await versionMismatch(OTHER_VERSION)(t, "bridge")).toBe(
        `NOTICE ${JSON.stringify({ protocol: inspectionBridgeProtocol, kind: "protocol-mismatch", received: OTHER_VERSION })}`,
      );
      expect(await admitted(t.bridgeUrl)).toBe(t.refused.bridge.delayed);
    }, start);
  }, 30_000);

  it("a protocol string of another form is closed at once without a session or notice, and is the permanent kind", async () => {
    await withTargetOf(async (t) => {
      const d = await openWithInit(t.bridgeUrl);
      d.ws.send(JSON.stringify({ protocol: GARBAGE_VERSION, kind: "hello", runtimeId: "not-behavon" }));
      expect(await closedBy(d)).toBe("1008 Bridge protocol not recognized");
      expect(hasKind(d, "protocol-mismatch")).toBe(false);
      if (t.sessionsJson !== undefined) {
        expect(t.sessionsJson()).not.toContain("not a protocol");
        expect(t.sessionsJson()).not.toContain("protocolMismatch");
      }
      expect(await admitted(t.bridgeUrl)).toBe(t.refused.bridge.permanent);
    }, start);
  }, 30_000);

  it("a tampered frame after authentication is not counted: 25 of them do not block", async () => {
    await withTargetOf(async (t) => {
      for (let i = 0; i < 25; i += 1) {
        expect(await tamperedFrameAfterAuth(t, "bridge")).toBe("1008 PQC frame decryption or sequence check failed");
      }
      expect(await correctClient(t, "bridge")).toBe("AUTH");
    }, start);
  }, 30_000);

  it("a frame over the 32 MiB limit after authentication closes that app with 1009 and is not counted", async () => {
    await withTargetOf(async (t) => {
      const d = await authenticate(t, "bridge");
      if (typeof d === "string") throw new Error(d);
      d.ws.send(Buffer.alloc(33 * 1024 * 1024, 0x78));
      await waitFor(() => d.close !== undefined, 10_000);
      expect(d.close?.code).toBe(1009);
      expect(await correctClient(t, "bridge")).toBe("AUTH");
      expect(logLines().some((l) => l.reason === "Frame too large")).toBe(false);
    }, start);
  }, 30_000);

  it("pending-handshake cap: the 9th silent socket evicts the oldest with 1013, and evictions are not counted", async () => {
    await withTargetOf(async (t) => {
      const silent: Dialed[] = [];
      for (let i = 0; i < 8; i += 1) silent.push(await openWithInit(t.bridgeUrl));
      expect(silent.every((d) => d.close === undefined)).toBe(true);
      silent.push(await openWithInit(t.bridgeUrl));
      expect(await closedBy(silent[0]!)).toBe("1013 Evicted unauthenticated bridge socket");
      expect(silent.slice(1).every((d) => d.close === undefined)).toBe(true);
      for (let i = 0; i < 30; i += 1) silent.push(await openWithInit(t.bridgeUrl));
      expect(await correctClient(t, "bridge")).toBe("AUTH");
    }, start);
  }, 30_000);

  it("local apps keep connecting side by side: the one-connection rule is only for the peer port", async () => {
    await withTargetOf(async (t) => {
      const first = await authenticate(t, "bridge");
      expect(typeof first).not.toBe("string");
      expect(await correctClient(t, "bridge")).toBe("AUTH");
    }, start);
  }, 30_000);
});

describe.each(PEER_VARIANTS)("%s: peer port rules (FEAT-047)", (_variant, start) => {
  it("while an authenticated connection is open no new connection is taken, and one is taken again after it closes", async () => {
    await withTargetOf(async (t) => {
      const first = await authenticate(t, "peer");
      if (typeof first === "string") throw new Error(first);
      expect(await admitted(t.peerUrl())).toBe("HTTP 503");
      expect(await admitted(t.peerUrl().replace(/\/peer$/, "/peer-pair"))).toBe("HTTP 503");
      await new Promise<void>((resolve) => {
        first.ws.once("close", () => resolve());
        first.ws.close(1000, "done");
      });
      expect(await correctClient(t, "peer")).toBe("AUTH");
    }, start);
  }, 30_000);

  it("a version mismatch is the delayed kind and only a Behavon protocol string is quoted back", async () => {
    await withTargetOf(async (t) => {
      expect(await versionMismatch(OTHER_VERSION)(t, "peer")).toBe(
        `1008 Peer protocol mismatch: expected '${inspectionBridgeProtocol}', got '${OTHER_VERSION}'`,
      );
      expect(await admitted(t.peerUrl())).toBe(t.refused.peer.delayed);
    }, start);
    await withTargetOf(async (t) => {
      writeFileSync(blockListPath(), "");
      expect(await versionMismatch(GARBAGE_VERSION)(t, "peer")).toBe("1008 Peer protocol not recognized");
      expect(await admitted(t.peerUrl())).toBe(t.refused.peer.permanent);
    }, start);
  }, 30_000);

  it("a tampered frame after authentication is the delayed kind", async () => {
    await withTargetOf(async (t) => {
      expect(await tamperedFrameAfterAuth(t, "peer")).toBe("1008 Peer PQC frame decryption or sequence check failed");
      expect(await admitted(t.peerUrl())).toBe(t.refused.peer.delayed);
    }, start);
  }, 30_000);

  it("/peer-pair failures share the block with /peer", async () => {
    await withTargetOf(async (t) => {
      const d = await dial(t.peerUrl().replace(/\/peer$/, "/peer-pair"));
      expect(d.result).toBe("OPEN");
      expect(await closedBy(d)).toBe("1008 No pairing offer is open");
      expect(await admitted(t.peerUrl())).toBe(t.refused.peer.delayed);
    }, start);
  }, 30_000);

  it("reconfiguring the peer listener keeps the block", async () => {
    await withTargetOf(async (t) => {
      await wrongToken(t, "peer");
      await t.reconfigurePeer();
      expect(await admitted(t.peerUrl())).toBe(t.refused.peer.delayed);
    }, start);
  }, 30_000);
});

describe.each(VARIANTS)("%s: frames after authentication (REVIEW-174)", (_variant, start, port) => {
  it("after authentication a frame far over the pre-authentication limit passes", async () => {
    await withTargetOf(async (t) => {
      const d = await openWithInit(urlOf(t, port));
      const { channel } = await pqc(d, tokenOf(t, port));
      if (channel === undefined) throw new Error("handshake failed");
      const pad = "x".repeat(4 * 1024 * 1024);
      const hello =
        port === "bridge"
          ? { protocol: inspectionBridgeProtocol, kind: "hello", runtimeId: "big-hello", sessionLabel: pad }
          : { protocol: "behavon-devtools-peer/v2", kind: "peer-hello", nodeId: "node-big", role: "consumer", pad };
      const frame = JSON.stringify(channel.encrypt(JSON.stringify(hello)));
      channel.destroy();
      expect(Buffer.byteLength(frame)).toBeGreaterThan(4 * 1024 * 1024);
      d.ws.send(frame);
      if (port === "bridge" && t.sessionsJson !== undefined) {
        expect(await waitFor(() => t.sessionsJson!().includes("big-hello"))).toBe(true);
      } else {
        await waitFor(() => d.close !== undefined, 300);
      }
      expect(d.close).toBeUndefined();
    }, start);
  }, 30_000);

  it("a normal handshake sends far fewer bytes than the limit and is not cut off", async () => {
    await withTargetOf(async (t) => {
      const d = await openWithInit(urlOf(t, port));
      const { channel } = await pqc(d, tokenOf(t, port));
      if (channel === undefined) throw new Error("handshake failed");
      channel.destroy();
      const sent = d.wire!.socket.bytesWritten - d.wire!.base;
      expect(sent).toBeGreaterThan(1700);
      expect(sent).toBeLessThan(inspectionBridgePreAuthMaxTotalBytes / 50);
      expect(d.close).toBeUndefined();
    }, start);
  }, 30_000);
});

/**
 * Upgrades a raw TCP socket, then writes the header of one text frame declaring 8 MiB and only about
 * 200 KiB of its payload (the raw-byte limit is about 129 KiB), and stops. Returns "CLOSED" if the host drops the socket within `ms` (well
 * under the 5 s handshake timeout), so before the frame could ever complete.
 */
async function partialLargeFrame(url: string, ms = 2000): Promise<string> {
  const u = new URL(url);
  const sock = net.connect(Number(u.port), u.hostname);
  sock.on("error", () => undefined);
  let closed = false;
  sock.on("close", () => {
    closed = true;
  });
  let head = "";
  const onHead = (chunk: Buffer): void => {
    head += chunk.toString("latin1");
  };
  sock.on("data", onHead);
  sock.write(
    `GET ${u.pathname}${u.search} HTTP/1.1\r\nHost: ${u.host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n` +
      `Sec-WebSocket-Key: ${randomBytes(16).toString("base64")}\r\nSec-WebSocket-Version: 13\r\n\r\n`,
  );
  await waitFor(() => head.includes("\r\n\r\n") || closed);
  sock.off("data", onHead);
  if (!head.startsWith("HTTP/1.1 101")) {
    sock.destroy();
    return head.split("\r\n")[0] ?? "NO RESPONSE";
  }
  const header = Buffer.alloc(14);
  header[0] = 0x81;
  header[1] = 0x80 | 127;
  header.writeBigUInt64BE(8n * 1024n * 1024n, 2);
  randomBytes(4).copy(header, 10);
  sock.write(header);
  for (let i = 0; i < 200 && !closed; i += 1) {
    sock.write(Buffer.alloc(1024, 0x20));
    await immediate();
  }
  const result = (await waitFor(() => closed, ms)) ? "CLOSED" : "OPEN";
  sock.destroy();
  return result;
}

describe("peer dialer (createNodePeerTransportAdapter().connect) frame limits", () => {
  async function listen(onConnection: (ws: WebSocket) => void): Promise<{ url: string; close: () => Promise<void> }> {
    const wss = new WebSocketServer({ host: "127.0.0.1", port: 0 });
    await new Promise<void>((resolve) => wss.once("listening", () => resolve()));
    wss.on("connection", onConnection);
    const { port } = wss.address() as net.AddressInfo;
    return {
      url: `ws://127.0.0.1:${port}/peer`,
      close: async () => {
        for (const c of wss.clients) c.terminate();
        await new Promise<void>((resolve) => wss.close(() => resolve()));
      },
    };
  }

  it("before authentication the dialer drops a listener whose frame declared as 8 MiB passes the raw-byte limit, before it completes", async () => {
    // A raw listener: answers the Upgrade by hand, then writes the header of one 8 MiB text frame and
    // about 200 KiB of it, and stops.
    let serverSide: net.Socket | undefined;
    const srv = net.createServer((sock) => {
      serverSide = sock;
      sock.on("error", () => undefined);
      let head = "";
      sock.on("data", (chunk: Buffer) => {
        if (head.includes("\r\n\r\n")) return;
        head += chunk.toString("latin1");
        if (!head.includes("\r\n\r\n")) return;
        const key = /sec-websocket-key: *(\S+)/i.exec(head)![1]!;
        const accept = createHash("sha1").update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
        sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
        setTimeout(() => {
          const header = Buffer.alloc(10);
          header[0] = 0x81;
          header[1] = 127;
          header.writeBigUInt64BE(8n * 1024n * 1024n, 2);
          sock.write(header);
          for (let i = 0; i < 200 && !sock.destroyed; i += 1) sock.write(Buffer.alloc(1024, 0x20));
        }, 100);
      });
    });
    await new Promise<void>((resolve) => srv.listen(0, "127.0.0.1", () => resolve()));
    const { port } = srv.address() as net.AddressInfo;
    try {
      const received: string[] = [];
      let closed = false;
      createNodePeerTransportAdapter().connect({
        url: `ws://127.0.0.1:${port}/peer`,
        onOpen: (socket) => socket.onMessage((text) => received.push(text)),
        onError: () => undefined,
        onClose: () => {
          closed = true;
        },
      });
      expect(await waitFor(() => closed, 3000)).toBe(true);
      expect(received).toEqual([]);
    } finally {
      serverSide?.destroy();
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  }, 30_000);

  it("after authentication the dialer accepts a 32 MiB frame and refuses a larger one with 1009", async () => {
    const server = await listen((ws) => {
      ws.once("message", () => {
        ws.send("a".repeat(inspectionBridgeMaxFrameBytes));
        ws.send("b".repeat(inspectionBridgeMaxFrameBytes + 1));
      });
    });
    try {
      const lengths: number[] = [];
      const errors: string[] = [];
      let closed = false;
      createNodePeerTransportAdapter().connect({
        url: server.url,
        onOpen: (socket) => {
          socket.onMessage((text) => lengths.push(text.length));
          socket.onError((err) => errors.push(err.message));
          socket.markAuthenticated?.();
          socket.send("go");
        },
        onError: () => undefined,
        onClose: () => {
          closed = true;
        },
      });
      expect(await waitFor(() => closed, 20_000)).toBe(true);
      expect(lengths).toEqual([inspectionBridgeMaxFrameBytes]);
      expect(errors.join()).toContain("Max payload size exceeded");
    } finally {
      await server.close();
    }
  }, 60_000);
});

describe("CLI options --block-after-delayed and --block-after-permanent (FEAT-047)", () => {
  const cliPath = fileURLToPath(new URL(CLI_DIST, import.meta.url));
  /** Starts the compiled CLI with `args` and resolves with its ready line, or with its exit and stderr. */
  function runCli(args: readonly string[]): Promise<{ readonly ready?: { readonly bridgeUrl: string }; readonly exit?: string; readonly stop: () => void }> {
    return new Promise((resolve) => {
      const child = spawn(process.execPath, [cliPath, ...CLI_BASE_ARGS, ...args], { stdio: ["pipe", "pipe", "pipe"], env: process.env });
      let out = "";
      let err = "";
      const stop = (): void => {
        child.stdin.end();
      };
      // A failed or timed-out test must not leave the CLI running.
      onTestFinished(() => {
        if (child.exitCode === null && child.signalCode === null) child.kill();
      });
      child.stdout.on("data", (chunk: Buffer) => {
        out += chunk.toString("utf8");
        const line = out.split("\n").find((l) => l.trim().startsWith("{"));
        if (line !== undefined) resolve({ ready: JSON.parse(line) as { bridgeUrl: string }, stop });
      });
      child.stderr.on("data", (chunk: Buffer) => {
        err += chunk.toString("utf8");
      });
      child.once("exit", (code) => resolve({ exit: `${String(code)} ${err}`, stop }));
    });
  }

  it("rejects a count below 1", async () => {
    const result = await runCli(["--block-after-delayed=0"]);
    expect(result.exit).toMatch(/--block-after-delayed must be an integer between 1 and 1,000,000/);
    const other = await runCli(["--block-after-permanent", "x"]);
    expect(other.exit).toMatch(/--block-after-permanent must be an integer between 1 and 1,000,000/);
  }, 30_000);

  it("--block-after-delayed 1 lists the IP on the first wrong token", async () => {
    const result = await runCli(["--block-after-delayed", "1"]);
    try {
      const url = prepareBridgeConnectUrl(result.ready!.bridgeUrl).connectUrl;
      const d = await openWithInit(url);
      expect((await pqc(d, WRONG_TOKEN)).closed).toMatch(/^1008 /);
      expect(await admitted(url)).toMatch(/^HTTP 403/);
      expect(blockList()).toBe("127.0.0.1\n");
    } finally {
      result.stop();
    }
  }, 30_000);
});
