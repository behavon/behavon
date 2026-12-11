// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { EcsVerificationPanel } from "./compare-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("EcsVerificationPanel (en)", () => {
  it("runs the comparison it shows and reports a match", async () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    try {
      await act(async () => root.render(<EcsVerificationPanel />));
      const input = container.querySelector("input")!;
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
        setter.call(input, "1");
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      const button = [...container.querySelectorAll("button")].find((item) => item.textContent === "Run comparison")!;
      await act(async () => button.click());
      for (let i = 0; i < 500 && container.querySelector("[data-verdict]") === null; i += 1) {
        await act(settle);
      }
      expect(container.querySelector("[data-verdict]")?.textContent).toBe("Match");
      expect(container.textContent).toContain("Ticks compared24");
      expect(container.textContent).toContain("Frames published24");
    } finally {
      await act(async () => root.unmount());
    }
  });
});
