import { act, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

export function checkPlayground(element: ReactElement, labels: {
  title: string;
  toggle: string;
  save: string;
  restore: string;
  step: string;
  spawn: string;
  scene: string;
  strategy: string;
  play: string;
  pause: string;
  reset: string;
}) {
  describe(labels.title, () => {
    beforeEach(() => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
    afterEach(() => vi.useRealTimers());

    it("changes the region, restores a checkpoint across strategies, advances, and changes scenes", async () => {
      const container = document.createElement("div");
      const root = createRoot(container);
      const tick = () => container.querySelector("[data-ecs-tick]")?.textContent;
      const active = () => container.querySelectorAll(".ecs-entity[data-active='true']").length;
      async function click(label: string) {
        const button = [...container.querySelectorAll("button")].find((item) => item.textContent === label);
        expect(button, label).toBeDefined();
        await act(async () => button?.click());
      }
      async function choose(label: string, value: string) {
        const select = [...container.querySelectorAll("select")].find((item) => item.labels?.[0]?.textContent?.startsWith(label));
        expect(select, label).toBeDefined();
        await act(async () => {
          select!.value = value;
          select!.dispatchEvent(new Event("change", { bubbles: true }));
        });
      }

      try {
        await act(async () => root.render(element));
        expect(container.querySelector("h2")?.textContent).toBe(labels.title);
        expect(tick()).toBe("0");
        await click(labels.toggle);
        expect(tick()).toBe("1");
        expect(active()).toBe(5);
        await click(labels.save);
        await click(labels.toggle);
        expect(tick()).toBe("2");
        expect(active()).toBe(0);

        await choose(labels.strategy, "array");
        expect(tick()).toBe("0");
        await click(labels.restore);
        expect(tick()).toBe("1");
        expect(active()).toBe(5);
        await click(labels.step);
        expect(tick()).toBe("2");
        expect(active()).toBe(5);

        await choose(labels.strategy, "ecs");
        expect(tick()).toBe("0");
        await click(labels.restore);
        expect(tick()).toBe("1");
        expect(active()).toBe(5);
        await click(labels.step);
        expect(tick()).toBe("2");
        expect(active()).toBe(5);

        await choose(labels.scene, "kick");
        expect(tick()).toBe("0");
        const before = active();
        await click(labels.spawn);
        expect(tick()).toBe("1");
        expect(active()).toBe(before + 1);
        await click(labels.play);
        await act(async () => vi.advanceTimersByTimeAsync(150));
        expect(tick()).toBe("2");
        await click(labels.pause);
        await act(async () => vi.advanceTimersByTimeAsync(150));
        expect(tick()).toBe("2");
        await click(labels.reset);
        expect(tick()).toBe("0");
        expect(active()).toBe(before);
      } finally {
        await act(async () => root.unmount());
      }
    });
  });
}
