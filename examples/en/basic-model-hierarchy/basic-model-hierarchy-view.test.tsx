// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { createPriceCalculator } from "./basic-model-hierarchy";
import { BasicModelHierarchyView } from "./basic-model-hierarchy-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => Promise.resolve();

describe("BasicModelHierarchyView", () => {
  it("updates parent and child views as inputs and outputs flow across useModel", async () => {
    const pair = createPriceCalculator(10);
    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () =>
      root.render(<BasicModelHierarchyView calculator={pair.calculator} taxRate={pair.taxRate} />),
    );

    const field = (name: string) => container.querySelector(`[data-field="${name}"]`)?.textContent;
    const click = async (label: string) => {
      const button = [...container.querySelectorAll("button")].find((item) => item.textContent === label);
      await act(async () => {
        button?.click();
        await settle();
      });
    };

    expect(field("total-price")).toBe("110");
    await click("Base rate 20%");
    expect(field("base-rate")).toBe("20");
    expect(field("total-price")).toBe("120");
    await click("Surcharge +1%");
    expect(field("surcharge")).toBe("1");
    expect(field("effective-rate")).toBe("21");
    expect(field("total-price")).toBe("121");
    await click("Base price +50");
    expect(field("base-price")).toBe("150");
    expect(field("total-price")).toBe("181.5");

    await act(async () => root.unmount());
    pair.dispose();
  });
});
