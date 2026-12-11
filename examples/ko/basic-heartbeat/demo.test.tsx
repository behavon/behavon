// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { HeartbeatDemo } from "./demo";

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it("starts, cancels and disposes Heartbeat", () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  const root = createRoot(container);
  try {
    act(() => root.render(<HeartbeatDemo />));
    const buttons = container.querySelectorAll("button");
    act(() => buttons[0].click());
    act(() => { vi.advanceTimersByTime(1000); });
    act(() => buttons[1].click());
    act(() => { vi.advanceTimersByTime(4000); });
    expect(container.querySelector("output")?.textContent).toBe("1 / 1");
    act(() => buttons[0].click());
    act(() => { vi.advanceTimersByTime(3000); });
    expect(container.querySelector("output")?.textContent).toBe("3 / 3");
  } finally {
    act(() => root.unmount());
  }
});
