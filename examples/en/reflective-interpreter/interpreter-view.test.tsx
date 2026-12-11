// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { InterpreterDemo } from "./interpreter";
import { InterpreterPanel } from "./interpreter-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => Promise.resolve();

async function mount() {
  const demo = Behavon.createModel(InterpreterDemo, undefined);
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () => {
    root.render(<InterpreterPanel demo={demo} />);
    await settle();
  });
  return {
    text: () => container.textContent ?? "",
    status: () => container.querySelector("output")?.textContent,
    termText: () => container.querySelector("[data-term]")?.textContent,
    trace: () => [...container.querySelectorAll("[data-trace] li")].map((li) => li.textContent),
    async click(label: string) {
      const btn = [...container.querySelectorAll("button")].find((b) => b.textContent === label);
      expect(btn, label).toBeDefined();
      await act(async () => {
        btn?.click();
        await settle();
      });
    },
    async unmount() {
      await act(async () => root.unmount());
      demo.dispose();
    },
  };
}

describe("InterpreterPanel (en)", () => {
  it("runs the interpreter with fuel 10 and fuel 1 and renders the trace", async () => {
    const screen = await mount();
    expect(screen.text()).toContain("Not run yet.");

    await screen.click("Run with fuel 10");
    expect(screen.status()).toBe("stuck");
    expect(screen.termText()).toBe("wrap(same(k), diff(x, y))");
    expect(screen.trace()).toEqual(["dup @ [0]", "other @ [1]"]);

    await screen.click("Run with fuel 1");
    expect(screen.status()).toBe("limit");
    expect(screen.termText()).toBe("wrap(same(k), pair(x, y))");
    expect(screen.trace()).toEqual(["dup @ [0]"]);

    await screen.unmount();
  });
});
