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
    const groupTitles = () => [...container.querySelectorAll("table[aria-label='그룹'] tbody th")].map((item) => item.textContent);
    const cellRows = () => container.querySelectorAll("table[aria-label='셀'] tbody tr").length;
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
    expect(status()).toBe("다시 더한 행: 없음");
    expect(button("이름 바꾸기").disabled).toBe(true);

    // 1. 1행 1열을 누르면 1행 합계와 전체가 1이 되고, 다시 더한 행은 1행만입니다.
    await run(() => control<HTMLButtonElement>("1행 1열").click());
    expect(control("1행 1열").textContent).toBe("1");
    expect(control("1행 합계").textContent).toBe("1");
    expect(control("전체 합계").textContent).toBe("1");
    expect(status()).toBe("다시 더한 행: 1행");

    // 2. 2행의 이름을 바꿉니다. 다시 더한 행은 그대로입니다.
    await run(() => type("이름", "매출"));
    await run(() => pick("행", "1"));
    await run(() => button("이름 바꾸기").click());
    expect(groupTitles()).toEqual(["A", "매출"]);
    expect(status()).toBe("다시 더한 행: 1행");

    // 3. 그룹을 더하면 두 표에 3행이 생기고, 다시 더한 행은 3행입니다.
    await run(() => type("이름", "비용"));
    await run(() => button("그룹 추가").click());
    expect(groupTitles()).toEqual(["A", "매출", "비용"]);
    expect(cellRows()).toBe(3);
    expect(control("3행 합계").textContent).toBe("0");
    expect(status()).toBe("다시 더한 행: 3행");

    await act(async () => root.unmount());
    container.remove();
    grid.dispose();
  });
});
