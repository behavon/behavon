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

    await click("Enqueue A");
    await click("Enqueue B");
    expect(container.querySelector("[data-started]")?.textContent).toBe("Started factory calls: A#1");
    expect(container.querySelector("[data-queued]")?.textContent).toBe("Queued: B#2");

    await click("Resolve A");
    expect(container.querySelector("[data-completed]")?.textContent).toBe("Completed: A#1");
    expect(container.querySelector("[data-started]")?.textContent).toBe("Started factory calls: A#1, B#2");
    expect(container.querySelector("[data-queued]")?.textContent).toBe("Queued: none");

    await click("Resolve B");
    expect(container.querySelector("[data-completed]")?.textContent).toBe("Completed: A#1, B#2");
    expect(container.querySelector("[data-status]")?.textContent).toBe("fulfilled (B#2:ok)");

    await act(async () => root.unmount());
    model.dispose();
  });
});
