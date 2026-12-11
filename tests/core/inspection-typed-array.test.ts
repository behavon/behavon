import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import {
  createInspectionCollector,
  diffInspectionValues,
  executeInspectionQuery,
  lookupInspectionPath,
  runtimeInspector,
  serializeInspectionValue,
  type ArrayStateHookInspection,
  type InspectionTypedArrayValue,
} from "behavon/inspector";

describe("TypedArray inspection values", () => {
  it("shows the element type, length, and elements of a root view", () => {
    expect(serializeInspectionValue(Float32Array.of(1.5, 2, 3))).toEqual({
      __behavonInspect__: "TypedArray",
      type: "Float32Array",
      length: 3,
      items: [1.5, 2, 3],
    });
  });

  it("reads only the indices of an offset view, never the rest of its buffer", () => {
    const buffer = Int32Array.of(111, 222, 333, 444, 555).buffer;
    const view = new Int32Array(buffer, 4, 2);
    expect(serializeInspectionValue(view)).toEqual({
      __behavonInspect__: "TypedArray",
      type: "Int32Array",
      length: 2,
      items: [222, 333],
    });
  });

  it("marks BigInt elements and non-finite numbers like other inspection values", () => {
    expect(serializeInspectionValue(BigInt64Array.of(1n, -2n))).toEqual({
      __behavonInspect__: "TypedArray",
      type: "BigInt64Array",
      length: 2,
      items: [
        { __behavonInspect__: "BigInt", value: "1" },
        { __behavonInspect__: "BigInt", value: "-2" },
      ],
    });
    const floats = serializeInspectionValue(Float64Array.of(NaN, Infinity)) as InspectionTypedArrayValue;
    expect(floats.items).toEqual([
      { __behavonInspect__: "Number", value: "NaN" },
      { __behavonInspect__: "Number", value: "Infinity" },
    ]);
  });

  it("keeps only maxEntries elements of a large view and reports the full length", () => {
    const large = new Uint8Array(1_000_000);
    large[1] = 7;
    const serialized = serializeInspectionValue(large, { maxEntries: 3 }) as InspectionTypedArrayValue;
    expect(serialized).toEqual({
      __behavonInspect__: "TypedArray",
      type: "Uint8Array",
      length: 1_000_000,
      items: [0, 7, 0],
      truncated: true,
    });
  });

  it("keeps the type and length without elements at the depth limit", () => {
    expect(serializeInspectionValue({ nested: Uint16Array.of(1, 2) }, { maxDepth: 1 })).toEqual({
      nested: { __behavonInspect__: "TypedArray", type: "Uint16Array", length: 2, truncated: true },
    });
  });

  it("diffs elements by index and treats equal views as unchanged", () => {
    const before = serializeInspectionValue({ grid: Float32Array.of(1, 2, 3) });
    const same = serializeInspectionValue({ grid: Float32Array.of(1, 2, 3) });
    const after = serializeInspectionValue({ grid: Float32Array.of(1, 5, 3, 4) });
    expect(diffInspectionValues(before, same).changed).toBe(false);
    const diff = diffInspectionValues(before, after);
    expect(diff.entries.map((entry) => [entry.path, entry.kind])).toEqual([
      ["grid[1]", "changed"],
      ["grid[3]", "added"],
    ]);
    const retyped = serializeInspectionValue({ grid: Float64Array.of(1, 2, 3) });
    expect(diffInspectionValues(before, retyped).entries.map((entry) => entry.path)).toEqual(["grid"]);
  });

  it("reports a length change hidden behind truncation as a partial change of the whole view", () => {
    const before = serializeInspectionValue(new Uint8Array(10), { maxEntries: 2 });
    const after = serializeInspectionValue(new Uint8Array(11), { maxEntries: 2 });
    const diff = diffInspectionValues(before, after);
    expect(diff.partial).toBe(true);
    expect(diff.entries.map((entry) => entry.path)).toEqual([""]);
  });

  it("looks up elements by index path", () => {
    const value = serializeInspectionValue({ grid: Int8Array.of(4, 5) });
    expect(lookupInspectionPath(value, "grid[1]")).toMatchObject({ pathFound: true, value: 5 });
    expect(lookupInspectionPath(value, "grid[2]")).toMatchObject({ pathFound: false });
  });

  it("sends useArrayState TypedArray state through the bridge query as a TypedArray value", () => {
    function Grid(): number {
      const [cells] = Behavon.useArrayState(Float32Array.of(0.5, 1.5));
      return cells.length;
    }
    const collector = createInspectionCollector();
    const model = Behavon.createModel(Grid, undefined);
    try {
      const modelId = runtimeInspector.getModelId(model) as number;
      const live = runtimeInspector.getModel(modelId)?.hooks.find((hook) => hook.kind === "arrayState") as
        | ArrayStateHookInspection
        | undefined;
      expect(live?.value).toBeInstanceOf(Float32Array);

      const result = executeInspectionQuery(collector, "inspectModel", { modelId }, { allowControl: false }) as {
        readonly model: { readonly hooks: readonly ArrayStateHookInspection[] };
      };
      const hook = result.model.hooks.find((candidate) => candidate.kind === "arrayState");
      expect(hook?.value).toEqual({ __behavonInspect__: "TypedArray", type: "Float32Array", length: 2, items: [0.5, 1.5] });
      expect(JSON.parse(JSON.stringify(hook?.value))).toEqual(hook?.value);
    } finally {
      model.dispose();
      collector.disconnect();
    }
  });
});
