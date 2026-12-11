// One-time pairing for DevTools peers.
//
// The listening peer creates an offer: a 256-bit secret, valid once and for a short time, written
// into a pairing URI with the address to dial. The other peer dials `/peer-pair` and runs the usual
// v2 PQC handshake with that secret as the PSK; the secret is long enough that an attacker posing as
// the listener cannot guess it offline from the client MAC. Over the encrypted channel the listener
// sends a new long-term peer token, the dialer accepts it, the listener stores it (replacing its
// previous one) and confirms. Both sides then show the same short code (SAS) derived from the token,
// so a user can check that they paired with each other. The code is not a secret.
import { sha256 } from "@noble/hashes/sha2.js";
import { randomBytes } from "@noble/hashes/utils.js";
import {
  BRIDGE_HANDSHAKE_TIMEOUT_MS,
  BRIDGE_PRE_AUTH_MAX_FRAME_BYTES,
  INSPECTION_BRIDGE_PROTOCOL_V2,
  createBridgePqcClientHandshake,
  createBridgePqcServerHandshake,
  validateBridgeToken,
  type PqcClientFinishMessage,
  type PqcEncryptedFrameMessage,
  type PqcServerFinishMessage,
  type PqcServerInitMessage,
  type PqcTransportChannel,
} from "./inspection-pqc.js";
import type { DevToolsPeerSocketLike, DevToolsPeerTransportAdapter } from "./devtools-peer.js";

export const DEVTOOLS_PEER_PAIRING_PROTOCOL = "behavon-devtools-peer-pair/v1" as const;
export const PEER_PAIRING_URI_SCHEME = "behavon-peer-pair:";
export const PEER_PAIRING_PATH = "/peer-pair";
export const DEFAULT_PEER_PAIRING_TTL_MS = 5 * 60_000;
/** Failed handshakes on one offer before it is revoked. */
export const PEER_PAIRING_MAX_FAILURES = 5;

export interface DevToolsPeerPairingOffer {
  /** Paste into the other peer; valid once, until `expiresAt`. Contains the secret. */
  readonly pairingUri: string;
  /** `Date.now()` time after which the offer is refused. */
  readonly expiresAt: number;
}

export interface DevToolsPeerPairingResult {
  /** The long-term peer token both sides now use. */
  readonly peerToken: string;
  /** The peer URL to connect to afterwards (`/peer`). */
  readonly remoteUrl: string;
  /** Short code to compare with the one the other peer shows. */
  readonly sas: string;
}

export interface DevToolsPeerPairingStatus {
  readonly state: "waiting" | "paired" | "expired" | "revoked" | "cancelled" | "failed";
  readonly expiresAt: number;
  /** After `paired`: the code to compare with the other peer. */
  readonly sas?: string;
  readonly error?: string;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** 32 random bytes, base64url (43 characters). Used for pairing secrets and issued peer tokens. */
export function createPeerSecretInternal(): string {
  return toBase64Url(randomBytes(32));
}

/** Six digits derived from a peer token, shown as `123 456` on both peers. */
export function computePeerPairingSas(peerToken: string): string {
  const digest = sha256(new TextEncoder().encode(`behavon-peer-pair-sas\u0000${peerToken}`));
  const value = ((digest[0]! << 24) | (digest[1]! << 16) | (digest[2]! << 8) | digest[3]!) >>> 0;
  const digits = String(value % 1_000_000).padStart(6, "0");
  return `${digits.slice(0, 3)} ${digits.slice(3)}`;
}

export function formatPeerPairingUri(input: { readonly url: string; readonly secret: string; readonly expiresAt: number }): string {
  const params = new URLSearchParams({ url: input.url, secret: input.secret, exp: String(input.expiresAt) });
  return `${PEER_PAIRING_URI_SCHEME}?${params.toString()}`;
}

/** Reads a pairing URI; the returned `pairUrl` is the `/peer-pair` URL to dial, `peerUrl` the `/peer` one. */
export function parsePeerPairingUri(uri: string): {
  readonly pairUrl: string;
  readonly peerUrl: string;
  readonly secret: string;
  readonly expiresAt: number;
} {
  const trimmed = uri.trim();
  if (!trimmed.startsWith(PEER_PAIRING_URI_SCHEME)) {
    throw new RangeError(`A pairing URI starts with '${PEER_PAIRING_URI_SCHEME}'`);
  }
  const params = new URLSearchParams(trimmed.slice(PEER_PAIRING_URI_SCHEME.length).replace(/^\?/, ""));
  const rawUrl = params.get("url") ?? "";
  const secret = params.get("secret") ?? "";
  const expiresAt = Number(params.get("exp"));
  if (!/^[A-Za-z0-9_-]{43,}$/.test(secret)) throw new RangeError("The pairing URI has no valid secret");
  if (!Number.isFinite(expiresAt)) throw new RangeError("The pairing URI has no expiry");
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new RangeError("The pairing URI has no valid peer URL");
  }
  if (parsed.protocol !== "ws:" && parsed.protocol !== "wss:") {
    throw new RangeError("The pairing URI peer URL must use ws:// or wss://");
  }
  parsed.search = "";
  parsed.hash = "";
  parsed.pathname = PEER_PAIRING_PATH;
  const pairUrl = parsed.toString();
  parsed.pathname = "/peer";
  return { pairUrl, peerUrl: parsed.toString(), secret, expiresAt };
}

