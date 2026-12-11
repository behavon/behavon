import { createHash } from "node:crypto";
import { appendFile, mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  mergeLongTermStatsReports,
  type LongTermPersistedMeta,
  type LongTermQueryOptions,
  type LongTermStatsReport,
} from "behavon/inspector";

const DEFAULT_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const DEFAULT_MAX_ARCHIVED_RUNS = 200;
const COMPACT_AFTER_JOURNAL_LINES = 24;

/** Every series a category can hold: 512 keys and the one overflow bucket. */
const FULL_SERIES_LIMIT = 515;
const FULL_SERIES_QUERY: LongTermQueryOptions = Object.freeze({ limit: FULL_SERIES_LIMIT });

export function defaultLongTermStatsDir(): string {
  const override = process.env.BEHAVON_DEVTOOLS_CONFIG_DIR;
  const base =
    override !== undefined && override.length > 0
      ? override
      : process.platform === "win32"
        ? (process.env.APPDATA ?? path.join(os.homedir(), "AppData", "Roaming"))
        : process.platform === "darwin"
          ? path.join(os.homedir(), "Library", "Application Support")
          : (process.env.XDG_CONFIG_HOME ?? path.join(os.homedir(), ".config"));
  return path.join(base, "behavon-devtools", "long-term-stats");
}

const STATS_KEY_MAX_LENGTH = 64;
const STATS_KEY_DIGEST_LENGTH = 12;

/**
 * File-name key for a session label. A label made of ASCII letters, digits and `._-` that needs no
 * change is its own key. Any other label (other characters, leading or trailing `._-`, more than 64
 * characters) keeps its readable part and gets a digest of the whole label, so that two labels never
 * share a key because their differences were replaced. No label, or an empty one, is `default`.
 */
export function sanitizeStatsStorageKey(label: string | undefined): string {
  const trimmed = (label ?? "").trim();
  if (trimmed.length === 0) return "default";
  const cleaned = trimmed.replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^[._-]+|[._-]+$/g, "");
  if (cleaned === trimmed && cleaned.length <= STATS_KEY_MAX_LENGTH) return cleaned;
  const digest = createHash("sha256").update(trimmed, "utf8").digest("hex").slice(0, STATS_KEY_DIGEST_LENGTH);
  const readable = cleaned.slice(0, STATS_KEY_MAX_LENGTH - STATS_KEY_DIGEST_LENGTH - 1).replace(/[._-]+$/, "");
  return `${readable.length > 0 ? readable : "label"}-${digest}`;
}

interface JournalRunLine {
  readonly kind: "run-snapshot";
  readonly runId: string;
  readonly recordedAtWallMs: number;
  readonly report: LongTermStatsReport;
}

interface JournalResetLine {
  readonly kind: "reset";
  readonly recordedAtWallMs: number;
}

type JournalLine = JournalRunLine | JournalResetLine;

interface CheckpointFilePayload {
  readonly version: 1;
  readonly storageKey: string;
  readonly compactedAtWallMs: number;
  readonly corruptLineCount: number;
  readonly runs: readonly JournalRunLine[];
}

interface LoadedKeyState {
  readonly storageKey: string;
  readonly journalPath: string;
  readonly checkpointPath: string;
  readonly runsById: Map<string, JournalRunLine>;
  journalLinesSinceCompact: number;
  corruptLineCount: number;
  lastPersistedWallMs?: number;
  writeChain: Promise<void>;
}

function isValidReportObject(value: unknown): value is LongTermStatsReport {
  if (typeof value !== "object" || value === null) return false;
  const r = value as Partial<LongTermStatsReport>;
  return (
    typeof r.runtimeId === "string"
    && typeof r.status === "object"
    && r.status !== null
    && Array.isArray(r.phases)
    && Array.isArray(r.models)
    && Array.isArray(r.signals)
    && Array.isArray(r.slots)
    && Array.isArray(r.effects)
    && Array.isArray(r.io)
    && Array.isArray(r.resourceTrend)
  );
}

export interface LongTermStatsStoreOptions {
  readonly statsDir?: string;
  readonly readOnly?: boolean;
  readonly maxAgeMs?: number;
  readonly maxArchivedRuns?: number;
  readonly minPersistIntervalMs?: number;
}

export interface LongTermStatsStore {
  readonly statsDir: string;
  readonly readOnly: boolean;
  recordLiveSnapshot(
    label: string | undefined,
    report: LongTermStatsReport,
    options?: { readonly force?: boolean; readonly queryOptions?: LongTermQueryOptions },
  ): Promise<LongTermStatsReport>;
  readMergedReport(
    label: string | undefined,
    liveReport?: LongTermStatsReport,
    queryOptions?: LongTermQueryOptions,
  ): Promise<LongTermStatsReport | undefined>;
  resetStorageKey(label: string | undefined): Promise<void>;
  flushAll(): Promise<void>;
}

