// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import Behavon, { term } from "behavon";
import { RuleCompilerModel } from "./compiler";
import { RuleCompilerPanel } from "./compiler-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => Promise.resolve();

async function mount() {
  const compiler = Behavon.createModel(RuleCompilerModel, term("g", 42));
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () => {
    root.render(<RuleCompilerPanel compiler={compiler} />);
    await settle();
  });
  return {
    target: () => container.querySelector("[data-target]")?.textContent,
    rules: () => container.querySelector("[data-rules]")?.textContent,
    outcome: () => container.querySelector("[data-outcome]")?.textContent,
    alert: () => container.querySelector("[role=alert]")?.textContent,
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
      compiler.dispose();
    },
  };
}

describe("RuleCompilerPanel (en)", () => {
  it("compiles a reversed rule, steps the target, and surfaces rejections", async () => {
    const screen = await mount();
    expect(screen.target()).toBe("g(42)");
    expect(screen.rules()).toBe("(none)");
    expect(screen.outcome()).toBe("Nothing compiled yet.");

    await screen.click("Reverse f(X) → g(X)");
    expect(screen.rules()).toBe("undo");
    expect(screen.outcome()).toContain("installed");

    await screen.click("Step the target");
    expect(screen.target()).toBe("f(42)");

    await screen.click("Reverse f(X, Y) → g(X)");
    expect(screen.alert()).toBe("rejected: unbound-reversed-variable");

    await screen.unmount();
  });
});