/** The address a pairing URI should carry: the listener URL, unless it is a wildcard address. */
export function pairingAddressFor(listenUrl: string, override: string | undefined): string {
  const raw = (override ?? listenUrl).trim();
  const parsed = new URL(raw);
  if (parsed.protocol !== "ws:" && parsed.protocol !== "wss:") {
    throw new RangeError("The pairing address must use ws:// or wss://");
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, "");
  if (host === "0.0.0.0" || host === "::") {
    throw new RangeError(
      "The peer listens on all addresses; give the address the other peer should dial (for example ws://192.168.0.10:9300)",
    );
  }
  parsed.pathname = "/peer";
  parsed.search = "";
  parsed.hash = "";
  return parsed.toString();
}

interface PairOfferMessage {
  readonly protocol: typeof DEVTOOLS_PEER_PAIRING_PROTOCOL;
  readonly kind: "pair-offer";
  readonly peerToken: string;
}
interface PairAcceptMessage {
  readonly protocol: typeof DEVTOOLS_PEER_PAIRING_PROTOCOL;
  readonly kind: "pair-accept";
}
interface PairCompleteMessage {
  readonly protocol: typeof DEVTOOLS_PEER_PAIRING_PROTOCOL;
  readonly kind: "pair-complete";
}
interface PairFailedMessage {
  readonly protocol: typeof DEVTOOLS_PEER_PAIRING_PROTOCOL;
  readonly kind: "pair-failed";
  readonly error: string;
}
type PairMessage = PairOfferMessage | PairAcceptMessage | PairCompleteMessage | PairFailedMessage;

function parseOuter(text: string): { readonly protocol?: unknown; readonly kind?: unknown } | undefined {
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === "object" && parsed !== null ? (parsed as { protocol?: unknown; kind?: unknown }) : undefined;
  } catch {
    return undefined;
  }
}

function decryptPairMessage(channel: PqcTransportChannel, outer: unknown): PairMessage | undefined {
  const inner = parseOuter(channel.decrypt(outer as PqcEncryptedFrameMessage));
  if (inner?.protocol !== DEVTOOLS_PEER_PAIRING_PROTOCOL || typeof inner.kind !== "string") return undefined;
  return inner as PairMessage;
}

function sendPair(socket: DevToolsPeerSocketLike, channel: PqcTransportChannel, message: PairMessage): void {
  socket.send(JSON.stringify(channel.encrypt(JSON.stringify(message))));
}

function closeQuietly(socket: DevToolsPeerSocketLike, code: number, reason: string): void {
  try {
    socket.close(code, reason);
  } catch {
    // Ignore.
  }
}

/**
 * Listener side of one pairing connection. `onHandshakeFailed` counts toward revoking the offer;
 * `onAuthenticated` runs once the dialer has proved the secret and returns a reason to refuse it, or
 * `undefined` to go on; `commit` stores the new token (it may throw, which fails the pairing without
 * changing anything).
 */
