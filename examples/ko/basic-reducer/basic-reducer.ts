import Behavon, { type Model, type Signal, type SnapshotRootId } from "behavon";

export type LedgerActionKind = "init" | "deposit" | "withdraw" | "rejected" | "reset";

export interface LedgerState {
  readonly startingBalance: number;
  readonly balance: number;
  readonly lastAction: LedgerActionKind;
  readonly lastAmount: number;
}

export type LedgerAction =
  | { readonly type: "deposit"; readonly amount: number }
  | { readonly type: "withdraw"; readonly amount: number }
  | { readonly type: "reset" };

export function initLedgerState(startingBalance: number): LedgerState {
  const normalized = Math.max(0, Math.trunc(startingBalance));
  return {
    startingBalance: normalized,
    balance: normalized,
    lastAction: "init",
    lastAmount: 0,
  };
}

export function ledgerReducer(state: LedgerState, action: LedgerAction): LedgerState {
  if (action.type === "deposit") {
    return {
      ...state,
      balance: state.balance + action.amount,
      lastAction: "deposit",
      lastAmount: action.amount,
    };
  }
  if (action.type === "withdraw") {
    if (action.amount > state.balance) {
      return {
        ...state,
        lastAction: "rejected",
        lastAmount: action.amount,
      };
    }
    return {
      ...state,
      balance: state.balance - action.amount,
      lastAction: "withdraw",
      lastAmount: action.amount,
    };
  }
  return {
    ...state,
    balance: state.startingBalance,
    lastAction: "reset",
    lastAmount: 0,
  };
}

export interface BasicReducerPort {
  view: SnapshotRootId<LedgerState>;
  deposit: Signal<[amount: number]>;
  withdraw: Signal<[amount: number]>;
  reset: Signal;
}

const basicReducerPort = Behavon.createPort<BasicReducerPort>({
  view: Behavon.SnapshotType(),
  deposit: Behavon.SignalType(),
  withdraw: Behavon.SignalType(),
  reset: Behavon.SignalType(),
});

/** Demonstrates `useReducer(reducer, initialArg, init)` with explicit action transitions. */
export const BasicReducer: Model<number, number, BasicReducerPort> = (startingBalance) => {
  const viewId = Behavon.useExport(basicReducerPort, "view");
  const [state, dispatch] = Behavon.useReducer(ledgerReducer, startingBalance, initLedgerState);
  const [, publish] = Behavon.useSnapshot(viewId);

  Behavon.useEffect(() => {
    publish(state);
  }, [publish, state]);

  const deposit = Behavon.useCallback((amount: number) => {
    dispatch({ type: "deposit", amount });
  }, [dispatch]);
  Behavon.useSignal(basicReducerPort, "deposit", deposit);
  Behavon.useExport(basicReducerPort, "deposit");

  const withdraw = Behavon.useCallback((amount: number) => {
    dispatch({ type: "withdraw", amount });
  }, [dispatch]);
  Behavon.useSignal(basicReducerPort, "withdraw", withdraw);
  Behavon.useExport(basicReducerPort, "withdraw");

  const reset = Behavon.useCallback(() => {
    dispatch({ type: "reset" });
  }, [dispatch]);
  Behavon.useSignal(basicReducerPort, "reset", reset);
  Behavon.useExport(basicReducerPort, "reset");

  return state.balance;
};
