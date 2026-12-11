import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { computePeerPairingSas, parsePeerPairingUri, type DevToolsPeerConfig } from "behavon/inspector";
import { resolvePeerConfigFromCli } from "./peer-transport.js";

/**
 * Where paired peer tokens are kept: `$BEHAVON_DEVTOOLS_CONFIG_DIR`, otherwise the user config folder
 * (`%APPDATA%` on Windows, `~/Library/Application Support` on macOS, `$XDG_CONFIG_HOME` or `~/.config`).
 * The file is written with mode 0o600; Windows has no such mode and relies on the profile folder's ACL.
 */
export function peerKeyStorePath(): string {
  const override = process.env.BEHAVON_DEVTOOLS_CONFIG_DIR;
  const base =
    override !== undefined && override.length > 0
      ? override
      : process.platform === "win32"
        ? (process.env.APPDATA ?? path.join(os.homedir(), "AppData", "Roaming"))
        : process.platform === "darwin"
          ? path.join(os.homedir(), "Library", "Application Support")
          : (process.env.XDG_CONFIG_HOME ?? path.join(os.homedir(), ".config"));
  return path.join(base, "behavon-devtools", "peer-keys.json");
}

/** One key per listener address, and one per remote listener URL. */
export function peerKeyId(config: Pick<DevToolsPeerConfig, "mode" | "listenHost" | "listenPort" | "remoteUrl">): string {
  if (config.mode === "host-listen" || config.mode === "consumer-listen") {
    return `listen ${config.listenHost ?? "0.0.0.0"}:${String(config.listenPort)}`;
  }
  const url = new URL(config.remoteUrl ?? "");
  // Same rule as the dial URL (preparePeerConnectUrl): an empty path is /peer and the token query is dropped.
  if (!url.pathname || url.pathname === "/") {
    url.pathname = "/peer";
  }
  url.searchParams.delete("token");
  url.searchParams.delete("tokenId");
  return `connect ${url.toString()}`;
}

async function readStore(): Promise<Record<string, string>> {
  try {
    const parsed: unknown = JSON.parse(await readFile(peerKeyStorePath(), "utf8"));
    if (typeof parsed !== "object" || parsed === null) return {};
    return Object.fromEntries(
      Object.entries(parsed as Record<string, unknown>).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
    );
  } catch {
    return {};
  }
}

async function writeStore(store: Record<string, string>): Promise<void> {
  const file = peerKeyStorePath();
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  const temp = `${file}.${process.pid}.tmp`;
  // Created with 0o600, never readable by others even for a moment.
  await writeFile(temp, `${JSON.stringify(store, null, 2)}\n`, { mode: 0o600, flag: "w" });
  await rename(temp, file);
}

export async function loadPeerKey(id: string): Promise<string | undefined> {
  return (await readStore())[id];
}

export async function savePeerKey(id: string, token: string): Promise<void> {
  const store = await readStore();
  store[id] = token;
  await writeStore(store);
}

/** Deletes a stored key; returns whether one was there. */
export async function forgetPeerKey(id: string): Promise<boolean> {
  const store = await readStore();
  if (!(id in store)) return false;
  delete store[id];
  if (Object.keys(store).length === 0) {
    await rm(peerKeyStorePath(), { force: true });
  } else {
    await writeStore(store);
  }
  return true;
}

export interface PeerCliInput {
  readonly role: string | undefined;
  readonly listen: string | undefined;
  readonly connect: string | undefined;
  readonly token: string | undefined;
  readonly label: string | undefined;
  readonly defaultListenPort: number;
  /** `--peer-pair`: open a pairing offer after the listener starts. */
  readonly pair: boolean;
  /** `--peer-pair-uri`: pair with the listener in this URI, then connect to it. */
  readonly pairUri: string | undefined;
  /** `--peer-advertise`: the ws:// address put into pairing URIs. */
  readonly advertise: string | undefined;
  /** `--peer-forget`: delete the stored key for this listen or connect address. */
  readonly forget: boolean;
  /**
   * `--peer-await-pairing`: a listener may start without a token and waits for a pairing that the
   * embedding app opens over the HTTP API. The app keeps the key itself, so the key store is not used.
   */
  readonly awaitPairing?: boolean;
}

export interface PeerCliPlan {
  /** Configuration to apply at start; absent when off or when the peer first pairs. */
  readonly config: DevToolsPeerConfig | undefined;
  /** Storage id for a key that pairing issues or that was used from the store. */
  readonly keyId: string | undefined;
  readonly role: "host" | "consumer" | undefined;
  readonly label: string | undefined;
  readonly pairUri: string | undefined;
  readonly startPairing: { readonly url?: string } | undefined;
  readonly forget: boolean;
  /** Whether keys are read from and written to the key store (not under `--peer-await-pairing`). */
  readonly useKeyStore: boolean;
}

/**
 * Resolves the peer flags. The token is `--peer-token`, then `BEHAVON_DEVTOOLS_PEER_TOKEN`, then a key
 * stored by an earlier pairing. A listener may start without one when it pairs.
 */
