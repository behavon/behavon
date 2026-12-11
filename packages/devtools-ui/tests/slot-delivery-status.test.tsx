import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import type { SignalInvocationRecord, SlotDeliveryRecord } from "behavon/inspector";
import { SignalsTransactionsPanel } from "../src/client/components/SignalsTransactionsPanel.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function delivery(operationId: number, status: SlotDeliveryRecord["status"]): SlotDeliveryRecord {
  return {
    kind: "slot",
    operationId,
    modelId: 2,
    slot: "restore",
    delivery: "connected",
    connectionId: 1,
    args: [],
    status,
    nestedSignals: [],
  };
}

describe("SignalsTransactionsPanel Slot delivery status", () => {
  it("marks an in-progress delivery as in progress, a thrown one as an error, and a completed one as committed", async () => {
    const signals: readonly SignalInvocationRecord[] = [
      {
        operationId: 50,
        modelId: 1,
        signal: "cancel",
        timestamp: 1000,
        args: [],
        status: "in-progress",
        deliveries: [delivery(51, "in-progress"), delivery(52, "thrown"), delivery(53, "completed")],
        nestedSignals: [],
      },
    ];
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(
        <SignalsTransactionsPanel
          subTab="signals"
          signals={signals}
          transactions={[]}
          onSubTabChange={vi.fn()}
          onSelectModel={vi.fn()}
          onTraceOperation={vi.fn()}
        />,
      );
    });
    try {
      const pills = [...container.querySelectorAll(".slot-delivery-node .outcome-pill")].map(
        (pill) => `${pill.className} | ${pill.textContent}`,
      );
      expect(pills).toEqual([
        "outcome-pill outcome-in-progress | in-progress",
        "outcome-pill outcome-error | thrown",
        "outcome-pill outcome-commit | completed",
      ]);
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
  });
});
