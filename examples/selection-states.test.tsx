// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import Behavon from "behavon";
import { Original } from "./d3-originals";
import { StateChart } from "./selection-states";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("interrupts Object Constancy from the displayed geometry and handles Alt timing", () => {
  vi.useFakeTimers();
  const model = Behavon.createModel(Original, "states");
  const read = Behavon.getSnapshot(model.view);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const draw = () => {
    const frame = read()!;
    if (frame.kind !== "states") throw Error("Missing ranking");
    root.render(<StateChart frame={frame} act={model.act} />);
  };
  const off = Behavon.subscribe(model.view)(draw);
  const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
  const bars = () => Array.from(host.querySelectorAll<SVGGElement>("[data-state]"));
  const age = (value: string) => act(() => {
    const menu = host.querySelector("select")!;
    menu.value = value;
    menu.dispatchEvent(new Event("change", { bubbles: true }));
  });
  try {
    act(draw);
    const initial = bars();
    expect(initial).toHaveLength(10);
    expect(initial[0].getAttribute("transform")).toBe("translate(0,6)");
    expect(initial[9].getAttribute("transform")).toBe("translate(0,195)");
    expect(host.querySelectorAll(".tick")).toHaveLength(13);
    advance(5000);
    expect(document.activeElement).toBe(host.querySelector("select"));
    expect(bars()[0].dataset.state).toBe("FL");
    expect(bars()[0].lastChild?.textContent).toBe("17.4%");
    expect(bars().length).toBeGreaterThan(10);
    advance(375);
    const exit = bars().at(-1)!;
    expect(Number(exit.style.fillOpacity)).toBeGreaterThan(.4);
    expect(Number(exit.style.fillOpacity)).toBeLessThan(.6);
    const mid = exit.getAttribute("transform");
    age("18 to 24 Years");
    expect(bars()).toContain(exit);
    expect(exit.getAttribute("transform")).toBe(mid);
    advance(770);
    expect(bars()).toHaveLength(10);
    expect(bars().every((node, i) => node === initial[i])).toBe(true);
    window.dispatchEvent(new KeyboardEvent("keydown", { altKey: true }));
    age("Under 5 Years");
    window.dispatchEvent(new KeyboardEvent("keyup"));
    advance(800);
    expect(bars().length).toBeGreaterThan(10);
    advance(6750);
    expect(bars()).toHaveLength(10);
    expect(bars()[0].dataset.state).toBe("UT");
    expect(bars()[0].lastChild?.textContent).toBe("9.8%");
    expect(bars()[0].querySelector("rect")?.getAttribute("width")).toBe("960");
    expect(host.querySelectorAll(".tick")).toHaveLength(10);
  } finally {
    off();
    act(() => root.unmount());
    host.remove();
    model.dispose();
    vi.useRealTimers();
  }
});
