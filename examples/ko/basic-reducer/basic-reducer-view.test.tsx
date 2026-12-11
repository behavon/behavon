// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { BasicReducer } from "./basic-reducer";
import { BasicReducerScreen } from "./basic-reducer-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => Promise.resolve();

describe("BasicReducerScreen", () => {
  it("dispatches deposit, withdraw, rejection, and reset from buttons", async () => {
    const model = Behavon.createModel(BasicReducer, 10);
    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () => root.render(<BasicReducerScreen model={model} />));

    const balance = () => container.querySelector("output")?.textContent;
    const status = () => container.querySelector("[data-last-action]")?.textContent;
    const click = async (label: string) => {
      const button = [...container.querySelectorAll("button")].find((item) => item.textContent === label);
      await act(async () => {
        button?.click();
        await settle();
      });
    };

    expect(balance()).toBe("10");
    expect(status()).toBe("초기화 완료");

    await click("10 입금");
    expect(balance()).toBe("20");
    expect(status()).toBe("입금 +10");

    await click("5 출금");
    expect(balance()).toBe("15");
    expect(status()).toBe("출금 -5");

    await click("20 출금");
    expect(balance()).toBe("15");
    expect(status()).toBe("잔액 부족 (20 요청 거부)");

    await click("초기화");
    expect(balance()).toBe("10");
    expect(status()).toBe("처음 잔액으로 복원");

    await act(async () => root.unmount());
    model.dispose();
  });
});
