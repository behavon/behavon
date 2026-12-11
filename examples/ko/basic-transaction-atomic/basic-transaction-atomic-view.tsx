import { useState, useSyncExternalStore } from "react";
import Behavon from "behavon";
import type { createTransfer } from "./basic-transaction-atomic";

export function AtomicTransferView({ model }: { readonly model: ReturnType<typeof createTransfer> }) {
  const from = useSyncExternalStore(Behavon.subscribe(model.from.balance), Behavon.getSnapshot(model.from.balance));
  const to = useSyncExternalStore(Behavon.subscribe(model.to.balance), Behavon.getSnapshot(model.to.balance));
  const [accepted, setAccepted] = useState<boolean>();

  return (
    <section>
      <p>출금 계좌 <output data-from>{from}</output> / 입금 계좌 <output data-to>{to}</output></p>
      <button type="button" onClick={() => model.transfer.move(30, setAccepted)}>30 이체</button>
      <button type="button" onClick={() => model.transfer.move(200, setAccepted)}>200 이체</button>
      {accepted !== undefined && <p role="status">{accepted ? "확정" : "되돌림"}</p>}
    </section>
  );
}
