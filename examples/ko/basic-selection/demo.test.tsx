// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import Behavon from "behavon";
import { Lines, SelectionDemo } from "./demo";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("reconciles against the last screen even after missed publications", () => {
  const model = Behavon.createModel(Lines, undefined);
  const read = Behavon.getSnapshot(model.view);
  let count = 0;
  const off = Behavon.subscribe(model.view)(() => count++);
  const links = new Set<object>();
  const sync = () => {
    const removed = new Set(links);
    for (const node of read()!.selection) {
      removed.delete(node);
      links.add(node);
    }
    for (const old of removed) links.delete(old);
    return [...removed];
  };
  for (const pair of ["AB", "BC", "CD"]) {
    model.apply(Array.from(pair, id => ({ id, x: 0 })));
    model.publish();
    if (pair === "AB") sync();
  }
  const previous = [...links];
  const removed = sync();
  expect(removed).toHaveLength(2);
  expect(removed[0]).toBe(previous[0]);
  expect(removed[1]).toBe(previous[1]);
  expect(count).toBe(3);
  off();
  model.dispose();
});

it("renders a retained row after explicit publication and mounts from current", async () => {
  const model = Behavon.createModel(Lines, undefined);
  const host = document.createElement("div");
  const root = createRoot(host);
  const view = () => <SelectionDemo model={model} />;
  await act(async () => root.render(view()));
  const click = async (i: number) => act(async () => { host.querySelectorAll("button")[i]!.click(); });
  const rows = () => Array.from(host.querySelectorAll("li"), li => li.textContent);
  await click(0);
  expect(rows()).toEqual([]);
  await click(2);
  const read = Behavon.getSnapshot(model.view);
  const before = read()!;
  const retained = [...before.selectAll()][1]!;
  const previousRow = retained.__data__;
  expect(retained.cx).toBe(110);
  expect(retained.selected).toBe(true);
  expect(before.selectAll().property("selected")).toBe(false);
  const b = host.querySelectorAll("li")[1];
  await click(1);
  expect(rows()).toEqual(["A 0", "B 10"]);
  await click(2);
  expect(rows()).toEqual(["B 20", "C 30"]);
  expect(read()).not.toBe(before);
  expect(read()!.selection).toBe(before.selection);
  expect([...read()!.selectAll()][0]).toBe(retained);
  expect(retained.__data__).not.toBe(previousRow);
  expect(retained.cx).toBe(190);
  expect(previousRow.x).toBe(10);
  expect(host.querySelector("li")).toBe(b);
  const circle = host.querySelector('[data-id="B"] circle');
  expect(circle?.getAttribute("cx")).toBe("190");
  await click(3);
  expect(rows()).toEqual(["B 20", "C 30"]);
  await click(2);
  expect(rows()).toEqual(["C 5", "B 25"]);
  expect(host.querySelector('[data-id="B"] circle')).toBe(circle);
  expect(circle?.getAttribute("cx")).toBe("230");
  const cells = () => Array.from(host.querySelectorAll("tr"), tr =>
    Array.from(tr.cells, td => Number(td.textContent)));
  const initial = cells();
  expect(initial).toEqual([[11975, 5871, 8916, 2868], [1951, 10048, 2060, 6171],
    [8010, 16145, 8090, 8045], [1013, 990, 940, 6907]]);
  const original = Behavon.getSnapshot(model.table)()!;
  const [first] = original.selection;
  const [, second] = original.children(first!);
  const td = host.querySelectorAll("td")[1];
  await click(4);
  expect(cells()).toEqual([[11975, 42], [], initial[2], [1013, 990, 940, 6907, 7]]);
  expect(host.querySelectorAll("td")[1]).toBe(td);
  const current = Behavon.getSnapshot(model.table)()!;
  expect(current).not.toBe(original);
  expect([...current.selection][0]).toBe(first);
  expect(current.children(first!)[1]).toBe(second);
  expect(second!.__data__).toBe(42);
  await click(5);
  expect(cells()).toEqual(initial);
  await act(async () => root.render(null));
  await act(async () => root.render(view()));
  expect(rows()).toEqual(["C 5", "B 25"]);
  expect(cells()).toEqual(initial);
  await act(async () => root.unmount());
  model.dispose();
});
