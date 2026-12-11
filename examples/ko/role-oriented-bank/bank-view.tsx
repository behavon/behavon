import { useState, useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { BankContextPort } from "./bank-context";
import type { AccountRef } from "./roles";

function AccountRow({ id, account, isSavings }: {
  readonly id: string;
  readonly account: AccountRef;
  readonly isSavings: boolean;
}) {
  const view = useSyncExternalStore(Behavon.subscribe(account.view), Behavon.getSnapshot(account.view));
  if (view === undefined) return null;
  return (
    <li data-account={id}>
      {view.owner} ({view.id}): {view.balance}{isSavings ? " [저축]" : ""}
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
      <p role="status" data-message>{view.lastMessage ?? "대기 중"}</p>
      <h3>계좌(Player)</h3>
      <ul aria-label="계좌">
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
        <legend>저축 역할(SavingsRole) 동적 바인딩</legend>
        <label>
          대상 계좌{" "}
          <select aria-label="대상 계좌" value={targetAccount} onChange={(e) => setTargetAccount(e.target.value)}>
            {ids.map((id) => <option key={id} value={id}>{id}</option>)}
          </select>
        </label>
        <button type="button" onClick={() => bank.bindSavings(targetAccount, 0.1)}>저축 바인딩 (10%)</button>
        <button type="button" onClick={() => bank.applyInterest(targetAccount)}>이자 지급</button>
        <button type="button" onClick={() => bank.unbindSavings(targetAccount)}>저축 해제</button>
      </fieldset>

      <fieldset>
        <legend>역할 전환 이체(TransactionContext)</legend>
        <label>
          출금{" "}
          <select aria-label="출금 계좌" value={fromId} onChange={(e) => setFromId(e.target.value)}>
            {ids.map((id) => <option key={id} value={id}>{id}</option>)}
          </select>
        </label>
        <label>
          입금{" "}
          <select aria-label="입금 계좌" value={toId} onChange={(e) => setToId(e.target.value)}>
            {ids.map((id) => <option key={id} value={id}>{id}</option>)}
          </select>
        </label>
        <label>
          금액 <input aria-label="금액" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <label>
          한도 <input aria-label="한도" value={limit} onChange={(e) => setLimit(e.target.value)} />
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
          역할 이체 실행
        </button>
      </fieldset>

      <h3>확정된 이체 이력</h3>
      <ol aria-label="이체 이력">
        {view.transfers.map((item, index) => (
          <li key={index}>{item.from} -&gt; {item.to}: {item.amount}</li>
        ))}
      </ol>
    </section>
  );
}
