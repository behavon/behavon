import { describe, expect, it, vi } from "vitest";
import Behavon, { type Model, type Signal } from "behavon";
import {
  createInspectionCollector,
  createOfflineInspectionCollector,
  diffInspectionValues,
  executeInspectionQuery,
  mergeLongTermStatsReports,
  runtimeInspector,
  type ExportedInspectionSession,
  type InspectionEvent,
  type RecordedModelSummary,
} from "behavon/inspector";

interface BumpPort {
  readonly bump: Signal<readonly []>;
}
const bumpPort = Behavon.createPort<BumpPort>({ bump: Behavon.SignalType() });

const Fragile: Model<undefined, number, BumpPort> = () => {
  const [count, setCount] = Behavon.useState(0);
  if (count === 3) throw new Error("count reached 3");
  const doubled = Behavon.useMemo(() => count * 2, [count]);
  const bump = Behavon.useCallback(() => setCount((value) => value + 1), [setCount]);
  Behavon.useSignal(bumpPort, "bump", bump);
  Behavon.useExport(bumpPort, "bump");
  return doubled;
};

async function settle(): Promise<void> {
  for (let index = 0; index < 5; index += 1) await Promise.resolve();
}

/** Runs `fn`, swallowing the uncaught error a terminal evaluation failure reports. */
async function withUncaught(fn: () => void): Promise<unknown> {
  const original = process.emit;
  let caught: unknown;
  process.emit = ((event: string | symbol, ...args: unknown[]) => {
    if (event !== "uncaughtException") return Reflect.apply(original, process, [event, ...args]) as boolean;
    caught = args[0];
    return true;
  }) as typeof process.emit;
  try {
    fn();
    await settle();
  } finally {
    process.emit = original;
  }
  return caught;
}

function model(id: number, name: string, status: RecordedModelSummary["status"] = "active", commitCount = 0): RecordedModelSummary {
  return {
    id,
    name,
    status,
    createdAt: 0,
    evaluationCount: commitCount,
    commitCount,
    scheduled: false,
    evaluating: false,
    hasTerminalError: false,
    discoveredBeforeAttach: false,
  };
}

function sessionOf(
  inputs: readonly ({ readonly type: InspectionEvent["type"]; readonly timestamp: number } & Record<string, unknown>)[],
  extra: Partial<ExportedInspectionSession> = {},
): ExportedInspectionSession {
  return {
    schemaVersion: 2,
    runtimeId: "test-runtime",
    exportedAt: 1000,
    models: [model(1, "Widget")],
    relations: [],
    drops: [],
    ...extra,
    events: inputs.map((input, index) => ({
      runtimeId: "test-runtime",
      causes: [],
      operationId: index + 1,
      sequence: (extra.drops?.[0]?.toSequence ?? 0) + index + 1,
      ...input,
    })) as unknown as InspectionEvent[],
  };
}

