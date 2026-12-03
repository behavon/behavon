import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { VendingMachine } from "./vending-machine";

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("vending machine", () => {
  it("sells a cola for two coins and a water for one", async () => {
    const vending = Behavon.createModel(VendingMachine, { cola: 1, water: 2 });
    const view = Behavon.getSnapshot(vending.view);
    await settle();
    expect(view()).toEqual({ coins: 0, colaStock: 1, waterStock: 2, cola: 0, water: 0, returned: 0 });

    vending.insertCoin();
    vending.buyCola();
    await settle();
    // One coin is not enough for a cola.
    expect(view()).toMatchObject({ coins: 1, colaStock: 1, cola: 0 });

    vending.insertCoin();
    vending.insertCoin();
    vending.buyCola();
    await settle();
    expect(view()).toMatchObject({ coins: 1, colaStock: 0, cola: 1 });

    vending.buyWater();
    await settle();
    expect(view()).toEqual({ coins: 0, colaStock: 0, waterStock: 1, cola: 1, water: 1, returned: 0 });
    vending.dispose();
  });

  it("does not sell what is out of stock and returns every coin", async () => {
    const vending = Behavon.createModel(VendingMachine, { cola: 0, water: 0 });
    const view = Behavon.getSnapshot(vending.view);
    vending.insertCoin();
    vending.insertCoin();
    vending.insertCoin();
    vending.buyCola();
    vending.buyWater();
    await settle();
    expect(view()).toMatchObject({ coins: 3, cola: 0, water: 0 });

    vending.refund();
    await settle();
    expect(view()).toMatchObject({ coins: 0, returned: 3 });
    vending.dispose();
  });
});
