import type {
  ModelId,
  OperationId,
  RecordedModelSummary,
  SignalInvocationRecord,
} from "behavon/inspector";

export interface LifecycleBarLayout {
  readonly modelId: ModelId;
  readonly modelName: string;
  readonly status: RecordedModelSummary["status"];
  readonly x: number;
  readonly width: number;
  readonly y: number;
  readonly openEnded: boolean;
  readonly clippedLeft: boolean;
  readonly preAttach: boolean;
  readonly createdAt: number;
  readonly disposedAt?: number;
}

export interface SignalPlotMarker {
  readonly operationId: OperationId;
  readonly modelId: ModelId;
  readonly signal: string;
  readonly timestamp: number;
  readonly x: number;
  readonly status: SignalInvocationRecord["status"];
  readonly argsCount: number;
  readonly deliveriesCount: number;
}

export interface SessionTimelineLayout {
  readonly width: number;
  readonly height: number;
  readonly plotLeft: number;
  readonly plotRight: number;
  readonly windowStartMs: number;
  readonly windowEndMs: number;
  readonly lifecycleBars: readonly LifecycleBarLayout[];
  readonly signalMarkers: readonly SignalPlotMarker[];
}

const MIN_BAR_WIDTH_PX = 4;
const ROW_HEIGHT = 28;
const PLOT_LEFT = 170;
const PLOT_RIGHT_PAD = 28;

export function layoutSessionTimeline(options: {
  readonly models: readonly RecordedModelSummary[];
  readonly watchedSignals?: readonly SignalInvocationRecord[];
  readonly windowStartMs?: number;
  readonly windowEndMs?: number;
  readonly width?: number;
}): SessionTimelineLayout {
  const width = Math.max(480, options.width ?? 760);
  const plotLeft = PLOT_LEFT;
  const plotRight = width - PLOT_RIGHT_PAD;
  const plotSpan = Math.max(40, plotRight - plotLeft);

  const models = options.models;
  const signals = options.watchedSignals ?? [];

  let minTs = Number.POSITIVE_INFINITY;
  let maxTs = Number.NEGATIVE_INFINITY;

  for (const m of models) {
    if (Number.isFinite(m.createdAt)) {
      if (m.createdAt < minTs) minTs = m.createdAt;
      if (m.createdAt > maxTs) maxTs = m.createdAt;
    }
    if (m.disposedAt !== undefined && Number.isFinite(m.disposedAt)) {
      if (m.disposedAt > maxTs) maxTs = m.disposedAt;
    }
  }
  for (const s of signals) {
    if (Number.isFinite(s.timestamp)) {
      if (s.timestamp < minTs) minTs = s.timestamp;
      if (s.timestamp > maxTs) maxTs = s.timestamp;
    }
  }

  if (!Number.isFinite(minTs) || !Number.isFinite(maxTs)) {
    minTs = 0;
    maxTs = 1;
  }

  const windowStartMs = options.windowStartMs ?? minTs;
  const rawEnd = options.windowEndMs ?? maxTs;
  const windowEndMs = rawEnd > windowStartMs ? rawEnd : windowStartMs + 1;
  const durationMs = windowEndMs - windowStartMs;

  const toX = (ts: number): number => {
    const ratio = (ts - windowStartMs) / durationMs;
    const clamped = Math.max(0, Math.min(1, ratio));
    return plotLeft + clamped * plotSpan;
  };

  const lifecycleBars: LifecycleBarLayout[] = models.map((m, idx) => {
    const preAttach = m.discoveredBeforeAttach === true;
    const clippedLeft = preAttach || m.createdAt < windowStartMs;
    const xStart = clippedLeft ? plotLeft : toX(m.createdAt);
    const openEnded = m.disposedAt === undefined;
    const xEnd = openEnded ? plotRight : toX(m.disposedAt);
    const rawWidth = Math.max(0, xEnd - xStart);
    const barWidth = Math.max(MIN_BAR_WIDTH_PX, rawWidth);
    const clampedX = xStart + barWidth > plotRight ? Math.max(plotLeft, plotRight - barWidth) : xStart;

    return Object.freeze({
      modelId: m.id,
      modelName: m.name,
      status: m.status,
      x: clampedX,
      width: barWidth,
      y: 20 + idx * ROW_HEIGHT,
      openEnded,
      clippedLeft,
      preAttach,
      createdAt: m.createdAt,
      ...(m.disposedAt !== undefined ? { disposedAt: m.disposedAt } : {}),
    });
  });

  const signalMarkers: SignalPlotMarker[] = signals.map((sig) =>
    Object.freeze({
      operationId: sig.operationId,
      modelId: sig.modelId,
      signal: sig.signal,
      timestamp: sig.timestamp,
      x: toX(sig.timestamp),
      status: sig.status,
      argsCount: sig.args.length,
      deliveriesCount: sig.deliveries.length,
    }),
  );

  const height = Math.max(120, 36 + models.length * ROW_HEIGHT + 52);

  return Object.freeze({
    width,
    height,
    plotLeft,
    plotRight,
    windowStartMs,
    windowEndMs,
    lifecycleBars: Object.freeze(lifecycleBars),
    signalMarkers: Object.freeze(signalMarkers),
  });
}
