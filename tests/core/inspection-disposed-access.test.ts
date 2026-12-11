import { afterEach, describe, expect, it } from "vitest";
import Behavon, { type Model } from "behavon";
import {
  createInspectionCollector,
  executeInspectionQuery,
  type DisposedAccessEvent,
  type InspectionCollector,
} from "behavon/inspector";

interface Leaked {
  setCount?: (value: number) => void;
  dispatch?: (action: number) => void;
  setAt?: (path: readonly number[], value: number) => void;
}

function leakingModel(leaked: Leaked): Model<undefined, number> {
  return function Leaky() {
    const [count, setCount] = Behavon.useState(0);
    const [total, dispatch] = Behavon.useReducer((state: number, action: number) => state + action, 0);
    const [, setAt] = Behavon.useArrayState<number[]>(() => [0]);
    // The leak is the subject of these tests: handles kept past dispose() are called later.
    // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only leak of the setter
    leaked.setCount = setCount;
    // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only leak of the dispatch
    leaked.dispatch = dispatch;
    // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only leak of the array setter
    leaked.setAt = setAt as unknown as Leaked["setAt"];
    return count + total;
  };
}

const collectors: InspectionCollector[] = [];
function collect(trackDisposedAccess?: boolean): InspectionCollector {
  const collector = createInspectionCollector(trackDisposedAccess === undefined ? {} : { trackDisposedAccess });
  collectors.push(collector);
  return collector;
}
afterEach(() => {
  for (const collector of collectors.splice(0)) collector.disconnect();
});

function disposedAccesses(collector: InspectionCollector): DisposedAccessEvent[] {
  return collector.getEvents().filter((event): event is DisposedAccessEvent => event.type === "disposed-access");
}

describe("disposed-access tracking", () => {
  it("records nothing while it is off", () => {
    const collector = collect();
    const leaked: Leaked = {};
    const ref = Behavon.createModel(leakingModel(leaked), undefined);
    ref.dispose();
    leaked.setCount!(1);
    leaked.dispatch!(1);
    expect(disposedAccesses(collector)).toEqual([]);
    expect(collector.getConfig().trackDisposedAccess).toBe(false);
  });

  it("reports each dropped setter, dispatch and array setter of a disposed Model with the Hook and a caller stack", () => {
    const collector = collect(true);
    const leaked: Leaked = {};
    const ref = Behavon.createModel(leakingModel(leaked), undefined);
    ref.dispose();
    leaked.setCount!(1);
    leaked.dispatch!(2);
    leaked.setAt!([0], 3);
    const events = disposedAccesses(collector);
    expect(events.map((event) => [event.api, event.hookIndex, event.phase, event.accessCount])).toEqual([
      ["useState", 0, "disposed", 1],
      ["useReducer", 1, "disposed", 1],
      ["useArrayState", 2, "disposed", 1],
    ]);
    expect(events[0]).toMatchObject({ modelName: "Leaky" });
    expect(events[0]!.callerStack).toContain("inspection-disposed-access.test.ts");
  });

  it("merges repeated calls: the first three, then every power of two, with the running count", () => {
    const collector = collect(true);
    const leaked: Leaked = {};
    Behavon.createModel(leakingModel(leaked), undefined).dispose();
    for (let index = 0; index < 20; index += 1) leaked.setCount!(index);
    const events = disposedAccesses(collector);
    expect(events.map((event) => event.accessCount)).toEqual([1, 2, 3, 4, 8, 16]);
    expect(events.filter((event) => event.callerStack !== undefined)).toHaveLength(3);

    const report = collector.getAnomalies({ ruleIds: ["disposed-operation-access"] });
    expect(report.incidents).toHaveLength(1);
    expect(report.incidents[0]).toMatchObject({ severity: "warning", peakValue: 16, hookIndex: 0, modelName: "Leaky" });
  });

  it("keeps a Model disposed before tracking was turned on identifiable, and stops when turned off", () => {
    const collector = collect();
    const leaked: Leaked = {};
    Behavon.createModel(leakingModel(leaked), undefined).dispose();
    collector.setConfig({ trackDisposedAccess: true });
    leaked.setCount!(1);
    expect(disposedAccesses(collector)).toEqual([expect.objectContaining({ modelName: "Leaky", hookIndex: 0 })]);
    collector.setConfig({ trackDisposedAccess: false });
    leaked.setCount!(2);
    expect(disposedAccesses(collector)).toHaveLength(1);
    expect(() => collector.setConfig({ trackDisposedAccess: "yes" as unknown as boolean })).toThrow(TypeError);
  });

  it("reports calls made while the Model is disposing", () => {
    const collector = collect(true);
    const ref = Behavon.createModel(function Cleaner() {
      const [value, setValue] = Behavon.useState(0);
      Behavon.useEffect(() => () => setValue(1), []);
      return value;
    }, undefined);
    ref.dispose();
    expect(disposedAccesses(collector)).toEqual([expect.objectContaining({ phase: "disposing", api: "useState" })]);
  });

  it("is shared by collectors: the flag stays on until the last requester lets go", () => {
    const first = collect(true);
    const second = collect(true);
    const leaked: Leaked = {};
    Behavon.createModel(leakingModel(leaked), undefined).dispose();
    first.disconnect();
    leaked.setCount!(1);
    expect(disposedAccesses(second)).toHaveLength(1);
    second.setConfig({ trackDisposedAccess: false });
    const third = collect();
    leaked.setCount!(2);
    expect(disposedAccesses(third)).toEqual([]);
  });

  it("is toggled through the bridge configure action and shown in the status", () => {
    const collector = collect();
    const status = executeInspectionQuery(collector, "control", { action: "configure", trackDisposedAccess: true }, {});
    expect(status).toMatchObject({ trackDisposedAccess: true });
    expect(() => executeInspectionQuery(collector, "control", { action: "configure", trackDisposedAccess: 1 }, {})).toThrow(
      "control configure trackDisposedAccess must be a boolean",
    );
  });

  it("leaves calls to a live Model alone", async () => {
    const collector = collect(true);
    const leaked: Leaked = {};
    const ref = Behavon.createModel(leakingModel(leaked), undefined);
    leaked.setCount!(5);
    await Promise.resolve();
    expect(collector.getEvents().some((event) => event.type === "state-enqueued")).toBe(true);
    expect(disposedAccesses(collector)).toEqual([]);
    ref.dispose();
  });
});
