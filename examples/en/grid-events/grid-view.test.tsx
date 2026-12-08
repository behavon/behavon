// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { createGrid } from "./wiring";
import { GridView } from "./grid-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("GridView", () => {
  it("adds a group, adds cells, and lists only the sums that changed", async () => {
    const grid = createGrid(["A", "B"]);
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(<GridView cells={grid.cells} groups={grid.groups} />);
      await settle();
    });
    const run = async (action: () => void) => {
      await act(async () => {
        action();
        await settle();
      });
    };
    const control = <T extends Element>(label: string) => container.querySelector(`[aria-label='${label}']`) as T;
    const button = (label: string) =>
      [...container.querySelectorAll("button")].find((item) => item.textContent === label) as HTMLButtonElement;
    const groupTitles = () => [...container.querySelectorAll("table[aria-label='Groups'] tbody th")].map((item) => item.textContent);
    const cellRows = () => container.querySelectorAll("table[aria-label='Cells'] tbody tr").length;
    const received = () => [...container.querySelectorAll("ul[aria-label='Notices received'] li")].map((item) => item.textContent);
    const type = (label: string, value: string) => {
      const field = control<HTMLInputElement>(label);
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field, value);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    };

    expect(groupTitles()).toEqual(["A", "B"]);
    expect(cellRows()).toBe(2);
    expect(received()).toEqual([]);
    expect(button("Add group").disabled).toBe(true);

    // 1. Adding a group gives the cell table a third row too.
    await run(() => type("Name", "C"));
    await run(() => button("Add group").click());
    expect(groupTitles()).toEqual(["A", "B", "C"]);
    expect(cellRows()).toBe(3);

    // 2. Clicking row 3 column 2 twice stacks two notices and makes the sum of C 2.
    await run(() => control<HTMLButtonElement>("Row 3 column 2").click());
    await run(() => control<HTMLButtonElement>("Row 3 column 2").click());
    expect(control("Row 3 column 2").textContent).toBe("2");
    expect(received()).toEqual(["Row 3 sum 1", "Row 3 sum 2"]);
    expect(control("Row 3 sum").textContent).toBe("2");

    // 3. One more group keeps its sum at 0, so no notice is added.
    await run(() => type("Name", "D"));
    await run(() => button("Add group").click());
    expect(groupTitles()).toEqual(["A", "B", "C", "D"]);
    expect(cellRows()).toBe(4);
    expect(received()).toEqual(["Row 3 sum 1", "Row 3 sum 2"]);

    await act(async () => root.unmount());
    container.remove();
    grid.dispose();
  });
});
