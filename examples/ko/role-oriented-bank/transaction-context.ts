import Behavon, {
  type Model,
  type ModelInstance,
  type Signal,
  type SnapshotRootId,
} from "behavon";
import { InsufficientFundsError } from "./account";
import {
  DailyLimitExceededError,
  SourceRole,
  TargetRole,
  type AccountRef,
  type SourceRoleInput,
  type SourceRolePort,
  type SourceRoleState,
  type TargetRoleInput,
  type TargetRolePort,
  type TargetRoleState,
} from "./roles";

export interface TransactionContextInput {
  readonly source: ModelInstance<SourceRoleInput, SourceRoleState, SourceRolePort>;
  readonly target: ModelInstance<TargetRoleInput, TargetRoleState, TargetRolePort>;
  readonly onOutcome?: (ok: boolean, error?: string) => void;
}

export interface TransactionContextView {
  readonly sourceAccountId: string;
  readonly targetAccountId: string;
  readonly sourceTransferredOut: number;
  readonly sourceDailyLimit: number;
  readonly targetReceivedTotal: number;
  readonly completedCount: number;
  readonly lastError: string | undefined;
}

export interface TransactionContextPort {
  view: SnapshotRootId<TransactionContextView>;
  execute: Signal<[amount: number]>;
}

const txContextPort = Behavon.createPort<TransactionContextPort>({
  view: Behavon.SnapshotType(),
  execute: Behavon.SignalType(),
});

const txContextStates = Behavon.createId({
  completedCount: Behavon.StateType<number>(),
});

/**
 * Weaving Model (Context 1): TransactionContext.
 * Weaves a `SourceRole` and a `TargetRole` into one atomic money-transfer collaboration.
 * If either role fails (daily limit exceeded or insufficient funds), the whole transaction rolls back.
 */
export const TransactionContext: Model<
  TransactionContextInput,
  TransactionContextView,
  TransactionContextPort
> = (input) => {
  const viewId = Behavon.useExport(txContextPort, "view");
  const [sourceState] = Behavon.useModel(input.source);
  const [targetState] = Behavon.useModel(input.target);
  const [completedCount] = Behavon.useLabelState(txContextStates.completedCount, 0);
  const [lastError, setLastError] = Behavon.useState<string | undefined>(undefined);

  const view: TransactionContextView = Behavon.useMemo(
    () => ({
      sourceAccountId: sourceState.accountId,
      targetAccountId: targetState.accountId,
      sourceTransferredOut: sourceState.transferredOut,
      sourceDailyLimit: sourceState.dailyLimit,
      targetReceivedTotal: targetState.receivedTotal,
      completedCount,
      lastError,
    }),
    [sourceState, targetState, completedCount, lastError],
  );

  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => {
    publish(view);
  }, [view, publish]);

  const execute = Behavon.useCallback(
    (amount: number) => {
      if (sourceState.accountId === targetState.accountId) {
        setLastError("same-account-transfer");
        input.onOutcome?.(false, "same-account-transfer");
        return;
      }
      const txId = Behavon.createId();
      Behavon.transaction.start(txId, [txContextStates.completedCount]);
      try {
        Behavon.transaction.run(txId, ({ set }) => {
          // Deposit first, then withdraw: if SourceRole fails (limit or funds), TargetRole rolls back too.
          input.target.transferIn(amount);
          input.source.transferOut(amount);
          set(txContextStates.completedCount, (c) => c + 1);
        });
      } catch (reason) {
        if (reason instanceof InsufficientFundsError || reason instanceof DailyLimitExceededError) {
          setLastError(reason.message);
          input.onOutcome?.(false, reason.message);
          return;
        }
        throw reason;
      }
      Behavon.transaction.commit(txId);
      setLastError(undefined);
      input.onOutcome?.(true);
    },
    [input, sourceState.accountId, targetState.accountId, setLastError],
  );
  Behavon.useSignal(txContextPort, "execute", execute);
  Behavon.useExport(txContextPort, "execute");

  return view;
};

/**
 * Binds `sourceAccount` to `SourceRole` and `targetAccount` to `TargetRole` inside a TransactionContext.
 * Disposing unbinds the roles without disposing the underlying Account players.
 */
export function createTransactionContext(
  sourceAccount: AccountRef,
  targetAccount: AccountRef,
  options?: { readonly dailyLimit?: number; readonly onOutcome?: (ok: boolean, error?: string) => void },
) {
  const source = Behavon.createModel(SourceRole, {
    player: sourceAccount,
    dailyLimit: options?.dailyLimit ?? Number.POSITIVE_INFINITY,
  });
  const target = Behavon.createModel(TargetRole, { player: targetAccount });
  const context = Behavon.createModel(TransactionContext, {
    source,
    target,
    onOutcome: options?.onOutcome,
  });
  return {
    context,
    dispose() {
      context.dispose();
      target.dispose();
      source.dispose();
    },
  };
}
