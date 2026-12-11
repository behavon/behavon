// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { createTransfer } from "./basic-transaction-atomic";
import { AtomicTransferView } from "./basic-transaction-atomic-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("shows both balances and the outer outcome after each transfer", async () => {
  const model = createTransfer();
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () => root.render(<AtomicTransferView model={model} />));
  const [move, reject] = container.querySelectorAll("button");
  const balances = () => [...container.querySelectorAll("output")].map((item) => item.textContent);
  expect(balances()).toEqual(["100", "0"]);
  await act(async () => move.click());
  expect(balances()).toEqual(["70", "30"]);
  expect(container.querySelector("[role=status]")?.textContent).toBe("Committed");
  await act(async () => reject.click());
  expect(balances()).toEqual(["70", "30"]);
  expect(container.querySelector("[role=status]")?.textContent).toBe("Rolled back");
  await act(async () => root.unmount());
  model.dispose();
});
