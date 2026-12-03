// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { Simplifier, and, not, or } from "./simplifier";
import { SimplifierView } from "./simplifier-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

async function mount() {
  const simplifier = Behavon.createModel(Simplifier, and(or(false, "p"), not(not(true))));
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () => {
    root.render(<SimplifierView simplifier={simplifier} />);
    await settle();
  });
  const button = (label: string) =>
    [...container.querySelectorAll("button")].find((item) => item.textContent === label) as HTMLButtonElement;
  return {
    button,
    expression: () => container.querySelector("output")?.textContent,
    progress: () => container.querySelector("p")?.textContent,
    laws: () => [...container.querySelectorAll("li")].map((item) => item.textContent),
    async click(label: string) {
      await act(async () => {
        button(label).click();
        await settle();
      });
    },
    async unmount() {
      await act(async () => root.unmount());
      simplifier.dispose();
    },
  };
}

describe("SimplifierView", () => {
  it("shows the expression and each applied law", async () => {
    const screen = await mount();

    expect(screen.expression()).toBe("((false | p) & !!true)");
    expect(screen.progress()).toBe("아직 줄이지 않았습니다");
    await screen.click("한 단계");
    expect(screen.expression()).toBe("(p & !!true)");
    expect(screen.progress()).toBe("법칙을 적용했습니다");
    await screen.click("끝까지");
    expect(screen.expression()).toBe("p");
    expect(screen.progress()).toBe("더 줄일 것이 없습니다");
    expect(screen.button("한 단계").disabled).toBe(true);
    expect(screen.button("끝까지").disabled).toBe(true);
    expect(screen.laws()).toEqual([
      "or-false-left: (p & !!true)",
      "not-not: (p & true)",
      "and-true-right: p",
    ]);

    await screen.unmount();
  });

  it("knows that nothing is left only after one more step", async () => {
    const screen = await mount();

    await screen.click("한 단계");
    await screen.click("한 단계");
    await screen.click("한 단계");
    expect(screen.expression()).toBe("p");
    expect(screen.progress()).toBe("법칙을 적용했습니다");
    expect(screen.button("한 단계").disabled).toBe(false);

    await screen.click("한 단계");
    expect(screen.expression()).toBe("p");
    expect(screen.progress()).toBe("더 줄일 것이 없습니다");
    expect(screen.button("한 단계").disabled).toBe(true);

    await screen.unmount();
  });
});
