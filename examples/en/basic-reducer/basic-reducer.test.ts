import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { BasicReducer } from "./basic-reducer";

const settle = () => Promise.resolve();

describe("basic-reducer", () => {
  it("normalizes initial balance through the lazy initializer", () => {
    const model = Behavon.createModel(BasicReducer, -5);
    expect(Behavon.getSnapshot(model.view)()).toEqual({
      startingBalance: 0,
      balance: 0,
      lastAction: "init",
      lastAmount: 0,
    });
    model.dispose();
  });

  it("transitions state via deposit, withdraw, rejection, and reset actions", async () => {
    const model = Behavon.createModel(BasicReducer, 10);
    const read = Behavon.getSnapshot(model.view);

    model.deposit(10);
    await settle();
    expect(read()?.balance).toBe(20);
    expect(read()?.lastAction).toBe("deposit");

    model.withdraw(5);
    await settle();
    expect(read()?.balance).toBe(15);
    expect(read()?.lastAction).toBe("withdraw");

    model.withdraw(20);
    await settle();
    expect(read()?.balance).toBe(15);
    expect(read()?.lastAction).toBe("rejected");
    expect(read()?.lastAmount).toBe(20);

    model.reset();
    await settle();
    expect(read()?.balance).toBe(10);
    expect(read()?.lastAction).toBe("reset");

    model.dispose();
  });
});
