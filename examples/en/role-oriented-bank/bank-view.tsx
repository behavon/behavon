import { useState, useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { AccountRef, BankContextPort } from "./bank";

function AccountRow({ id, account, isSavings }: {
  readonly id: string;
  readonly account: AccountRef;
  readonly isSavings: boolean;
}) {
  const view = useSyncExternalStore(Behavon.subscribe(account.view), Behavon.getSnapshot(account.view));
  if (view === undefined) return null;
  return (
    <li data-account={id}>
      {view.owner} ({view.id}): {view.balance}{isSavings ? " [savings]" : ""}
    </li>
  );
}

export function RoleBankView({ bank, accounts }: {
  readonly bank: TypedModelRef<BankContextPort>;
  readonly accounts: Readonly<Record<string, AccountRef>>;
}) {
  const view = useSyncExternalStore(Behavon.subscribe(bank.view), Behavon.getSnapshot(bank.view));
  const ids = Object.keys(accounts);
  const [targetAccount, setTargetAccount] = useState(ids[0] ?? "A-1");
  const [fromId, setFromId] = useState(ids[0] ?? "A-1");
  const [toId, setToId] = useState(ids[1] ?? "B-1");
  const [amount, setAmount] = useState("300");
  const [limit, setLimit] = useState("500");

  if (view === undefined) return null;

  return (
    <section>
      <p role="status" data-message>{view.lastMessage ?? "Idle"}</p>
      <h3>Accounts (Players)</h3>
      <ul aria-label="Accounts">
        {ids.map((id) => (
          <AccountRow
            key={id}
            id={id}
            account={accounts[id]!}
            isSavings={view.savingsAccounts.includes(id)}
          />
        ))}
      </ul>

      <fieldset>
        <legend>Dynamic SavingsRole binding</legend>
        <label>
          Account{" "}
          <select aria-label="Account" value={targetAccount} onChange={(e) => setTargetAccount(e.target.value)}>
            {ids.map((id) => <option key={id} value={id}>{id}</option>)}
          </select>
        </label>
        <button type="button" onClick={() => bank.bindSavings(targetAccount, 0.1)}>Bind savings (10%)</button>
        <button type="button" onClick={() => bank.applyInterest(targetAccount)}>Apply interest</button>
        <button type="button" onClick={() => bank.unbindSavings(targetAccount)}>Unbind savings</button>
      </fieldset>

      <fieldset>
        <legend>Role-switching transfer (TransactionContext)</legend>
        <label>
          From{" "}
          <select aria-label="From account" value={fromId} onChange={(e) => setFromId(e.target.value)}>
            {ids.map((id) => <option key={id} value={id}>{id}</option>)}
          </select>
        </label>
        <label>
          To{" "}
          <select aria-label="To account" value={toId} onChange={(e) => setToId(e.target.value)}>
            {ids.map((id) => <option key={id} value={id}>{id}</option>)}
          </select>
        </label>
        <label>
          Amount <input aria-label="Amount" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <label>
          Limit <input aria-label="Limit" value={limit} onChange={(e) => setLimit(e.target.value)} />
        </label>
        <button
          type="button"
          onClick={() => {
            const parsedAmount = Number(amount);
            // A blank limit means no limit; any other number, 0 and negatives included, is the Model's to judge.
            const parsedLimit = limit.trim() === "" ? undefined : Number(limit);
            if (parsedAmount > 0 && (parsedLimit === undefined || Number.isFinite(parsedLimit))) {
              bank.transfer(fromId, toId, parsedAmount, parsedLimit);
            }
          }}
        >
          Run role transfer
        </button>
      </fieldset>

      <h3>Committed transfers</h3>
      <ol aria-label="Transfer history">
        {view.transfers.map((item, index) => (
          <li key={index}>{item.from} -&gt; {item.to}: {item.amount}</li>
        ))}
      </ol>
    </section>
  );
}
