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

describe("StoryDesignerPanel", () => {
  it("disables incompatible choices and shows auto-forced method", async () => {
    const screen = await mount();

    await screen.click("탈출");
    expect(screen.button("대결")?.disabled).toBe(true);
    expect(screen.button("잠입")?.disabled).toBe(false);

    await screen.click("진실 공개");
    expect(screen.button("협상 [자동 확정]")).toBeDefined();
    expect(screen.button("잠입")?.disabled).toBe(true);

    // Clearing ending re-enables stealth.
    await screen.click("진실 공개 [선택]");
    expect(screen.button("잠입")?.disabled).toBe(false);

    // Switching to tragic mode forces ending=revealed reflectively.
    await screen.click("비극적 서사");
    expect(screen.button("진실 공개 [자동 확정]")).toBeDefined();
    expect(screen.button("협상 [자동 확정]")).toBeDefined();

    await screen.unmount();
  });
});
