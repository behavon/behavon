// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { demoCases as koCases } from "./ko/demo/cases";
import { demoCases as enCases } from "./en/demo/cases";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
it.each([[koCases], [enCases]])("separates gallery and observatory and keeps five learning questions", async cases => {
  vi.useFakeTimers();
  const canvas = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ fillRect() {}, drawImage() {}, fillStyle: "" } as unknown as CanvasRenderingContext2D);
  const host = document.createElement("div");
  const root = createRoot(host);
  let instance = cases.find(item => item.id === "selection-lab")!.create();
  try {
    await act(async () => root.render(instance.element));
    expect(host.querySelector("[data-lab]")).toBeNull();
    const sources = {
      letters: "https://observablehq.com/@d3/general-update-pattern",
      states: "https://bost.ocks.org/mike/constancy/",
      tree: "https://observablehq.com/@d3/collapsible-tree",
      force: "https://observablehq.com/@d3/force-directed-graph",
      horizon: "https://observablehq.com/@d3/realtime-horizon-chart",
    };
    for (const kind of ["letters", "states", "tree", "force", "horizon"] as const) {
      await act(async () => host.querySelector<HTMLButtonElement>(`[data-example="${kind}"]`)!.click());
      expect(host.querySelector(`a[href="${sources[kind]}"]`)).not.toBeNull();
      expect(host.querySelector(`[data-original="${kind}"]`)).not.toBeNull();
      expect(host.querySelector("[data-question]")?.textContent).toBeTruthy();
      expect(host.querySelector("[data-expected]")?.textContent).toBeTruthy();
      if (kind === "letters") {
        const panel = host.querySelector('[data-original="letters"]')!;
        const press = async (label: string) => act(async () => {
          [...panel.querySelectorAll("button")].find(button => button.textContent === label)!.click();
        });
        const glyph = (letter: string) => [...panel.querySelectorAll("text")].find(node => node.textContent === letter);
        await press("ABC");
        await act(async () => {vi.advanceTimersByTime(800);});
        const a = glyph("A"), b = glyph("B"), c = glyph("C");
        await press("BCD");
        expect(glyph("B")).toBe(b);
        expect(glyph("C")).toBe(c);
        expect(glyph("D")).toBeDefined();
        expect(glyph("A")).toBe(a);
        await act(async () => {vi.advanceTimersByTime(749);});
        expect(glyph("A")).toBe(a);
        await act(async () => {vi.advanceTimersByTime(32);});
        expect(glyph("A")).toBeUndefined();
        expect(glyph("B")).toBe(b);
        expect(glyph("C")).toBe(c);
      }
    }
    expect(host.querySelectorAll("canvas")).toHaveLength(20);
    const bands = host.querySelector<HTMLInputElement>('input[type="range"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(bands, "3");
      bands.dispatchEvent(new Event("input", {bubbles:true}));
      bands.dispatchEvent(new Event("change", {bubbles:true}));
    });
    expect(bands.labels![0].textContent).toContain("Bands 3");
    await act(async () => {vi.advanceTimersByTime(250);});
    expect(host.querySelector('[data-original="horizon"]')!.getAttribute("data-tick")).toBe("1");
    await act(async () => host.querySelector<HTMLButtonElement>('[data-example="tree"]')!.click());
    await act(async () => {vi.advanceTimersByTime(1000);});
    expect(vi.getTimerCount()).toBe(0);
    expect(host.querySelector('a[href="#selection-observatory"]')).not.toBeNull();
    instance.dispose();
    instance = cases.find(item => item.id === "selection-observatory")!.create();
    await act(async () => root.render(instance.element));
    expect(host.querySelector("[data-original-gallery]")).toBeNull();
    expect(host.querySelector("[data-lab]")).not.toBeNull();
  } finally {
    await act(async () => root.unmount());
    instance.dispose();
    expect(vi.getTimerCount()).toBe(0);
    canvas.mockRestore();
    vi.useRealTimers();
  }
});
