// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { BasicMachine } from "./basic-machine";
import { BasicMachineView } from "./basic-machine-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => Promise.resolve();

describe("BasicMachineView", () => {
  it("drives gate rules and renders live trace entries", async () => {
    const model = Behavon.createModel(BasicMachine, 0);
    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () => root.render(<BasicMachineView model={model} />));

    const click = async (label: string) => {
      const button = [...container.querySelectorAll("button")].find((item) => item.textContent === label);
      await act(async () => {
        button?.click();
        await settle();
      });
    };

    expect(container.querySelector("[data-gate]")?.textContent).toBe("closed");
    await click("Try open gate (apply open-gate)");
    expect(container.querySelector("[data-command]")?.textContent).toContain("apply(open-gate):stuck");

    await click("Add credit (apply)");
    await click("Add credit (apply)");
    expect(container.querySelector("[data-credits]")?.textContent).toBe("2");

    await click("Try open gate (apply open-gate)");
    expect(container.querySelector("[data-gate]")?.textContent).toBe("open");

    await click("Pass gate (apply pass)");
    expect(container.querySelector("[data-gate]")?.textContent).toBe("closed");
    expect(container.querySelector("[data-trace]")?.textContent).toContain("transition:open-gate");

    // After the pass no rule matches.
    await click("Rewrite up to 10 (rewrite)");
    expect(container.querySelector("[data-command]")?.textContent).toContain("rewrite(10):stuck(steps=0)");

    await act(async () => root.unmount());
    model.dispose();
  });

  it("applies the four rules in one rewrite after starting over", async () => {
    const model = Behavon.createModel(BasicMachine, 0);
    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () => root.render(<BasicMachineView model={model} />));
    const button = [...container.querySelectorAll("button")].find((item) => item.textContent === "Rewrite up to 10 (rewrite)");
    await act(async () => {
      button?.click();
      await settle();
    });
    expect(container.querySelector("[data-command]")?.textContent).toContain("rewrite(10):stuck(steps=4)");
    const trace = container.querySelector("[data-trace]")?.textContent ?? "";
    for (const rule of ["add-credit-0", "add-credit-1", "open-gate", "pass"]) expect(trace).toContain(`transition:${rule}`);
    await act(async () => root.unmount());
    model.dispose();
  });
});
