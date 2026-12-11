// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { BasicMutable } from "./basic-mutable";
import { BasicMutableScreen } from "./basic-mutable-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => Promise.resolve();

describe("BasicMutableScreen", () => {
  it("stays silent while recording to useMutable and reveals buffered entries on flush", async () => {
    const model = Behavon.createModel(BasicMutable, undefined);
    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () => root.render(<BasicMutableScreen model={model} />));

    const flushCount = () => container.querySelector("output")?.textContent;
    const entries = () => [...container.querySelectorAll("li")].map((li) => li.textContent);
    const click = async (label: string) => {
      const button = [...container.querySelectorAll("button")].find((item) => item.textContent === label);
      await act(async () => {
        button?.click();
        await settle();
      });
    };

    expect(flushCount()).toBe("0");
    expect(entries()).toEqual([]);

    await click("Record to buffer (no re-eval)");
    await click("Record to buffer (no re-eval)");
    expect(flushCount()).toBe("0");
    expect(entries()).toEqual([]);

    await click("Flush to screen (re-eval)");
    expect(flushCount()).toBe("1");
    expect(entries()).toEqual(["#1:event", "#2:event"]);

    await click("Reset");
    expect(flushCount()).toBe("0");
    expect(entries()).toEqual([]);

    await act(async () => root.unmount());
    model.dispose();
  });
});
