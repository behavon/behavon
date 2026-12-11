// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { BasicState } from "./basic-state";
import { BasicStateScreen } from "./basic-state-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => Promise.resolve();

describe("BasicStateScreen", () => {
  it("observes step change and direct vs functional updates", async () => {
    const model = Behavon.createModel(BasicState, 0);
    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () => root.render(<BasicStateScreen model={model} />));

    const output = () => container.querySelector("output")?.textContent;
    const stepText = () => container.querySelector("[data-step]")?.textContent;
    const click = async (label: string) => {
      const button = [...container.querySelectorAll("button")].find((item) => item.textContent === label);
      await act(async () => {
        button?.click();
        await settle();
      });
    };

    expect(output()).toBe("0");
    expect(stepText()).toBe("Step: 1");

    await click("Increment once");
    expect(output()).toBe("1");

    await click("Set step to 2 and restart");
    expect(output()).toBe("0");
    expect(stepText()).toBe("Step: 2");

    await click("Increment once");
    expect(output()).toBe("2");

    await click("Direct value twice");
    expect(output()).toBe("4");

    await click("Functional twice");
    expect(output()).toBe("8");

    await click("Reset");
    expect(output()).toBe("0");
    expect(stepText()).toBe("Step: 1");

    await act(async () => root.unmount());
    model.dispose();
  });
});
