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

    expect(color()).toBe("Red");
    expect(button("Repair").disabled).toBe(true);
    await click("Next");
    expect(color()).toBe("Green");
    await click("Next");
    expect(color()).toBe("Yellow");
    await click("Next");
    expect(color()).toBe("Red");

    await click("Next");
    await click("Break it");
    expect(color()).toBe("Blinking");
    expect(container.querySelector("p")?.textContent).toBe("Out of order");
    expect(button("Next").disabled).toBe(true);
    expect(button("Break it").disabled).toBe(true);

    await click("Repair");
    expect(color()).toBe("Red");
    expect(container.querySelector("p")?.textContent).toBe("Working");
    expect(button("Next").disabled).toBe(false);

    await act(async () => root.unmount());
    light.dispose();
  });
});
