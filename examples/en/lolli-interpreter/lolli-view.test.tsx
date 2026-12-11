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

describe("LolliRecipePanel (en)", () => {
  it("runs recipe query, clears result on policy toggle, and observes reflective program rewrite", async () => {
    const screen = await mount();

    await screen.click("Run query");
    expect(screen.output()).toBe("Provable");
    expect(screen.resultLine()).toBe("Result: Provable (answers: 1, steps: 6818)");
    expect(screen.history()).toBe("481 branch selections, 1 answers (first answer at entry 415). First 12:");
    expect(screen.firstEntries()).toEqual(["branch: meal", "branch: gFocus(flour, meal)", "branch: gFocus(yeast, meal)"]);

    await screen.click("Switch search policy");
    expect(screen.policy()).toBe("bfs");
    expect(screen.output()).toBe("Idle");
    await screen.click("Run query");
    expect(screen.output()).toBe("Provable");
    expect(screen.history()).toBe("481 branch selections, 1 answers (first answer at entry 478). First 12:");

    await screen.click("Require inspect for bread");
    expect(screen.output()).toBe("Idle");
    await screen.click("Run query");
    expect(screen.output()).toBe("Not provable");

    await screen.click("Reset");
    expect(screen.output()).toBe("Idle");
    await screen.click("Run query");
    expect(screen.output()).toBe("Provable");

    await screen.unmount();
  }, 20_000);
});
