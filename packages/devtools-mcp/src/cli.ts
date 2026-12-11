#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createDevToolsSessionManager } from "./bridge-host.js";
import { parseBlockCount } from "./connection-guard.js";
import { isBlankHost, isLoopbackHost, nonLoopbackWarning } from "./host-option.js";
import { createDevToolsMcpHttpServer } from "./http-server.js";
import { createBehavonDevToolsMcpServer } from "./mcp-server.js";
import { forgetPeerKey, onListenerPaired, planPeerFromCli, runPeerPlan, type PeerCliInput, type PeerCliPlan } from "./peer-keys.js";

function logPeer(line: string): void {
  process.stderr.write(`[behavon-devtools-mcp] ${line}\n`);
}

const ignoreEpipe = (err: NodeJS.ErrnoException): void => {
  if (err.code !== "EPIPE") throw err;
};
process.stdout.on("error", ignoreEpipe);
process.stderr.on("error", ignoreEpipe);

interface CliOptions {
  readonly transport: "http" | "stdio";
  readonly host: string;
  readonly sessionDir: string | undefined;
  readonly port: number;
  readonly token: string | undefined;
  readonly enableBridge: boolean;
  readonly offlineSessions: readonly string[];
  readonly verbose: boolean;
  readonly jsonReady: boolean;
  readonly exitOnStdinEof: boolean;
  readonly peerInput: PeerCliInput;
  readonly blockAfterDelayedFailures: number | undefined;
  readonly blockAfterPermanentFailures: number | undefined;
}


function parsePortValue(raw: string | undefined): number {
  if (typeof raw !== "string" || !/^\d+$/.test(raw)) {
    throw new RangeError(`Invalid --port value: ${String(raw)}`);
  }
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 65535) {
    throw new RangeError(`Invalid --port value: ${raw}`);
  }
  return parsed;
}

const VALUE_FLAGS: ReadonlySet<string> = new Set([
  "--host",
  "--session-dir",
  "--port",
  "--token",
  "--session",
  "--peer-role",
  "--peer-listen",
  "--peer-connect",
  "--peer-token",
  "--peer-label",
  "--peer-pair-uri",
  "--peer-advertise",
  "--block-after-delayed",
  "--block-after-permanent",
]);

const SWITCH_FLAGS: readonly string[] = [
  "--http",
  "--stdio",
  "--json-ready",
  "--exit-on-stdin-eof",
  "--no-bridge",
  "--verbose",
  "--peer-pair",
  "--peer-forget",
  "--peer-await-pairing",
];

function editDistance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1) {
      row[j] = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = row;
  }
  return prev[b.length]!;
}

function unknownArgumentError(arg: string): Error {
  let best: string | undefined;
  let bestDistance = 3;
  if (arg.startsWith("--")) {
    for (const known of [...VALUE_FLAGS, ...SWITCH_FLAGS]) {
      const distance = editDistance(arg, known);
      if (distance < bestDistance) {
        best = known;
        bestDistance = distance;
      }
    }
  }
  return new Error(`Unknown argument: ${arg}${best !== undefined ? ` (did you mean ${best}?)` : ""}`);
}

// Splits "--opt=value" into "--opt" and its value. Indices in `inline` hold such values, which may start with "--".
function expandInlineValues(raw: readonly string[]): { argv: string[]; inline: Set<number> } {
  const argv: string[] = [];
  const inline = new Set<number>();
  for (const arg of raw) {
    const eq = arg.indexOf("=");
    if (!arg.startsWith("--") || eq < 0) {
      argv.push(arg);
      continue;
    }
    const name = arg.slice(0, eq);
    const value = arg.slice(eq + 1);
    if (VALUE_FLAGS.has(name)) {
      if (value.length === 0) throw new Error(`${name} requires a value`);
      argv.push(name, value);
      inline.add(argv.length - 1);
    } else if (SWITCH_FLAGS.includes(name)) {
      throw new Error(`${name} does not take a value`);
    } else {
      throw unknownArgumentError(name);
    }
  }
  return { argv, inline };
}

