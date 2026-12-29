// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { demoCases } from "../demo/cases";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("renders the English demo and updates totals through its controls", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const demo = demoCases.find(item => item.id === "selection-totals")!.create();
  const status = () => container.querySelector('[role="status"]')!.textContent!;
  const settle = () => new Promise<void>(resolve => setTimeout(resolve, 0));
  const click = async (element: HTMLElement) => {
    await act(async () => { element.click(); await settle(); });
  };
  try {
    await act(async () => { root.render(demo.element); await settle(); });
    expect(container.textContent).toContain("Move 20");
    expect(container.textContent).toContain("Show B only");
    expect(container.textContent).toContain("Use visible total as denominator");
    expect(status()).toContain("Actual backend · js");
    expect(status()).toContain("Total · 60");
    expect(status()).toContain("A · 30/60");
    expect(status()).toContain("B · 30/60");
    const [onlyB, visibleTotal] = container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
    expect(visibleTotal.disabled).toBe(true);
    await click(container.querySelector("button")!);
    expect(status()).toContain("A · 10/60");
    expect(status()).toContain("B · 50/60");
    await click(onlyB);
    expect(status()).not.toContain("A ·");
    expect(status()).toContain("B · 50/60");
    expect(visibleTotal.disabled).toBe(false);
    await click(visibleTotal);
    expect(status()).toContain("B · 50/50 (100.0%)");
    expect(status()).toContain("Total · 60");
    await click(visibleTotal);
    await click(onlyB);
    await click(container.querySelector("button")!);
    expect(status()).toContain("A · 30/60");
    expect(status()).toContain("B · 30/60");
  } finally {
    await act(async () => root.unmount());
    demo.dispose();
    container.remove();
  }
});
