import { describe, expect, it } from "vitest";
import Behavon, { type SnapshotRootId } from "behavon";
import { Account, BankContext, createTransactionContext } from "./bank";

const settle = () => Promise.resolve();

async function readSnapshot<T>(id: SnapshotRootId<T>): Promise<T> {
  await settle();
  const value = Behavon.getSnapshot(id)();
  expect(value).toBeDefined();
  return value!;
}

describe("Role-Oriented Bank (en)", () => {
  it("supports dynamic Savings role binding/unbinding while preserving Account identity and balance", async () => {
    const alice = Behavon.createModel(Account, { id: "A-1", owner: "Alice", initialBalance: 1000 });
    const bank = Behavon.createModel(BankContext, { accounts: { "A-1": alice } });

    bank.applyInterest("A-1");
    expect((await readSnapshot(bank.view)).lastMessage).toBe("no-savings-role:A-1");
    expect((await readSnapshot(alice.view)).balance).toBe(1000);

    bank.bindSavings("A-1", 0.1);
    expect((await readSnapshot(bank.view)).savingsAccounts).toEqual(["A-1"]);

    bank.applyInterest("A-1");
    expect((await readSnapshot(alice.view)).balance).toBe(1100);

    bank.unbindSavings("A-1");
    expect((await readSnapshot(bank.view)).savingsAccounts).toEqual([]);

    bank.applyInterest("A-1");
    expect((await readSnapshot(bank.view)).lastMessage).toBe("no-savings-role:A-1");
    expect(await readSnapshot(alice.view)).toEqual({ id: "A-1", owner: "Alice", balance: 1100 });

    bank.dispose();
    alice.dispose();
  });

  it("allows the same Account player to participate in multiple contexts simultaneously", async () => {
    const alice = Behavon.createModel(Account, { id: "A-1", owner: "Alice", initialBalance: 1000 });
    const bob = Behavon.createModel(Account, { id: "B-1", owner: "Bob", initialBalance: 500 });

    const bank = Behavon.createModel(BankContext, { accounts: { "A-1": alice, "B-1": bob } });
    bank.bindSavings("A-1", 0.1);

    const tx = createTransactionContext(alice, bob, { dailyLimit: 500 });
    tx.context.execute(200);

    expect((await readSnapshot(alice.view)).balance).toBe(800);
    expect((await readSnapshot(bob.view)).balance).toBe(700);
    expect((await readSnapshot(tx.context.view)).sourceTransferredOut).toBe(200);
    expect((await readSnapshot(tx.context.view)).targetReceivedTotal).toBe(200);

    bank.applyInterest("A-1");
    expect((await readSnapshot(alice.view)).balance).toBe(880);

    tx.dispose();
    bank.dispose();
    bob.dispose();
    alice.dispose();
  });

  it("switches roles across transactions and rolls back atomically on failure", async () => {
    const alice = Behavon.createModel(Account, { id: "A-1", owner: "Alice", initialBalance: 1000 });
    const bob = Behavon.createModel(Account, { id: "B-1", owner: "Bob", initialBalance: 500 });
    const bank = Behavon.createModel(BankContext, { accounts: { "A-1": alice, "B-1": bob } });

    bank.transfer("A-1", "B-1", 300, 400);
    expect((await readSnapshot(alice.view)).balance).toBe(700);
    expect((await readSnapshot(bob.view)).balance).toBe(800);

    bank.transfer("B-1", "A-1", 100, 500);
    expect((await readSnapshot(alice.view)).balance).toBe(800);
    expect((await readSnapshot(bob.view)).balance).toBe(700);

    bank.transfer("A-1", "B-1", 500, 400);
    expect((await readSnapshot(bank.view)).lastMessage).toContain("transfer-failed:");
    expect((await readSnapshot(alice.view)).balance).toBe(800);
    expect((await readSnapshot(bob.view)).balance).toBe(700);

    bank.transfer("A-1", "B-1", 2000, 5000);
    expect((await readSnapshot(bank.view)).lastMessage).toContain("transfer-failed:");
    expect((await readSnapshot(alice.view)).balance).toBe(800);
    expect((await readSnapshot(bob.view)).balance).toBe(700);
    expect((await readSnapshot(bank.view)).transfers).toHaveLength(2);

    bank.dispose();
    bob.dispose();
    alice.dispose();
  });

  it("rejects a NaN transfer amount without changing balances or transfers", async () => {
    const alice = Behavon.createModel(Account, { id: "A-1", owner: "Alice", initialBalance: 1000 });
    const bob = Behavon.createModel(Account, { id: "B-1", owner: "Bob", initialBalance: 500 });
    const bank = Behavon.createModel(BankContext, { accounts: { "A-1": alice, "B-1": bob } });

    expect(() => bank.transfer("A-1", "B-1", Number.NaN, 400)).toThrow("Deposit amount must be positive");
    expect((await readSnapshot(alice.view)).balance).toBe(1000);
    expect((await readSnapshot(bob.view)).balance).toBe(500);
    expect((await readSnapshot(bank.view)).transfers).toHaveLength(0);

    bank.dispose();
    bob.dispose();
    alice.dispose();
  });
});
