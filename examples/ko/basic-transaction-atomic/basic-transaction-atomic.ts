import Behavon, { type Model, type Signal, type SnapshotRootId } from "behavon";

type Reply = (accepted: boolean) => void;

interface AccountPort {
  balance: SnapshotRootId<number>;
  deposit: Signal<[amount: number, reply: Reply]>;
  withdraw: Signal<[amount: number, reply: Reply]>;
}

const accountPort = Behavon.createPort<AccountPort>({
  balance: Behavon.SnapshotType(),
  deposit: Behavon.SignalType(),
  withdraw: Behavon.SignalType(),
});
const states = Behavon.createId({ balance: Behavon.StateType<number>() });

export const Account: Model<number, number, AccountPort> = (initial) => {
  const [balance] = Behavon.useLabelState(states.balance, initial);
  const balanceId = Behavon.useExport(accountPort, "balance");
  const [, publish] = Behavon.useSnapshot(balanceId);
  Behavon.useEffect(() => publish(balance), [balance, publish]);

  const deposit = Behavon.useCallback((amount: number, reply: Reply) => {
    const accepted = Behavon.transaction.atomic([states.balance], ({ set }) => {
      set(states.balance, (current) => current + amount);
      return true;
    });
    reply(accepted);
  }, []);
  Behavon.useSignal(accountPort, "deposit", deposit);
  Behavon.useExport(accountPort, "deposit");

  const withdraw = Behavon.useCallback((amount: number, reply: Reply) => {
    const accepted = Behavon.transaction.atomic([states.balance], ({ get, set }) => {
      set(states.balance, (current) => current - amount);
      return get(states.balance) >= 0;
    });
    reply(accepted);
  }, []);
  Behavon.useSignal(accountPort, "withdraw", withdraw);
  Behavon.useExport(accountPort, "withdraw");

  return balance;
};

interface TransferPort {
  move: Signal<[amount: number, reply: Reply]>;
}

const transferPort = Behavon.createPort<TransferPort>({ move: Behavon.SignalType() });

interface Accounts {
  from: { withdraw(amount: number, reply: Reply): void };
  to: { deposit(amount: number, reply: Reply): void };
}

export const Transfer: Model<Accounts, void, TransferPort> = ({ from, to }) => {
  const move = Behavon.useCallback((amount: number, reply: Reply) => {
    const accepted = Behavon.transaction.atomic([], () => {
      let deposited = false;
      to.deposit(amount, (result) => { deposited = result; });
      if (!deposited) return false;

      let ok = false;
      from.withdraw(amount, (result) => { ok = result; });
      return ok;
    });
    reply(accepted);
  }, [from, to]);
  Behavon.useSignal(transferPort, "move", move);
  Behavon.useExport(transferPort, "move");
};

export function createTransfer() {
  const from = Behavon.createModel(Account, 100);
  const to = Behavon.createModel(Account, 0);
  const transfer = Behavon.createModel(Transfer, { from, to });
  return {
    from,
    to,
    transfer,
    dispose() {
      transfer.dispose();
      to.dispose();
      from.dispose();
    },
  };
}
