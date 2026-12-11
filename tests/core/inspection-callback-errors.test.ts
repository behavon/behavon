import { describe, expect, it } from "vitest";
import Behavon, { type Model, type Signal } from "behavon";
import { createInspectionCollector, type InspectionCollector, type InspectionCollectorOptions, type InspectionEvent } from "behavon/inspector";
import { executeInspectionQuery, runtimeInspector, serializeInspectionValue } from "behavon/inspector";

interface CounterPort {
  readonly bump: Signal<readonly []>;
}
const counterPort = Behavon.createPort<CounterPort>({ bump: Behavon.SignalType() });

const SECRET = "secret-input-BUG-138";

const Counter: Model<string, number, CounterPort> = () => {
  const [count, setCount] = Behavon.useState(0);
  const bump = Behavon.useCallback(() => setCount((value) => value + 1), [setCount]);
  Behavon.useSignal(counterPort, "bump", bump);
  Behavon.useExport(counterPort, "bump");
  return count;
};

async function settle(): Promise<void> {
  for (let index = 0; index < 5; index += 1) await Promise.resolve();
}

/** Every sequence between the first and the last is either a kept event or inside a drop range. */
function unexplainedSequences(collector: InspectionCollector): number[] {
  const seen = new Set<number>();
  for (const event of collector.getEvents()) seen.add(event.sequence);
  for (const drop of collector.getDrops()) {
    for (let sequence = drop.fromSequence; sequence <= drop.toSequence; sequence += 1) seen.add(sequence);
  }
  const all = [...seen];
  const missing: number[] = [];
  for (let sequence = Math.min(...all); sequence <= Math.max(...all); sequence += 1) {
    if (!seen.has(sequence)) missing.push(sequence);
  }
  return missing;
}

function throwsOnce(): () => void {
  let thrown = false;
  return () => {
    if (!thrown) {
      thrown = true;
      throw new Error("callback failed");
    }
  };
}

describe("collector callbacks that throw (BUG-138)", () => {
  const variants: Record<string, (fire: () => void) => InspectionCollectorOptions> = {
    filter: (fire) => ({
      filter: (event: InspectionEvent) => {
        if (event.type === "signal-invoked") fire();
        return true;
      },
    }),
    mask: (fire) => ({
      captureValues: {
        mask: (_key, value) => {
          if (value === SECRET) fire();
          return value;
        },
      },
    }),
    captureValues: (fire) => ({
      captureValues: (value, context) => {
        if (value === SECRET) fire();
        return context.serialize(value);
      },
    }),
  };

  for (const [name, optionsFor] of Object.entries(variants)) {
    it(`accounts for every sequence when ${name} throws on one event`, async () => {
      const collector = createInspectionCollector(optionsFor(throwsOnce()));
      const counter = Behavon.createModel(Counter, SECRET);
      try {
        counter.bump();
        await settle();
        counter.bump();
        await settle();
        expect(collector.getEvents().length).toBeGreaterThan(0);
        expect(unexplainedSequences(collector)).toEqual([]);
        expect(collector.getModels().some((model) => model.name === "Counter")).toBe(true);
        if (name === "filter") {
          expect(collector.getDrops().some((drop) => drop.kind === "filtered")).toBe(true);
        } else {
          const created = collector.getEvents().find((event) => event.type === "model-created");
          expect(JSON.stringify(created)).toContain('"__behavonInspect__":"Unreadable"');
          expect(JSON.stringify(created)).not.toContain(SECRET);
        }
      } finally {
        counter.dispose();
        collector.disconnect();
      }
    });
  }
});

