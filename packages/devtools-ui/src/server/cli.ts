#!/usr/bin/env node
import { realpathSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { isSea } from "node:sea";
import { fileURLToPath } from "node:url";
import type { ExportedInspectionSession } from "behavon/inspector";
import { createDevToolsUiServer } from "./bridge-server.js";
import { parseBlockCount } from "./connection-guard.js";
import { isBlankHost, isLoopbackHost, nonLoopbackWarning } from "./host-option.js";
import { forgetPeerKey, onListenerPaired, planPeerFromCli, runPeerPlan, type PeerCliInput } from "./peer-keys.js";

function logPeer(line: string): void {
  process.stderr.write(`[behavon-devtools-ui] ${line}\n`);
}

const ignoreEpipe = (err: NodeJS.ErrnoException): void => {
  if (err.code !== "EPIPE") throw err;
};
process.stdout.on("error", ignoreEpipe);
process.stderr.on("error", ignoreEpipe);

interface CliArgs {
  host: string;
  port: number;
  token: string | undefined;
  offlineFiles: string[];
  serveStatic: boolean;
  jsonReady: boolean;
  exitOnStdinEof: boolean;
  serverName: string | undefined;
  peerInput: PeerCliInput;
  blockAfterDelayedFailures: number | undefined;
  blockAfterPermanentFailures: number | undefined;
}

function parsePortValue(raw: string, flagOrEnvName: string): number {
  if (!/^\d+$/.test(raw)) {
    throw new RangeError(`Invalid ${flagOrEnvName} value: ${raw}`);
  }
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 65535) {
    throw new RangeError(`Invalid ${flagOrEnvName} value: ${raw}`);
  }
  return parsed;
}

