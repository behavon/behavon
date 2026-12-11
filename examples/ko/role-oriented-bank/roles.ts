import Behavon, {
  type Model,
  type Signal,
  type SnapshotRootId,
  type TypedModelRef,
} from "behavon";
import type { AccountPort, AccountState } from "./account";

export type AccountRef = TypedModelRef<AccountPort>;

function readPlayer(player: AccountRef): AccountState {
  const snap = Behavon.getSnapshot(player.view)();
  if (snap === undefined) {
    throw new Error("Account snapshot is not yet published");
  }
  return snap;
}

export class DailyLimitExceededError extends Error {
  constructor(readonly accountId: string, readonly limit: number, readonly attempted: number) {
    super(`Account ${accountId}: daily limit ${limit} exceeded (attempted total ${attempted})`);
    this.name = "DailyLimitExceededError";
  }
}

// =========================================================================
// Role 1: SourceRole (withdrawal role with per-role daily transfer limit)
// =========================================================================
export interface SourceRoleInput {
  readonly player: AccountRef;
  readonly dailyLimit: number;
}

export interface SourceRoleState {
  readonly accountId: string;
  readonly playerBalance: number;
  readonly dailyLimit: number;
  readonly transferredOut: number;
}

export interface SourceRolePort {
  view: SnapshotRootId<SourceRoleState>;
  transferOut: Signal<[amount: number]>;
}

const sourceRolePort = Behavon.createPort<SourceRolePort>({
  view: Behavon.SnapshotType(),
  transferOut: Behavon.SignalType(),
});

const sourceStates = Behavon.createId({
  transferredOut: Behavon.StateType<number>(),
});

export const SourceRole: Model<SourceRoleInput, SourceRoleState, SourceRolePort> = (input) => {
  const viewId = Behavon.useExport(sourceRolePort, "view");
  const [playerState, setPlayerState] = Behavon.useState<AccountState>(() => readPlayer(input.player));
  const [transferredOut] = Behavon.useLabelState(sourceStates.transferredOut, 0);

  // Subscribe via Snapshot (multi-observer) instead of useModel (single-observer)
  // so the same Account player can participate in multiple contexts simultaneously.
  Behavon.useEffect(() => {
    const sync = () => {
      const next = Behavon.getSnapshot(input.player.view)();
      if (next !== undefined) setPlayerState(next);
    };
    sync();
    return Behavon.subscribe(input.player.view)(sync);
  }, [input.player, setPlayerState]);

  const state: SourceRoleState = Behavon.useMemo(
    () => ({
      accountId: playerState.id,
      playerBalance: playerState.balance,
      dailyLimit: input.dailyLimit,
      transferredOut,
    }),
    [playerState.id, playerState.balance, input.dailyLimit, transferredOut],
  );

  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => {
    publish(state);
  }, [state, publish]);

  const transferOut = Behavon.useCallback(
    (amount: number) => {
      const txId = Behavon.createId();
      Behavon.transaction.start(txId, [sourceStates.transferredOut]);
      Behavon.transaction.run(txId, ({ get, set }) => {
        const nextTotal = get(sourceStates.transferredOut) + amount;
        if (nextTotal > input.dailyLimit) {
          throw new DailyLimitExceededError(playerState.id, input.dailyLimit, nextTotal);
        }
        input.player.withdraw(amount);
        set(sourceStates.transferredOut, nextTotal);
      });
      Behavon.transaction.commit(txId);
    },
    [input.dailyLimit, input.player, playerState.id],
  );
  Behavon.useSignal(sourceRolePort, "transferOut", transferOut);
  Behavon.useExport(sourceRolePort, "transferOut");

  return state;
};

// =========================================================================
// Role 2: TargetRole (deposit-receiving role tracking incoming statistics)
// =========================================================================
export interface TargetRoleInput {
  readonly player: AccountRef;
}

export interface TargetRoleState {
  readonly accountId: string;
  readonly playerBalance: number;
  readonly receivedCount: number;
  readonly receivedTotal: number;
}

export interface TargetRolePort {
  view: SnapshotRootId<TargetRoleState>;
  transferIn: Signal<[amount: number]>;
}