export function servePeerPairingLink(options: {
  readonly socket: DevToolsPeerSocketLike;
  readonly secret: string;
  readonly onHandshakeFailed: () => void;
  readonly onAuthenticated: () => string | undefined;
  readonly commit: (peerToken: string) => Promise<void>;
  readonly onDone: (result: { readonly ok: true; readonly sas: string } | { readonly ok: false; readonly error: string }) => void;
}): void {
  const { socket } = options;
  const handshake = createBridgePqcServerHandshake(options.secret);
  const peerToken = createPeerSecretInternal();
  let channel: PqcTransportChannel | undefined;
  let state: "handshake" | "offered" | "committing" | "done" = "handshake";
  let queue = Promise.resolve();
  const finish = (result: { readonly ok: true; readonly sas: string } | { readonly ok: false; readonly error: string }): void => {
    if (state === "done") return;
    state = "done";
    clearTimeout(timer);
    channel?.destroy();
    handshake.destroy();
    options.onDone(result);
  };
  const timer = setTimeout(() => {
    closeQuietly(socket, 1008, "Peer pairing timed out");
    finish({ ok: false, error: "Peer pairing timed out" });
  }, BRIDGE_HANDSHAKE_TIMEOUT_MS * 2);

  try {
    socket.send(JSON.stringify(handshake.serverInit));
  } catch {
    finish({ ok: false, error: "Failed sending the pairing handshake" });
    return;
  }

  const handle = async (text: string, byteLength?: number): Promise<void> => {
    if (state === "done") return;
    // Every pairing frame is small; a pairing socket never gets the authenticated frame limit.
    if ((byteLength ?? text.length) > BRIDGE_PRE_AUTH_MAX_FRAME_BYTES) {
      closeQuietly(socket, 1009, "Peer pairing frame too large");
      finish({ ok: false, error: "Peer pairing frame too large" });
      return;
    }
    const outer = parseOuter(text);
    if (outer?.protocol !== INSPECTION_BRIDGE_PROTOCOL_V2) {
      closeQuietly(socket, 1008, "Peer pairing protocol mismatch");
      finish({ ok: false, error: "Peer pairing protocol mismatch" });
      return;
    }
    if (state === "handshake") {
      if (outer.kind !== "pqc-client-finish") {
        closeQuietly(socket, 1008, "PQC handshake required");
        finish({ ok: false, error: "PQC handshake required" });
        return;
      }
      const failAuthentication = (): void => {
        options.onHandshakeFailed();
        closeQuietly(socket, 1008, "Peer pairing authentication failed");
        finish({ ok: false, error: "Peer pairing authentication failed" });
      };
      let established: Awaited<ReturnType<typeof handshake.processClientFinish>>;
      try {
        established = await handshake.processClientFinish(outer as PqcClientFinishMessage);
      } catch {
        failAuthentication();
        return;
      }
      channel = established.channel;
      const refusal = options.onAuthenticated();
      if (refusal !== undefined) {
        closeQuietly(socket, 1008, refusal);
        finish({ ok: false, error: refusal });
        return;
      }
      try {
        socket.send(JSON.stringify(established.serverFinish));
      } catch {
        failAuthentication();
        return;
      }
      state = "offered";
      sendPair(socket, channel, { protocol: DEVTOOLS_PEER_PAIRING_PROTOCOL, kind: "pair-offer", peerToken });
      return;
    }
    if (channel === undefined || outer.kind !== "pqc-frame") return;
    let message: PairMessage | undefined;
    try {
      message = decryptPairMessage(channel, outer);
    } catch {
      closeQuietly(socket, 1008, "Peer pairing frame rejected");
      finish({ ok: false, error: "Peer pairing frame rejected" });
      return;
    }
    if (state !== "offered" || message?.kind !== "pair-accept") return;
    state = "committing";
    try {
      await options.commit(peerToken);
    } catch (err: unknown) {
      const error = err instanceof Error ? err.message : String(err);
      try {
        sendPair(socket, channel, { protocol: DEVTOOLS_PEER_PAIRING_PROTOCOL, kind: "pair-failed", error });
      } catch {
        // Ignore.
      }
      closeQuietly(socket, 1011, "Peer pairing could not be stored");
      finish({ ok: false, error });
      return;
    }
    try {
      sendPair(socket, channel, { protocol: DEVTOOLS_PEER_PAIRING_PROTOCOL, kind: "pair-complete" });
    } catch {
      // The listener already uses the new token; the dialer pairs again if it missed this.
    }
    closeQuietly(socket, 1000, "Peer paired");
    finish({ ok: true, sas: computePeerPairingSas(peerToken) });
  };

  socket.onMessage((text, byteLength) => {
    queue = queue.then(() => handle(text, byteLength)).catch(() => undefined);
  });
  socket.onClose(() => {
    if (state !== "done") finish({ ok: false, error: "The other peer closed the pairing connection" });
  });
  socket.onError(() => undefined);
}