describe("NaN limit options (BUG-142)", () => {
  it("treat NaN like an omitted limit and keep NaN and Infinity apart in the analysis cache", async () => {
    const collector = createInspectionCollector();
    collector.startLongTermStats();
    const models = Array.from({ length: 25 }, () => Behavon.createModel(Fragile, undefined));
    try {
      for (const entry of models) {
        entry.bump();
        await settle();
        entry.bump();
        await settle();
        await withUncaught(() => entry.bump());
      }
      expect(collector.getFailureContext({ limit: NaN }).contexts).toHaveLength(1);
      expect(collector.getFailureContext({ limit: Infinity }).contexts).toHaveLength(20);
      expect(collector.getPerformanceProfile({ limit: NaN }).models).toHaveLength(
        collector.getPerformanceProfile().models.length,
      );
      expect(collector.getPerformanceProfile().models.length).toBeGreaterThan(0);
      expect(collector.getDiagnosticsSummary({ limit: NaN }).errorModels).toHaveLength(
        collector.getDiagnosticsSummary().errorModels.length,
      );
      expect(collector.getDiagnosticsSummary().errorModels.length).toBeGreaterThan(0);
      expect(collector.getAnomalies({ limit: NaN }).incidents).toHaveLength(collector.getAnomalies().incidents.length);
      const live = collector.getLongTermStats();
      expect(live.models.length).toBeGreaterThan(0);
      expect(collector.getLongTermStats({ limit: NaN }).models).toHaveLength(live.models.length);
      expect(mergeLongTermStatsReports(live, live, { limit: NaN }).models).toHaveLength(live.models.length);
      const offline = createOfflineInspectionCollector(JSON.parse(JSON.stringify(collector.exportSession())));
      expect(offline.getLongTermStats({ limit: NaN }).models).toHaveLength(offline.getLongTermStats().models.length);
      expect(offline.getLongTermStats().models.length).toBeGreaterThan(0);

      const before = Object.fromEntries(Array.from({ length: 500 }, (_, index) => [`k${index}`, 0]));
      const after = Object.fromEntries(Array.from({ length: 500 }, (_, index) => [`k${index}`, 1]));
      const nanDiff = diffInspectionValues(before, after, { maxEntries: NaN });
      expect(nanDiff.entries).toHaveLength(200);
      expect(nanDiff.truncated).toBe(true);
      expect(diffInspectionValues(before, after, { maxEntries: Infinity }).entries).toHaveLength(500);
    } finally {
      collector.disconnect();
    }
  });
});

