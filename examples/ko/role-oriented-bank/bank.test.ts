import { describe, expect, it } from "vitest";
import Behavon, { type SnapshotRootId } from "behavon";
import { Account } from "./account";
import { BankContext } from "./bank-context";
import { createTransactionContext } from "./transaction-context";

const settle = () => Promise.resolve();

async function readSnapshot<T>(id: SnapshotRootId<T>): Promise<T> {
  await settle();
  const value = Behavon.getSnapshot(id)();
  expect(value).toBeDefined();
  return value!;
}

describe("Role-Oriented Bank", () => {
  it("supports dynamic Savings role binding/unbinding while preserving Account identity and balance", async () => {
    const alice = Behavon.createModel(Account, { id: "A-1", owner: "Alice", initialBalance: 1000 });
    const bank = Behavon.createModel(BankContext, { accounts: { "A-1": alice } });

    // Before binding SavingsRole, applyInterest is rejected.
    bank.applyInterest("A-1");
    expect((await readSnapshot(bank.view)).lastMessage).toBe("no-savings-role:A-1");
    expect((await readSnapshot(alice.view)).balance).toBe(1000);

    // Dynamically bind SavingsRole (10% interest) and apply interest.
    bank.bindSavings("A-1", 0.1);
    expect((await readSnapshot(bank.view)).savingsAccounts).toEqual(["A-1"]);

    bank.applyInterest("A-1");
    expect((await readSnapshot(alice.view)).balance).toBe(1100);

    // Dynamically unbind SavingsRole: interest can no longer be applied,
    // but Account player identity and accrued balance remain intact.
    bank.unbindSavings("A-1");
    expect((await readSnapshot(bank.view)).savingsAccounts).toEqual([]);

    bank.applyInterest("A-1");
    expect((await readSnapshot(bank.view)).lastMessage).toBe("no-savings-role:A-1");

    const aliceAfter = await readSnapshot(alice.view);
    expect(aliceAfter).toEqual({ id: "A-1", owner: "Alice", balance: 1100 });

    bank.dispose();
    alice.dispose();
  });

  it("allows the same Account player to participate in multiple contexts simultaneously", async () => {
    const alice = Behavon.createModel(Account, { id: "A-1", owner: "Alice", initialBalance: 1000 });
    const bob = Behavon.createModel(Account, { id: "B-1", owner: "Bob", initialBalance: 500 });

    // Context 1: BankContext binds Alice to SavingsRole (10%).
    const bank = Behavon.createModel(BankContext, { accounts: { "A-1": alice, "B-1": bob } });
    bank.bindSavings("A-1", 0.1);

    // Context 2: Independent TransactionContext simultaneously binds Alice as SourceRole and Bob as TargetRole.
    const tx = createTransactionContext(alice, bob, { dailyLimit: 500 });
    tx.context.execute(200);

    expect((await readSnapshot(alice.view)).balance).toBe(800);
    expect((await readSnapshot(bob.view)).balance).toBe(700);
    expect((await readSnapshot(tx.context.view)).sourceTransferredOut).toBe(200);
    expect((await readSnapshot(tx.context.view)).targetReceivedTotal).toBe(200);

    // BankContext's SavingsRole sees Alice's updated balance (800 -> +80 interest = 880).
    bank.applyInterest("A-1");
    expect((await readSnapshot(alice.view)).balance).toBe(880);

    tx.dispose();
    bank.dispose();
    bob.dispose();
    alice.dispose();
  });

  it("switches roles for the same Account across transactions and rolls back atomically on role/player failure", async () => {
    const alice = Behavon.createModel(Account, { id: "A-1", owner: "Alice", initialBalance: 1000 });
    const bob = Behavon.createModel(Account, { id: "B-1", owner: "Bob", initialBalance: 500 });
    const bank = Behavon.createModel(BankContext, { accounts: { "A-1": alice, "B-1": bob } });

    // Transfer 1: Alice plays SourceRole, Bob plays TargetRole.
    bank.transfer("A-1", "B-1", 300, 400);
    expect((await readSnapshot(alice.view)).balance).toBe(700);
    expect((await readSnapshot(bob.view)).balance).toBe(800);

    // Transfer 2 (Role switching): Bob now plays SourceRole, Alice plays TargetRole.
    bank.transfer("B-1", "A-1", 100, 500);
    expect((await readSnapshot(alice.view)).balance).toBe(800);
    expect((await readSnapshot(bob.view)).balance).toBe(700);

    // Exceeding SourceRole daily limit rolls back TargetRole deposit as well.
    bank.transfer("A-1", "B-1", 500, 400);
    expect((await readSnapshot(bank.view)).lastMessage).toContain("transfer-failed:");
    expect((await readSnapshot(alice.view)).balance).toBe(800);
    expect((await readSnapshot(bob.view)).balance).toBe(700);

    // Exceeding Account player balance rolls back atomically.
    bank.transfer("A-1", "B-1", 2000, 5000);
    expect((await readSnapshot(bank.view)).lastMessage).toContain("transfer-failed:");
    expect((await readSnapshot(alice.view)).balance).toBe(800);
    expect((await readSnapshot(bob.view)).balance).toBe(700);

    // Transfers list only recorded the 2 successful transfers.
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
