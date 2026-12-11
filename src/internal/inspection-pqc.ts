import { chacha20poly1305 } from "@noble/ciphers/chacha.js";
import { x25519 } from "@noble/curves/ed25519.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { hmac } from "@noble/hashes/hmac.js";
import { scryptAsync } from "@noble/hashes/scrypt.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { randomBytes } from "@noble/hashes/utils.js";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";

export const INSPECTION_BRIDGE_PROTOCOL_V2 = "behavon-devtools-bridge/v2" as const;
export const BRIDGE_PQC_SUITE = "X25519-MLKEM768-ChaCha20Poly1305-Scrypt" as const;
export const BRIDGE_MIN_TOKEN_LENGTH = 8;
export const BRIDGE_HANDSHAKE_TIMEOUT_MS = 5000;

/**
 * Largest frame a bridge or peer socket accepts before its PQC handshake completes (REVIEW-174).
 * Measured 2026-12-24 with the real handshake objects (`JSON.stringify` UTF-8 bytes, 20 runs, tokens
 * of 8 and ~250 characters): `pqc-server-init` 1,938, `pqc-client-finish` 1,726, `pqc-server-finish`
 * 127; pairing frames `pair-offer` 268, `pair-accept` 192, `pair-complete` 196, `pair-failed` 308.
 * 64 KiB is about 33 times the largest of them, so key or message growth has room before it trips.
 */
export const BRIDGE_PRE_AUTH_MAX_FRAME_BYTES = 64 * 1024;
/**
 * Bytes a socket may send in total, counted on the TCP socket after the Upgrade request, before its PQC
 * handshake completes (REVIEW-174). A host receives at most two frames before authentication: the
 * `pqc-client-finish`, and on a pairing socket also `pair-accept`. Two frames of the per-frame limit plus
 * 1 KiB for WebSocket headers, masks and a close frame. Counting raw bytes cuts a large frame off before
 * it is complete, which the per-frame check cannot do. Measured 2026-12-24: a normal bridge or peer
 * handshake sends 1,734 bytes after the Upgrade (the masked `pqc-client-finish` frame, from the client
 * socket's `bytesWritten`); a pairing dialer adds a ~198-byte `pair-accept` frame, about 1,932 in all.
 * The dialer receives four small frames (`pqc-server-init` 1,938 bytes the largest), also far below.
 */
export const BRIDGE_PRE_AUTH_MAX_TOTAL_BYTES = 2 * BRIDGE_PRE_AUTH_MAX_FRAME_BYTES + 1024;
/** Largest frame an authenticated bridge or peer socket accepts. */
export const BRIDGE_MAX_FRAME_BYTES = 32 * 1024 * 1024;

const BRIDGE_PROTOCOL_PATTERN = /^behavon-devtools-bridge\/v[0-9]{1,9}$/;

/**
 * True when `value` has the form of a Behavon bridge protocol string (`behavon-devtools-bridge/v<n>`),
 * whatever its version. Anything else is not a Behavon app and is never stored or echoed (REVIEW-113).
 */
export function isBridgeProtocolString(value: unknown): value is string {
  return typeof value === "string" && BRIDGE_PROTOCOL_PATTERN.test(value);
}

const SCRYPT_N = 16384; // 2^14 (16 MiB memory-hard)
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_DK_LEN = 32;
const MAX_FRAME_SEQUENCE = 0x1_0000_0000; // 2^32

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

export interface PqcServerInitMessage {
  readonly protocol: typeof INSPECTION_BRIDGE_PROTOCOL_V2;
  readonly kind: "pqc-server-init";
  readonly suite: typeof BRIDGE_PQC_SUITE;
  readonly serverNonce: string;
  readonly pskSalt: string;
  readonly scryptParams: { readonly N: number; readonly r: number; readonly p: number };
  readonly x25519PublicKey: string;
  readonly mlKemPublicKey: string;
}

export interface PqcClientFinishMessage {
  readonly protocol: typeof INSPECTION_BRIDGE_PROTOCOL_V2;
  readonly kind: "pqc-client-finish";
  readonly clientNonce: string;
  readonly x25519PublicKey: string;
  readonly mlKemCiphertext: string;
  readonly clientMac: string;
}

export interface PqcServerFinishMessage {
  readonly protocol: typeof INSPECTION_BRIDGE_PROTOCOL_V2;
  readonly kind: "pqc-server-finish";
  readonly serverMac: string;
}

