// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { createGrid } from "./grid";
import { GridView } from "./grid-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("GridView", () => {
  it("adds a cell, renames a group, and adds a group", async () => {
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
    const status = () => container.querySelector("[role='status']")?.textContent;
    const type = (label: string, value: string) => {
      const field = control<HTMLInputElement>(label);
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field, value);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    };
    const pick = (label: string, value: string) => {
      const field = control<HTMLSelectElement>(label);
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(field, value);
      field.dispatchEvent(new Event("change", { bubbles: true }));
    };

    expect(groupTitles()).toEqual(["A", "B"]);
    expect(cellRows()).toBe(2);
    expect(status()).toBe("Rows added again: none");
    expect(button("Rename").disabled).toBe(true);

    // 1. Clicking row 1 column 1 makes the row 1 sum and the total 1; only row 1 was added again.
    await run(() => control<HTMLButtonElement>("Row 1 column 1").click());
    expect(control("Row 1 column 1").textContent).toBe("1");
    expect(control("Row 1 sum").textContent).toBe("1");
    expect(control("Total sum").textContent).toBe("1");
    expect(status()).toBe("Rows added again: row 1");

    // 2. Renaming row 2 leaves the rows added again as they were.
    await run(() => type("Name", "Sales"));
    await run(() => pick("Row", "1"));
    await run(() => button("Rename").click());
    expect(groupTitles()).toEqual(["A", "Sales"]);
    expect(status()).toBe("Rows added again: row 1");

    // 3. Adding a group gives both tables a third row, and row 3 was added again.
    await run(() => type("Name", "Costs"));
    await run(() => button("Add group").click());
    expect(groupTitles()).toEqual(["A", "Sales", "Costs"]);
    expect(cellRows()).toBe(3);
    expect(control("Row 3 sum").textContent).toBe("0");
    expect(status()).toBe("Rows added again: row 3");

    await act(async () => root.unmount());
    container.remove();
    grid.dispose();
  });
});