const targetRolePort = Behavon.createPort<TargetRolePort>({
  view: Behavon.SnapshotType(),
  transferIn: Behavon.SignalType(),
});

const targetStates = Behavon.createId({
  receivedCount: Behavon.StateType<number>(),
  receivedTotal: Behavon.StateType<number>(),
});

export const TargetRole: Model<TargetRoleInput, TargetRoleState, TargetRolePort> = (input) => {
  const viewId = Behavon.useExport(targetRolePort, "view");
  const [playerState, setPlayerState] = Behavon.useState<AccountState>(() => readPlayer(input.player));
  const [receivedCount] = Behavon.useLabelState(targetStates.receivedCount, 0);
  const [receivedTotal] = Behavon.useLabelState(targetStates.receivedTotal, 0);

  Behavon.useEffect(() => {
    const sync = () => {
      const next = Behavon.getSnapshot(input.player.view)();
      if (next !== undefined) setPlayerState(next);
    };
    sync();
    return Behavon.subscribe(input.player.view)(sync);
  }, [input.player, setPlayerState]);

  const state: TargetRoleState = Behavon.useMemo(
    () => ({
      accountId: playerState.id,
      playerBalance: playerState.balance,
      receivedCount,
      receivedTotal,
    }),
    [playerState.id, playerState.balance, receivedCount, receivedTotal],
  );

  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => {
    publish(state);
  }, [state, publish]);

  const transferIn = Behavon.useCallback(
    (amount: number) => {
      const txId = Behavon.createId();
      Behavon.transaction.start(txId, [targetStates.receivedCount, targetStates.receivedTotal]);
      Behavon.transaction.run(txId, ({ set }) => {
        input.player.deposit(amount);
        set(targetStates.receivedCount, (c) => c + 1);
        set(targetStates.receivedTotal, (t) => t + amount);
      });
      Behavon.transaction.commit(txId);
    },
    [input.player],
  );
  Behavon.useSignal(targetRolePort, "transferIn", transferIn);
  Behavon.useExport(targetRolePort, "transferIn");

  return state;
};

// =========================================================================
// Role 3: SavingsRole (interest-bearing role dynamically bound/unbound by Bank)
// =========================================================================
export interface SavingsRoleInput {
  readonly player: AccountRef;
  readonly interestRate: number;
}

export interface SavingsRoleState {
  readonly accountId: string;
  readonly playerBalance: number;
  readonly interestRate: number;
  readonly accruedInterest: number;
}

export interface SavingsRolePort {
  view: SnapshotRootId<SavingsRoleState>;
  applyInterest: Signal;
}

const savingsRolePort = Behavon.createPort<SavingsRolePort>({
  view: Behavon.SnapshotType(),
  applyInterest: Behavon.SignalType(),
});

export const SavingsRole: Model<SavingsRoleInput, SavingsRoleState, SavingsRolePort> = (input) => {
  const viewId = Behavon.useExport(savingsRolePort, "view");
  const [playerState, setPlayerState] = Behavon.useState<AccountState>(() => readPlayer(input.player));
  const [accruedInterest, setAccruedInterest] = Behavon.useState(0);

  Behavon.useEffect(() => {
    const sync = () => {
      const next = Behavon.getSnapshot(input.player.view)();
      if (next !== undefined) setPlayerState(next);
    };
    sync();
    return Behavon.subscribe(input.player.view)(sync);
  }, [input.player, setPlayerState]);

  const state: SavingsRoleState = Behavon.useMemo(
    () => ({
      accountId: playerState.id,
      playerBalance: playerState.balance,
      interestRate: input.interestRate,
      accruedInterest,
    }),
    [playerState.id, playerState.balance, input.interestRate, accruedInterest],
  );

  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => {
    publish(state);
  }, [state, publish]);

  const applyInterest = Behavon.useCallback(() => {
    const currentBalance = readPlayer(input.player).balance;
    const interest = Math.floor(currentBalance * input.interestRate);
    if (interest <= 0) return;
    input.player.deposit(interest);
    setAccruedInterest((prev) => prev + interest);
  }, [input.interestRate, input.player, setAccruedInterest]);
  Behavon.useSignal(savingsRolePort, "applyInterest", applyInterest);
  Behavon.useExport(savingsRolePort, "applyInterest");

  return state;
};
