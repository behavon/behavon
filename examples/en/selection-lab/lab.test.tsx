// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { LabScreen } from "../../selection-lab-screen";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
it("opens five gallery tabs without starting an observatory and cleans up on unmount", async () => {
  vi.useFakeTimers();
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () => root.render(<LabScreen lang="en" />));
    expect(host.querySelectorAll("[data-example]")).toHaveLength(5);
    expect(host.querySelector("[data-lab]")).toBeNull();
    expect(host.querySelector('a[href="#selection-observatory"]')).not.toBeNull();
  } finally {
    await act(async () => root.unmount());
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
  }
});