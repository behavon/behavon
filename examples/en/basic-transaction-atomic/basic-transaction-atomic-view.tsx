import { useState, useSyncExternalStore } from "react";
import Behavon from "behavon";
import type { createTransfer } from "./basic-transaction-atomic";

export function AtomicTransferView({ model }: { readonly model: ReturnType<typeof createTransfer> }) {
  const from = useSyncExternalStore(Behavon.subscribe(model.from.balance), Behavon.getSnapshot(model.from.balance));
  const to = useSyncExternalStore(Behavon.subscribe(model.to.balance), Behavon.getSnapshot(model.to.balance));
  const [accepted, setAccepted] = useState<boolean>();

  return (
    <section>
      <p>Source <output data-from>{from}</output> / Destination <output data-to>{to}</output></p>
      <button type="button" onClick={() => model.transfer.move(30, setAccepted)}>Transfer 30</button>
      <button type="button" onClick={() => model.transfer.move(200, setAccepted)}>Transfer 200</button>
      {accepted !== undefined && <p role="status">{accepted ? "Committed" : "Rolled back"}</p>}
    </section>
  );
}
