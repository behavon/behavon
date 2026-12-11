// @vitest-environment jsdom
import { act, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import Behavon from "behavon";
import { Original } from "./d3-originals";
import { ForceView } from "./selection-force";
import { HorizonView } from "./selection-horizon";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("advances the graph on consecutive paints, keeps the SVG targets and cancels on unmount", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  const model = Behavon.createModel(Original, "force");
  const rootElement = document.createElement("div");
  const root = createRoot(rootElement);
  const read = Behavon.getSnapshot(model.view);
  function Chart() {
    const frame = useSyncExternalStore(Behavon.subscribe(model.view), read);
    return frame?.kind === "force" ? <ForceView frame={frame} act={model.act} /> : null;
  }
  try {
    act(() => root.render(<Chart />));
    const circle = rootElement.querySelector("circle")!;
    const edge = rootElement.querySelector("line")!;
    let x = circle.getAttribute("cx");
    for (let tick = 1; tick <= 3; tick++) {
      act(() => vi.advanceTimersToNextFrame());
      expect(rootElement.querySelector("svg")!.dataset.tick).toBe(String(tick));
      expect(rootElement.querySelector("circle")).toBe(circle);
      expect(circle.getAttribute("cx")).not.toBe(x);
      x = circle.getAttribute("cx");
      expect(edge.getAttribute("x2")).toBe(x);
    }
  } finally {
    act(() => root.unmount());
    const last = read();
    vi.advanceTimersToNextFrame();
    expect(read()).toBe(last);
    model.dispose();
  }
});

it("shifts one pixel on a consecutive sample and repaints the full history after a missed frame", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const fillRect = vi.fn(), drawImage = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ fillRect, drawImage } as unknown as CanvasRenderingContext2D);
  const host = document.createElement("div");
  const root = createRoot(host);
  const history = new Float64Array(966).subarray(1, 965);
  const rows = [{ __data__: history.subarray(963) }];
  function paint(tick: number) {
    fillRect.mockClear();
    drawImage.mockClear();
    act(() => root.render(<HorizonView frame={{ kind: "horizon", rows, history: [history], tick, time: tick * 250, period: 250 }} />));
  }
  try {
    paint(0);
    expect(fillRect.mock.calls[0]).toEqual([0, 0, 964, 29]);
    const canvas = host.querySelector("canvas");
    paint(1);
    expect(drawImage).toHaveBeenCalledWith(canvas, 1, 0, 963, 29, 0, 0, 963, 29);
    expect(fillRect.mock.calls[0]).toEqual([963, 0, 1, 29]);
    paint(3);
    expect(drawImage).not.toHaveBeenCalled();
    expect(fillRect.mock.calls[0]).toEqual([0, 0, 964, 29]);
  } finally { act(() => root.unmount()); }
});