let tempFileSeq = 1;

export function createLongTermStatsStore(options?: LongTermStatsStoreOptions): LongTermStatsStore {
  const statsDir = path.resolve(options?.statsDir ?? defaultLongTermStatsDir());
  const readOnly = options?.readOnly === true;
  const maxAgeMs = options?.maxAgeMs ?? DEFAULT_MAX_AGE_MS;
  const maxArchivedRuns = options?.maxArchivedRuns ?? DEFAULT_MAX_ARCHIVED_RUNS;
  const minPersistIntervalMs = options?.minPersistIntervalMs ?? 2000;

  // Holds the in-flight load, not its result, so overlapping first uses of a key share one state object.
  const loads = new Map<string, Promise<LoadedKeyState>>();
  const pending = new Set<Promise<unknown>>();
  const lastWrittenByRun = new Map<string, { eventCount: number; wallMs: number; active: boolean }>();

  const pruneRuns = (runsById: Map<string, JournalRunLine>, nowWallMs: number): void => {
    const cutoff = nowWallMs - maxAgeMs;
    for (const [runId, entry] of runsById) {
      if (entry.recordedAtWallMs < cutoff) {
        runsById.delete(runId);
      }
    }
    if (runsById.size > maxArchivedRuns) {
      const sorted = [...runsById.values()].sort((a, b) => a.recordedAtWallMs - b.recordedAtWallMs);
      const excess = sorted.length - maxArchivedRuns;
      for (let i = 0; i < excess; i += 1) {
        runsById.delete(sorted[i]!.runId);
      }
    }
  };

  const readKeyStateFromDisk = async (storageKey: string): Promise<LoadedKeyState> => {
    const journalPath = path.join(statsDir, `${storageKey}.jsonl`);
    const checkpointPath = path.join(statsDir, `${storageKey}.checkpoint.json`);
    const runsById = new Map<string, JournalRunLine>();
    let corruptLineCount = 0;
    let lastPersistedWallMs: number | undefined;
    let journalLinesSinceCompact = 0;

    // 1. Read atomic checkpoint if present
    try {
      const rawCheckpoint = await readFile(checkpointPath, "utf8");
      try {
        const parsed = JSON.parse(rawCheckpoint) as Partial<CheckpointFilePayload>;
        if (parsed.version === 1 && Array.isArray(parsed.runs)) {
          corruptLineCount += typeof parsed.corruptLineCount === "number" ? parsed.corruptLineCount : 0;
          for (const run of parsed.runs) {
            if (
              run?.kind === "run-snapshot"
              && typeof run.runId === "string"
              && typeof run.recordedAtWallMs === "number"
              && isValidReportObject(run.report)
            ) {
              runsById.set(run.runId, run);
              if (lastPersistedWallMs === undefined || run.recordedAtWallMs > lastPersistedWallMs) {
                lastPersistedWallMs = run.recordedAtWallMs;
              }
            }
          }
        } else {
          corruptLineCount += 1;
        }
      } catch {
        corruptLineCount += 1;
      }
    } catch {
      // Checkpoint file does not exist yet.
    }

    // 2. Replay append-only JSONL journal line-by-line, skipping any truncated/corrupt lines
    try {
      const rawJournal = await readFile(journalPath, "utf8");
      const lines = rawJournal.split(/\r?\n/);
      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed.length === 0) continue;
        journalLinesSinceCompact += 1;
        try {
          const entry = JSON.parse(trimmed) as Partial<JournalLine>;
          if (entry.kind === "reset" && typeof entry.recordedAtWallMs === "number") {
            runsById.clear();
            lastPersistedWallMs = entry.recordedAtWallMs;
          } else if (
            entry.kind === "run-snapshot"
            && typeof entry.runId === "string"
            && typeof entry.recordedAtWallMs === "number"
            && isValidReportObject(entry.report)
          ) {
            runsById.set(entry.runId, entry as JournalRunLine);
            if (lastPersistedWallMs === undefined || entry.recordedAtWallMs > lastPersistedWallMs) {
              lastPersistedWallMs = entry.recordedAtWallMs;
            }
          } else {
            corruptLineCount += 1;
          }
        } catch {
          // Recover gracefully from a truncated final line or partial crash write
          corruptLineCount += 1;
        }
      }
    } catch {
      // Journal file does not exist yet.
    }

    pruneRuns(runsById, Date.now());

    return {
      storageKey,
      journalPath,
      checkpointPath,
      runsById,
      journalLinesSinceCompact,
      corruptLineCount,
      ...(lastPersistedWallMs !== undefined ? { lastPersistedWallMs } : {}),
      writeChain: Promise.resolve(),
    };
  };

  // Whether the stats folder treats `App.jsonl` and `app.jsonl` as one file. Checked once with a probe file.
  let caseInsensitiveDisk: Promise<boolean> | undefined;
  const detectCaseInsensitiveDisk = (): Promise<boolean> => {
    caseInsensitiveDisk ??= (async () => {
      const probeName = `.case-probe-${process.pid}-${tempFileSeq++}.tmp`;
      const probePath = path.join(statsDir, probeName);
      try {
        await mkdir(statsDir, { recursive: true, mode: 0o700 });
        await writeFile(probePath, "", { mode: 0o600, flag: "w" });
        try {
          await stat(path.join(statsDir, probeName.toUpperCase()));
          return true;
        } catch {
          return false;
        }
      } catch {
        return false;
      } finally {
        await rm(probePath, { force: true }).catch(() => undefined);
      }
    })();
    return caseInsensitiveDisk;
  };

  // One state object per file: on a case-insensitive disk, keys that differ only in case share it.
  const loadsByFile = new Map<string, Promise<LoadedKeyState>>();
  const loadSharedKeyState = async (storageKey: string): Promise<LoadedKeyState> => {
    const fileIdentity = (await detectCaseInsensitiveDisk()) ? storageKey.toLowerCase() : storageKey;
    const shared = loadsByFile.get(fileIdentity);
    if (shared !== undefined) return shared;
    const load = readKeyStateFromDisk(storageKey);
    loadsByFile.set(fileIdentity, load);
    load.catch(() => {
      if (loadsByFile.get(fileIdentity) === load) loadsByFile.delete(fileIdentity);
    });
    return load;
  };

  // Not async: the cache entry must be set before the first await.
  const loadKeyState = (storageKey: string): Promise<LoadedKeyState> => {
    if (readOnly) return readKeyStateFromDisk(storageKey);
    const cached = loads.get(storageKey);
    if (cached !== undefined) return cached;
    const load = loadSharedKeyState(storageKey);
    loads.set(storageKey, load);
    load.catch(() => {
      if (loads.get(storageKey) === load) loads.delete(storageKey);
    });
    return load;
  };

  // Called synchronously by the public write methods so that flushAll sees work started without await.
  const track = <T>(work: Promise<T>): Promise<T> => {
    pending.add(work);
    const done = (): void => {
      pending.delete(work);
    };
    work.then(done, done);
    return work;
  };

  const compactStateToCheckpoint = async (state: LoadedKeyState): Promise<void> => {
    await mkdir(statsDir, { recursive: true, mode: 0o700 });
    const payload: CheckpointFilePayload = {
      version: 1,
      storageKey: state.storageKey,
      compactedAtWallMs: Date.now(),
      corruptLineCount: state.corruptLineCount,
      runs: [...state.runsById.values()].sort((a, b) => a.recordedAtWallMs - b.recordedAtWallMs),
    };
    const tempFile = `${state.checkpointPath}.${process.pid}.${tempFileSeq++}.tmp`;
    await writeFile(tempFile, `${JSON.stringify(payload)}\n`, { mode: 0o600, flag: "w" });
    await rename(tempFile, state.checkpointPath);
    // Truncate journal atomically after checkpoint is safely renamed
    const emptyJournalTmp = `${state.journalPath}.${process.pid}.${tempFileSeq++}.tmp`;
    await writeFile(emptyJournalTmp, "", { mode: 0o600, flag: "w" });
    await rename(emptyJournalTmp, state.journalPath);
    state.journalLinesSinceCompact = 0;
  };

  const enqueueWrite = (state: LoadedKeyState, task: () => Promise<void>): Promise<void> => {
    const next = state.writeChain.then(task, task);
    state.writeChain = next.catch(() => undefined);
    return next;
  };

  const applyReportLimit = (
    report: LongTermStatsReport,
    queryOptions?: LongTermQueryOptions,
  ): LongTermStatsReport => {
    const rawLimit = queryOptions?.limit;
    const limit =
      typeof rawLimit === "number" && Number.isFinite(rawLimit)
        ? Math.max(1, Math.min(FULL_SERIES_LIMIT, Math.floor(rawLimit)))
        : 50;
    if (
      report.models.length <= limit &&
      report.signals.length <= limit &&
      report.slots.length <= limit &&
      report.effects.length <= limit &&
      report.io.length <= limit
    ) {
      return report;
    }
    return Object.freeze({
      ...report,
      models: Object.freeze(report.models.slice(0, limit)),
      signals: Object.freeze(report.signals.slice(0, limit)),
      slots: Object.freeze(report.slots.slice(0, limit)),
      effects: Object.freeze(report.effects.slice(0, limit)),
      io: Object.freeze(report.io.slice(0, limit)),
    });
  };

  const buildMerged = (
    state: LoadedKeyState,
    liveReport?: LongTermStatsReport,
    queryOptions?: LongTermQueryOptions,
  ): LongTermStatsReport | undefined => {
    const liveRunId = liveReport?.status.runId;
    const historical = [...state.runsById.values()]
      .filter((entry) => entry.runId !== liveRunId && entry.report.status.totalEventCount > 0)
      .sort((a, b) => a.recordedAtWallMs - b.recordedAtWallMs)
      .map((entry) => entry.report);

    let combined: LongTermStatsReport | undefined;
    for (const hist of historical) {
      combined = combined === undefined ? hist : mergeLongTermStatsReports(combined, hist, FULL_SERIES_QUERY);
    }
    if (liveReport !== undefined) {
      combined =
        combined === undefined
          ? liveReport
          : mergeLongTermStatsReports(combined, liveReport, FULL_SERIES_QUERY);
    }
    if (combined === undefined) return undefined;
    combined = applyReportLimit(combined, queryOptions);

    const persistedMeta: LongTermPersistedMeta = Object.freeze({
      storageKey: state.storageKey,
      filePath: state.checkpointPath,
      archivedRunCount: historical.length,
      ...(state.lastPersistedWallMs !== undefined ? { lastPersistedWallMs: state.lastPersistedWallMs } : {}),
      corruptLineCount: state.corruptLineCount,
    });

    return Object.freeze({
      ...combined,
      persisted: persistedMeta,
    });
  };

  const recordLiveSnapshotNow = async (
    label: string | undefined,
    report: LongTermStatsReport,
    recordOptions?: { readonly force?: boolean; readonly queryOptions?: LongTermQueryOptions },
  ): Promise<LongTermStatsReport> => {
    const storageKey = sanitizeStatsStorageKey(label);
    const state = await loadKeyState(storageKey);
    const runId = report.status.runId;
    const nowWallMs = Date.now();
    const hasMeaningfulData = report.status.totalEventCount > 0 || report.status.active;

    if (!readOnly && hasMeaningfulData) {
      const last = lastWrittenByRun.get(runId);
      const shouldPersist =
        recordOptions?.force === true
        || last === undefined
        || last.active !== report.status.active
        || (report.status.totalEventCount !== last.eventCount
          && nowWallMs - last.wallMs >= minPersistIntervalMs);

      if (shouldPersist) {
        const cleanReport: LongTermStatsReport = Object.freeze({
          ...report,
          persisted: undefined,
        });
        const lineEntry: JournalRunLine = {
          kind: "run-snapshot",
          runId,
          recordedAtWallMs: nowWallMs,
          report: cleanReport,
        };
        state.runsById.set(runId, lineEntry);
        pruneRuns(state.runsById, nowWallMs);
        state.lastPersistedWallMs = nowWallMs;
        lastWrittenByRun.set(runId, {
          eventCount: report.status.totalEventCount,
          wallMs: nowWallMs,
          active: report.status.active,
        });

        try {
          await enqueueWrite(state, async () => {
            await mkdir(statsDir, { recursive: true, mode: 0o700 });
            await appendFile(state.journalPath, `${JSON.stringify(lineEntry)}\n`, { mode: 0o600 });
            state.journalLinesSinceCompact += 1;
            if (state.journalLinesSinceCompact >= COMPACT_AFTER_JOURNAL_LINES || recordOptions?.force === true) {
              await compactStateToCheckpoint(state);
            }
          });
        } catch {
          // Never crash the DevTools bridge server if disk is full or read-only.
        }
      }
    }

    return buildMerged(state, report, recordOptions?.queryOptions) ?? applyReportLimit(report, recordOptions?.queryOptions);
  };

  const resetStorageKeyNow = async (label: string | undefined): Promise<void> => {
    const storageKey = sanitizeStatsStorageKey(label);
    const state = await loadKeyState(storageKey);
    state.runsById.clear();
    state.corruptLineCount = 0;
    state.lastPersistedWallMs = undefined;
    if (readOnly) return;
    try {
      await enqueueWrite(state, async () => {
        await rm(state.journalPath, { force: true });
        await rm(state.checkpointPath, { force: true });
        state.journalLinesSinceCompact = 0;
      });
    } catch {
      // Ignore filesystem cleanup errors if files were already absent.
    }
  };

  return {
    statsDir,
    readOnly,
    recordLiveSnapshot(label, report, recordOptions) {
      return track(recordLiveSnapshotNow(label, report, recordOptions));
    },
    async readMergedReport(label, liveReport, queryOptions) {
      const storageKey = sanitizeStatsStorageKey(label);
      const state = await loadKeyState(storageKey);
      return buildMerged(state, liveReport, queryOptions);
    },
    resetStorageKey(label) {
      return track(resetStorageKeyNow(label));
    },
    async flushAll() {
      while (pending.size > 0) {
        await Promise.allSettled([...pending]);
      }
    },
  };
}
