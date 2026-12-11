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
    expect(stepText()).toBe("증가량: 1");

    await click("한 번 증가");
    expect(output()).toBe("1");

    await click("증가량 2로 바꾸고 다시 시작");
    expect(output()).toBe("0");
    expect(stepText()).toBe("증가량: 2");

    await click("한 번 증가");
    expect(output()).toBe("2");

    await click("일반 값 2회 호출");
    expect(output()).toBe("4");

    await click("함수형 2회 호출");
    expect(output()).toBe("8");

    await click("초기화");
    expect(output()).toBe("0");
    expect(stepText()).toBe("증가량: 1");

    await act(async () => root.unmount());
    model.dispose();
  });
});
