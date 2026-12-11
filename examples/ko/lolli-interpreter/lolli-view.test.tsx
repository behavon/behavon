// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { LolliRecipeDemo } from "./lolli";
import { LolliRecipePanel } from "./lolli-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => Promise.resolve();

async function mount() {
  const demo = Behavon.createModel(LolliRecipeDemo, undefined);
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () => {
    root.render(<LolliRecipePanel demo={demo} />);
    await settle();
  });
  return {
    output: () => container.querySelector("output")?.textContent,
    resultLine: () => container.querySelector("output")?.parentElement?.textContent?.replace(/\s+/g, " ").trim(),
    policy: () => container.querySelector("[data-policy]")?.textContent,
    history: () => container.querySelector("[data-events-summary]")?.textContent?.trim(),
    firstEntries: () => [...container.querySelectorAll("[data-events] li")].slice(0, 3).map((li) => li.textContent),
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

describe("LolliRecipePanel", () => {
  // Each "질의 실행" runs the interpreter synchronously for thousands of rewrite steps. This test took about 4 s
  // alone and 10 s under a full run before the matcher fast path (REVIEW-019), and about 2 s under a full run
  // after it; the longer limit keeps room for a loaded machine.
  it("runs recipe query, toggles policy, and observes reflective program rewrite", async () => {
    const screen = await mount();

    await screen.click("질의 실행");
    expect(screen.output()).toBe("증명 성공");
    // 6,818 steps: the count the README compares with the reflective interpreter's cost.
    expect(screen.resultLine()).toBe("결과: 증명 성공 (해: 1, 스텝: 6818)");
    expect(screen.history()).toBe("분기 선택 481회, 해 1개 (첫 해는 415번째 이력). 앞의 12개:");
    expect(screen.firstEntries()).toEqual(["분기: meal", "분기: gFocus(flour, meal)", "분기: gFocus(yeast, meal)"]);

    await screen.click("탐색 전략 전환");
    expect(screen.policy()).toBe("bfs");
    expect(screen.output()).toBe("대기");
    await screen.click("질의 실행");
    // Same answer, reached later: bfs takes the queued branches in a different order.
    expect(screen.output()).toBe("증명 성공");
    expect(screen.history()).toBe("분기 선택 481회, 해 1개 (첫 해는 478번째 이력). 앞의 12개:");

    // Rewriting `bread :- flour ⊗ yeast` to require `inspect` makes the query fail.
    await screen.click("bread에 inspect 요구 추가");
    await screen.click("질의 실행");
    expect(screen.output()).toBe("증명 실패");

    await screen.click("초기화");
    await screen.click("질의 실행");
    expect(screen.output()).toBe("증명 성공");

    await screen.unmount();
  }, 20_000);
});
