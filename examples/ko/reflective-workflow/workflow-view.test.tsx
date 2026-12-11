// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { ReflectiveWorkflow } from "./workflow";
import { WorkflowPanel } from "./workflow-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => Promise.resolve();

async function mount() {
  const workflow = Behavon.createModel(ReflectiveWorkflow, "ORD-UI");
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () => {
    root.render(<WorkflowPanel workflow={workflow} />);
    await settle();
  });
  return {
    stage: () => container.querySelector("output")?.textContent,
    alert: () => container.querySelector("[role=alert]")?.textContent,
    stagesText: () => container.querySelector("[data-stages]")?.textContent,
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
      workflow.dispose();
    },
  };
}

describe("WorkflowPanel", () => {
  it("reflects dynamic workflow changes and rejection reasons in the UI", async () => {
    const screen = await mount();

    await screen.click("pay 진행");
    expect(screen.stage()).toBe("pay");

    await screen.click("배송 전 검수 삽입");
    expect(screen.stagesText()).toBe("order -> pay -> inspect -> ship");

    // Duplicate click shows rejection alert.
    await screen.click("배송 전 검수 삽입");
    expect(screen.alert()).toContain("duplicate-stage");

    // Ship is blocked before inspect.
    await screen.click("ship 진행");
    expect(screen.stage()).toBe("pay");

    await screen.click("inspect 진행");
    expect(screen.stage()).toBe("inspect");

    await screen.click("ship 진행");
    expect(screen.stage()).toBe("ship");

    await screen.unmount();
  });
});