/** Dialer side: pairs with the listener named in `pairingUri` and returns the new long-term token. */
export function pairWithPeerInternal(
  adapter: DevToolsPeerTransportAdapter,
  pairingUri: string,
  timeoutMs = BRIDGE_HANDSHAKE_TIMEOUT_MS * 2,
): Promise<DevToolsPeerPairingResult> {
  const parsed = parsePeerPairingUri(pairingUri);
  if (parsed.expiresAt <= Date.now()) {
    return Promise.reject(new Error("The pairing URI has expired; create a new one on the other peer"));
  }
  return new Promise<DevToolsPeerPairingResult>((resolve, reject) => {
    let settled = false;
    let channel: PqcTransportChannel | undefined;
    let verify: ((msg: PqcServerFinishMessage) => PqcTransportChannel) | undefined;
    let destroyPending: (() => void) | undefined;
    let peerToken: string | undefined;
    let queue = Promise.resolve();
    let handle: { close(): void } | undefined;
    const settle = (error: Error | undefined, result?: DevToolsPeerPairingResult): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      destroyPending?.();
      channel?.destroy();
      try {
        handle?.close();
      } catch {
        // Ignore.
      }
      if (error !== undefined) reject(error);
      else resolve(result!);
    };
    const timer = setTimeout(() => settle(new Error("Peer pairing timed out")), timeoutMs);

    handle = adapter.connect({
      url: parsed.pairUrl,
      onOpen: (socket) => {
        const processText = async (text: string, byteLength?: number): Promise<void> => {
          if (settled) return;
          if ((byteLength ?? text.length) > BRIDGE_PRE_AUTH_MAX_FRAME_BYTES) {
            try {
              socket.close(1009, "Peer pairing frame too large");
            } catch {
              // Ignore.
            }
            settle(new Error("The other peer sent a pairing frame that is too large"));
            return;
          }
          const outer = parseOuter(text);
          if (outer?.protocol !== INSPECTION_BRIDGE_PROTOCOL_V2) {
            settle(new Error("Peer pairing protocol mismatch"));
            return;
          }
          if (outer.kind === "pqc-server-init" && verify === undefined && channel === undefined) {
            const pending = await createBridgePqcClientHandshake(parsed.secret).processServerInit(
              outer as PqcServerInitMessage,
            );
            verify = pending.verifyServerFinish;
            destroyPending = pending.destroy;
            socket.send(JSON.stringify(pending.clientFinish));
            return;
          }
          if (outer.kind === "pqc-server-finish" && verify !== undefined) {
            try {
              channel = verify(outer as PqcServerFinishMessage);
            } catch {
              settle(new Error("The other peer did not prove it holds the pairing secret"));
              return;
            }
            verify = undefined;
            destroyPending = undefined;
            return;
          }
          if (outer.kind !== "pqc-frame" || channel === undefined) return;
          const message = decryptPairMessage(channel, outer);
          if (message?.kind === "pair-offer" && peerToken === undefined && typeof message.peerToken === "string") {
            try {
              validateBridgeToken(message.peerToken);
            } catch (err: unknown) {
              settle(
                new Error(
                  `The other peer offered an invalid peer token: ${err instanceof Error ? err.message : String(err)}`,
                ),
              );
              return;
            }
            peerToken = message.peerToken;
            sendPair(socket, channel, { protocol: DEVTOOLS_PEER_PAIRING_PROTOCOL, kind: "pair-accept" });
          } else if (message?.kind === "pair-complete" && peerToken !== undefined) {
            settle(undefined, { peerToken, remoteUrl: parsed.peerUrl, sas: computePeerPairingSas(peerToken) });
          } else if (message?.kind === "pair-failed") {
            settle(new Error(`The other peer could not complete pairing: ${String(message.error)}`));
          }
        };
        socket.onMessage((text, byteLength) => {
          queue = queue.then(() => processText(text, byteLength)).catch((err: unknown) => {
            settle(err instanceof Error ? err : new Error(String(err)));
          });
        });
        socket.onClose(() => settle(new Error("The other peer closed the pairing connection (expired, used or refused)")));
        socket.onError(() => undefined);
      },
      onError: (err) => settle(err),
      onClose: () => settle(new Error("Could not reach the peer in the pairing URI")),
    });
  });
}
