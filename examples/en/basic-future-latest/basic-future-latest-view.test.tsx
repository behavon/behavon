// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { BasicFutureLatest, createManualFutureDriver } from "./basic-future-latest";
import { BasicFutureLatestView } from "./basic-future-latest-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("BasicFutureLatestView", () => {
  it("controls completion order and displays superseded cancellation and late rejections", async () => {
    const driver = createManualFutureDriver();
    const model = Behavon.createModel(BasicFutureLatest, driver);
    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () => root.render(<BasicFutureLatestView model={model} />));

    const snapshotText = () => container.querySelector("[data-snapshot]")?.textContent;
    const click = async (label: string) => {
      const button = [...container.querySelectorAll("button")].find((item) => item.textContent === label);
      await act(async () => {
        button?.click();
        await settle();
      });
    };

    expect(snapshotText()).toBe("idle");
    await click("Request A");
    expect(snapshotText()).toBe("pending");

    await click("Request B");
    expect(container.querySelector("[data-runs]")?.textContent).toContain("A#1: aborted / signal.aborted=true (superseded)");

    await click("Resolve B");
    expect(snapshotText()).toBe("fulfilled (B#2)");

    await click("Resolve A");
    expect(snapshotText()).toBe("fulfilled (B#2)");

    await click("Request A");
    await click("Request B");
    await click("Reject cancelled run late");
    expect(container.querySelector("[data-diagnostics]")?.textContent).toContain("late-rejection:A(superseded)");

    await act(async () => root.unmount());
    model.dispose();
  });
});