describe("bridge callback isolation (BUG-226)", () => {
  interface FailurePort { readonly fail: Signal<readonly []> }
  const failurePort = Behavon.createPort<FailurePort>({ fail: Behavon.SignalType() });
  const box = { ok: 1, secret: "private-BUG-226", tail: 2 };
  const Failing: Model<undefined, typeof box, FailurePort> = () => {
    const fail = Behavon.useCallback(() => { throw new Error("signal-BUG-226"); }, []);
    Behavon.useSignal(failurePort, "fail", fail);
    Behavon.useExport(failurePort, "fail");
    return box;
  };
  const unreadable = { __behavonInspect__: "Unreadable" };

  for (const kind of ["mask", "function"] as const) {
    it(`isolates ${kind} failure in inspectObject and keeps adjacent values`, () => {
      const collector = createInspectionCollector({
        captureValues: kind === "mask"
          ? { mask: (key, value) => { if (key === "secret") throw new Error("mask-crashed"); return value; } }
          : (value, context) => {
              if (value === box.secret) throw new Error("capture-crashed");
              return context.serialize(value);
            },
      });
      const model = Behavon.createModel(Failing, undefined);
      try {
        const modelId = runtimeInspector.getModelId(model) as number;
        const detail = executeInspectionQuery(collector, "inspectModel", { modelId }) as {
          model?: { objectIds?: Record<string, number> };
        };
        const objectId = detail.model?.objectIds?.output;
        expect(objectId).toBeTypeOf("number");
        const result = executeInspectionQuery(collector, "inspectObject", { objectId }) as {
          entries: readonly { key: string; value: unknown }[];
        };
        const values = Object.fromEntries(result.entries.map((entry) => [entry.key, entry.value]));
        expect(values).toMatchObject({ ok: 1, secret: unreadable, tail: 2 });
        expect(JSON.stringify(result)).not.toContain(box.secret);
      } finally {
        model.dispose();
        collector.disconnect();
      }
    });

    it(`isolates ${kind} failure in a getter evaluation`, () => {
      const getterSecret = "getter-private-BUG-226";
      const getterBox = { ok: 1, get computed() { return getterSecret; } };
      const WithGetter: Model<undefined, typeof getterBox> = () => getterBox;
      const collector = createInspectionCollector({
        captureValues: kind === "mask"
          ? { mask: (_key, value) => { if (value === getterSecret) throw new Error("mask-crashed"); return value; } }
          : (value, context) => {
              if (value === getterSecret) throw new Error("capture-crashed");
              return context.serialize(value);
            },
      });
      const model = Behavon.createModel(WithGetter, undefined);
      try {
        const modelId = runtimeInspector.getModelId(model) as number;
        const detail = executeInspectionQuery(collector, "inspectModel", { modelId }) as {
          model?: { objectIds?: Record<string, number> };
        };
        const objectId = detail.model?.objectIds?.output;
        expect(objectId).toBeTypeOf("number");
        const result = executeInspectionQuery(
          collector, "inspectObject", { objectId, evaluateGetterKey: "computed" },
        ) as { found: boolean; getterEvaluation?: unknown };
        expect(result.found).toBe(true);
        expect(result.getterEvaluation).toEqual({ key: "computed", ok: true, value: unreadable });
        expect(JSON.stringify(result)).not.toContain(getterSecret);
      } finally {
        model.dispose();
        collector.disconnect();
      }
    });

    it(`returns failed dispatch operation when ${kind} callback throws`, () => {
      const collector = createInspectionCollector({
        captureValues: kind === "mask"
          ? { mask: (_key, value) => { if (value instanceof Error) throw new Error("mask-crashed"); return value; } }
          : (value, context) => {
              if (value instanceof Error) throw new Error("capture-crashed");
              return context.serialize(value);
            },
      });
      const model = Behavon.createModel(Failing, undefined);
      try {
        const modelId = runtimeInspector.getModelId(model) as number;
        const result = executeInspectionQuery(
          collector, "dispatchSignal", { modelId, signal: "fail", args: [] }, { allowDispatch: true },
        ) as { ok: boolean; operationId?: number; error?: unknown };
        expect(result.ok).toBe(false);
        expect(result.operationId).toBeTypeOf("number");
        expect(result.error).toEqual(unreadable);
        expect(JSON.stringify(result)).not.toContain("signal-BUG-226");
      } finally {
        model.dispose();
        collector.disconnect();
      }
    });
  }

  it("keeps direct serializer mask exceptions observable", () => {
    expect(() => serializeInspectionValue(box, { mask: () => { throw new Error("direct-mask-crashed"); } }))
      .toThrow("direct-mask-crashed");
  });
});
