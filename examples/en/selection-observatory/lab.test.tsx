// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import Behavon from "behavon";
import { SelectionLab } from "../../selection-lab";
import { ObservatoryScreen } from "../../selection-observatory-screen";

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
  expect(Array.from(first.links, edge => edge.__data__.id)).toEqual(["A-B", "B-C"]);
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
  expect(Array.from(second.links, edge => edge.__data__.id)).toEqual(["A-B"]);
  expect(second.sites.length).toBe(3);
  model.next();
  const third = read()!;
  expect([...third.sites][2]).not.toBe(c);
  expect([...third.sites][2]!.__data__.visits).toBe(1);
  expect(Array.from(third.tree.selection, row => row.__data__.total)).toEqual([60, 140]);
  expect(Array.from(third.links, edge => edge.__data__.id)).toEqual(["B-C", "C-D"]);
  model.dispose();
});

it("keeps a moved point, expanded branch and stops the stream on unmount", async () => {
  vi.useFakeTimers();
  const model = Behavon.createModel(SelectionLab, undefined);
  const host = document.createElement("div");
  const root = createRoot(host);
  const read = Behavon.getSnapshot(model.frame);
  try {
    await act(async () => root.render(<ObservatoryScreen model={model} lang="en" />));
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
    const line = host.querySelector('[data-link="A-B"]')!;
    expect([Number(line.getAttribute("x2")), Number(line.getAttribute("y2"))]).toEqual(mid);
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

it("links selection across panels, gaps missing history and pauses only automatic advancement", async () => {
  vi.useFakeTimers();
  const model = Behavon.createModel(SelectionLab, undefined);
  const read = Behavon.getSnapshot(model.frame);
  const host = document.createElement("div");
  const root = createRoot(host);
  const click = async (selector: string) => act(async () => host.querySelector<HTMLElement>(selector)!.click());
  try {
    await act(async () => root.render(<ObservatoryScreen model={model} lang="en" />));
    await click('[data-site="B"] button');
    expect(read()!.cursor).toBe(0);
    expect(host.querySelector('[data-child="B"] button')!.getAttribute("aria-pressed")).toBe("true");
    expect(host.querySelector('[data-point="B"]')!.getAttribute("aria-pressed")).toBe("true");
    await click('[data-play]');
    await act(async () => { vi.advanceTimersByTime(2400); });
    expect(read()!.cursor).toBe(2);
    await click('[data-play]');
    await act(async () => { vi.advanceTimersByTime(2400); });
    expect(read()!.cursor).toBe(2);
    await click('[data-next]');
    expect(read()!.cursor).toBe(3);
    expect(host.querySelector('[data-selected]')!.textContent).toContain("B");
    expect(host.querySelector('[data-history="3"]')!.getAttribute("data-missing")).toBe("true");
    expect(host.querySelector('[data-history-point="3"]')).toBeNull();
    expect(host.querySelectorAll('[data-history-line]')).toHaveLength(2);
    await click('[data-play]');
    await act(async () => { vi.advanceTimersByTime(1200); });
    expect(read()!.cursor).toBe(4);
    expect(host.querySelector('[data-site="B"] button')!.getAttribute("aria-pressed")).toBe("true");
    expect(host.querySelectorAll('[data-history-line]')).toHaveLength(2);
    expect(host.querySelector('[data-history-point="4"]')).not.toBeNull();
    await click('[data-clear]');
    expect(read()!.selectedId).toBeNull();
    expect(read()!.cursor).toBe(4);
  } finally {
    await act(async () => root.unmount());
    model.dispose();
  }
});

it("selection and clearing preserve the observation animation deadline", async () => {
  vi.useFakeTimers();
  const model = Behavon.createModel(SelectionLab, undefined);
  const host = document.createElement("div");
  const root = createRoot(host);
  const read = Behavon.getSnapshot(model.frame);
  try {
    await act(async () => root.render(<ObservatoryScreen model={model} lang="en" />));
    await act(async () => model.next());
    await act(async () => { vi.advanceTimersByTime(200); });
    const bar = host.querySelector<HTMLElement>('[data-bar="B"]')!;
    const halfway = parseFloat(bar.style.width);
    expect(halfway).toBeGreaterThan(70);
    expect(halfway).toBeLessThan(95);
    await act(async () => model.select("B"));
    expect(parseFloat(bar.style.width)).toBe(halfway);
    await act(async () => { vi.advanceTimersByTime(100); });
    await act(async () => model.select(null));
    await act(async () => { vi.advanceTimersByTime(150); });
    expect(read()!.cursor).toBe(1);
    expect(bar.style.width).toBe("95%");
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    await act(async () => root.unmount());
    model.dispose();
  }
});
