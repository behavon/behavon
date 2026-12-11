import { useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { PriceCalculatorPort, TaxRatePort } from "./basic-model-hierarchy";

export function BasicModelHierarchyView({
  calculator,
  taxRate,
}: {
  readonly calculator: TypedModelRef<PriceCalculatorPort>;
  readonly taxRate: TypedModelRef<TaxRatePort>;
}) {
  const parentView = useSyncExternalStore(
    Behavon.subscribe(calculator.view),
    Behavon.getSnapshot(calculator.view),
  );
  const childView = useSyncExternalStore(
    Behavon.subscribe(taxRate.view),
    Behavon.getSnapshot(taxRate.view),
  );
  if (parentView === undefined || childView === undefined) return null;

  return (
    <section aria-label="Model 계층">
      <div data-section="parent">
        <p>
          기본 금액: <output data-field="base-price">{parentView.basePrice}</output>
        </p>
        <p>
          적용 세율(%): <output data-field="effective-rate">{parentView.effectiveRate}</output>
        </p>
        <p>
          최종 금액: <output data-field="total-price">{parentView.totalPrice}</output>
        </p>
        <button type="button" onClick={() => calculator.addPrice(50)}>기본 금액 +50</button>
        <button type="button" onClick={() => calculator.setRate(20)}>기본 세율 20%</button>
        <button type="button" onClick={() => calculator.setRate(10)}>기본 세율 10%</button>
      </div>
      <div data-section="child">
        <p>
          하위 입력 세율(%): <output data-field="base-rate">{childView.baseRate}</output>
        </p>
        <p>
          하위 가산율(%): <output data-field="surcharge">{childView.surcharge}</output>
        </p>
        <button type="button" onClick={() => taxRate.bumpSurcharge()}>가산율 +1%</button>
        <button type="button" onClick={() => taxRate.resetSurcharge()}>가산율 초기화</button>
      </div>
    </section>
  );
}
