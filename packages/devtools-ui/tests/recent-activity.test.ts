import { describe, expect, it } from "vitest";
import type { InspectionEvent, RecordedModelSummary } from "behavon/inspector";
import { deriveRecentActivity } from "../src/client/models/recent-activity.js";

const models = [
  { id: 1, name: "Live", status: "active", createdAt: 0 },
  { id: 2, name: "Gone", status: "disposed", createdAt: 0, disposedAt: 9 },
] as unknown as RecordedModelSummary[];

function build() {
  let sequence = 0;
  const e = (fields: Record<string, unknown>) => ({ runtimeId: "r", sequence: ++sequence, timestamp: sequence, causes: [], ...fields });
  const wave1 = [
    e({ type: "signal-invoked", operationId: 10, modelId: 1, signal: "go", args: [] }),
    e({ type: "state-enqueued", operationId: 11, parentOperationId: 10, modelId: 1, hookIndex: 0, hookKind: "state", payload: 1, disposition: "queued" }),
    e({ type: "signal-returned", operationId: 10, modelId: 1, signal: "go", durationMs: 1 }),
    e({ type: "evaluation-started", operationId: 12, modelId: 1, modelName: "Live", attempt: 1, input: undefined, causes: [{ kind: "state-update", operationId: 11, hookIndex: 0 }] }),
    e({ type: "evaluation-completed", operationId: 12, modelId: 1, outcome: "commit", durationMs: 1, causes: [{ kind: "state-update", operationId: 11, hookIndex: 0 }] }),
  ];
  const later = [
    e({ type: "signal-invoked", operationId: 20, modelId: 2, signal: "noop", args: [] }),
    e({ type: "signal-returned", operationId: 20, modelId: 2, signal: "noop", durationMs: 1 }),
  ];
  return { e, wave1, later };
}

const derive = (events: readonly unknown[]) => deriveRecentActivity(events as InspectionEvent[], models);

describe("deriveRecentActivity marks Listener and rules input wiring (FEAT-049)", () => {
  const wired = [
    { id: 1, name: "Source", status: "active", createdAt: 0 },
    { id: 2, name: "Target", status: "active", createdAt: 0 },
  ] as unknown as RecordedModelSummary[];

  it("a Listener delivery activates its connection and the listening Model, and facts activate the rules input", () => {
    const { e } = build();
    const events = [
      e({ type: "signal-invoked", operationId: 10, modelId: 1, signal: "hit", args: [] }),
      e({ type: "rule-facts-loaded", operationId: 10, modelId: 2, sourceModelId: 1, signal: "hit", inputs: ["failure"],
        facts: [{ hookIndex: 3, rule: "lock", fact: "failures", kind: "take", itemCount: 1, evictedCount: 0 }] }),
      e({ type: "listener-delivered", operationId: 11, parentOperationId: 10, modelId: 2, callbackName: "onHit", connectionId: 7, sourceModelId: 1, signal: "hit", args: [] }),
      e({ type: "listener-thrown", operationId: 11, parentOperationId: 10, modelId: 2, callbackName: "onHit", connectionId: 7, durationMs: 1, error: "x" }),
      e({ type: "signal-thrown", operationId: 10, modelId: 1, signal: "hit", durationMs: 1, error: "x" }),
    ];
    const result = deriveRecentActivity(events as unknown as InspectionEvent[], wired);
    expect(result.activeConnectionIds).toEqual([7]);
    expect(result.activeRuleInputKeys).toEqual(["1.hit->2:3:failure"]);
    expect(result.byModelId[2]).toMatchObject({
      role: "invoked", badgeLabel: "THROWN", inboundSummary: "Listener onHit ← #1.hit", inboundOperationId: 11,
    });
    expect(result.lastKnownByModelId[2]).toMatchObject({ lastInboundSummary: "Listener onHit ← #1.hit", lastInboundOperationId: 11 });
  });
});

describe("deriveRecentActivity skips newer anchors of unrelated Models (BUG-193)", () => {
  it("keeps the go wave when only that wave is present", () => {
    const { wave1 } = build();
    expect(derive(wave1)).toMatchObject({ waveTriggerLabel: "Live #1.go(0 args)", waveOperationId: 10, entryModelId: 1, hasPostMountActivity: true });
  });

  it("keeps the go wave when a newer anchor on a disposed Model follows", () => {
    const { wave1, later } = build();
    expect(derive([...wave1, ...later])).toMatchObject({ waveTriggerLabel: "Live #1.go(0 args)", waveOperationId: 10, entryModelId: 1, hasPostMountActivity: true });
  });

  it("keeps a wave without evaluation when a newer unrelated anchor follows", () => {
    const { wave1, later } = build();
    expect(derive([wave1[0], wave1[2]])).toMatchObject({ waveTriggerLabel: "Live #1.go(0 args)", hasPostMountActivity: true });
    expect(derive([wave1[0], wave1[2], ...later])).toMatchObject({ waveTriggerLabel: "Live #1.go(0 args)", hasPostMountActivity: true });
  });

  it("falls back to the anchorless async update when no anchor touches a relevant Model", () => {
    const { e, later } = build();
    const asyncUpdate = [
      e({ type: "evaluation-started", operationId: 30, modelId: 1, modelName: "Live", attempt: 1, input: undefined, causes: [{ kind: "state-update", operationId: 29, hookIndex: 0 }] }),
      e({ type: "evaluation-completed", operationId: 30, modelId: 1, outcome: "commit", durationMs: 1, causes: [{ kind: "state-update", operationId: 29, hookIndex: 0 }] }),
    ];
    const result = derive([...later, ...asyncUpdate]);
    expect(result.waveTriggerLabel).toBe("Live #1 async update (undefined[0])");
    expect(result.entryModelId).toBeNull();
    expect(result.hasPostMountActivity).toBe(true);
  });
});
