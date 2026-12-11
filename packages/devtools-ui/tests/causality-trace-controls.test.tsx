import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import type { OperationId } from "behavon/inspector";
import { CausalityGraphPanel } from "../src/client/components/CausalityGraphPanel.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function renderPanel(rootOperationId: OperationId | null) {
  const onTraceOperation = vi.fn();
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <CausalityGraphPanel
        graph={undefined}
        rootOperationId={rootOperationId}
        direction="backward"
        viewMode="dag"
        timingCompressGaps
        selectedOperationId={null}
        models={[]}
        evaluations={[]}
        signals={[]}
        events={[]}
        onTraceOperation={onTraceOperation}
        onSelectNode={vi.fn()}
        onViewModeChange={vi.fn()}
        onTimingCompressGapsChange={vi.fn()}
        onSelectModel={vi.fn()}
      />,
    );
  });
  const button = (text: string) =>
    [...container.querySelectorAll("button")].find((b) => b.textContent?.trim() === text) as HTMLButtonElement;
  const input = container.querySelector('input[aria-label="Operation ID"]') as HTMLInputElement;
  const type = async (value: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  const click = async (text: string) => {
    await act(async () => button(text).click());
  };
  const error = () => container.querySelector('[data-testid="trace-error"]');
  const dispose = async () => {
    await act(async () => root.unmount());
    container.remove();
  };
  return { onTraceOperation, button, input, type, click, error, dispose };
}

describe("REVIEW-154: causality trace controls", () => {
  it("disables Backward and Forward, without an active mark, while there is no root operation", async () => {
    const panel = await renderPanel(null);
    for (const text of ["Backward — Why?", "Forward — Impact"]) {
      expect(panel.button(text).disabled).toBe(true);
      expect(panel.button(text).classList.contains("active")).toBe(false);
    }
    await panel.dispose();
  });

  it("enables both and marks the current direction when a root operation exists", async () => {
    const panel = await renderPanel(8 as OperationId);
    expect(panel.button("Backward — Why?").disabled).toBe(false);
    expect(panel.button("Backward — Why?").classList.contains("active")).toBe(true);
    expect(panel.button("Forward — Impact").disabled).toBe(false);
    await panel.click("Forward — Impact");
    expect(panel.onTraceOperation).toHaveBeenCalledWith(8, "forward");
    await panel.dispose();
  });

  it("traces a positive integer, with or without a leading #", async () => {
    const panel = await renderPanel(null);
    for (const [text, id] of [["12", 12], [" #7 ", 7]] as const) {
      await panel.type(text);
      await panel.click("Trace");
      expect(panel.onTraceOperation).toHaveBeenLastCalledWith(id, "backward");
      expect(panel.error()).toBeNull();
    }
    await panel.dispose();
  });

  it.each(["", "  ", "0", "-3", "1.5", "1e3", "0x10", "abc", "12abc", "9007199254740993"])(
    "rejects %j with a message next to the input and does not trace",
    async (text) => {
      const panel = await renderPanel(null);
      await panel.type(text);
      await panel.click("Trace");
      expect(panel.onTraceOperation).not.toHaveBeenCalled();
      expect(panel.error()?.getAttribute("role")).toBe("alert");
      expect(panel.error()?.textContent).toBe("Enter an operation ID: a positive whole number such as 12.");
      expect(panel.input.getAttribute("aria-invalid")).toBe("true");
      await panel.type("5");
      expect(panel.error()).toBeNull();
      expect(panel.input.getAttribute("aria-invalid")).toBeNull();
      await panel.dispose();
    },
  );
});