export interface PqcEncryptedFrameMessage {
  readonly protocol: typeof INSPECTION_BRIDGE_PROTOCOL_V2;
  readonly kind: "pqc-frame";
  readonly seq: number;
  readonly ciphertext: string;
}

export interface PqcTransportChannel {
  readonly established: boolean;
  encrypt(plaintext: string): PqcEncryptedFrameMessage;
  decrypt(frame: PqcEncryptedFrameMessage): string;
  destroy(): void;
}

export interface PqcClientHandshake {
  processServerInit(msg: PqcServerInitMessage): Promise<{
    readonly clientFinish: PqcClientFinishMessage;
    verifyServerFinish(msg: PqcServerFinishMessage): PqcTransportChannel;
    destroy(): void;
  }>;
}

export interface PqcServerHandshake {
  readonly serverInit: PqcServerInitMessage;
  processClientFinish(msg: PqcClientFinishMessage): Promise<{
    readonly serverFinish: PqcServerFinishMessage;
    readonly channel: PqcTransportChannel;
  }>;
  destroy(): void;
}

export function validateBridgeToken(token: string): void {
  if (typeof token !== "string" || token.length < BRIDGE_MIN_TOKEN_LENGTH) {
    throw new RangeError(
      `Behavon DevTools bridge token must be at least ${BRIDGE_MIN_TOKEN_LENGTH} characters long`,
    );
  }
}

function concatBytes(...arrays: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const arr of arrays) total += arr.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const arr of arrays) {
    out.set(arr, offset);
    offset += arr.length;
  }
  return out;
}

function zeroize(...arrays: ReadonlyArray<Uint8Array | undefined>): void {
  for (const arr of arrays) {
    if (arr !== undefined) arr.fill(0);
  }
}

function constantTimeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i]! ^ b[i]!;
  }
  return diff === 0;
}

