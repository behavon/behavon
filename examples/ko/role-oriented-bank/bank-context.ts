import Behavon, {
  type Model,
  type ModelInstance,
  type Signal,
  type SnapshotRootId,
} from "behavon";
import {
  SavingsRole,
  type AccountRef,
  type SavingsRoleInput,
  type SavingsRolePort,
  type SavingsRoleState,
} from "./roles";
import { createTransactionContext } from "./transaction-context";

type SavingsRoleInstance = ModelInstance<SavingsRoleInput, SavingsRoleState, SavingsRolePort>;

export interface BankTransferRecord {
  readonly from: string;
  readonly to: string;
  readonly amount: number;
}

export interface BankContextView {
  readonly savingsAccounts: readonly string[];
  readonly transfers: readonly BankTransferRecord[];
  readonly lastMessage: string | undefined;
}

export interface BankContextPort {
  view: SnapshotRootId<BankContextView>;
  bindSavings: Signal<[accountId: string, interestRate: number]>;
  unbindSavings: Signal<[accountId: string]>;
  applyInterest: Signal<[accountId: string]>;
  transfer: Signal<[fromId: string, toId: string, amount: number, dailyLimit?: number]>;
}

const bankContextPort = Behavon.createPort<BankContextPort>({
  view: Behavon.SnapshotType(),
  bindSavings: Behavon.SignalType(),
  unbindSavings: Behavon.SignalType(),
  applyInterest: Behavon.SignalType(),
  transfer: Behavon.SignalType(),
});

export interface BankContextInput {
  readonly accounts: Readonly<Record<string, AccountRef>>;
}

/**
 * Weaving Model (Context 2): BankContext.
 * Manages dynamic Role Binding / Unbinding (`SavingsRole`) and orchestrates role-switching transfers
 * via ephemeral `TransactionContext` instances while preserving Account player identity and state.
 */
export const BankContext: Model<BankContextInput, BankContextView, BankContextPort> = (input) => {
  const viewId = Behavon.useExport(bankContextPort, "view");
  const savingsMap = Behavon.useMutable<Map<string, SavingsRoleInstance>>(new Map());
  const [savingsAccounts, setSavingsAccounts] = Behavon.useState<readonly string[]>([]);
  const [transfers, setTransfers] = Behavon.useState<readonly BankTransferRecord[]>([]);
  const [lastMessage, setLastMessage] = Behavon.useState<string | undefined>(undefined);

  // Unbind (dispose) all dynamically bound roles when the BankContext itself is disposed;
  // underlying Account players remain alive.
  Behavon.useEffect(
    () => () => {
      for (const role of savingsMap.get().values()) role.dispose();
      savingsMap.get().clear();
    },
    [savingsMap],
  );

  const view: BankContextView = Behavon.useMemo(
    () => ({ savingsAccounts, transfers, lastMessage }),
    [savingsAccounts, transfers, lastMessage],
  );

  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => {
    publish(view);
  }, [view, publish]);

  const bindSavings = Behavon.useCallback(
    (accountId: string, interestRate: number) => {
      const player = input.accounts[accountId];
      if (player === undefined) {
        setLastMessage(`unknown-account:${accountId}`);
        return;
      }
      const map = savingsMap.get();
      if (map.has(accountId)) {
        setLastMessage(`already-bound:${accountId}`);
        return;
      }
      const role = Behavon.createModel(SavingsRole, { player, interestRate });
      map.set(accountId, role);
      setSavingsAccounts([...map.keys()].sort());
      setLastMessage(`bound-savings:${accountId}`);
    },
    [input.accounts, savingsMap, setSavingsAccounts, setLastMessage],
  );
  Behavon.useSignal(bankContextPort, "bindSavings", bindSavings);
  Behavon.useExport(bankContextPort, "bindSavings");

  const unbindSavings = Behavon.useCallback(
    (accountId: string) => {
      const map = savingsMap.get();
      const role = map.get(accountId);
      if (role === undefined) {
        setLastMessage(`not-bound:${accountId}`);
        return;
      }
      role.dispose();
      map.delete(accountId);
      setSavingsAccounts([...map.keys()].sort());
      setLastMessage(`unbound-savings:${accountId}`);
    },
    [savingsMap, setSavingsAccounts, setLastMessage],
  );
  Behavon.useSignal(bankContextPort, "unbindSavings", unbindSavings);
  Behavon.useExport(bankContextPort, "unbindSavings");

  const applyInterest = Behavon.useCallback(
    (accountId: string) => {
      const role = savingsMap.get().get(accountId);
      if (role === undefined) {
        setLastMessage(`no-savings-role:${accountId}`);
        return;
      }
      role.applyInterest();
      setLastMessage(`interest-applied:${accountId}`);
    },
    [savingsMap, setLastMessage],
  );
  Behavon.useSignal(bankContextPort, "applyInterest", applyInterest);
  Behavon.useExport(bankContextPort, "applyInterest");

  const transfer = Behavon.useCallback(
    (fromId: string, toId: string, amount: number, dailyLimit?: number) => {
      const fromAccount = input.accounts[fromId];
      const toAccount = input.accounts[toId];
      if (fromAccount === undefined || toAccount === undefined) {
        setLastMessage("unknown-account");
        return;
      }
      // Dynamically bind SourceRole and TargetRole for this transfer, execute atomically, then unbind.
      let succeeded = false;
      let failureMessage: string | undefined;
      const tx = createTransactionContext(fromAccount, toAccount, {
        dailyLimit,
        onOutcome: (ok, error) => {
          succeeded = ok;
          failureMessage = error;
        },
      });
      try {
        tx.context.execute(amount);
      } finally {
        tx.dispose();
      }
      if (!succeeded) {
        setLastMessage(`transfer-failed:${failureMessage ?? "unknown"}`);
        return;
      }
      setTransfers((prev) => [...prev, { from: fromId, to: toId, amount }]);
      setLastMessage(`transfer:${fromId}->${toId}:${amount}`);
    },
    [input.accounts, setTransfers, setLastMessage],
  );
  Behavon.useSignal(bankContextPort, "transfer", transfer);
  Behavon.useExport(bankContextPort, "transfer");

  return view;
};
