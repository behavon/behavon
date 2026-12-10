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
      books: { b1: "Computer Architecture", b2: "Operating Systems", b3: "Database Systems" },
      members: { A: { name: "Member A" }, B: { name: "Member B" }, C: { name: "Member C" } },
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
      const select = container.querySelector("select[aria-label='Member']") as HTMLSelectElement;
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
    const historyItems = () => [...container.querySelectorAll("ol[aria-label='History'] li")].map((item) => item.textContent);

    await run(() => clickButton("Borrow"));
    await run(() => selectMember("B"));
    await run(() => clickButton("Reserve"));
    await run(() => selectMember("C"));
    await run(() => clickButton("Reserve"));
    await run(() => selectMember("A"));
    await run(() => clickButton("Return"));

    expect(bookText("b1")).toBe("b1 Computer Architecture: Reserved (B) · Queue: C");
    expect(memberText("A")).toBe("Member A (0/2): None");
    expect(historyItems()).toHaveLength(4);

    await run(() => clickButton("Undo"));
    expect(bookText("b1")).toBe("b1 Computer Architecture: Borrowed (A) · Queue: B, C");
    expect(memberText("A")).toBe("Member A (1/2): b1");
    expect(historyItems()).toHaveLength(3);

    await run(() => clickButton("Redo"));
    expect(bookText("b1")).toBe("b1 Computer Architecture: Reserved (B) · Queue: C");
    expect(memberText("A")).toBe("Member A (0/2): None");
    expect(historyItems()).toHaveLength(4);

    await act(async () => root.unmount());
    container.remove();
    created.dispose();
  });
});
