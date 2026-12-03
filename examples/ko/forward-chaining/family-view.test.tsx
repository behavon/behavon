// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { Family } from "./family";
import { FamilyView } from "./family-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("FamilyView", () => {
  it("lists the given facts and the ancestors derived from them", async () => {
    const family = Behavon.createModel(Family, [["tom", "bob"], ["bob", "ann"], ["ann", "joe"]]);
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(<FamilyView family={family} />);
      await settle();
    });
    const items = (selector: string) => [...container.querySelectorAll(`${selector} li`)].map((item) => item.textContent);
    const button = (label: string) =>
      [...container.querySelectorAll("button")].find((item) => item.textContent === label) as HTMLButtonElement;
    const run = async (action: () => void) => {
      await act(async () => {
        action();
        await settle();
      });
    };
    const type = (label: string, value: string) => {
      const field = container.querySelector(`input[aria-label='${label}']`) as HTMLInputElement;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field, value);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    };
    const add = "사실 추가";
    const infer = "추론";

    expect(items("[data-given]")).toEqual(["parent(ann, joe)", "parent(bob, ann)", "parent(tom, bob)"]);
    expect(items("[data-derived]")).toEqual([]);
    expect(button(add).disabled).toBe(true);

    await run(() => button(infer).click());
    const six = [
      "ancestor(ann, joe)",
      "ancestor(bob, ann)",
      "ancestor(bob, joe)",
      "ancestor(tom, ann)",
      "ancestor(tom, bob)",
      "ancestor(tom, joe)",
    ];
    expect(items("[data-derived]")).toEqual(six);
    await run(() => button(infer).click());
    expect(items("[data-derived]")).toEqual(six);

    await run(() => type("부모", "joe"));
    await run(() => type("자식", " kim "));
    await run(() => button(add).click());
    expect(items("[data-given]")).toContain("parent(joe, kim)");
    await run(() => button(infer).click());
    expect(items("[data-derived]")).toEqual([
      ...six,
      "ancestor(ann, kim)",
      "ancestor(bob, kim)",
      "ancestor(joe, kim)",
      "ancestor(tom, kim)",
    ].sort());

    // A fact that is already there cannot be added again.
    await run(() => type("부모", "tom"));
    await run(() => type("자식", "bob"));
    expect(button(add).disabled).toBe(true);
    expect(container.querySelector("[role='status']")?.textContent).toBe("이미 있는 사실입니다");

    await act(async () => root.unmount());
    container.remove();
    family.dispose();
  });
});