export async function planPeerFromCli(input: PeerCliInput): Promise<PeerCliPlan> {
  const role = (input.role ?? "off").trim().toLowerCase();
  const label = input.label?.trim();
  const off: PeerCliPlan = {
    config: undefined,
    keyId: undefined,
    role: undefined,
    label,
    pairUri: undefined,
    startPairing: undefined,
    forget: false,
    useKeyStore: input.awaitPairing !== true,
  };
  if (input.pairUri !== undefined) {
    if (role !== "host" && role !== "consumer") throw new RangeError("--peer-pair-uri requires --peer-role host or consumer");
    if (input.listen !== undefined || input.pair) throw new RangeError("--peer-pair-uri connects; it cannot be combined with --peer-listen or --peer-pair");
    const { peerUrl } = parsePeerPairingUri(input.pairUri);
    return { ...off, role, keyId: peerKeyId({ mode: "consumer-connect", remoteUrl: peerUrl }), pairUri: input.pairUri };
  }
  const explicit = (input.token ?? process.env.BEHAVON_DEVTOOLS_PEER_TOKEN ?? "").trim();
  // Resolve once with a placeholder token to learn the mode and address, then pick the real token.
  const shape = resolvePeerConfigFromCli({ ...input, token: explicit.length >= 8 ? explicit : "placeholder-token" });
  if (shape === undefined) {
    if (input.pair || input.forget) throw new RangeError("--peer-pair and --peer-forget require --peer-role host or consumer");
    return off;
  }
  const keyId = peerKeyId(shape);
  if (input.forget) return { ...off, keyId, forget: true };
  const listening = shape.mode === "host-listen" || shape.mode === "consumer-listen";
  if (input.pair && !listening) throw new RangeError("--peer-pair opens an offer on a listener (--peer-listen); the other side uses --peer-pair-uri");
  if (input.awaitPairing === true && !listening) throw new RangeError("--peer-await-pairing applies to --peer-listen only");
  if (input.awaitPairing !== true && explicit.length > 0 && explicit.length < 8) {
    throw new RangeError(
      "--peer-token (or BEHAVON_DEVTOOLS_PEER_TOKEN) must be at least 8 characters when peer mode is enabled, unless a key from pairing is stored or --peer-pair is given",
    );
  }
  const token = explicit.length > 0 || input.awaitPairing === true ? explicit : ((await loadPeerKey(keyId)) ?? "");
  if (token.length === 0 && !(listening && (input.pair || input.awaitPairing === true))) {
    throw new RangeError(
      listening
        ? `No stored peer key for ${keyId}. Pass --peer-token, or --peer-pair to pair.`
        : `No stored peer key for ${keyId}. Pass --peer-token or pair again.`,
    );
  }
  const config: DevToolsPeerConfig = { ...shape, peerToken: token };
  return {
    config,
    keyId,
    role: role === "host" ? "host" : "consumer",
    label,
    pairUri: undefined,
    startPairing: input.pair ? (input.advertise !== undefined ? { url: input.advertise } : {}) : undefined,
    forget: false,
    useKeyStore: input.awaitPairing !== true,
  };
}

export interface PeerRunner {
  startPeerPairing(options?: { readonly url?: string }): { readonly pairingUri: string; readonly expiresAt: number };
  acceptPeerPairing(input: {
    readonly pairingUri: string;
    readonly role: "host" | "consumer";
    readonly label?: string;
  }): Promise<{ readonly sas: string; readonly peerToken: string; readonly remoteUrl: string }>;
  configurePeer(config: DevToolsPeerConfig): Promise<unknown>;
}


/** Stores the token a listener received by pairing and shows the code to compare. */
export function onListenerPaired(plan: PeerCliPlan, logPeer: (line: string) => void): (peerToken: string) => Promise<void> {
  return async (peerToken) => {
    if (plan.useKeyStore && plan.keyId !== undefined) await savePeerKey(plan.keyId, peerToken);
    logPeer(`Peer paired. Code: ${computePeerPairingSas(peerToken)} — check that the other peer shows the same code.`);
  };
}

/** Applies the peer plan once the host is up: configure, then open or accept a pairing. */
export async function runPeerPlan(runner: PeerRunner, plan: PeerCliPlan, logPeer: (line: string) => void): Promise<void> {
  if (plan.config !== undefined && plan.config.mode !== "off") {
    await runner.configurePeer(plan.config);
  }
  if (plan.startPairing !== undefined) {
    const offer = runner.startPeerPairing(plan.startPairing);
    logPeer(`Pairing URI (valid once, until ${new Date(offer.expiresAt).toISOString()}):`);
    logPeer(offer.pairingUri);
    logPeer("On the other peer: --peer-pair-uri '<this URI>'. The URI contains a secret; share it only with that peer.");
  }
  if (plan.pairUri !== undefined && plan.role !== undefined) {
    const paired = await runner.acceptPeerPairing({
      pairingUri: plan.pairUri,
      role: plan.role,
      ...(plan.label !== undefined ? { label: plan.label } : {}),
    });
    await savePeerKey(peerKeyId({ mode: "consumer-connect", remoteUrl: paired.remoteUrl }), paired.peerToken);
    logPeer(`Paired with ${paired.remoteUrl}. Code: ${paired.sas} — check that the other peer shows the same code.`);
    logPeer(`The key is stored in ${peerKeyStorePath()}; later starts with --peer-connect ${paired.remoteUrl} use it.`);
  }
}