describe("failure context", () => {
  it("keeps failure causes but marks value comparisons unavailable when capture is off", async () => {
    const collector = createInspectionCollector({ captureValues: false });
    const fragile = Behavon.createModel(Fragile, undefined);
    try {
      fragile.bump();
      await settle();
      fragile.bump();
      await settle();
      expect(await withUncaught(() => fragile.bump())).toBeInstanceOf(Error);
      const report = collector.getFailureContext({ limit: 2 });
      expect(report.totalFailures).toBe(2);
      const context = report.contexts.find((entry) => entry.failure.kind === "evaluation-error")!;
      expect(context.causalChain.steps.some((step) => step.primaryType === "signal-invoked")).toBe(true);
      const diff = context.recentEvaluations[1]?.outputDiff;
      expect(diff).toMatchObject({ omitted: true, partial: true, entries: [] });
      const replay = createOfflineInspectionCollector(JSON.parse(JSON.stringify(collector.exportSession())));
      const replayed = replay.getFailureContext({ limit: 2 }).contexts.find((entry) => entry.failure.kind === "evaluation-error")!;
      expect(replayed.recentEvaluations[1]?.outputDiff).toEqual(diff);
      expect(context.markdownBrief).toContain("output values omitted");
      expect(context.markdownBrief).not.toContain("count reached 3");
    } finally {
      collector.disconnect();
    }
  });

  it("packs the state, the evaluations before the failure, its causes and the events around it", async () => {
    const collector = createInspectionCollector();
    const fragile = Behavon.createModel(Fragile, undefined);
    const modelId = runtimeInspector.getModelId(fragile) as number;
    try {
      fragile.bump();
      await settle();
      fragile.bump();
      await settle();
      const caught = await withUncaught(() => fragile.bump());
      expect(caught).toBeInstanceOf(Error);

      const report = collector.getFailureContext({ modelId, limit: 2 });
      expect(report.totalFailures).toBe(2);
      expect(report.contexts.map((context) => context.failure.kind)).toEqual(["model-terminal-error", "evaluation-error"]);
      const context = report.contexts[1]!;
      expect(context.failure).toMatchObject({ modelId, modelName: "Fragile", message: "Error: count reached 3" });
      expect(context.model?.status).toBe("disposed");
      expect(context.model?.summary?.disposeReason).toBe("error");
      expect(context.model?.inspection).toBeUndefined();

      expect(context.recentEvaluations).toHaveLength(3);
      expect(context.recentEvaluations.map((entry) => entry.record.outcome)).toEqual(["commit", "commit", "error"]);
      expect(context.recentEvaluations[1]!.outputDiff?.entries).toEqual([{ path: "", kind: "changed", before: 2, after: 4 }]);

      expect(context.causalChain.steps.some((step) => step.primaryType === "signal-invoked")).toBe(true);
      expect(context.causalChain.steps[context.causalChain.steps.length - 1]!.operationId).toBe(context.failure.operationId);
      expect(context.surroundingActivity.some((entry) => entry.sequence === context.failure.sequence)).toBe(true);
      expect(context.completeness).toBe("exact");
      expect(context.markdownBrief).toContain("## Behavon failure: evaluation-error in Fragile");
      expect(context.markdownBrief).toContain("Error: count reached 3");
      expect(context.markdownBrief).toContain("← failure");

      const bridged = executeInspectionQuery(collector, "getFailureContext", { operationId: context.failure.operationId }, {});
      expect(JSON.parse(JSON.stringify(bridged))).toMatchObject({ totalFailures: 1 });
    } finally {
      collector.disconnect();
    }
  });

  it("reports nothing when there is no failure, and a lower bound when earlier events were evicted", () => {
    const quiet = createOfflineInspectionCollector(sessionOf([{ type: "flush-completed", timestamp: 1, durationMs: 1 }]));
    expect(quiet.getFailureContext()).toMatchObject({ totalFailures: 0, contexts: [] });

    const thrown = sessionOf(
      [
        { type: "signal-invoked", timestamp: 1, modelId: 1, signal: "save", args: [] },
        { type: "signal-thrown", timestamp: 2, modelId: 1, signal: "save", durationMs: 1, error: { __behavonInspect__: "Error", name: "TypeError", message: "x is undefined" } },
      ],
      { drops: [{ kind: "evicted", fromSequence: 1, toSequence: 10, count: 10 }] },
    );
    const context = createOfflineInspectionCollector(thrown).getFailureContext().contexts[0]!;
    expect(context.failure).toMatchObject({ kind: "signal-thrown", label: "save", message: "TypeError: x is undefined" });
    expect(context.model?.status).toBe("live");
    expect(context.recentEvaluations).toEqual([]);
    expect(context.completeness).toBe("lower-bound");
  });
});

interface HolderPort {
  readonly set: Signal<[number]>;
  readonly fail: Signal<readonly []>;
}
const holderPort = Behavon.createPort<HolderPort>({ set: Behavon.SignalType<[number]>(), fail: Behavon.SignalType() });

const Holder: Model<undefined, number, HolderPort> = () => {
  const [value, setValue] = Behavon.useState(0);
  const set = Behavon.useCallback((next: number) => setValue(next), [setValue]);
  const fail = Behavon.useCallback(() => {
    throw new Error("holder failed");
  }, []);
  Behavon.useSignal(holderPort, "set", set);
  Behavon.useSignal(holderPort, "fail", fail);
  Behavon.useExport(holderPort, "set");
  Behavon.useExport(holderPort, "fail");
  return value;
};

