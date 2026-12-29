import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeAll, describe, expect, it } from "vitest";
import { serializeInspectionValueWithIds } from "behavon/inspector";
import { collectSearchMatchPaths, ValueTreeView } from "../src/client/components/ValueTreeView.js";

async function render(
  value: unknown,
  objectIds?: Readonly<Record<string, number>>,
): Promise<{ readonly container: HTMLElement; readonly unmount: () => void }> {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <ValueTreeView
        value={value}
        label="m"
        path="output.m"
        defaultExpandDepth={4}
        objectIds={objectIds}
        onInspectObject={() => new Promise<never>(() => undefined)}
      />,
    );
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

it("renders and searches offline undefined and sparse slots as distinct leaves", async () => {
  const values = [{ __behavonInspect__: "Undefined" }, { __behavonInspect__: "Hole" }, null];
  const text = await textOf(values);
  expect(text).toContain("undefined");
  expect(text).toContain("[Hole]");
  expect(text).not.toContain("__behavonInspect__");
  expect([...collectSearchMatchPaths(values, "m", "undefined").matched]).toEqual(["m[0]"]);
  expect([...collectSearchMatchPaths(values, "m", "[Hole]").matched]).toEqual(["m[1]"]);
});

async function textOf(value: unknown): Promise<string> {
  const view = await render(value);
  try {
    return view.container.textContent ?? "";
  } finally {
    view.unmount();
  }
}

describe("BUG-158: ValueTreeView Map, Set, and objects with keys left out", () => {
  beforeAll(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  });

  it("shows a Map as Map(n) with its entries and none of the transport fields", async () => {
    const text = await textOf({ __behavonInspect__: "Map", size: 1, entries: [["k", 1]] });
    expect(text).toContain("m: Map(1)");
    expect(text).toContain('0: "k"');
    expect(text).toContain("1: 1");
    expect(text).not.toContain("__behavon");
    expect(text).not.toContain("size");
    expect(text).not.toContain("entries");
  });

  it("shows a Set as Set(n) with its values", async () => {
    const text = await textOf({ __behavonInspect__: "Set", size: 2, values: ["a", "b"] });
    expect(text).toContain("m: Set(2)");
    expect(text).toContain('0: "a"');
    expect(text).toContain('1: "b"');
    expect(text).not.toContain("__behavon");
    expect(text).not.toContain("values");
  });

  it("says how many entries of a cut Map or Set were left out", async () => {
    const map = await textOf({ __behavonInspect__: "Map", size: 5, entries: [["k", 1]], truncated: true, remaining: 4 });
    expect(map).toContain("Map(5)");
    expect(map).toContain("… +4 more");
    expect(map).not.toContain("truncated");
    expect(map).not.toContain("remaining");
    const set = await textOf({ __behavonInspect__: "Set", size: 3, values: [1], truncated: true, remaining: 2 });
    expect(set).toContain("Set(3)");
    expect(set).toContain("… +2 more");
  });

  it("shows empty and fully cut collections on one row", async () => {
    expect(await textOf({ __behavonInspect__: "Map", size: 0, entries: [] })).toBe("m: Map(0) {}");
    expect(await textOf({ __behavonInspect__: "Set", size: 0, values: [] })).toBe("m: Set(0) {}");
    expect(await textOf({ __behavonInspect__: "Set", size: 3, values: [], truncated: true, remaining: 3 })).toBe(
      "m: Set(3) {…}",
    );
    expect(await textOf({ __behavonInspect__: "Map", size: 7, truncated: true })).toBe("m: Map(7) {…}");
  });

  it("shows the left-out key count of an object as a note, not as a field", async () => {
    const text = await textOf({ a: 1, __behavonTruncatedKeys__: 5 });
    expect(text).toContain("{a, …}");
    expect(text).toContain("a: 1");
    expect(text).toContain("… +5 more");
    expect(text).not.toContain("__behavon");
    expect(await textOf({ __behavonTruncatedKeys__: 3 })).toBe("m: {… +3 more}");
  });

  it("keeps a field of that name whose value is not a count", async () => {
    const text = await textOf({ __behavonTruncatedKeys__: "mine" });
    expect(text).toContain('__behavonTruncatedKeys__: "mine"');
  });

  it("finds the live handle of an object inside a Map and a Set by the serializer's own paths", async () => {
    const inner = { n: 1 };
    const member = { s: 2 };
    for (const [source, expectedPath] of [
      [new Map([["k", inner]]), "output.m.entries[0][1]"],
      [new Set([member]), "output.m.values[0]"],
    ] as const) {
      const serialized = serializeInspectionValueWithIds({ output: { m: source } });
      const ids = serialized.objectIds;
      const value = (serialized.value as { output: { m: unknown } }).output.m;
      const id = ids[expectedPath];
      expect(id).toBeTypeOf("number");
      const view = await render(value, ids);
      try {
        expect(view.container.querySelector(`[data-testid="live-handle-${id}"]`)).not.toBeNull();
        expect(view.container.textContent ?? "").not.toContain("__behavon");
      } finally {
        view.unmount();
      }
    }
  });
});
