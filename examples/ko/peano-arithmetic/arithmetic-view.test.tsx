// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { Arithmetic } from "./arithmetic";
import { ArithmeticView } from "./arithmetic-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("ArithmeticView", () => {
  it("shows the term changing one step at a time and the result at the end", async () => {
    const arithmetic = Behavon.createModel(Arithmetic, { left: 2, right: 3, operator: "plus" });
    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () => {
      root.render(<ArithmeticView arithmetic={arithmetic} />);
      await settle();
    });
    const result = () => container.querySelector("output")?.textContent;
    const term = () => container.querySelector("code")?.textContent;
    const steps = () => container.querySelectorAll("p")[1]?.textContent;
    const button = (label: string) =>
      [...container.querySelectorAll("button")].find((item) => item.textContent === label) as HTMLButtonElement;
    const click = async (label: string) => {
      await act(async () => {
        button(label).click();
        await settle();
      });
    };

    expect(result()).toBe("2 + 3 = ?");
    expect(term()).toBe("plus(s(s(zero)), s(s(s(zero))))");
    await click("한 단계");
    expect(result()).toBe("2 + 3 = ?");
    expect(term()).toBe("s(plus(s(zero), s(s(s(zero)))))");
    expect(steps()).toBe("규칙 적용 1번");
    await click("계산");
    expect(result()).toBe("2 + 3 = 5");
    expect(term()).toBe("s(s(s(s(s(zero)))))");
    expect(steps()).toBe("규칙 적용 3번");
    expect(button("한 단계").disabled).toBe(true);
    expect(button("계산").disabled).toBe(true);

    await act(async () => root.unmount());
    arithmetic.dispose();
  });
});