describe("failure context cache (BUG-137)", () => {
  async function failedHolder(options?: Parameters<typeof createInspectionCollector>[0]) {
    const collector = createInspectionCollector(options);
    const holder = Behavon.createModel(Holder, undefined);
    const modelId = runtimeInspector.getModelId(holder) as number;
    holder.set(1);
    await settle();
    try {
      holder.fail();
    } catch {
      // The failure itself is what the report is about.
    }
    await settle();
    return { collector, holder, modelId };
  }

  function withClock<T>(fn: (advance: (ms: number) => void) => Promise<T>): Promise<T> {
    let now = 100;
    const spy = vi.spyOn(performance, "now").mockImplementation(() => now);
    return fn((ms) => {
      now += ms;
    }).finally(() => spy.mockRestore());
  }

  for (const variant of ["plain", "filtered"] as const) {
    it(`gives the live Hook state of the next 100ms bucket after a change made while paused (${variant})`, () =>
      withClock(async (advance) => {
        const { collector, holder, modelId } = await failedHolder(
          variant === "filtered" ? { filter: (event) => event.type !== "evaluation-completed" } : undefined,
        );
        try {
          const first = collector.getFailureContext({ modelId });
          expect(first.generatedAt).toBe(100);
          expect(first.contexts[0]?.model?.inspection?.output).toBe(1);
          expect(collector.getFailureContext({ modelId })).toBe(first);
          advance(99);
          expect(collector.getFailureContext({ modelId })).toBe(first);

          collector.pause();
          holder.set(42);
          await settle();
          advance(1);
          const next = collector.getFailureContext({ modelId });
          expect(next.generatedAt).toBe(200);
          expect(next).not.toBe(first);
          expect(next.contexts[0]?.model?.inspection?.output).toBe(42);

          holder.dispose();
          await settle();
          advance(250);
          expect(collector.getFailureContext({ modelId }).contexts[0]?.model?.status).not.toBe("live");
        } finally {
          collector.disconnect();
        }
      }));
  }
});

describe("performance profile", () => {
  it("splits time into flushes, evaluations, Signals, Effects and memo hit rates of a running Model", async () => {
    const collector = createInspectionCollector();
    const fragile = Behavon.createModel(Fragile, undefined);
    const modelId = runtimeInspector.getModelId(fragile) as number;
    try {
      fragile.bump();
      await settle();
      fragile.bump();
      await settle();
      const profile = collector.getPerformanceProfile();
      expect(profile.flush.flushMs.count).toBeGreaterThan(0);
      expect(profile.models.find((entry) => entry.modelId === modelId)).toMatchObject({ evaluations: 3, commits: 3, wastedCommits: 0 });
      expect(profile.signals.find((entry) => entry.signal === "bump")).toMatchObject({
        invocations: 2,
        signalMs: expect.objectContaining({ count: 2 }),
      });
      expect(profile.memo.find((entry) => entry.modelId === modelId)).toMatchObject({ recomputeCount: 3, commitCount: 3, hitRate: 0 });
      expect(JSON.parse(JSON.stringify(executeInspectionQuery(collector, "getPerformanceProfile", {}, {})))).toMatchObject({
        windowed: true,
      });
    } finally {
      fragile.dispose();
      collector.disconnect();
    }
  });

  it("computes nearest-rank percentiles, schedule latency, transaction lock time and async waits", () => {
    const flushes = [1, 2, 3, 4, 100].flatMap((durationMs, index) => [
      { type: "model-scheduled" as const, timestamp: index * 1000, modelId: 1, independentActivationRequired: false },
      { type: "flush-started" as const, timestamp: index * 1000 + 2, scheduledCount: 2 },
      { type: "flush-completed" as const, timestamp: index * 1000 + 2 + durationMs, durationMs },
    ]);
    const session = sessionOf([
      ...flushes,
      { type: "transaction-started", timestamp: 6000, modelId: 1, transactionKey: 1, rootTransactionKey: 1, nested: false, lockedStates: [] },
      { type: "transaction-committed", timestamp: 6005, modelId: 1, transactionKey: 1, rootTransactionKey: 1, nested: false, participantModelIds: [1, 2], changes: [], durationMs: 5 },
      { type: "transaction-started", timestamp: 7000, modelId: 1, transactionKey: 2, rootTransactionKey: 2, nested: false, lockedStates: [] },
      { type: "transaction-rolledback", timestamp: 7030, modelId: 1, transactionKey: 2, rootTransactionKey: 2, nested: false, reason: "explicit" },
      { type: "future-transition", timestamp: 8000, modelId: 1, hookIndex: 0, runKey: 1, concurrency: "latest", transition: "started", input: null },
      { type: "future-transition", timestamp: 8040, modelId: 1, hookIndex: 0, runKey: 1, concurrency: "latest", transition: "fulfilled", input: null },
      { type: "future-transition", timestamp: 8100, modelId: 1, hookIndex: 0, runKey: 2, concurrency: "latest", transition: "started", input: null },
      { type: "future-transition", timestamp: 8110, modelId: 1, hookIndex: 0, runKey: 2, concurrency: "latest", transition: "cancelled", input: null },
      { type: "future-transition", timestamp: 8111, modelId: 1, hookIndex: 0, runKey: 2, concurrency: "latest", transition: "rejected", input: null, cancellationKind: "explicit" },
    ]);
    const profile = createOfflineInspectionCollector(session).getPerformanceProfile();
    expect(profile.flush.flushMs).toEqual({ count: 5, totalMs: 110, p50Ms: 3, p95Ms: 100, maxMs: 100 });
    expect(profile.flush.scheduleLatencyMs).toMatchObject({ count: 5, p50Ms: 2, maxMs: 2 });
    expect(profile.flush.averageScheduledModels).toBe(2);
    expect(profile.transactions).toMatchObject({ committed: 1, rolledBack: 1, rollbackRate: 0.5, averageParticipants: 2 });
    expect(profile.transactions.lockMs).toMatchObject({ count: 2, maxMs: 30 });
    expect(profile.async).toEqual([
      expect.objectContaining({ kind: "future", started: 2, succeeded: 1, failed: 0, cancelled: 1, cancelRate: 0.5, waitMs: expect.objectContaining({ count: 2, maxMs: 40 }) }),
    ]);
    expect(createOfflineInspectionCollector(sessionOf([])).getPerformanceProfile().flush.flushMs).toEqual({ count: 0, totalMs: 0 });
  });
});

