// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { BasicTransaction } from "./basic-transaction";
import { BasicTransactionView } from "./basic-transaction-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("BasicTransactionView", () => {
  it("updates balances on commit, preserves them on rollback, and steps Undo/Redo", async () => {
    const model = Behavon.createModel(BasicTransaction, 100);
    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () => root.render(<BasicTransactionView model={model} />));

    const balances = () =>
      `${container.querySelector("[data-left]")?.textContent}/${container.querySelector("[data-right]")?.textContent}`;
    const click = async (label: string) => {
      const button = [...container.querySelectorAll("button")].find((item) => item.textContent === label);
      await act(async () => {
        button?.click();
      });
    };

    expect(balances()).toBe("100/0");
    await click("Move 30 (commit)");
    expect(balances()).toBe("70/30");

    await click("Try move 200 (rollback — insufficient)");
    expect(balances()).toBe("70/30");
    expect(container.querySelector("[data-outcome]")?.textContent).toContain("rollback:200(stagedLeft=-130)");

    await click("Undo");
    expect(balances()).toBe("100/0");

    await click("Redo");
    expect(balances()).toBe("70/30");

    await act(async () => root.unmount());
    model.dispose();
  });
});
