import { useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { VendingPort } from "./vending-machine";

/** Why a drink cannot be bought now, or undefined when it can. */
function shortOf(name: string, stock: number, coins: number, price: number): string | undefined {
  if (stock === 0) return `${name}: 재고가 없습니다`;
  if (coins < price) return `${name}: 동전이 ${price - coins}개 모자랍니다`;
  return undefined;
}

export function VendingMachineView({ vending }: { readonly vending: TypedModelRef<VendingPort> }) {
  const view = useSyncExternalStore(Behavon.subscribe(vending.view), Behavon.getSnapshot(vending.view));
  if (view === undefined) return null;
  const reasons = [
    shortOf("콜라", view.colaStock, view.coins, 2),
    shortOf("물", view.waterStock, view.coins, 1),
  ].filter((reason) => reason !== undefined);
  return (
    <section>
      <p>넣은 동전: <output>{view.coins}</output></p>
      <p>재고: 콜라 {view.colaStock}, 물 {view.waterStock}</p>
      <p>나온 음료: 콜라 {view.cola}, 물 {view.water}</p>
      <p>돌려받은 동전: {view.returned}</p>
      {/* The buttons stay enabled: pressing one that cannot apply shows that nothing happens. */}
      <button type="button" onClick={() => vending.insertCoin()}>동전 넣기</button>
      <button type="button" onClick={() => vending.buyCola()}>콜라 (동전 2)</button>
      <button type="button" onClick={() => vending.buyWater()}>물 (동전 1)</button>
      <button type="button" onClick={() => vending.refund()}>반환</button>
      {reasons.length > 0 && (
        <>
          <h3>지금 살 수 없는 것</h3>
          <ul>{reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
        </>
      )}
    </section>
  );
}
