// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { BasicMemo } from "./basic-memo";
import { BasicMemoScreen } from "./basic-memo-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => Promise.resolve();

describe("BasicMemoScreen", () => {
  it("recomputes matches only when query changes, not when unrelated state changes", async () => {
    const model = Behavon.createModel(BasicMemo, ["apple", "apricot", "berry"]);
    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () => {
      root.render(<BasicMemoScreen model={model} />);
      await settle();
    });

    const revisions = () => container.querySelector("output")?.textContent;
    const noteText = () => container.querySelector("[data-note-count]")?.textContent;
    const items = () => [...container.querySelectorAll("li")].map((li) => li.textContent);
    const click = async (label: string) => {
      const button = [...container.querySelectorAll("button")].find((item) => item.textContent === label);
      await act(async () => {
        button?.click();
        await settle();
      });
    };

    expect(revisions()).toBe("1");
    expect(items()).toEqual(["apple", "apricot", "berry"]);

    await click("Change unrelated state");
    expect(noteText()).toBe("Unrelated clicks: 1");
    expect(revisions()).toBe("1");

    await click("Filter 'ap'");
    expect(items()).toEqual(["apple", "apricot"]);
    expect(revisions()).toBe("2");

    await click("Filter 'be'");
    expect(items()).toEqual(["berry"]);
    expect(revisions()).toBe("3");

    await click("Reset");
    expect(items()).toEqual(["apple", "apricot", "berry"]);
    expect(revisions()).toBe("4");

    await act(async () => root.unmount());
    model.dispose();
  });
});
