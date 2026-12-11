import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { ValueTreeView } from "../src/client/components/ValueTreeView.js";

async function render(value: unknown): Promise<{ readonly container: HTMLElement; readonly unmount: () => void }> {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<ValueTreeView value={value} label="items" path="hooks[0].value" defaultExpandDepth={1} />);
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

describe("ValueTreeView TypedArray values", () => {
  it("shows the element type, the length, each element, and how many elements were left out", async () => {
    const view = await render({
      __behavonInspect__: "TypedArray",
      type: "Float32Array",
      length: 5,
      items: [0.5, 1.5],
      truncated: true,
    });
    try {
      const text = view.container.textContent ?? "";
      expect(text).toContain("Float32Array(5)");
      expect(text).toContain("0: 0.5");
      expect(text).toContain("1: 1.5");
      expect(text).toContain("… +3 more");
    } finally {
      view.unmount();
    }
  });

  it("shows the type and length when the depth limit left out every element", async () => {
    const view = await render({ __behavonInspect__: "TypedArray", type: "Uint8Array", length: 4, truncated: true });
    try {
      expect(view.container.textContent).toContain("Uint8Array(4) […]");
    } finally {
      view.unmount();
    }
  });
});

describe("ValueTreeView plain array header", () => {
  async function headerOf(value: unknown): Promise<string> {
    const view = await render(value);
    try {
      return view.container.querySelector(".vt-toggle .vt-meta")?.textContent ?? "";
    } finally {
      view.unmount();
    }
  }

  it("counts the elements the entry limit left out and not the marker that stands for them", async () => {
    const kept = Array.from({ length: 100 }, (_, index) => index);
    expect(await headerOf([...kept, { __behavonInspect__: "Truncated", remaining: 50 }])).toBe("Array(150)");
    expect(await headerOf([{ __behavonInspect__: "Truncated", remaining: 7 }])).toBe("Array(7)");
    expect(await headerOf([1, 2, 3])).toBe("Array(3)");
  });
});
