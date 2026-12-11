// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { BasicInspector, createInspectorDriver } from "./basic-inspector";
import { BasicInspectorView } from "./basic-inspector-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => Promise.resolve();

describe("BasicInspectorView", () => {
  it("renders recorded reasons, diffs, offline replay count, and ESLint rules", async () => {
    const driver = createInspectorDriver();
    const model = Behavon.createModel(BasicInspector, driver);
    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () => root.render(<BasicInspectorView model={model} />));

    const click = async (label: string) => {
      const button = [...container.querySelectorAll("button")].find((item) => item.textContent === label);
      await act(async () => {
        button?.click();
        await settle();
      });
    };

    expect(container.querySelector("[data-subject]")?.textContent).toBe("0 (init)");
    expect(container.querySelector("[data-eslint]")?.textContent).toContain("22");
    expect(container.querySelector("[data-eslint]")?.textContent).toContain("canonical-api");

    await click("Bump with reason (withInspectionReason)");
    await click("Re-query session (exportSession)");
    expect(container.querySelector("[data-subject]")?.textContent).toBe("1 (clicked)");
    expect(container.querySelector("[data-reasons]")?.textContent).toContain("user-click");

    await click("Record external cause (+5, recordExternalEvent)");
    await click("Re-query session (exportSession)");
    expect(container.querySelector("[data-subject]")?.textContent).toBe("6 (sync-1)");

    for (let run = 0; run < 2; run++) {
      await click("Collect and merge long-term stats");
      const rows = [...container.querySelectorAll("[data-stats] tbody tr")];
      expect(rows.map(row => [...row.children].map(cell => cell.textContent))).toEqual([
        ["A", "2", "1 ms", "(0.63, 1] ms × 2"],
        ["B", "1", "10 ms", "(6.3, 10] ms × 1"],
        ["A + B", "3", "4 ms", "(0.63, 1] ms × 2 · (6.3, 10] ms × 1"],
      ]);
    }

    await act(async () => root.unmount());
    model.dispose();
    driver.dispose();
  });

  it("shows the output diff and looked-up count of the last committed evaluation after each click", async () => {
    const driver = createInspectorDriver();
    const model = Behavon.createModel(BasicInspector, driver);
    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () => root.render(<BasicInspectorView model={model} />));

    const click = async (label: string) => {
      const button = [...container.querySelectorAll("button")].find((item) => item.textContent === label);
      await act(async () => {
        button?.click();
        await settle();
      });
    };
    const diff = () => container.querySelector("[data-diff]")?.textContent;

    await click("Bump with reason (withInspectionReason)");
    expect(container.querySelector("[data-subject]")?.textContent).toBe("1 (clicked)");
    expect(diff()).toBe('Latest output diff: count:changed(0->1), tag:changed("init"->"clicked") / Path lookup (output.count): 1 / Offline replay models: 2');
    await click("Re-query session (exportSession)");
    expect(diff()).toBe('Latest output diff: count:changed(0->1), tag:changed("init"->"clicked") / Path lookup (output.count): 1 / Offline replay models: 2');

    await click("Record external cause (+5, recordExternalEvent)");
    expect(container.querySelector("[data-subject]")?.textContent).toBe("6 (sync-1)");
    expect(diff()).toBe('Latest output diff: count:changed(1->6), tag:changed("clicked"->"sync-1") / Path lookup (output.count): 6 / Offline replay models: 2');
    await click("Re-query session (exportSession)");
    expect(diff()).toBe('Latest output diff: count:changed(1->6), tag:changed("clicked"->"sync-1") / Path lookup (output.count): 6 / Offline replay models: 2');
    await click("Re-query session (exportSession)");
    expect(diff()).toBe('Latest output diff: count:changed(1->6), tag:changed("clicked"->"sync-1") / Path lookup (output.count): 6 / Offline replay models: 2');

    await act(async () => root.unmount());
    model.dispose();
    driver.dispose();
  });
});
