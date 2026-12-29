import { act, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as worldModule from "./world";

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
      const original = worldModule.createWorld;
      const comparedAngles: (number | undefined)[] = [];
      vi.spyOn(worldModule, "createWorld").mockImplementation((scene, load, strategy, initial) => {
        const world = original(scene, load, strategy, initial);
        return { ...world, async tick(input) {
          const next = await world.tick(input);
          if (initial && scene === "state" && strategy === "plain") comparedAngles.push(next.rows[3].angle);
          return next;
        } };
      });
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
        expect(container.querySelector("[data-ecs-task]")?.textContent).toContain("0");
        await click(labels.toggle);
        expect(tick()).toBe("1");
        expect(active()).toBe(5);
        expect(container.querySelector("[data-ecs-task]")?.textContent).toContain(labels.title === "ECS 실험실" ? "달성" : "Achieved");
        await click(labels.save);
        await click(labels.title === "ECS 실험실" ? "5틱 네 전략 비교" : "Compare four strategies for 5 ticks");
        expect(container.querySelector("[data-ecs-comparison]")?.textContent).toContain(labels.title === "ECS 실험실" ? "5틱 상태 일치" : "States match at all 5 ticks");
        expect(container.querySelector("[data-ecs-comparison]")?.textContent).toContain(labels.title === "ECS 실험실" ? "미지원" : "Unsupported");
        expect(tick()).toBe("1");
        expect(comparedAngles).toEqual([2, 3, 4, 5, 6]);
        await click(labels.toggle);
        expect(tick()).toBe("2");
        expect(active()).toBe(0);

        await choose(labels.strategy, "array");
        expect(tick()).toBe("0");
        await click(labels.restore);
        expect(tick()).toBe("1");
        expect(active()).toBe(5);
        expect(container.querySelector("[data-ecs-task]")?.textContent).toContain(labels.title === "ECS 실험실" ? "달성" : "Achieved");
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
        expect(container.querySelector("[data-ecs-task]")?.textContent).toContain("0");
      } finally {
        await act(async () => root.unmount());
      }
    });
  });
}
