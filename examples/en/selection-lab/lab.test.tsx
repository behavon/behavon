// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import Behavon from "behavon";
import { SelectionLab } from "../../selection-lab";
import { LabScreen } from "../../selection-lab-screen";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { vi.useRealTimers(); });

it("computes streaks, exits, hierarchy and force state before any view mounts", () => {
  const model = Behavon.createModel(SelectionLab, undefined);
  const read = Behavon.getSnapshot(model.frame);
  const first = read()!;
  const [, b, c] = first.sites;
  const north = [...first.tree.selection][0]!;
  const priorX = b!.__data__.x;
  const priorV = b!.__data__.vx;
  expect(first.entered).toEqual(["A", "B", "C"]);
  expect(Array.from(first.links, edge => edge.__data__.id)).toEqual(["A-B", "A-C"]);
  model.next();
  const second = read()!;
  expect(second.entered).toEqual(["D"]);
  expect(second.updated).toEqual(["B", "A"]);
  expect(second.exited).toEqual(["C"]);
  expect([...second.sites][0]).toBe(b);
  expect(b!.__data__.visits).toBe(2);
  expect(b!.__data__.x).toBeCloseTo(priorX + b!.__data__.vx);
  expect(b!.__data__.vx).not.toBe(priorV);
  expect([...second.tree.selection][0]).toBe(north);
  expect(Array.from(second.tree.selection, row => [row.__data__.total, Array.from(second.tree.children(row), site => site.__data__.id)]))
    .toEqual([[140, ["B", "A"]], [80, ["D"]]]);
  expect(Array.from(second.links, edge => edge.__data__.id)).toEqual(["B-D", "B-A"]);
  expect(second.sites.length).toBe(3);
  model.next();
  const third = read()!;
  expect([...third.sites][2]).not.toBe(c);
  expect([...third.sites][2]!.__data__.visits).toBe(1);
  expect(Array.from(third.tree.selection, row => row.__data__.total)).toEqual([60, 140]);
  expect(Array.from(third.links, edge => edge.__data__.id)).toEqual(["D-B", "D-C"]);
  model.dispose();
});

it("keeps a moved point, expanded branch and stops the stream on unmount", async () => {
  vi.useFakeTimers();
  const model = Behavon.createModel(SelectionLab, undefined);
  const host = document.createElement("div");
  const root = createRoot(host);
  const read = Behavon.getSnapshot(model.frame);
  try {
    await act(async () => root.render(<LabScreen model={model} lang="en" />));
    const button = (name: string) => host.querySelector<HTMLButtonElement>("[data-" + name + "]")!;
    const point = host.querySelector('[data-point="B"]')!;
    const coords = () => point.getAttribute("transform")!.slice(10, -1).split(" ").map(Number);
    const width = () => parseFloat(host.querySelector<HTMLElement>('[data-bar="B"]')!.style.width);
    const initial = coords();
    expect(width()).toBe(70);
    const branch = host.querySelector("details")!;
    branch.open = true;
    await act(async () => button("next").click());
    expect(host.querySelector("[data-point]")).toBe(point);
    expect(host.querySelector("details")!.open).toBe(true);
    expect(host.querySelector("[data-child]")!.textContent).toContain("B");
    expect(host.querySelector('[data-point="C"]')).toBeNull();
    expect(coords()).toEqual(initial);
    await act(async () => { vi.advanceTimersByTime(200); });
    const mid = coords();
    expect(mid).not.toEqual(initial);
    const halfway = width();
    expect(halfway).toBeGreaterThan(70);
    expect(halfway).toBeLessThan(95);
    const line = host.querySelector('[data-link="B-D"]')!;
    expect([Number(line.getAttribute("x1")), Number(line.getAttribute("y1"))]).toEqual(mid);
    await act(async () => button("next").click());
    expect(coords()).toEqual(mid);
    expect(width()).toBe(halfway);
    await act(async () => { vi.advanceTimersByTime(450); });
    const b = [...read()!.sites][1]!.__data__;
    expect(coords()[0]).toBeCloseTo(b.x);
    expect(coords()[1]).toBeCloseTo(b.y);
    expect(width()).toBe(60);
    await act(async () => button("play").click());
    await act(async () => { vi.advanceTimersByTime(2400); });
    expect(read()!.step).toBe(5);
    await act(async () => root.unmount());
    vi.advanceTimersByTime(2400);
    expect(read()!.step).toBe(5);
  } finally {
    model.dispose();
  }
});
