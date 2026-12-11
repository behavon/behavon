// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import Behavon from "behavon";
import { Original } from "./d3-originals";
import { LetterView } from "./selection-letters";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("retains a repeated exit, interrupts it on reentry and removes it after a full exit", async () => {
  vi.useFakeTimers();
  const model = Behavon.createModel(Original, "letters");
  const read = Behavon.getSnapshot(model.view);
  const host = document.createElement("div");
  const root = createRoot(host);
  const advance = (ms: number) => act(async () => { vi.advanceTimersByTime(ms); });
  const show = async (key: string) => {
    model.act(key);
    const frame = read();
    if (frame?.kind !== "letters") throw Error("Missing letters");
    await act(async () => root.render(<LetterView frame={frame} act={model.act} ko={false} />));
    return frame;
  };
  const a = () => [...host.querySelectorAll("text")].find(n => n.textContent === "A");
  try {
    const original = (await show("ABC")).rows.node();
    await advance(800);
    const glyph = a();
    expect(glyph).toBeDefined();
    await show("BCD");
    await advance(40);
    expect((await show("BCD")).exited).toBe("");
    await advance(350);
    expect(a()).toBe(glyph);
    expect(a()?.getAttribute("fill")).toBe("brown");
    expect(Number(a()?.getAttribute("y"))).toBeGreaterThan(0);
    const back = await show("ABC");
    expect(back.rows.node()).not.toBe(original);
    expect(back.entered).toBe("A");
    await advance(800);
    expect(a()).toBe(glyph);
    expect(a()?.getAttribute("y")).toBe("0");
    expect(a()?.getAttribute("fill")).toBe("green");
    await show("BCD");
    await advance(40);
    await show("BCD");
    await advance(800);
    expect(a()).toBeUndefined();
    expect((await show("ABC")).rows.node()).not.toBe(back.rows.node());
    expect(a()).not.toBe(glyph);
  } finally {
    await act(async () => root.unmount());
    model.dispose();
    vi.useRealTimers();
  }
});
