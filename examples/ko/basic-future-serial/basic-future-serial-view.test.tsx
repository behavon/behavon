// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { BasicFutureSerial, createManualSerialDriver } from "./basic-future-serial";
import { BasicFutureSerialView } from "./basic-future-serial-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("BasicFutureSerialView", () => {
  it("shows queued vs started vs completed runs as A and B progress sequentially", async () => {
    const driver = createManualSerialDriver();
    const model = Behavon.createModel(BasicFutureSerial, driver);
    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () => root.render(<BasicFutureSerialView model={model} />));

    const click = async (label: string) => {
      const button = [...container.querySelectorAll("button")].find((item) => item.textContent === label);
      await act(async () => {
        button?.click();
        await settle();
      });
    };

    await click("A 추가");
    await click("B 추가");
    expect(container.querySelector("[data-started]")?.textContent).toBe("시작된 factory 호출(started): A#1");
    expect(container.querySelector("[data-queued]")?.textContent).toBe("대기 중(queued): B#2");

    await click("A 완료");
    expect(container.querySelector("[data-completed]")?.textContent).toBe("완료됨(completed): A#1");
    expect(container.querySelector("[data-started]")?.textContent).toBe("시작된 factory 호출(started): A#1, B#2");
    expect(container.querySelector("[data-queued]")?.textContent).toBe("대기 중(queued): 없음");

    await click("B 완료");
    expect(container.querySelector("[data-completed]")?.textContent).toBe("완료됨(completed): A#1, B#2");
    expect(container.querySelector("[data-status]")?.textContent).toBe("fulfilled (B#2:ok)");

    await act(async () => root.unmount());
    model.dispose();
  });
});
