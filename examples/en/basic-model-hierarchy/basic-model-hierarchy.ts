import Behavon, {
  type Model,
  type ModelInstance,
  type Signal,
  type SnapshotRootId,
} from "behavon";

/** View published by the child TaxRate Model. */
export interface TaxRateView {
  readonly baseRate: number;
  readonly surcharge: number;
  readonly effectiveRate: number;
}

export interface TaxRatePort {
  view: SnapshotRootId<TaxRateView>;
  bumpSurcharge: Signal;
  resetSurcharge: Signal;
}

const taxRatePort = Behavon.createPort<TaxRatePort>({
  view: Behavon.SnapshotType(),
  bumpSurcharge: Behavon.SignalType(),
  resetSurcharge: Behavon.SignalType(),
});

/** Child Model: combines its input `baseRate` with internal `surcharge` state and returns `effectiveRate`. */
export const TaxRate: Model<number, number, TaxRatePort> = (baseRate) => {
  const viewId = Behavon.useExport(taxRatePort, "view");
  const [surcharge, setSurcharge] = Behavon.useState(0);
  const effectiveRate = baseRate + surcharge;

  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => {
    publish({ baseRate, surcharge, effectiveRate });
  }, [baseRate, effectiveRate, publish, surcharge]);

  const bumpSurcharge = Behavon.useCallback(() => setSurcharge((s) => s + 1), [setSurcharge]);
  Behavon.useSignal(taxRatePort, "bumpSurcharge", bumpSurcharge);
  Behavon.useExport(taxRatePort, "bumpSurcharge");

  const resetSurcharge = Behavon.useCallback(() => setSurcharge(0), [setSurcharge]);
  Behavon.useSignal(taxRatePort, "resetSurcharge", resetSurcharge);
  Behavon.useExport(taxRatePort, "resetSurcharge");

  return effectiveRate;
};

/** View published by the parent PriceCalculator Model. */
export interface PriceCalculatorView {
  readonly basePrice: number;
  readonly effectiveRate: number;
  readonly totalPrice: number;
}

export interface PriceCalculatorPort {
  view: SnapshotRootId<PriceCalculatorView>;
  addPrice: Signal<[delta: number]>;
  setRate: Signal<[nextRate: number]>;
}

const priceCalculatorPort = Behavon.createPort<PriceCalculatorPort>({
  view: Behavon.SnapshotType(),
  addPrice: Behavon.SignalType(),
  setRate: Behavon.SignalType(),
});

/** Parent Model: observes `taxRateModel` via `useModel`, sends input down, and computes `totalPrice`. */
export const PriceCalculator: Model<
  ModelInstance<number, number, TaxRatePort>,
  number,
  PriceCalculatorPort
> = (taxRateModel) => {
  const viewId = Behavon.useExport(priceCalculatorPort, "view");
  const [basePrice, setBasePrice] = Behavon.useState(100);
  const [effectiveRate, setChildRate] = Behavon.useModel(taxRateModel);
  const totalPrice = Math.round(basePrice * (100 + effectiveRate)) / 100;

  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => {
    publish({ basePrice, effectiveRate, totalPrice });
  }, [basePrice, effectiveRate, publish, totalPrice]);

  const addPrice = Behavon.useCallback((delta: number) => {
    setBasePrice((price) => Math.max(0, price + delta));
  }, [setBasePrice]);
  Behavon.useSignal(priceCalculatorPort, "addPrice", addPrice);
  Behavon.useExport(priceCalculatorPort, "addPrice");

  const setRate = Behavon.useCallback((nextRate: number) => {
    setChildRate(nextRate);
  }, [setChildRate]);
  Behavon.useSignal(priceCalculatorPort, "setRate", setRate);
  Behavon.useExport(priceCalculatorPort, "setRate");

  return totalPrice;
};

/** Creates the child and parent Models and disposes the observing parent before the observed child. */
export function createPriceCalculator(initialRate = 10) {
  const taxRate = Behavon.createModel(TaxRate, initialRate);
  const calculator = Behavon.createModel(PriceCalculator, taxRate);
  return {
    taxRate,
    calculator,
    dispose() {
      calculator.dispose();
      taxRate.dispose();
    },
  };
}