function parseCliArgs(rawArgv: readonly string[]): CliOptions {
  const { argv, inline } = expandInlineValues(rawArgv);
  let sessionDir: string | undefined;
  let host = process.env.BEHAVON_DEVTOOLS_HOST?.trim() || "127.0.0.1";
  // Environment variables are defaults for missing flags: an empty value counts as unset, and the
  // port variable is validated only when --port is absent.
  let port: number | undefined;
  const envToken = process.env.BEHAVON_DEVTOOLS_TOKEN;
  let token = envToken !== undefined && envToken.length > 0 ? envToken : undefined;
  let enableBridge = true;
  let verbose = false;
  let explicitHttp = false;
  let explicitStdio = false;
  let jsonReady = false;
  let exitOnStdinEof = false;
  let peerRole: string | undefined;
  let peerListen: string | undefined;
  let peerConnect: string | undefined;
  let peerToken: string | undefined;
  let peerLabel: string | undefined;
  let peerPair = false;
  let peerPairUri: string | undefined;
  let peerAdvertise: string | undefined;
  let peerForget = false;
  let peerAwaitPairing = false;
  let blockAfterDelayedFailures: number | undefined;
  let blockAfterPermanentFailures: number | undefined;
  const offlineSessions: string[] = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    // A separate value never starts with "--": "--token --host" is a missing value, not the token "--host".
    // Such a value is passed as "--token=--value" instead.
    if (VALUE_FLAGS.has(arg) && (i + 1 >= argv.length || (!inline.has(i + 1) && argv[i + 1]!.startsWith("--")))) {
      throw new Error(`${arg} requires a value`);
    }
    if (arg === "--http") {
      explicitHttp = true;
    } else if (arg === "--stdio") {
      explicitStdio = true;
    } else if (arg === "--json-ready") {
      jsonReady = true;
    } else if (arg === "--exit-on-stdin-eof") {
      exitOnStdinEof = true;
    } else if (arg === "--no-bridge") {
      enableBridge = false;
    } else if (arg === "--verbose") {
      verbose = true;
    } else if (arg === "--host" && i + 1 < argv.length) {
      host = argv[i + 1]!.trim();
      // An empty host would make listen() bind every interface.
      if (isBlankHost(host)) throw new Error("--host requires a value");
      i += 1;
    } else if (arg === "--session-dir") {
      sessionDir = argv[++i];
      if (!sessionDir?.trim() || (!inline.has(i) && sessionDir.startsWith("--"))) throw new Error("--session-dir requires a directory");
    } else if (arg === "--port") {
      port = parsePortValue(argv[i + 1]);
      i += 1;
    } else if (arg === "--token" && i + 1 < argv.length) {
      token = argv[i + 1]!;
      i += 1;
    } else if (arg === "--session" && i + 1 < argv.length) {
      offlineSessions.push(argv[i + 1]!);
      i += 1;
    } else if (arg === "--peer-role" && i + 1 < argv.length) {
      peerRole = argv[i + 1]!;
      i += 1;
    } else if (arg === "--peer-listen" && i + 1 < argv.length) {
      peerListen = argv[i + 1]!;
      i += 1;
    } else if (arg === "--peer-connect" && i + 1 < argv.length) {
      peerConnect = argv[i + 1]!;
      i += 1;
    } else if (arg === "--peer-token" && i + 1 < argv.length) {
      peerToken = argv[i + 1]!;
      i += 1;
    } else if (arg === "--peer-label" && i + 1 < argv.length) {
      peerLabel = argv[i + 1]!;
      i += 1;
    } else if (arg === "--peer-pair") {
      peerPair = true;
    } else if (arg === "--peer-pair-uri" && i + 1 < argv.length) {
      peerPairUri = argv[i + 1]!;
      i += 1;
    } else if (arg === "--peer-advertise" && i + 1 < argv.length) {
      peerAdvertise = argv[i + 1]!;
      i += 1;
    } else if (arg === "--peer-forget") {
      peerForget = true;
    } else if (arg === "--peer-await-pairing") {
      peerAwaitPairing = true;
    } else if (arg === "--block-after-delayed" && i + 1 < argv.length) {
      blockAfterDelayedFailures = parseBlockCount(argv[i + 1]!, "--block-after-delayed");
      i += 1;
    } else if (arg === "--block-after-permanent" && i + 1 < argv.length) {
      blockAfterPermanentFailures = parseBlockCount(argv[i + 1]!, "--block-after-permanent");
      i += 1;
    } else {
      throw unknownArgumentError(arg);
    }
  }

  if (port === undefined) {
    const envPort = process.env.BEHAVON_DEVTOOLS_PORT?.trim();
    if (envPort) {
      const parsed = /^\d+$/.test(envPort) ? Number(envPort) : Number.NaN;
      if (!Number.isInteger(parsed) || parsed > 65535) {
        throw new RangeError(`Invalid BEHAVON_DEVTOOLS_PORT value: ${envPort}`);
      }
      port = parsed;
    } else {
      port = 9228;
    }
  }

  if (explicitHttp && explicitStdio) {
    throw new Error("Cannot combine --http and --stdio");
  }
  const transport: "http" | "stdio" = explicitStdio ? "stdio" : "http";
  if (transport === "stdio" && (jsonReady || exitOnStdinEof)) {
    throw new Error("--json-ready and --exit-on-stdin-eof are only supported in HTTP mode (not with --stdio)");
  }

  const peerInput: PeerCliInput = {
    role: peerRole,
    listen: peerListen,
    connect: peerConnect,
    token: peerToken,
    label: peerLabel,
    defaultListenPort: 9230,
    pair: peerPair,
    pairUri: peerPairUri,
    advertise: peerAdvertise,
    forget: peerForget,
    awaitPairing: peerAwaitPairing,
  };

  return {
    transport,
    sessionDir,
    host,
    port,
    token,
    enableBridge,
    offlineSessions,
    verbose,
    jsonReady,
    exitOnStdinEof,
    peerInput,
    blockAfterDelayedFailures,
    blockAfterPermanentFailures,
  };
}

