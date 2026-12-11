import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  mergeLongTermStatsReports,
  type LongTermPersistedMeta,
  type LongTermQueryOptions,
  type LongTermStatsReport,
} from "behavon/inspector";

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

interface CheckpointPayload {
  readonly version: 1;
  readonly corruptLineCount?: number;
  readonly runs?: readonly JournalRunLine[];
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

function applyReportLimit(
  report: LongTermStatsReport,
  queryOptions?: LongTermQueryOptions,
): LongTermStatsReport {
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
}

/**
 * Read-only reader for persisted long-term statistics written by `behavon-devtools-ui`.
 * Never writes or locks files so MCP and UI server never contend on disk.
 */
export async function readPersistedLongTermStatsReadOnly(options?: {
  readonly label?: string;
  readonly statsDir?: string;
  readonly liveReport?: LongTermStatsReport;
  readonly queryOptions?: LongTermQueryOptions;
}): Promise<LongTermStatsReport | undefined> {
  const statsDir = path.resolve(options?.statsDir ?? defaultLongTermStatsDir());
  const storageKey = sanitizeStatsStorageKey(options?.label);
  const checkpointPath = path.join(statsDir, `${storageKey}.checkpoint.json`);
  const journalPath = path.join(statsDir, `${storageKey}.jsonl`);
  const runsById = new Map<string, JournalRunLine>();
  let corruptLineCount = 0;
  let lastPersistedWallMs: number | undefined;

  try {
    const rawCheckpoint = await readFile(checkpointPath, "utf8");
    try {
      const parsed = JSON.parse(rawCheckpoint) as CheckpointPayload;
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
    // No checkpoint file yet.
  }

  try {
    const rawJournal = await readFile(journalPath, "utf8");
    for (const line of rawJournal.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed.length === 0) continue;
      try {
        const entry = JSON.parse(trimmed) as {
          kind?: string;
          runId?: string;
          recordedAtWallMs?: number;
          report?: unknown;
        };
        if (entry.kind === "reset" && typeof entry.recordedAtWallMs === "number") {
          runsById.clear();
          lastPersistedWallMs = entry.recordedAtWallMs;
        } else if (
          entry.kind === "run-snapshot"
          && typeof entry.runId === "string"
          && typeof entry.recordedAtWallMs === "number"
          && isValidReportObject(entry.report)
        ) {
          runsById.set(entry.runId, {
            kind: "run-snapshot",
            runId: entry.runId,
            recordedAtWallMs: entry.recordedAtWallMs,
            report: entry.report,
          });
          if (lastPersistedWallMs === undefined || entry.recordedAtWallMs > lastPersistedWallMs) {
            lastPersistedWallMs = entry.recordedAtWallMs;
          }
        } else {
          corruptLineCount += 1;
        }
      } catch {
        corruptLineCount += 1;
      }
    }
  } catch {
    // No journal file yet.
  }

  const liveRunId = options?.liveReport?.status.runId;
  const historical = [...runsById.values()]
    .filter((entry) => entry.runId !== liveRunId && entry.report.status.totalEventCount > 0)
    .sort((a, b) => a.recordedAtWallMs - b.recordedAtWallMs)
    .map((entry) => entry.report);

  let combined: LongTermStatsReport | undefined;
  for (const hist of historical) {
    combined =
      combined === undefined
        ? hist
        : mergeLongTermStatsReports(combined, hist, FULL_SERIES_QUERY);
  }
  if (options?.liveReport !== undefined) {
    combined =
      combined === undefined
        ? options.liveReport
        : mergeLongTermStatsReports(combined, options.liveReport, FULL_SERIES_QUERY);
  }
  if (combined === undefined) return undefined;
  combined = applyReportLimit(combined, options?.queryOptions);

  const persisted: LongTermPersistedMeta = Object.freeze({
    storageKey,
    filePath: checkpointPath,
    archivedRunCount: historical.length,
    ...(lastPersistedWallMs !== undefined ? { lastPersistedWallMs } : {}),
    corruptLineCount,
  });

  return Object.freeze({
    ...combined,
    persisted,
  });
}
