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
    <section aria-label="Model hierarchy">
      <div data-section="parent">
        <p>
          Base price: <output data-field="base-price">{parentView.basePrice}</output>
        </p>
        <p>
          Effective rate (%): <output data-field="effective-rate">{parentView.effectiveRate}</output>
        </p>
        <p>
          Total price: <output data-field="total-price">{parentView.totalPrice}</output>
        </p>
        <button type="button" onClick={() => calculator.addPrice(50)}>Base price +50</button>
        <button type="button" onClick={() => calculator.setRate(20)}>Base rate 20%</button>
        <button type="button" onClick={() => calculator.setRate(10)}>Base rate 10%</button>
      </div>
      <div data-section="child">
        <p>
          Child base rate (%): <output data-field="base-rate">{childView.baseRate}</output>
        </p>
        <p>
          Child surcharge (%): <output data-field="surcharge">{childView.surcharge}</output>
        </p>
        <button type="button" onClick={() => taxRate.bumpSurcharge()}>Surcharge +1%</button>
        <button type="button" onClick={() => taxRate.resetSurcharge()}>Reset surcharge</button>
      </div>
    </section>
  );
}
