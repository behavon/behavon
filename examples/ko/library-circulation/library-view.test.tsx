// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { createLibrary } from "./library";
import { LibraryView } from "./library-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("LibraryView", () => {
  it("runs borrow, reserve, cascaded return, and Undo/Redo from the screen", async () => {
    const created = createLibrary({
      books: { b1: "컴퓨터 구조", b2: "운영체제", b3: "데이터베이스" },
      members: { A: { name: "회원 A" }, B: { name: "회원 B" }, C: { name: "회원 C" } },
    });
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(
        <LibraryView
          library={created.library}
          history={created.history}
          books={created.books}
          members={created.members}
          reservations={created.reservations}
        />,
      );
      await settle();
    });

    const run = async (action: () => void) => {
      await act(async () => {
        action();
        await settle();
      });
    };
    const selectMember = (value: string) => {
      const select = container.querySelector("select[aria-label='회원']") as HTMLSelectElement;
      select.value = value;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    };
    const clickButton = (text: string) => {
      const button = [...container.querySelectorAll("button")].find((item) => item.textContent === text);
      if (button === undefined) throw new Error(`Button not found: ${text}`);
      button.click();
    };
    const bookText = (id: string) => container.querySelector(`[data-book='${id}']`)?.textContent;
    const memberText = (id: string) => container.querySelector(`[data-member='${id}']`)?.textContent;
    const historyItems = () => [...container.querySelectorAll("ol[aria-label='작업 이력'] li")].map((item) => item.textContent);

    // A borrows b1, B and C reserve b1, then A returns b1 -> B gets assigned
    await run(() => clickButton("대출"));
    await run(() => selectMember("B"));
    await run(() => clickButton("예약"));
    await run(() => selectMember("C"));
    await run(() => clickButton("예약"));
    await run(() => selectMember("A"));
    await run(() => clickButton("반납"));

    expect(bookText("b1")).toBe("b1 컴퓨터 구조: 예약 배정 (B) · 대기열: C");
    expect(memberText("A")).toBe("회원 A (0/2): 없음");
    expect(historyItems()).toHaveLength(4);

    // Undo restores b1 to borrowed by A with queue [B, C]
    await run(() => clickButton("Undo"));
    expect(bookText("b1")).toBe("b1 컴퓨터 구조: 대출 중 (A) · 대기열: B, C");
    expect(memberText("A")).toBe("회원 A (1/2): b1");
    expect(historyItems()).toHaveLength(3);

    // Redo reapplies the cascaded return
    await run(() => clickButton("Redo"));
    expect(bookText("b1")).toBe("b1 컴퓨터 구조: 예약 배정 (B) · 대기열: C");
    expect(memberText("A")).toBe("회원 A (0/2): 없음");
    expect(historyItems()).toHaveLength(4);

    await act(async () => root.unmount());
    container.remove();
    created.dispose();
  });
});
