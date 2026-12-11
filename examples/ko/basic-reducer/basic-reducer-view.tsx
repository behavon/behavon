import { useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { BasicReducerPort, LedgerState } from "./basic-reducer";

function formatLastAction(view: LedgerState): string {
  switch (view.lastAction) {
    case "init":
      return "초기화 완료";
    case "deposit":
      return `입금 +${view.lastAmount}`;
    case "withdraw":
      return `출금 -${view.lastAmount}`;
    case "rejected":
      return `잔액 부족 (${view.lastAmount} 요청 거부)`;
    case "reset":
      return "처음 잔액으로 복원";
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
      <output aria-label="현재 잔액" data-balance>{view.balance}</output>
      <p data-last-action>{formatLastAction(view)}</p>
      <button type="button" onClick={() => model.deposit(10)}>10 입금</button>
      <button type="button" onClick={() => model.withdraw(5)}>5 출금</button>
      <button type="button" onClick={() => model.withdraw(20)}>20 출금</button>
      <button type="button" onClick={() => model.reset()}>초기화</button>
    </section>
  );
}
