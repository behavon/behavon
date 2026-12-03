import { useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { VendingPort } from "./vending-machine";

/** Why a drink cannot be bought now, or undefined when it can. */
function shortOf(name: string, stock: number, coins: number, price: number): string | undefined {
  if (stock === 0) return `${name}: out of stock`;
  if (coins < price) return `${name}: not enough coins (${price - coins} short)`;
  return undefined;
}

export function VendingMachineView({ vending }: { readonly vending: TypedModelRef<VendingPort> }) {
  const view = useSyncExternalStore(Behavon.subscribe(vending.view), Behavon.getSnapshot(vending.view));
  if (view === undefined) return null;
  const reasons = [
    shortOf("Cola", view.colaStock, view.coins, 2),
    shortOf("Water", view.waterStock, view.coins, 1),
  ].filter((reason) => reason !== undefined);
  return (
    <section>
      <p>Coins inserted: <output>{view.coins}</output></p>
      <p>Stock: cola {view.colaStock}, water {view.waterStock}</p>
      <p>Drinks out: cola {view.cola}, water {view.water}</p>
      <p>Coins returned: {view.returned}</p>
      {/* The buttons stay enabled: pressing one that cannot apply shows that nothing happens. */}
      <button type="button" onClick={() => vending.insertCoin()}>Insert coin</button>
      <button type="button" onClick={() => vending.buyCola()}>Cola (2 coins)</button>
      <button type="button" onClick={() => vending.buyWater()}>Water (1 coin)</button>
      <button type="button" onClick={() => vending.refund()}>Refund</button>
      {reasons.length > 0 && (
        <>
          <h3>Cannot be bought now</h3>
          <ul>{reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
        </>
      )}
    </section>
  );
}
