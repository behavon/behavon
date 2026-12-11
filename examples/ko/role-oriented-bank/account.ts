import Behavon, {
  type Model,
  type Signal,
  type SnapshotRootId,
} from "behavon";

export class InsufficientFundsError extends Error {
  constructor(readonly accountId: string, readonly balance: number, readonly amount: number) {
    super(`Account ${accountId}: insufficient funds (balance=${balance}, requested=${amount})`);
    this.name = "InsufficientFundsError";
  }
}

export interface AccountInput {
  readonly id: string;
  readonly owner: string;
  readonly initialBalance: number;
}

export interface AccountState {
  readonly id: string;
  readonly owner: string;
  readonly balance: number;
}

export interface AccountPort {
  view: SnapshotRootId<AccountState>;
  deposit: Signal<[amount: number]>;
  withdraw: Signal<[amount: number]>;
}

const accountPort = Behavon.createPort<AccountPort>({
  view: Behavon.SnapshotType(),
  deposit: Behavon.SignalType(),
  withdraw: Behavon.SignalType(),
});

const accountStates = Behavon.createId({
  balance: Behavon.StateType<number>(),
});

/**
 * Pure Player: Account.
 * Holds intrinsic identity (id, owner) and core state (balance).
 * Knows nothing about Roles (Source, Target, Savings) or Contexts (Bank, Transaction).
 * Its identity and balance survive any role binding, unbinding, or switching.
 */
export const Account: Model<AccountInput, AccountState, AccountPort> = (input) => {
  const viewId = Behavon.useExport(accountPort, "view");
  const [balance] = Behavon.useLabelState(accountStates.balance, input.initialBalance);

  const state: AccountState = Behavon.useMemo(
    () => ({ id: input.id, owner: input.owner, balance }),
    [input.id, input.owner, balance],
  );

  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => {
    publish(state);
  }, [state, publish]);

  const deposit = Behavon.useCallback((amount: number) => {
    if (!(amount > 0)) throw new Error("Deposit amount must be positive");
    const txId = Behavon.createId();
    Behavon.transaction.start(txId, [accountStates.balance]);
    Behavon.transaction.run(txId, ({ set }) => {
      set(accountStates.balance, (current) => current + amount);
    });
    Behavon.transaction.commit(txId);
  }, []);
  Behavon.useSignal(accountPort, "deposit", deposit);
  Behavon.useExport(accountPort, "deposit");

  const withdraw = Behavon.useCallback(
    (amount: number) => {
      if (!(amount > 0)) throw new Error("Withdraw amount must be positive");
      const txId = Behavon.createId();
      Behavon.transaction.start(txId, [accountStates.balance]);
      Behavon.transaction.run(txId, ({ get, set }) => {
        const current = get(accountStates.balance);
        if (current < amount) throw new InsufficientFundsError(input.id, current, amount);
        set(accountStates.balance, current - amount);
      });
      Behavon.transaction.commit(txId);
    },
    [input.id],
  );
  Behavon.useSignal(accountPort, "withdraw", withdraw);
  Behavon.useExport(accountPort, "withdraw");

  return state;
};