function blockCountOptions(options: CliOptions): { blockAfterDelayedFailures?: number; blockAfterPermanentFailures?: number } {
  return {
    ...(options.blockAfterDelayedFailures !== undefined ? { blockAfterDelayedFailures: options.blockAfterDelayedFailures } : {}),
    ...(options.blockAfterPermanentFailures !== undefined ? { blockAfterPermanentFailures: options.blockAfterPermanentFailures } : {}),
  };
}

async function runStdioMode(options: CliOptions, plan: PeerCliPlan): Promise<void> {
  const sessionManager = createDevToolsSessionManager({
    onPeerTokenPaired: onListenerPaired(plan, logPeer),
    ...blockCountOptions(options),
  });

  if (options.enableBridge) {
    // stdout carries the MCP protocol, so the warning goes to stderr only.
    if (!isLoopbackHost(options.host)) {
      process.stderr.write(`[behavon-devtools-mcp] ${nonLoopbackWarning(options.host, "HTTP")}\n`);
    }
    const endpoint = await sessionManager.startBridge({
      host: options.host,
      port: options.port,
      ...(options.token !== undefined ? { token: options.token } : {}),
    });
    // stdout carries MCP; the address an app needs goes to stderr whether or not --verbose is set.
    process.stderr.write(
      `[behavon-devtools-mcp] Live bridge listening. Connect apps with connectInspectionBridge({ mcpHostUrl: "${endpoint.url}" })\n`,
    );
    if (options.token === undefined) {
      process.stderr.write("[behavon-devtools-mcp] The token in that URL changes on every start unless you pass --token <value>.\n");
    }
  }

  for (const sessionFile of options.offlineSessions) {
    const loaded = await sessionManager.loadOfflineSessionFromFile(sessionFile);
    if (options.verbose) {
      process.stderr.write(
        `[behavon-devtools-mcp] Loaded offline session ${loaded.sessionId} from ${sessionFile}\n`,
      );
    }
  }

  await runPeerPlan(sessionManager, plan, logPeer);

  const instance = createBehavonDevToolsMcpServer({ sessionManager, ...(options.sessionDir ? { sessionDir: options.sessionDir } : {}) });
  const transport = new StdioServerTransport();
  await instance.mcpServer.connect(transport);

  let shuttingDown = false;
  const shutdown = async (): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    try {
      await instance.close();
    } catch {
      // Ignore cleanup errors during shutdown.
    } finally {
      process.exit(0);
    }
  };

  process.once("SIGINT", () => void shutdown());
  process.once("SIGTERM", () => void shutdown());
  process.stdin.once("end", () => void shutdown());
  process.stdin.once("close", () => void shutdown());
  if (process.stdin.readableEnded || process.stdin.destroyed) {
    void shutdown();
  }
}

