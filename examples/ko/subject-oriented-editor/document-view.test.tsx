// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { createFullDocument } from "./document";
import { DocumentEditorPanel } from "./document-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => Promise.resolve();

async function mount() {
  const { doc, dispose } = createFullDocument("ui-doc", "Hello");
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () => {
    root.render(<DocumentEditorPanel doc={doc} />);
    await settle();
  });
  return {
    text: (sel: string) => container.querySelector(sel)?.textContent,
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
      dispose();
    },
  };
}

describe("DocumentEditorPanel", () => {
  it("composes editing, versioning, and read-only override through the weaving model", async () => {
    const screen = await mount();

    expect(screen.text("[data-content]")).toBe("Hello");
    expect(screen.text("[data-version]")).toBe("v1");

    await screen.click("내용 추가");
    await screen.click("저장");
    expect(screen.text("[data-content]")).toBe("Hello!");
    expect(screen.text("[data-version]")).toBe("v2");

    await screen.click("읽기 전용 잠금");
    await screen.click("내용 추가");
    expect(screen.text("[data-content]")).toBe("Hello!");
    expect(screen.text("[data-blocked]")).toContain("edit");

    await screen.click("잠금 해제");
    await screen.click("v1 복원");
    expect(screen.text("[data-content]")).toBe("Hello");
    expect(screen.text("[data-version]")).toBe("v3");

    await screen.unmount();
  });
});
