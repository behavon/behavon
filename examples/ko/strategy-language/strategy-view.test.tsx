// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { StrategyDemo } from "./strategy-demo";
import { StrategyPanel } from "./strategy-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => Promise.resolve();

async function mount() {
  const demo = Behavon.createModel(StrategyDemo, undefined);
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () => {
    root.render(<StrategyPanel demo={demo} />);
    await settle();
  });
  return {
    text: () => container.textContent ?? "",
    strategy: () => container.querySelector("[data-strategy]")?.textContent,
    optimized: () => container.querySelector("[data-optimized]")?.textContent,
    original: () => container.querySelector("[data-original]")?.textContent,
    after: () => container.querySelector("[data-after]")?.textContent,
    async click(label: string) {
      const btn = [...container.querySelectorAll("button")].find((b) => b.textContent === label);
      expect(btn, label).toBeDefined();
      await act(async () => {
        btn?.click();
        await settle();
      });
    },
    async unmount() {
      await act(async () => root.unmount());
      demo.dispose();
    },
  };
}

describe("StrategyPanel (ko)", () => {
  it("runs strategies as written and after optimizing and displays both outcomes", async () => {
    const screen = await mount();
    expect(screen.text()).toContain("전략을 고르면");

    await screen.click("repeat(step)");
    expect(screen.original()).toBe("success: c, 2번 적용");
    expect(screen.after()).toBe("success: c, 2번 적용");

    await screen.click("seq(skip, seq(apply(ab), skip))");
    expect(screen.strategy()).toBe("seq(skip(), seq(apply(ab), skip()))");
    expect(screen.optimized()).toBe("apply(ab)");
    expect(screen.original()).toBe("success: b, 1번 적용");
    expect(screen.after()).toBe("success: b, 1번 적용");

    await screen.click("limit(1, seq(skip, apply(ab)))");
    expect(screen.optimized()).toBe("limit(succ(zero()), seq(skip(), apply(ab)))");
    expect(screen.original()).toBe("exhausted: a, 0번 적용");
    expect(screen.after()).toBe("exhausted: a, 0번 적용");

    await screen.unmount();
  });
});
