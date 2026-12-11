// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { BasicArrayGrid } from "./basic-array-state";
import { BasicArrayStateView } from "./basic-array-state-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => Promise.resolve();

describe("BasicArrayStateView", () => {
  it("renders grid cells and dirty metadata as actions run", async () => {
    const gridModel = Behavon.createModel(BasicArrayGrid, undefined);
    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () => root.render(<BasicArrayStateView gridModel={gridModel} />));

    const field = (name: string) => container.querySelector(`[data-field="${name}"]`)?.textContent;
    const cell = (r: number, c: number) =>
      container.querySelector(`[data-cell="${r}-${c}"]`)?.textContent;
    const click = async (label: string) => {
      const button = [...container.querySelectorAll("button")].find((item) => item.textContent === label);
      await act(async () => {
        button?.click();
        await settle();
      });
    };

    expect(cell(0, 1)).toBe("2");
    expect(field("dirty-rows")).toBe("[0, 1]");

    await click("(0, 1) +1");
    expect(cell(0, 1)).toBe("3");
    expect(field("dirty-rows")).toBe("[0]");
    expect(field("dirty-cells")).toBe("(0,1)");
    expect(field("length-changed")).toBe("false");

    await click("Append row");
    expect(cell(2, 0)).toBe("7");
    expect(field("dirty-rows")).toBe("[2]");
    expect(field("length-changed")).toBe("true");

    await click("Touch note");
    expect(field("is-empty")).toBe("true");
    expect(field("dirty-rows")).toBe("[]");
    expect(field("note-count")).toBe("1");

    await act(async () => root.unmount());
    gridModel.dispose();
  });
});