describe("failure brief line structure (REVIEW-156)", () => {
  const multiLine = "first line\n- injected item\n# injected heading\n```\nfenced *bold* _x_ [a](b) <tag> &amp; \\";
  const Multiline: Model<undefined, number, BumpPort> = () => {
    const [count, setCount] = Behavon.useState(0);
    if (count === 1) throw new Error(multiLine);
    const bump = Behavon.useCallback(() => setCount((value) => value + 1), [setCount]);
    Behavon.useSignal(bumpPort, "bump", bump);
    Behavon.useExport(bumpPort, "bump");
    return count;
  };

  it("keeps one heading, one Error line, and one Model status line for a multi-line error message", async () => {
    const collector = createInspectionCollector();
    const instance = Behavon.createModel(Multiline, undefined);
    try {
      expect(await withUncaught(() => instance.bump())).toBeInstanceOf(Error);
      const context = collector.getFailureContext({ limit: 5 }).contexts.find((entry) => entry.failure.kind === "evaluation-error")!;
      expect(context.failure.message).toContain(multiLine);
      const lines = context.markdownBrief.split("\n");
      expect(lines.filter((line) => line.startsWith("## "))).toHaveLength(1);
      expect(lines.filter((line) => line.startsWith("- Error:"))).toHaveLength(1);
      expect(lines.filter((line) => line.startsWith("- Model status:"))).toHaveLength(1);
      expect(lines.filter((line) => line.startsWith("```"))).toHaveLength(0);
      expect(lines.some((line) => line.startsWith("- injected item") || line.startsWith("# injected heading"))).toBe(false);
      const errorLine = lines.find((line) => line.startsWith("- Error:"))!;
      expect(errorLine).toContain("\\`\\`\\`");
      expect(errorLine).toContain("\\*bold\\*");
      expect(errorLine).toContain("\\[a\\](b) \\<tag> \\&amp; \\\\");
    } finally {
      collector.disconnect();
    }
  });
});
