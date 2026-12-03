// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { Kitchen } from "./kitchen";
import { KitchenView, recipes } from "./kitchen-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function counts(items: readonly string[]): Record<string, number> {
  const result: Record<string, number> = {};
  for (const item of items) result[item] = (result[item] ?? 0) + 1;
  return result;
}

describe("KitchenView", () => {
  it("shows what is left after each recipe and which recipe could not be cooked", async () => {
    const kitchen = Behavon.createModel(Kitchen, ["flour", "flour", "egg", "milk", "butter", "oven", "pan"]);
    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () => {
      root.render(<KitchenView kitchen={kitchen} />);
      await settle();
    });
    const result = () => container.querySelector("output")?.textContent;
    const pantry = () => [...container.querySelectorAll("[data-pantry] li")].map((item) => item.textContent).sort();
    const click = async (label: string) => {
      const button = [...container.querySelectorAll("button")].find((item) => item.textContent === label);
      await act(async () => {
        button?.click();
        await settle();
      });
    };
    const line = (items: readonly string[]) => [...items].sort();

    expect(result()).toBe("");
    expect(container.querySelector("[data-recipes] li span")?.textContent).toBe("밀가루 + 달걀 → 반죽");
    expect(container.querySelectorAll("[data-recipes] li span")[2]?.textContent).toBe("반죽 → 빵 (도구: 오븐)");

    await click("반죽");
    expect(result()).toBe("반죽: 만들었습니다");
    expect(pantry()).toEqual(line(["밀가루 x1", "우유 x1", "버터 x1", "오븐 x1", "팬 x1", "반죽 x1"]));

    // The egg went into the dough, so the batter cannot be made.
    await click("팬케이크 반죽");
    expect(result()).toBe("팬케이크 반죽: 재료가 모자랍니다");

    // The dough is used up and the oven stays.
    await click("빵");
    expect(result()).toBe("빵: 만들었습니다");
    expect(pantry()).toEqual(line(["밀가루 x1", "우유 x1", "버터 x1", "오븐 x1", "팬 x1", "빵 x1"]));

    await act(async () => root.unmount());
    kitchen.dispose();
  });

  it("describes each recipe the way the Kitchen cooks it", async () => {
    for (const recipe of recipes) {
      const kitchen = Behavon.createModel(Kitchen, [...recipe.uses, ...recipe.tools]);
      const view = Behavon.getSnapshot(kitchen.view);
      kitchen.cook(recipe.name);
      await settle();
      expect(view(), recipe.name).toEqual({ pantry: counts([...recipe.tools, recipe.makes]), cooked: true });
      kitchen.dispose();
    }
  });
});