export function constantTimeEqualStrings(a: string, b: string): boolean {
  return constantTimeEqualBytes(encoder.encode(a), encoder.encode(b));
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function fromBase64(text: string): Uint8Array {
  if (typeof text !== "string" || text.length === 0) {
    throw new Error("Invalid base64 payload");
  }
  const binary = atob(text);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

/**
 * Extracts `?token=` from a user-provided bridge URL and strips both `?token=` and any legacy
 * `?tokenId=` so no secret or unsalted token hash ever crosses the wire in the Upgrade URL.
 * Authentication is performed exclusively inside the post-connect PQC v2 handshake.
 */
export function prepareBridgeConnectUrl(rawUrl: string): {
  readonly connectUrl: string;
  readonly token: string | undefined;
} {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    // There is no base to resolve a relative URL against, and passing it on would keep `?token=` in it.
    throw new RangeError("Bridge URL must be an absolute ws:// or wss:// URL");
  }
  const token = parsed.searchParams.get("token");
  const hasTokenId = parsed.searchParams.has("tokenId");
  if (token === null) {
    if (!hasTokenId) {
      return { connectUrl: rawUrl, token: undefined };
    }
    parsed.searchParams.delete("tokenId");
    return { connectUrl: parsed.toString(), token: undefined };
  }
  validateBridgeToken(token);
  parsed.searchParams.delete("token");
  parsed.searchParams.delete("tokenId");
  return { connectUrl: parsed.toString(), token };
}

/**
 * Rejects WebSocket Upgrade URLs that accidentally carry a plaintext `?token=` query parameter.
 * Authentication is enforced after upgrade by the salted-scrypt PQC v2 handshake.
 */
export function isSafeBridgeUpgradeUrl(requestUrl: string | undefined): boolean {
  try {
    const parsed = new URL(requestUrl ?? "/", "ws://bridge");
    return !parsed.searchParams.has("token");
  } catch {
    return false;
  }
}

export interface BridgeHandshakeRateLimiterOptions {
  readonly maxPending?: number;
  readonly maxFailuresPerWindow?: number;
  readonly windowMs?: number;
  readonly blockMs?: number;
}

export interface BridgeHandshakeRateLimiter {
  isBlocked(remoteIp: string | undefined, now?: number): boolean;
  tryAcquirePending(): boolean;
  releasePending(): void;
  recordFailure(remoteIp: string | undefined, now?: number): void;
  recordSuccess(remoteIp: string | undefined): void;
  readonly pendingCount: number;
}

function normalizeRemoteIp(remoteIp: string | undefined): string {
  if (typeof remoteIp !== "string" || remoteIp.trim().length === 0) return "unknown";
  const trimmed = remoteIp.trim();
  return trimmed.startsWith("::ffff:") ? trimmed.slice(7) : trimmed;
}

export function createBridgeHandshakeRateLimiter(
  options?: BridgeHandshakeRateLimiterOptions,
): BridgeHandshakeRateLimiter {
  const maxPending = Math.max(1, Math.floor(options?.maxPending ?? 16));
  const maxFailuresPerWindow = Math.max(1, Math.floor(options?.maxFailuresPerWindow ?? 20));
  const windowMs = Math.max(1000, Math.floor(options?.windowMs ?? 60_000));
  const blockMs = Math.max(1000, Math.floor(options?.blockMs ?? 60_000));
  const MAX_TRACKED_IPS = 1024;

  let pending = 0;
  const failuresByIp = new Map<string, number[]>();
  const blockedUntilByIp = new Map<string, number>();

  const pruneIpMap = <V>(map: Map<string, V>): void => {
    while (map.size > MAX_TRACKED_IPS) {
      const oldestKey = map.keys().next().value;
      if (oldestKey === undefined) break;
      map.delete(oldestKey);
    }
  };

  return {
    get pendingCount(): number {
      return pending;
    },
    isBlocked(remoteIp: string | undefined, now = Date.now()): boolean {
      const key = normalizeRemoteIp(remoteIp);
      const until = blockedUntilByIp.get(key);
      if (until === undefined) return false;
      if (now >= until) {
        blockedUntilByIp.delete(key);
        return false;
      }
      return true;
    },
    tryAcquirePending(): boolean {
      if (pending >= maxPending) return false;
      pending += 1;
      return true;
    },
    releasePending(): void {
      if (pending > 0) pending -= 1;
    },
    recordFailure(remoteIp: string | undefined, now = Date.now()): void {
      const key = normalizeRemoteIp(remoteIp);
      const cutoff = now - windowMs;
      const prev = failuresByIp.get(key);
      const next = prev !== undefined ? prev.filter((ts) => ts > cutoff) : [];
      next.push(now);
      failuresByIp.set(key, next);
      pruneIpMap(failuresByIp);
      if (next.length >= maxFailuresPerWindow) {
        blockedUntilByIp.set(key, now + blockMs);
        failuresByIp.delete(key);
        pruneIpMap(blockedUntilByIp);
      }
    },
    recordSuccess(remoteIp: string | undefined): void {
      const key = normalizeRemoteIp(remoteIp);
      failuresByIp.delete(key);
      blockedUntilByIp.delete(key);
    },
  };
}

async function stretchPsk(token: string, pskSalt: Uint8Array): Promise<Uint8Array> {
  const domainSalt = concatBytes(encoder.encode("behavon-bridge-v2-psk:"), pskSalt);
  return scryptAsync(encoder.encode(token), domainSalt, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    dkLen: SCRYPT_DK_LEN,
    asyncTick: 10,
  });
}

function computeTranscriptHash(parts: {
  readonly serverNonce: Uint8Array;
  readonly pskSalt: Uint8Array;
  readonly serverX25519Pk: Uint8Array;
  readonly serverMlKemPk: Uint8Array;
  readonly clientNonce: Uint8Array;
  readonly clientX25519Pk: Uint8Array;
  readonly mlKemCiphertext: Uint8Array;
}): Uint8Array {
  return sha256(
    concatBytes(
      encoder.encode("behavon-bridge-v2-transcript:"),
      parts.serverNonce,
      parts.pskSalt,
      parts.serverX25519Pk,
      parts.serverMlKemPk,
      parts.clientNonce,
      parts.clientX25519Pk,
      parts.mlKemCiphertext,
    ),
  );
}

interface DerivedSessionKeys {
  readonly c2sKey: Uint8Array;
  readonly s2cKey: Uint8Array;
  readonly c2sBaseNonce: Uint8Array;
  readonly s2cBaseNonce: Uint8Array;
  readonly clientAuthKey: Uint8Array;
  readonly serverAuthKey: Uint8Array;
}

