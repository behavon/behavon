// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { StoryDesigner } from "./story";
import { StoryDesignerPanel } from "./story-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => Promise.resolve();

async function mount() {
  const designer = Behavon.createModel(StoryDesigner, undefined);
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () => {
    root.render(<StoryDesignerPanel designer={designer} />);
    await settle();
  });
  return {
    button(label: string) {
      return [...container.querySelectorAll("button")].find((item) => item.textContent === label);
    },
    async click(label: string) {
      const target = this.button(label);
      expect(target, label).toBeDefined();
      await act(async () => {
        target?.click();
        await settle();
      });
    },
    async unmount() {
      await act(async () => root.unmount());
      designer.dispose();
    },
  };
}

describe("StoryDesignerPanel (en)", () => {
  it("disables incompatible choices and shows auto-forced method", async () => {
    const screen = await mount();

    await screen.click("Escape");
    expect(screen.button("Confront")?.disabled).toBe(true);
    expect(screen.button("Stealth")?.disabled).toBe(false);

    await screen.click("Revealed");
    expect(screen.button("Bargain [forced]")).toBeDefined();
    expect(screen.button("Stealth")?.disabled).toBe(true);

    await screen.click("Revealed [selected]");
    expect(screen.button("Stealth")?.disabled).toBe(false);

    await screen.click("Tragic");
    expect(screen.button("Revealed [forced]")).toBeDefined();
    expect(screen.button("Bargain [forced]")).toBeDefined();

    await screen.unmount();
  });
});