// --port keeps its own "Invalid --port value" message.
const VALUE_FLAGS: ReadonlySet<string> = new Set([
  "--host",
  "--token",
  "--offline",
  "-f",
  "--server-name",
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
  "--no-static",
  "--json-ready",
  "--exit-on-stdin-eof",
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
    for (const known of [...VALUE_FLAGS, "--port", ...SWITCH_FLAGS]) {
      if (!known.startsWith("--")) continue;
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
    if (VALUE_FLAGS.has(name) || name === "--port") {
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

export function parseCliArgs(rawArgv: readonly string[], env: NodeJS.ProcessEnv = process.env): CliArgs {
  const { argv, inline } = expandInlineValues(rawArgv);
  let host = env.BEHAVON_DEVTOOLS_HOST?.trim() || "127.0.0.1";
  // BEHAVON_DEVTOOLS_PORT is the default of --port, so it is read (and validated) only without --port.
  let port: number | undefined;
  let token: string | undefined = env.BEHAVON_DEVTOOLS_TOKEN || undefined;
  const offlineFiles: string[] = [];
  // Desktop embeds the client in Tauri. The SEA has no adjacent client directory.
  let serveStatic = !isSea();
  let jsonReady = false;
  let exitOnStdinEof = false;
  let serverName: string | undefined;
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

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    // A separate value never starts with "--": "--token --json-ready" is a missing value, not the token "--json-ready".
    // Such a value is passed as "--token=--value" instead.
    if (VALUE_FLAGS.has(arg) && (typeof argv[i + 1] !== "string" || (!inline.has(i + 1) && argv[i + 1]!.startsWith("--")))) {
      throw new Error(`${arg} requires a value`);
    }
    if (arg === "--host" && typeof argv[i + 1] === "string") {
      host = argv[++i]!.trim();
      // An empty host would make listen() bind every interface.
      if (isBlankHost(host)) throw new Error("--host requires a value");
    } else if (arg === "--port") {
      const raw = argv[i + 1];
      if (typeof raw !== "string") {
        throw new RangeError(`Invalid --port value: ${String(raw)}`);
      }
      port = parsePortValue(raw, "--port");
      i += 1;
    } else if (arg === "--token" && typeof argv[i + 1] === "string") {
      token = argv[++i]!;
    } else if ((arg === "--offline" || arg === "-f") && typeof argv[i + 1] === "string") {
      offlineFiles.push(argv[++i]!);
    } else if (arg === "--no-static") {
      serveStatic = false;
    } else if (arg === "--json-ready") {
      jsonReady = true;
    } else if (arg === "--exit-on-stdin-eof") {
      exitOnStdinEof = true;
    } else if (arg === "--server-name" && typeof argv[i + 1] === "string") {
      serverName = argv[++i]!;
    } else if (arg === "--peer-role" && typeof argv[i + 1] === "string") {
      peerRole = argv[++i]!;
    } else if (arg === "--peer-listen" && typeof argv[i + 1] === "string") {
      peerListen = argv[++i]!;
    } else if (arg === "--peer-connect" && typeof argv[i + 1] === "string") {
      peerConnect = argv[++i]!;
    } else if (arg === "--peer-token" && typeof argv[i + 1] === "string") {
      peerToken = argv[++i]!;
    } else if (arg === "--peer-label" && typeof argv[i + 1] === "string") {
      peerLabel = argv[++i]!;
    } else if (arg === "--peer-pair") {
      peerPair = true;
    } else if (arg === "--peer-pair-uri" && typeof argv[i + 1] === "string") {
      peerPairUri = argv[++i]!;
    } else if (arg === "--peer-advertise" && typeof argv[i + 1] === "string") {
      peerAdvertise = argv[++i]!;
    } else if (arg === "--peer-forget") {
      peerForget = true;
    } else if (arg === "--peer-await-pairing") {
      peerAwaitPairing = true;
    } else if (arg === "--block-after-delayed" && typeof argv[i + 1] === "string") {
      blockAfterDelayedFailures = parseBlockCount(argv[++i]!, "--block-after-delayed");
    } else if (arg === "--block-after-permanent" && typeof argv[i + 1] === "string") {
      blockAfterPermanentFailures = parseBlockCount(argv[++i]!, "--block-after-permanent");
    } else {
      throw unknownArgumentError(arg);
    }
  }

  port ??=
    env.BEHAVON_DEVTOOLS_PORT !== undefined && env.BEHAVON_DEVTOOLS_PORT.trim().length > 0
      ? parsePortValue(env.BEHAVON_DEVTOOLS_PORT.trim(), "BEHAVON_DEVTOOLS_PORT")
      : 9229;

  const peerInput: PeerCliInput = {
    role: peerRole,
    listen: peerListen,
    connect: peerConnect,
    token: peerToken,
    label: peerLabel,
    defaultListenPort: 9231,
    pair: peerPair,
    pairUri: peerPairUri,
    advertise: peerAdvertise,
    forget: peerForget,
    awaitPairing: peerAwaitPairing,
  };

  return {
    host,
    port,
    token,
    offlineFiles,
    serveStatic,
    jsonReady,
    exitOnStdinEof,
    serverName,
    peerInput,
    blockAfterDelayedFailures,
    blockAfterPermanentFailures,
  };
}

async function main(): Promise<void> {
  const args = parseCliArgs(process.argv.slice(2));
  const plan = await planPeerFromCli(args.peerInput);
  if (plan.forget) {
    const removed = await forgetPeerKey(plan.keyId!);
    logPeer(removed ? `Deleted the stored peer key for ${plan.keyId!}.` : `No stored peer key for ${plan.keyId!}.`);
    return;
  }
  const server = createDevToolsUiServer({
    host: args.host,
    port: args.port,
    serveStatic: args.serveStatic,
    ...(args.serverName !== undefined ? { serverName: args.serverName } : {}),
    ...(args.token !== undefined ? { token: args.token } : {}),
    onPeerTokenPaired: onListenerPaired(plan, logPeer),
    ...(args.blockAfterDelayedFailures !== undefined ? { blockAfterDelayedFailures: args.blockAfterDelayedFailures } : {}),
    ...(args.blockAfterPermanentFailures !== undefined ? { blockAfterPermanentFailures: args.blockAfterPermanentFailures } : {}),
  });

  for (const file of args.offlineFiles) {
    const resolved = path.resolve(file);
    const raw = await readFile(resolved, "utf8");
    const parsed = JSON.parse(raw) as ExportedInspectionSession;
    server.loadOfflineSession(parsed, path.basename(resolved));
  }

  const started = await server.start();
  await runPeerPlan(server, plan, logPeer);
  if (!isLoopbackHost(args.host)) {
    process.stderr.write(`[behavon-devtools-ui] ${nonLoopbackWarning(args.host, "HTTP /api/*")}\n`);
  }
  if (args.jsonReady) {
    const parsedHttp = new URL(started.httpUrl);
    const port = parsedHttp.port.length > 0
      ? Number(parsedHttp.port)
      : parsedHttp.protocol === "https:"
        ? 443
        : 80;
    process.stdout.write(
      `${JSON.stringify({
        ready: true,
        httpUrl: started.httpUrl,
        bridgeUrl: started.bridgeUrls[0],
        port,
        token: server.token,
      })}\n`,
    );
  } else {
    const uiAuthUrl = `${started.httpUrl}/#token=${encodeURIComponent(server.token)}`;
    const peerStatus = server.getPeerStatus();
    const lines = [
      `Behavon DevTools Inspector UI listening at ${uiAuthUrl}`,
      `Connect live apps with connectInspectionBridge({ uiHostUrl: "${started.bridgeUrls[0]}" })`,
    ];
    if (peerStatus.mode !== "off") {
      lines.push(
        `PQC v2 peer active (${peerStatus.mode}): ${peerStatus.listenUrl ?? peerStatus.remoteUrl ?? peerStatus.state}`,
      );
    }
    lines.push("The token in those URLs changes on every start unless you pass --token <value>.", "");
    process.stdout.write(lines.join("\n"));
  }

  let shuttingDown = false;
  const shutdown = async () => {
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
  if (args.exitOnStdinEof) {
    process.stdin.resume();
    process.stdin.once("end", () => void shutdown());
    process.stdin.once("close", () => void shutdown());
    if (process.stdin.readableEnded || process.stdin.destroyed) {
      void shutdown();
    }
  }
}

// npm's POSIX .bin entry is a symlink: argv[1] keeps the link path while import.meta.url is the real path.
// Resolve both sides so --preserve-symlinks-main (link path on both sides) still matches.
function realPathOrResolved(target: string): string {
  const resolved = path.resolve(target);
  try {
    return realpathSync(resolved);
  } catch {
    return resolved;
  }
}

const isDirectRun = isSea() || (
  process.argv[1] !== undefined &&
  realPathOrResolved(process.argv[1]) === realPathOrResolved(fileURLToPath(import.meta.url))
);
if (isDirectRun) {
  main().catch((err: unknown) => {
    const msg = err instanceof Error ? (err.stack ?? err.message) : String(err);
    process.stderr.write(`Behavon DevTools UI error: ${msg}\n`);
    process.exit(1);
  });
}
