import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * Connection log and block list of the bridge and peer ports (FEAT-046, FEAT-047).
 *
 * A failure is one of two kinds. `permanent`: something a Behavon app never sends (a first message
 * that is not our format, or more bytes than the limits before authentication). `delayed`: our format
 * that still failed (another protocol version, a wrong token, a handshake that timed out). Each
 * `delayed` failure blocks the IP for a while, longer each time; after `blockAfterDelayedFailures`
 * of them in a row, or `blockAfterPermanentFailures` of the other kind, the IP goes into the block
 * list file and stays blocked until its line is deleted. "In a row" means no authentication from that
 * IP in between. A blocked IP is refused before anything is read and is not written to the log.
 *
 * The files live in `<config dir>/behavon-devtools/` (the same folder and `BEHAVON_DEVTOOLS_CONFIG_DIR`
 * rule as the peer keys): `blocked-ips.txt`, one IP per line, and `connection-log.jsonl`, one JSON
 * object per refused connection. The UI host and the MCP host share both files.
 */

export type ConnectionFailureKind = "permanent" | "delayed";
export type ConnectionPort = "bridge" | "peer";

export interface ConnectionRejection {
  readonly port: ConnectionPort;
  readonly ip: string | undefined;
  readonly origin?: string | undefined;
  readonly reason: string;
  /** What the other side sent; only its first `LOG_SAMPLE_CHARS` characters are written. */
  readonly sample?: string | undefined;
  /** Byte length of what the other side sent. */
  readonly length?: number | undefined;
}

export interface ConnectionGuardOptions {
  /** Folder for the two files. Default: `<config dir>/behavon-devtools`. */
  readonly dir?: string;
  /** Delayed-block failures in a row that put an IP in the block list. Default 3. */
  readonly blockAfterDelayedFailures?: number;
  /** Failures of the permanent kind that put an IP in the block list. Default 1. */
  readonly blockAfterPermanentFailures?: number;
  readonly now?: () => number;
}

export interface ConnectionGuard {
  readonly blockListPath: string;
  readonly logPath: string;
  /**
   * Whether a new connection from `ip` is refused: `"permanent"` (in the block list, not logged),
   * `"delayed"` (blocked for a while; logged), or `undefined`.
   */
  check(input: { readonly port: ConnectionPort; readonly ip: string | undefined; readonly origin?: string | undefined }): ConnectionFailureKind | undefined;
  fail(kind: ConnectionFailureKind, rejection: ConnectionRejection): void;
  /** An authenticated connection from `ip`: its failure counts and delayed block end. */
  succeed(ip: string | undefined): void;
  /** Writes a pending repeat count to the log. */
  flush(): void;
}

/** Claude's defaults (2026-12-24): the first and second delayed block, then the last one repeats. */
export const DELAYED_BLOCK_MS: readonly number[] = [60_000, 600_000];
/** Characters of what the other side sent kept per log line (Claude's default, 2026-12-24). */
export const LOG_SAMPLE_CHARS = 128;
/** Characters of an Origin header kept per log line. */
const LOG_ORIGIN_CHARS = 128;
/** The log file is renamed to `connection-log.1.jsonl` past this size (Claude's default, 2026-12-24). */
export const LOG_MAX_BYTES = 1024 * 1024;
/** Identical refusals within this time are written as one line with a count. */
const LOG_REPEAT_WINDOW_MS = 60_000;

export const DEFAULT_BLOCK_AFTER_DELAYED_FAILURES = 3;
export const DEFAULT_BLOCK_AFTER_PERMANENT_FAILURES = 1;

export function defaultConnectionGuardDir(): string {
  const override = process.env.BEHAVON_DEVTOOLS_CONFIG_DIR;
  const base =
    override !== undefined && override.length > 0
      ? override
      : process.platform === "win32"
        ? (process.env.APPDATA ?? path.join(os.homedir(), "AppData", "Roaming"))
        : process.platform === "darwin"
          ? path.join(os.homedir(), "Library", "Application Support")
          : (process.env.XDG_CONFIG_HOME ?? path.join(os.homedir(), ".config"));
  return path.join(base, "behavon-devtools");
}