function deriveSessionKeys(
  ssX25519: Uint8Array,
  ssMlKem: Uint8Array,
  pskStretched: Uint8Array,
  transcriptHash: Uint8Array,
): DerivedSessionKeys {
  const ikm = concatBytes(ssX25519, ssMlKem, pskStretched);
  const okm = hkdf(sha256, ikm, transcriptHash, encoder.encode("behavon-bridge-v2-keys"), 136);
  zeroize(ikm);
  const keys: DerivedSessionKeys = {
    c2sKey: okm.slice(0, 32),
    s2cKey: okm.slice(32, 64),
    c2sBaseNonce: okm.slice(64, 68),
    s2cBaseNonce: okm.slice(68, 72),
    clientAuthKey: okm.slice(72, 104),
    serverAuthKey: okm.slice(104, 136),
  };
  zeroize(okm);
  return keys;
}

function buildFrameNonce(baseNonce4: Uint8Array, seq: number): Uint8Array {
  const nonce = new Uint8Array(12);
  nonce.set(baseNonce4, 0);
  const view = new DataView(nonce.buffer, nonce.byteOffset, nonce.byteLength);
  view.setUint32(4, Math.floor(seq / 0x1_0000_0000), false);
  view.setUint32(8, seq >>> 0, false);
  return nonce;
}

function buildFrameAad(direction: "c2s" | "s2c", seq: number): Uint8Array {
  return encoder.encode(`${INSPECTION_BRIDGE_PROTOCOL_V2}|${direction}|${seq}`);
}

function createTransportChannel(
  role: "client" | "server",
  c2sKey: Uint8Array,
  s2cKey: Uint8Array,
  c2sBaseNonce: Uint8Array,
  s2cBaseNonce: Uint8Array,
): PqcTransportChannel {
  const sendKey = role === "client" ? c2sKey : s2cKey;
  const recvKey = role === "client" ? s2cKey : c2sKey;
  const sendBaseNonce = role === "client" ? c2sBaseNonce : s2cBaseNonce;
  const recvBaseNonce = role === "client" ? s2cBaseNonce : c2sBaseNonce;
  const sendDir: "c2s" | "s2c" = role === "client" ? "c2s" : "s2c";
  const recvDir: "c2s" | "s2c" = role === "client" ? "s2c" : "c2s";

  let sendSeq = 0;
  let recvSeq = 0;
  let destroyed = false;

  return {
    get established(): boolean {
      return !destroyed;
    },
    encrypt(plaintext: string): PqcEncryptedFrameMessage {
      if (destroyed) throw new Error("PQC transport channel is destroyed");
      if (sendSeq >= MAX_FRAME_SEQUENCE) {
        throw new Error("PQC transport frame sequence limit exceeded; reconnect required");
      }
      const seq = sendSeq++;
      const nonce = buildFrameNonce(sendBaseNonce, seq);
      const aad = buildFrameAad(sendDir, seq);
      const cipher = chacha20poly1305(sendKey, nonce, aad);
      const encrypted = cipher.encrypt(encoder.encode(plaintext));
      return {
        protocol: INSPECTION_BRIDGE_PROTOCOL_V2,
        kind: "pqc-frame",
        seq,
        ciphertext: toBase64(encrypted),
      };
    },
    decrypt(frame: PqcEncryptedFrameMessage): string {
      if (destroyed) throw new Error("PQC transport channel is destroyed");
      if (recvSeq >= MAX_FRAME_SEQUENCE) {
        throw new Error("PQC transport frame sequence limit exceeded; reconnect required");
      }
      if (
        frame.protocol !== INSPECTION_BRIDGE_PROTOCOL_V2 ||
        frame.kind !== "pqc-frame" ||
        typeof frame.seq !== "number" ||
        !Number.isInteger(frame.seq) ||
        frame.seq !== recvSeq ||
        typeof frame.ciphertext !== "string"
      ) {
        throw new Error(`Invalid or out-of-order PQC frame (expected seq ${recvSeq})`);
      }
      const nonce = buildFrameNonce(recvBaseNonce, frame.seq);
      const aad = buildFrameAad(recvDir, frame.seq);
      const cipher = chacha20poly1305(recvKey, nonce, aad);
      const decrypted = cipher.decrypt(fromBase64(frame.ciphertext));
      recvSeq += 1;
      return decoder.decode(decrypted);
    },
    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      zeroize(c2sKey, s2cKey, c2sBaseNonce, s2cBaseNonce);
    },
  };
}