async function runHttpMode(options: CliOptions, plan: PeerCliPlan): Promise<void> {
  const server = createDevToolsMcpHttpServer({
    ...(options.sessionDir ? { sessionDir: options.sessionDir } : {}),
    host: options.host,
    port: options.port,
    enableBridge: options.enableBridge,
    ...(options.token !== undefined ? { token: options.token } : {}),
    onPeerTokenPaired: onListenerPaired(plan, logPeer),
    ...blockCountOptions(options),
  });

  for (const sessionFile of options.offlineSessions) {
    const loaded = await server.sessionManager.loadOfflineSessionFromFile(sessionFile);
    if (options.verbose) {
      process.stderr.write(
        `[behavon-devtools-mcp] Loaded offline session ${loaded.sessionId} from ${sessionFile}\n`,
      );
    }
  }

  const started = await server.start();
  await runPeerPlan(server.sessionManager, plan, logPeer);

  if (!isLoopbackHost(options.host)) {
    process.stderr.write(`[behavon-devtools-mcp] ${nonLoopbackWarning(options.host, "HTTP /mcp")}\n`);
  }
  if (options.jsonReady) {
    process.stdout.write(
      `${JSON.stringify({
        ready: true,
        httpUrl: started.httpUrl,
        bridgeUrl: started.bridgeUrl ?? "",
        port: started.port,
        token: started.token,
      })}\n`,
    );
  } else {
    const lines = [
      `Behavon DevTools MCP server listening at ${started.httpUrl}`,
      `Authorization: Bearer ${started.token}`,
    ];
    if (started.bridgeUrl !== null) {
      lines.push(`Connect live apps with connectInspectionBridge({ mcpHostUrl: "${started.bridgeUrl}" })`);
    }
    if (options.token === undefined) {
      lines.push("The token changes on every start unless you pass --token <value>.");
    }
    lines.push("");
    process.stdout.write(lines.join("\n"));
  }

  let shuttingDown = false;
  const shutdown = async (): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    try {
      await server.stop();
    } catch {
      // Ignore cleanup errors during shutdown.
    } finally {
      process.exit(0);
    }
  };

  process.once("SIGINT", () => void shutdown());
  process.once("SIGTERM", () => void shutdown());
  if (options.exitOnStdinEof) {
    process.stdin.resume();
    process.stdin.once("end", () => void shutdown());
    process.stdin.once("close", () => void shutdown());
    if (process.stdin.readableEnded || process.stdin.destroyed) {
      void shutdown();
    }
  }
}

async function main(): Promise<void> {
  const options = parseCliArgs(process.argv.slice(2));
  const plan = await planPeerFromCli(options.peerInput);
  if (plan.forget) {
    const removed = await forgetPeerKey(plan.keyId!);
    logPeer(removed ? `Deleted the stored peer key for ${plan.keyId!}.` : `No stored peer key for ${plan.keyId!}.`);
    return;
  }
  if (options.transport === "stdio") {
    await runStdioMode(options, plan);
  } else {
    await runHttpMode(options, plan);
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.stack ?? error.message : String(error);
  process.stderr.write(`[behavon-devtools-mcp] Fatal error: ${message}\n`);
  process.exit(1);
});
