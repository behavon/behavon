import { useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { BasicReducerPort, LedgerState } from "./basic-reducer";

function formatLastAction(view: LedgerState): string {
  switch (view.lastAction) {
    case "init":
      return "Initialized";
    case "deposit":
      return `Deposit +${view.lastAmount}`;
    case "withdraw":
      return `Withdraw -${view.lastAmount}`;
    case "rejected":
      return `Insufficient balance (rejected ${view.lastAmount})`;
    case "reset":
      return "Reset to starting balance";
  }
}

export function BasicReducerScreen({ model }: { readonly model: TypedModelRef<BasicReducerPort> }) {
  const view = useSyncExternalStore(
    Behavon.subscribe(model.view),
    Behavon.getSnapshot(model.view),
  );
  if (view === undefined) return null;
  return (
    <section>
      <output aria-label="Current balance" data-balance>{view.balance}</output>
      <p data-last-action>{formatLastAction(view)}</p>
      <button type="button" onClick={() => model.deposit(10)}>Deposit 10</button>
      <button type="button" onClick={() => model.withdraw(5)}>Withdraw 5</button>
      <button type="button" onClick={() => model.withdraw(20)}>Withdraw 20</button>
      <button type="button" onClick={() => model.reset()}>Reset</button>
    </section>
  );
}