export function createBridgePqcServerHandshake(token: string): PqcServerHandshake {
  validateBridgeToken(token);
  const serverNonce = randomBytes(32);
  const pskSalt = randomBytes(32);
  const x25519Keys = x25519.keygen();
  const mlKemKeys = ml_kem768.keygen();
  let consumed = false;

  const serverInit: PqcServerInitMessage = Object.freeze({
    protocol: INSPECTION_BRIDGE_PROTOCOL_V2,
    kind: "pqc-server-init",
    suite: BRIDGE_PQC_SUITE,
    serverNonce: toBase64(serverNonce),
    pskSalt: toBase64(pskSalt),
    scryptParams: Object.freeze({ N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P }),
    x25519PublicKey: toBase64(x25519Keys.publicKey),
    mlKemPublicKey: toBase64(mlKemKeys.publicKey),
  });

  const destroy = (): void => {
    consumed = true;
    zeroize(x25519Keys.secretKey, mlKemKeys.secretKey);
  };

  return {
    serverInit,
    async processClientFinish(msg: PqcClientFinishMessage) {
      if (consumed) throw new Error("PQC server handshake already consumed or destroyed");
      consumed = true;
      if (msg.protocol !== INSPECTION_BRIDGE_PROTOCOL_V2 || msg.kind !== "pqc-client-finish") {
        destroy();
        throw new Error("Invalid PQC client finish message");
      }
      let ssX25519: Uint8Array | undefined;
      let ssMlKem: Uint8Array | undefined;
      let pskStretched: Uint8Array | undefined;
      try {
        if (
          typeof msg.clientNonce !== "string" ||
          typeof msg.x25519PublicKey !== "string" ||
          typeof msg.mlKemCiphertext !== "string" ||
          typeof msg.clientMac !== "string"
        ) {
          throw new Error("Invalid PQC client handshake field types");
        }
        const clientNonce = fromBase64(msg.clientNonce);
        const clientX25519Pk = fromBase64(msg.x25519PublicKey);
        const mlKemCiphertext = fromBase64(msg.mlKemCiphertext);
        const clientMac = fromBase64(msg.clientMac);
        if (
          clientNonce.length !== 32 ||
          clientX25519Pk.length !== 32 ||
          mlKemCiphertext.length !== 1088 ||
          clientMac.length !== 32
        ) {
          throw new Error("Invalid PQC client handshake field lengths");
        }
        ssX25519 = x25519.getSharedSecret(x25519Keys.secretKey, clientX25519Pk);
        ssMlKem = ml_kem768.decapsulate(mlKemCiphertext, mlKemKeys.secretKey);
        pskStretched = await stretchPsk(token, pskSalt);
        const transcriptHash = computeTranscriptHash({
          serverNonce,
          pskSalt,
          serverX25519Pk: x25519Keys.publicKey,
          serverMlKemPk: mlKemKeys.publicKey,
          clientNonce,
          clientX25519Pk,
          mlKemCiphertext,
        });
        const keys = deriveSessionKeys(ssX25519, ssMlKem, pskStretched, transcriptHash);
        const expectedClientMac = hmac(sha256, keys.clientAuthKey, transcriptHash);
        if (!constantTimeEqualBytes(clientMac, expectedClientMac)) {
          zeroize(keys.c2sKey, keys.s2cKey, keys.c2sBaseNonce, keys.s2cBaseNonce, keys.clientAuthKey, keys.serverAuthKey);
          throw new Error("PQC handshake client authentication failed (invalid token or MITM)");
        }
        const serverMac = hmac(sha256, keys.serverAuthKey, transcriptHash);
        zeroize(keys.clientAuthKey, keys.serverAuthKey);
        const serverFinish: PqcServerFinishMessage = Object.freeze({
          protocol: INSPECTION_BRIDGE_PROTOCOL_V2,
          kind: "pqc-server-finish",
          serverMac: toBase64(serverMac),
        });
        const channel = createTransportChannel(
          "server",
          keys.c2sKey,
          keys.s2cKey,
          keys.c2sBaseNonce,
          keys.s2cBaseNonce,
        );
        return { serverFinish, channel };
      } finally {
        zeroize(x25519Keys.secretKey, mlKemKeys.secretKey, ssX25519, ssMlKem, pskStretched);
      }
    },
    destroy,
  };
}

