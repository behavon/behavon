// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { UnsafeFloatBuffer } from "./basic-array-unsafe";
import { BasicArrayUnsafeView } from "./basic-array-unsafe-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => Promise.resolve();

describe("BasicArrayUnsafeView", () => {
  it("shows marked Float32Array edits and skips re-publishing when unmarked", async () => {
    const buffer = Behavon.createModel(UnsafeFloatBuffer, undefined);
    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () => root.render(<BasicArrayUnsafeView buffer={buffer} />));

    const field = (name: string) => container.querySelector(`[data-field="${name}"]`)?.textContent;
    const click = async (label: string) => {
      const button = [...container.querySelectorAll("button")].find(
        (item) => item.textContent?.trim() === label,
      );
      await act(async () => {
        button?.click();
        await settle();
      });
    };

    expect(field("samples")).toBe("[10, 20, 30, 40]");
    expect(field("publish-count")).toBe("1");

    await click("Slot 1 +5 (mark)");
    expect(field("samples")).toBe("[10, 25, 30, 40]");
    expect(field("dirty-indices")).toBe("[1]");
    expect(field("publish-count")).toBe("2");

    await click("Restore slot 1 & unmark");
    expect(field("samples")).toBe("[10, 25, 30, 40]");
    expect(field("publish-count")).toBe("2");

    await click("Slot 3 +10 (mark)");
    expect(field("samples")).toBe("[10, 25, 30, 50]");
    expect(field("dirty-indices")).toBe("[3]");
    expect(field("publish-count")).toBe("3");

    await act(async () => root.unmount());
    buffer.dispose();
  });
});
