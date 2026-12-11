// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { BasicResourceDemo, createManualResourceHarness } from "./basic-resource";
import { BasicResourceView } from "./basic-resource-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("BasicResourceView", () => {
  it("steps through opening, action draining on close, and superseding on abort", async () => {
    const harness = createManualResourceHarness();
    const demo = Behavon.createModel(BasicResourceDemo, harness);
    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () => root.render(<BasicResourceView resourceDemo={demo} />));

    const field = (name: string) => container.querySelector(`[data-field="${name}"]`)?.textContent;
    const click = async (label: string) => {
      const button = [...container.querySelectorAll("button")].find(
        (item) => item.textContent?.trim() === label,
      );
      await act(async () => {
        button?.click();
        await settle();
      });
    };

    expect(field("phase")).toBe("closed");
    expect(field("closed-by")).toBe("initial");

    await click("Start open");
    expect(field("phase")).toBe("opening");
    await click("Finish open");
    expect(field("phase")).toBe("open");

    await click("Start action");
    expect(field("action-outcome")).toBe("running");
    await click("Graceful close");
    expect(field("phase")).toBe("closing");

    await click("Finish action");
    expect(field("action-outcome")).toBe("resolved");
    await click("Finish close");
    expect(field("phase")).toBe("closed");
    expect(field("closed-by")).toBe("close");

    await click("Start open");
    await click("Finish open");
    await click("Start action");
    await click("Force abort");
    expect(field("phase")).toBe("closed");
    expect(field("closed-by")).toBe("abort");
    expect(field("action-outcome")).toBe("superseded");
    expect(field("action-detail")).toBe("ResourceActionSupersededError");

    await act(async () => root.unmount());
    demo.dispose();
  });
});
