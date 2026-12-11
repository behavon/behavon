import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { createPriceCalculator } from "./basic-model-hierarchy";

const settle = () => Promise.resolve();

describe("basic-model-hierarchy", () => {
  it("computes the initial total from the child TaxRate output", () => {
    const pair = createPriceCalculator(10);
    expect(Behavon.getSnapshot(pair.taxRate.view)()).toEqual({
      baseRate: 10,
      surcharge: 0,
      effectiveRate: 10,
    });
    expect(Behavon.getSnapshot(pair.calculator.view)()).toEqual({
      basePrice: 100,
      effectiveRate: 10,
      totalPrice: 110,
    });
    pair.dispose();
  });

  it("propagates parent setRate down to child and child surcharge back up to parent", async () => {
    const pair = createPriceCalculator(10);
    const readParent = Behavon.getSnapshot(pair.calculator.view);
    const readChild = Behavon.getSnapshot(pair.taxRate.view);

    pair.calculator.setRate(20);
    await settle();
    expect(readChild()).toEqual({ baseRate: 20, surcharge: 0, effectiveRate: 20 });
    expect(readParent()).toEqual({ basePrice: 100, effectiveRate: 20, totalPrice: 120 });

    pair.taxRate.bumpSurcharge();
    await settle();
    expect(readChild()).toEqual({ baseRate: 20, surcharge: 1, effectiveRate: 21 });
    expect(readParent()).toEqual({ basePrice: 100, effectiveRate: 21, totalPrice: 121 });

    pair.calculator.addPrice(50);
    await settle();
    expect(readParent()).toEqual({ basePrice: 150, effectiveRate: 21, totalPrice: 181.5 });

    pair.taxRate.resetSurcharge();
    await settle();
    expect(readParent()).toEqual({ basePrice: 150, effectiveRate: 20, totalPrice: 180 });

    pair.dispose();
  });
});