/** Validates a CLI or option value for one of the two counts. */
export function parseBlockCount(value: unknown, name: string): number {
  const n = typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value.trim()) : value;
  if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > 1_000_000) {
    throw new RangeError(`${name} must be an integer between 1 and 1,000,000`);
  }
  return n;
}

function normalizeIp(ip: string | undefined): string {
  if (typeof ip !== "string" || ip.trim().length === 0) return "unknown";
  const trimmed = ip.trim();
  return trimmed.startsWith("::ffff:") ? trimmed.slice(7) : trimmed;
}

interface IpState {
  delayed: number;
  permanent: number;
  blockedUntil: number;
}

export function createConnectionGuard(options?: ConnectionGuardOptions): ConnectionGuard {
  const dir = options?.dir ?? defaultConnectionGuardDir();
  const blockListPath = path.join(dir, "blocked-ips.txt");
  const logPath = path.join(dir, "connection-log.jsonl");
  const rotatedLogPath = path.join(dir, "connection-log.1.jsonl");
  const blockAfterDelayed = parseBlockCount(
    options?.blockAfterDelayedFailures ?? DEFAULT_BLOCK_AFTER_DELAYED_FAILURES,
    "blockAfterDelayedFailures",
  );
  const blockAfterPermanent = parseBlockCount(
    options?.blockAfterPermanentFailures ?? DEFAULT_BLOCK_AFTER_PERMANENT_FAILURES,
    "blockAfterPermanentFailures",
  );
  // Read through Date each time, so a faked clock in tests applies.
  const now = options?.now ?? ((): number => Date.now());
  const MAX_TRACKED_IPS = 1024;
  const states = new Map<string, IpState>();

  // Block list: read again whenever the file's size or mtime changes, so deleting a line unblocks.
  let listStamp = "";
  let listed = new Set<string>();
  // Blocks this process could not write to the file still hold for this process.
  const unwritten = new Set<string>();
  const readBlockList = (): Set<string> => {
    let stamp: string;
    try {
      const st = fs.statSync(blockListPath);
      stamp = `${String(st.size)}:${String(st.mtimeMs)}`;
    } catch {
      stamp = "missing";
    }
    if (stamp !== listStamp) {
      listStamp = stamp;
      listed = new Set();
      if (stamp !== "missing") {
        try {
          for (const line of fs.readFileSync(blockListPath, "utf8").split(/\r?\n/)) {
            const ip = line.trim();
            if (ip.length > 0 && !ip.startsWith("#")) listed.add(normalizeIp(ip));
          }
        } catch {
          // Unreadable: nothing is listed.
        }
      }
    }
    return listed;
  };
  const isListed = (ip: string): boolean => unwritten.has(ip) || readBlockList().has(ip);

  const addToBlockList = (ip: string): void => {
    if (readBlockList().has(ip)) return;
    try {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      fs.appendFileSync(blockListPath, `${ip}\n`, { mode: 0o600 });
    } catch {
      unwritten.add(ip);
    }
  };

  // Log, with identical refusals in a row folded into one line that carries a count.
  interface Pending {
    readonly key: string;
    readonly line: Record<string, unknown>;
    readonly firstAt: number;
    repeats: number;
    /** Set when a folded repeat came with another Origin: the count line then names none. */
    originsDiffer: boolean;
    timer?: ReturnType<typeof setTimeout>;
  }
  let pending: Pending | undefined;
  const appendLine = (record: Record<string, unknown>): void => {
    const text = `${JSON.stringify(record)}\n`;
    try {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      let size = 0;
      try {
        size = fs.statSync(logPath).size;
      } catch {
        // No log yet.
      }
      if (size > 0 && size + Buffer.byteLength(text) > LOG_MAX_BYTES) {
        fs.renameSync(logPath, rotatedLogPath);
      }
      // One write per line in append mode, so two processes appending do not split each other's lines.
      fs.appendFileSync(logPath, text, { mode: 0o600 });
    } catch {
      // A log that cannot be written does not stop the host.
    }
  };
  const flushPending = (): void => {
    const p = pending;
    pending = undefined;
    if (p === undefined) return;
    if (p.timer !== undefined) clearTimeout(p.timer);
    if (p.repeats > 0) {
      const { origin: _origin, ...rest } = p.line;
      const line = p.originsDiffer ? rest : p.line;
      appendLine({ ...line, time: new Date(now()).toISOString(), count: p.repeats, since: new Date(p.firstAt).toISOString() });
    }
  };
  const log = (rejection: ConnectionRejection, ip: string): void => {
    const origin = typeof rejection.origin === "string" && rejection.origin.length > 0
      ? rejection.origin.slice(0, LOG_ORIGIN_CHARS)
      : undefined;
    const line: Record<string, unknown> = {
      port: rejection.port,
      ip,
      ...(origin !== undefined ? { origin } : {}),
      reason: rejection.reason.slice(0, 200),
      ...(rejection.sample !== undefined ? { sample: rejection.sample.slice(0, LOG_SAMPLE_CHARS) } : {}),
      ...(rejection.length !== undefined ? { length: rejection.length } : {}),
    };
    // The other side is told apart by port and IP only: a non-browser client sets Origin freely (BUG-209).
    const key = JSON.stringify([rejection.port, ip, line.reason]);
    const t = now();
    if (pending !== undefined && pending.key === key && t - pending.firstAt < LOG_REPEAT_WINDOW_MS) {
      pending.repeats += 1;
      if (pending.line.origin !== origin) pending.originsDiffer = true;
      return;
    }
    flushPending();
    appendLine({ time: new Date(t).toISOString(), ...line, count: 1 });
    const next: Pending = { key, line, firstAt: t, repeats: 0, originsDiffer: false };
    next.timer = setTimeout(() => {
      if (pending === next) flushPending();
    }, LOG_REPEAT_WINDOW_MS);
    next.timer.unref?.();
    pending = next;
  };

  const stateOf = (ip: string): IpState => {
    let s = states.get(ip);
    if (s === undefined) {
      s = { delayed: 0, permanent: 0, blockedUntil: 0 };
      states.set(ip, s);
      while (states.size > MAX_TRACKED_IPS) {
        const oldest = states.keys().next().value;
        if (oldest === undefined) break;
        states.delete(oldest);
      }
    }
    return s;
  };

  return {
    blockListPath,
    logPath,
    check(input) {
      const ip = normalizeIp(input.ip);
      if (isListed(ip)) return "permanent";
      const s = states.get(ip);
      if (s !== undefined && s.blockedUntil > now()) {
        log({ port: input.port, ip, origin: input.origin, reason: "Refused during a delayed block" }, ip);
        return "delayed";
      }
      return undefined;
    },
    fail(kind, rejection) {
      const ip = normalizeIp(rejection.ip);
      if (isListed(ip)) return;
      log(rejection, ip);
      const s = stateOf(ip);
      if (kind === "permanent") s.permanent += 1;
      else s.delayed += 1;
      if (s.permanent >= blockAfterPermanent || s.delayed >= blockAfterDelayed) {
        states.delete(ip);
        addToBlockList(ip);
        return;
      }
      if (kind === "delayed") {
        s.blockedUntil = now() + DELAYED_BLOCK_MS[Math.min(s.delayed - 1, DELAYED_BLOCK_MS.length - 1)]!;
      }
    },
    succeed(ip) {
      states.delete(normalizeIp(ip));
    },
    flush: flushPending,
  };
}
