import { useState, useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { AccountScreenPort } from "./account";
import type { BankPort } from "./bank";

interface AccountEntry {
  readonly id: string;
  readonly account: TypedModelRef<AccountScreenPort>;
}

function useAccount(entry: AccountEntry) {
  return useSyncExternalStore(Behavon.subscribe(entry.account.view), Behavon.getSnapshot(entry.account.view));
}

function AccountRow({ entry }: { readonly entry: AccountEntry }) {
  const view = useAccount(entry);
  if (view === undefined) return null;
  return <li data-account={entry.id}>{view.name}: {view.balance}</li>;
}

function AccountOption({ entry }: { readonly entry: AccountEntry }) {
  const view = useAccount(entry);
  return <option value={entry.id}>{view?.name ?? entry.id}</option>;
}

function KnownName({ entry }: { readonly entry: AccountEntry }) {
  const view = useAccount(entry);
  return <>{view?.name ?? entry.id}</>;
}

/** The name of the account with this id. The record of a transfer holds ids only. */
function AccountName({ id, accounts }: { readonly id: string; readonly accounts: readonly AccountEntry[] }) {
  const entry = accounts.find((item) => item.id === id);
  return entry === undefined ? <>{id}</> : <KnownName entry={entry} />;
}

export function BankView({ bank, accounts }: { readonly bank: TypedModelRef<BankPort>; readonly accounts: readonly AccountEntry[] }) {
  const view = useSyncExternalStore(Behavon.subscribe(bank.view), Behavon.getSnapshot(bank.view));
  const [from, setFrom] = useState(accounts[0]?.id ?? "");
  const [to, setTo] = useState(accounts[1]?.id ?? "");
  const [amount, setAmount] = useState(1_000);
  if (view === undefined) return null;
  // Transfers and failures are numbered in one sequence, so the larger id is the later attempt.
  // The failure is shown only while it is the latest attempt.
  const lastFailure = view.failures.at(-1);
  const failed = lastFailure !== undefined && lastFailure.id > (view.transfers.at(-1)?.id ?? 0) ? lastFailure : undefined;
  return (
    <main>
      <ul aria-label="Accounts">
        {accounts.map((entry) => <AccountRow key={entry.id} entry={entry} />)}
      </ul>
      <form onSubmit={(event) => { event.preventDefault(); bank.transfer(from, to, amount); }}>
        <label>
          From account{" "}
          <select aria-label="From account" value={from} onChange={(event) => setFrom(event.target.value)}>
            {accounts.map((entry) => <AccountOption key={entry.id} entry={entry} />)}
          </select>
        </label>
        <label>
          To account{" "}
          <select aria-label="To account" value={to} onChange={(event) => setTo(event.target.value)}>
            {accounts.map((entry) => <AccountOption key={entry.id} entry={entry} />)}
          </select>
        </label>
        <label>
          Amount{" "}
          <input aria-label="Amount" type="number" min={1} value={amount} onChange={(event) => setAmount(Number(event.target.value))} />
        </label>
        <button type="submit">Transfer</button>
      </form>
      {failed !== undefined && <p role="alert">Transfer {failed.id} failed: {failed.message}</p>}
      <h3>Transfer log</h3>
      <ol aria-label="Transfer log">
        {view.transfers.map((item) => (
          <li key={item.id}>
            <AccountName id={item.from} accounts={accounts} /> → <AccountName id={item.to} accounts={accounts} /> {item.amount} (fee {item.fee})
          </li>
        ))}
      </ol>
    </main>
  );
}