export function createBridgePqcClientHandshake(token: string): PqcClientHandshake {
  validateBridgeToken(token);
  return {
    async processServerInit(msg: PqcServerInitMessage) {
      if (
        msg.protocol !== INSPECTION_BRIDGE_PROTOCOL_V2 ||
        msg.kind !== "pqc-server-init" ||
        msg.suite !== BRIDGE_PQC_SUITE ||
        msg.scryptParams?.N !== SCRYPT_N ||
        msg.scryptParams?.r !== SCRYPT_R ||
        msg.scryptParams?.p !== SCRYPT_P
      ) {
        throw new Error("Unsupported or invalid PQC server init message");
      }
      const serverNonce = fromBase64(msg.serverNonce);
      const pskSalt = fromBase64(msg.pskSalt);
      const serverX25519Pk = fromBase64(msg.x25519PublicKey);
      const serverMlKemPk = fromBase64(msg.mlKemPublicKey);
      if (
        serverNonce.length !== 32 ||
        pskSalt.length !== 32 ||
        serverX25519Pk.length !== 32 ||
        serverMlKemPk.length !== 1184
      ) {
        throw new Error("Invalid PQC server init field lengths");
      }

      const clientNonce = randomBytes(32);
      const clientX25519 = x25519.keygen();
      let ssX25519: Uint8Array | undefined;
      let ssMlKem: Uint8Array | undefined;
      let pskStretched: Uint8Array | undefined;
      try {
        ssX25519 = x25519.getSharedSecret(clientX25519.secretKey, serverX25519Pk);
        const encap = ml_kem768.encapsulate(serverMlKemPk);
        ssMlKem = encap.sharedSecret;
        const mlKemCiphertext = encap.cipherText;
        pskStretched = await stretchPsk(token, pskSalt);

        const transcriptHash = computeTranscriptHash({
          serverNonce,
          pskSalt,
          serverX25519Pk,
          serverMlKemPk,
          clientNonce,
          clientX25519Pk: clientX25519.publicKey,
          mlKemCiphertext,
        });
        const keys = deriveSessionKeys(ssX25519, ssMlKem, pskStretched, transcriptHash);
        const clientMac = hmac(sha256, keys.clientAuthKey, transcriptHash);
        const expectedServerMac = hmac(sha256, keys.serverAuthKey, transcriptHash);
        zeroize(keys.clientAuthKey, keys.serverAuthKey);

        const clientFinish: PqcClientFinishMessage = Object.freeze({
          protocol: INSPECTION_BRIDGE_PROTOCOL_V2,
          kind: "pqc-client-finish",
          clientNonce: toBase64(clientNonce),
          x25519PublicKey: toBase64(clientX25519.publicKey),
          mlKemCiphertext: toBase64(mlKemCiphertext),
          clientMac: toBase64(clientMac),
        });

        let finished = false;
        const destroyPending = (): void => {
          if (finished) return;
          finished = true;
          zeroize(keys.c2sKey, keys.s2cKey, keys.c2sBaseNonce, keys.s2cBaseNonce, expectedServerMac);
        };

        return {
          clientFinish,
          verifyServerFinish(serverFinishMsg: PqcServerFinishMessage): PqcTransportChannel {
            if (finished) throw new Error("PQC client handshake already finalized or destroyed");
            if (
              serverFinishMsg.protocol !== INSPECTION_BRIDGE_PROTOCOL_V2 ||
              serverFinishMsg.kind !== "pqc-server-finish" ||
              typeof serverFinishMsg.serverMac !== "string"
            ) {
              destroyPending();
              throw new Error("Invalid PQC server finish message");
            }
            let serverMac: Uint8Array;
            try {
              serverMac = fromBase64(serverFinishMsg.serverMac);
            } catch (error: unknown) {
              destroyPending();
              throw error;
            }
            const ok = constantTimeEqualBytes(serverMac, expectedServerMac);
            zeroize(expectedServerMac);
            if (!ok) {
              destroyPending();
              throw new Error("PQC handshake server authentication failed (invalid token or MITM)");
            }
            finished = true;
            return createTransportChannel(
              "client",
              keys.c2sKey,
              keys.s2cKey,
              keys.c2sBaseNonce,
              keys.s2cBaseNonce,
            );
          },
          destroy: destroyPending,
        };
      } finally {
        zeroize(clientX25519.secretKey, ssX25519, ssMlKem, pskStretched);
      }
    },
  };
}
