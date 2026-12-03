// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { Turnstile } from "./turnstile";
import { TurnstileView } from "./turnstile-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("TurnstileView", () => {
  it("shows the lock, the counts, and what happened to the latest input", async () => {
    const turnstile = Behavon.createModel(Turnstile, undefined);
    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () => {
      root.render(<TurnstileView turnstile={turnstile} />);
      await settle();
    });
    const lock = () => container.querySelector("output")?.textContent;
    const counts = () => container.querySelector("p")?.textContent;
    const latest = () => container.querySelector("[role='status']")?.textContent;
    const click = async (label: string) => {
      const button = [...container.querySelectorAll("button")].find((item) => item.textContent === label);
      await act(async () => {
        button?.click();
        await settle();
      });
    };

    expect(lock()).toBe("잠김");
    expect(latest()).toBeUndefined();
    await click("밀기");
    expect(lock()).toBe("잠김");
    expect(counts()).toBe("통과 0명, 돌려준 동전 0개");
    expect(latest()).toBe("1번째 입력: 잠겨 있어 지나가지 못했습니다");

    await click("동전 넣기");
    expect(lock()).toBe("열림");
    expect(latest()).toBe("2번째 입력: 동전을 받아 열렸습니다");
    await click("밀기");
    expect(lock()).toBe("잠김");
    expect(counts()).toBe("통과 1명, 돌려준 동전 0개");
    expect(latest()).toBe("3번째 입력: 한 사람이 지나가고 다시 잠겼습니다");

    await click("동전 넣기");
    await click("동전 넣기");
    expect(lock()).toBe("열림");
    expect(counts()).toBe("통과 1명, 돌려준 동전 1개");
    expect(latest()).toBe("5번째 입력: 이미 열려 있어 동전을 돌려주었습니다");

    await act(async () => root.unmount());
    turnstile.dispose();
  });
});
