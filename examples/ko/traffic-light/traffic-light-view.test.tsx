// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { TrafficLight } from "./traffic-light";
import { TrafficLightView } from "./traffic-light-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("TrafficLightView", () => {
  it("goes around, breaks at any color, and starts from red after a repair", async () => {
    const light = Behavon.createModel(TrafficLight, undefined);
    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () => {
      root.render(<TrafficLightView light={light} />);
      await settle();
    });
    const color = () => container.querySelector("output")?.textContent;
    const button = (label: string) =>
      [...container.querySelectorAll("button")].find((item) => item.textContent === label) as HTMLButtonElement;
    const click = async (label: string) => {
      await act(async () => {
        button(label).click();
        await settle();
      });
    };

    expect(color()).toBe("빨강");
    expect(button("수리").disabled).toBe(true);
    await click("다음");
    expect(color()).toBe("초록");
    await click("다음");
    expect(color()).toBe("노랑");
    await click("다음");
    expect(color()).toBe("빨강");

    await click("다음");
    await click("고장 내기");
    expect(color()).toBe("점멸");
    expect(container.querySelector("p")?.textContent).toBe("고장");
    expect(button("다음").disabled).toBe(true);
    expect(button("고장 내기").disabled).toBe(true);

    await click("수리");
    expect(color()).toBe("빨강");
    expect(container.querySelector("p")?.textContent).toBe("정상");
    expect(button("다음").disabled).toBe(false);

    await act(async () => root.unmount());
    light.dispose();
  });
});
