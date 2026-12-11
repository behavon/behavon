import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { Account, createTransfer, Transfer } from "./basic-transaction-atomic";

describe("basic-transaction-atomic", () => {
  it("commits or rolls back a standalone withdrawal from its body result", () => {
    const account = Behavon.createModel(Account, 100);
    const balance = Behavon.getSnapshot(account.balance);
    account.withdraw(30, (accepted) => expect(accepted).toBe(true));
    expect(balance()).toBe(70);
    account.withdraw(200, (accepted) => expect(accepted).toBe(false));
    expect(balance()).toBe(70);
    account.dispose();
  });

  it("discards an accepted deposit when the withdrawal fails and permits a retry", () => {
    const { from, to, transfer, dispose } = createTransfer();
    const balances = () => [Behavon.getSnapshot(from.balance)(), Behavon.getSnapshot(to.balance)()];
    const replies: boolean[] = [];
    const move = (amount: number) => transfer.move(amount, (accepted) => replies.push(accepted));

    move(30);
    expect(balances()).toEqual([70, 30]);
    move(200);
    expect(balances()).toEqual([70, 30]);
    move(70);
    expect(balances()).toEqual([0, 100]);
    expect(replies).toEqual([true, false, true]);
    dispose();
  });

  it("rolls back the deposit when the source never replies", () => {
    const to = Behavon.createModel(Account, 0);
    const transfer = Behavon.createModel(Transfer, { from: { withdraw: () => {} }, to });
    const replies: boolean[] = [];
    transfer.move(30, (accepted) => replies.push(accepted));
    expect(replies).toEqual([false]);
    expect(Behavon.getSnapshot(to.balance)()).toBe(0);
    transfer.dispose();
    to.dispose();
  });
});
