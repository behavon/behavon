import { describe, expect, it, vi } from "vitest";
import * as B from "../../src/index.js";
import { createInspectionCollector, createOfflineInspectionCollector, executeInspectionQuery, recordQaMarker, runQaCheckpoint,
  runtimeInspector, type InspectionCollectorOptions } from "../../src/inspector.js";

const first = { scenarioId: "checkout", inputVersion: "v1", runId: "a", stepId: "cancel", attempt: 1 };
const qaChannel = B.createId(B.SnapshotType<number>());

describe("QA observation", () => {
  it("separates concurrent attempts without activating recording or opening stalled requests", () => {
    const collector = createInspectionCollector({ autoConnect: false, captureValues: false });
    try {
      expect(recordQaMarker(first, "begin")).toBeUndefined();
      expect(collector.connected).toBe(false);
      collector.connect();
      const retry = { ...first, attempt: 2 };
      const other = { ...first, runId: "b" };
      recordQaMarker(first, "begin");
      recordQaMarker(retry, "begin");
      recordQaMarker(other, "begin");
      recordQaMarker(first, "cancelled");
      recordQaMarker(retry, "passed");
      const events = collector.getEvents().filter((e) => e.type === "external-operation");
      expect(new Set(events.map((e) => e.externalId)).size).toBe(3);
      expect(events[0]?.externalId).toEqual(events[3]?.externalId);
      expect(events[1]?.externalId).toEqual(events[4]?.externalId);
      expect(collector.getAnomalies({ referenceTimestamp: events[0]!.timestamp + 6000 }).incidents
        .some((entry) => entry.ruleId === "stalled-external")).toBe(false);
      collector.pause();
      recordQaMarker(other, "passed");
      expect(collector.getEvents()).toHaveLength(5);
      expect(() => recordQaMarker({ ...first, attempt: 0 }, "begin")).toThrow();
    } finally {
      collector.disconnect();
    }
  });

  it("uses completion signals, explicit timeouts and cancellation without starting recording", async () => {
    const point = { ...first, timeoutMs: 500 };
    expect(await runQaCheckpoint(point, async () => true)).toBe("passed");
    expect(await runQaCheckpoint(point, () => false)).toBe("failed");
    expect(await runQaCheckpoint(point, () => undefined)).toBe("unavailable");
    expect(await runQaCheckpoint({ ...point, timeoutMs: 5 }, (signal) =>
      new Promise((resolve) => signal.addEventListener("abort", () => resolve(true))))).toBe("timeout");
    const controller = new AbortController();
    const run = runQaCheckpoint({ ...point, signal: controller.signal }, async () => {
      controller.abort();
      return true;
    });
    expect(await run).toBe("cancelled");
    await expect(runQaCheckpoint(point, () => { throw Error("observer"); })).rejects.toThrow("observer");
  });

  it("distinguishes trusted scalar observations from transformed, omitted and unavailable values", () => {
    const model = B.createModel(() => ({ count: 4, value: "x".repeat(80), map: new Map() }), undefined);
    const modelId = runtimeInspector.getModelId(model);
    const check = (captureValues: InspectionCollectorOptions["captureValues"], path: string, reason: string) => {
      const c = createInspectionCollector({ captureValues });
      try {
        const query = { modelId, path, qaObservation: true, maxStringLength: 32 };
        expect(executeInspectionQuery(c, "inspectModel", query)).toMatchObject({ observation: { reason } });
        const replay = createOfflineInspectionCollector(c.exportSession());
        if (reason === "observed") {
          expect(executeInspectionQuery(replay, "inspectModel", query)).toMatchObject({ observation: { reason: "offline" } });
        }
      } finally {
        c.disconnect();
      }
    };
    try {
      check(true, "output.count", "observed");
      check(false, "output.count", "omitted");
      check({ mask: () => 4 }, "output.count", "transformed");
      check((v) => v, "output.count", "transformed");
      check(true, "output.value", "truncated");
      check(true, "output.map.size", "missing-or-truncated");
      check(true, "output.none", "missing-or-truncated");
    } finally {
      model.dispose();
    }
  });

  it("reports qa build mode and silences dev misuse warnings when BEHAVON_TEST_QA=1", () => {
    const QaPublishModel = () => {
      const [, publish] = B.useSnapshot(qaChannel);
      publish(1);
      return 1;
    };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const collector = createInspectionCollector();
    try {
      const instance = B.createModel(QaPublishModel, undefined);
      const exported = collector.exportSession();
      if (process.env.BEHAVON_TEST_QA === "1") {
        expect(exported.build?.mode).toBe("qa");
        expect(warn).not.toHaveBeenCalled();
      } else {
        expect(exported.build?.mode).toBe("dev");
        expect(warn).toHaveBeenCalled();
      }
      instance.dispose();
    } finally {
      warn.mockRestore();
      collector.disconnect();
    }
  });
});
