import Behavon, { type Model, type Signal, type SnapshotRootId, type TypedModelRef } from "behavon";
import { band, edit, increment, initial, reduceTotals, sensorReading, type Factory } from "./types";
import { bankDriver, independent, panelDriver, sensorObservers, type Balances, type Panels } from "./contracts";

// --- Scenario 1: Pure state transitions + derived calculation ---

interface PurePort {
  finish: Signal;
  checksum: SnapshotRootId<number>;
  add: Signal<[value: number]>;
}

const purePort = Behavon.createPort<PurePort>({
  finish: Behavon.SignalType(),
  checksum: Behavon.SnapshotType(),
  add: Behavon.SignalType(),
});

const PureModel: Model<undefined, number, PurePort> = () => {
  const checksumId = Behavon.useExport(purePort, "checksum");
  const [count, setCount] = Behavon.useState(0);
  const [sum, setSum] = Behavon.useState(0);
  const checksum = Behavon.useMemo(() => (count === 0 ? 0 : Math.round((sum / count) * 100) + sum), [count, sum]);
  const [, publish] = Behavon.useSnapshot(checksumId);
  const finish = Behavon.useCallback(() => publish(checksum), [checksum, publish]);
  Behavon.useSignal(purePort, "finish", finish);
  Behavon.useExport(purePort, "finish");

  const add = Behavon.useCallback((value: number) => {
    setCount((c) => c + 1);
    setSum((s) => s + value);
  }, [setCount, setSum]);
  Behavon.useSignal(purePort, "add", add);
  Behavon.useExport(purePort, "add");

  return checksum;
};

const Ledger: Model<undefined, number, PurePort> = () => {
  const id = Behavon.useExport(purePort, "checksum");
  const [, publish] = Behavon.useSnapshot(id);
  const [state, dispatch] = Behavon.useReducer(reduceTotals, initial);
  const add = Behavon.useCallback((value: number) => dispatch({ value }), [dispatch]);
  const finish = Behavon.useCallback(() => publish(state.checksum), [publish, state]);
  Behavon.useSignal(purePort, "add", add);
  Behavon.useExport(purePort, "add");
  Behavon.useSignal(purePort, "finish", finish);
  Behavon.useExport(purePort, "finish");
  return state.checksum;
};
const Accumulator: Model<undefined, undefined, PurePort> = () => {
  const id = Behavon.useExport(purePort, "checksum");
  const [, publish] = Behavon.useSnapshot(id);
  const count = Behavon.useMutable(0);
  const sum = Behavon.useMutable(0);
  const result = Behavon.useMutable(0);
  const add = Behavon.useCallback((value: number) => {
    count.set(count.get() + 1);
    sum.set(sum.get() + value);
    result.set(Math.round(sum.get() / count.get() * 100) + sum.get());
  }, [count, result, sum]);
  const finish = Behavon.useCallback(() => publish(result.get()), [publish, result]);
  Behavon.useSignal(purePort, "add", add);
  Behavon.useExport(purePort, "add");
  Behavon.useSignal(purePort, "finish", finish);
  Behavon.useExport(purePort, "finish");
  return undefined;
};

// --- Scenario 2: High-frequency internal calculation vs low-frequency screen publish ---

interface SensorPort {
  displayBand: SnapshotRootId<number>;
  push: Signal<[reading: number]>;
}

const sensorPort = Behavon.createPort<SensorPort>({
  displayBand: Behavon.SnapshotType(),
  push: Behavon.SignalType(),
});

const SensorModel: Model<number, number, SensorPort> = (scale) => {
  const displayId = Behavon.useExport(sensorPort, "displayBand");
  const [window, setWindow] = Behavon.useState<readonly number[]>([]);
  const displayed = Behavon.useMemo(() => band(window, scale), [window, scale]);

  const [, publish] = Behavon.useSnapshot(displayId);
  Behavon.useEffect(() => publish(displayed), [displayed, publish]);

  const push = Behavon.useCallback((reading: number) => {
    setWindow((current) => (current.length >= 10 ? [...current.slice(1), reading] : [...current, reading]));
  }, [setWindow]);
  Behavon.useSignal(sensorPort, "push", push);
  Behavon.useExport(sensorPort, "push");

  return displayed;
};

// --- Scenario 3: Isolated concerns (N independent Models) ---

interface PanelGroupPort {
  values: SnapshotRootId<Readonly<Record<number, number>>>;
  set: Signal<[index: number, value: number]>;
}

const group = Behavon.createPort<PanelGroupPort>({
  values: Behavon.SnapshotType(),
  set: Behavon.SignalType(),
});

const PanelGroup: Model<undefined, undefined, PanelGroupPort> = () => {
  const id = Behavon.useExport(group, "values");
  const [, publish] = Behavon.useSnapshot(id);
  // Synchronous publication also supports React commits without a transaction.
  const values = Behavon.useMutable<Record<number, number>>({});
  const set = Behavon.useCallback((index: number, value: number) => {
    const next = { ...values.get(), [index]: value };
    values.set(next);
    publish(next);
  }, [publish, values]);
  Behavon.useSignal(group, "set", set);
  Behavon.useExport(group, "set");

  return undefined;
};

interface PanelPort {
  value: SnapshotRootId<number>;
  set: Signal<[next: number]>;
}

const panelPort = Behavon.createPort<PanelPort>({
  value: Behavon.SnapshotType(),
  set: Behavon.SignalType(),
});

const PanelModel: Model<number, number, PanelPort> = (initial) => {
  const valueId = Behavon.useExport(panelPort, "value");
  const [, publish] = Behavon.useSnapshot(valueId);
  const set = Behavon.useCallback((next: number) => publish(next), [publish]);
  Behavon.useSignal(panelPort, "set", set);
  Behavon.useExport(panelPort, "set");

  return initial;
};

export function behavonPanels(size: number, central: boolean): Panels {
  if (!central) return independent(size, () => {
    const model = Behavon.createModel(PanelModel, 0);
    const read = Behavon.getSnapshot(model.value);
    return { get: () => read() ?? 0, set: n => model.set(n),
      subscribe: Behavon.subscribe(model.value), dispose: () => model.dispose() };
  });
  const model = Behavon.createModel(PanelGroup, undefined);
  const read = Behavon.getSnapshot(model.values);
  return {
    get: index => read()?.[index] ?? 0,
    set: (index, value) => model.set(index, value),
    subscribe: (_, listener) => Behavon.subscribe(model.values)(listener),
    dispose: () => model.dispose(),
  };
}

// --- Scenario 5: Incremental array rollup with useArrayState dirty indices ---

const COLS = 10;

interface GridArrayPort {
  finish: Signal;
  summary: SnapshotRootId<{ readonly total: number; readonly rowsComputed: number }>;
  editCell: Signal<[row: number, col: number, value: number]>;
}

const gridArrayPort = Behavon.createPort<GridArrayPort>({
  finish: Behavon.SignalType(),
  summary: Behavon.SnapshotType(),
  editCell: Behavon.SignalType(),
});

const GridArrayModel: Model<number, number, GridArrayPort> = (rowCount) => {
  const summaryId = Behavon.useExport(gridArrayPort, "summary");
  const [rows, setAt, dirty] = Behavon.useArrayState<readonly (readonly number[])[]>(() =>
    Array.from({ length: rowCount }, () => Array.from({ length: COLS }, () => 1)),
  );
  const rowSums = Behavon.useMutable<number[] | undefined>(undefined);
  const totalRef = Behavon.useMutable(rowCount);
  const computedRef = Behavon.useMutable(0);

  const [, publish] = Behavon.useSnapshot(summaryId);
  Behavon.useEffect(() => {
    let sums = rowSums.get();
    if (sums === undefined) {
      sums = Array.from({ length: rowCount }, () => 1);
      rowSums.set(sums);
    }
    if (!dirty.isInitial && dirty.has()) {
      let total = totalRef.get();
      let computed = computedRef.get();
      for (const r of dirty.indices()) {
        const nextSum = Math.max(...rows[r]);
        total += nextSum - sums[r];
        sums[r] = nextSum;
        computed += 1;
      }
      totalRef.set(total);
      computedRef.set(computed);
    }
  }, [computedRef, dirty, rowCount, rowSums, rows, totalRef]);

  const finish = Behavon.useCallback(() => {
    publish({ total: totalRef.get(), rowsComputed: computedRef.get() });
  }, [computedRef, publish, totalRef]);
  Behavon.useSignal(gridArrayPort, "finish", finish);
  Behavon.useExport(gridArrayPort, "finish");

  const editCell = Behavon.useCallback((row: number, col: number, value: number) => {
    setAt([row, col], value);
  }, [setAt]);
  Behavon.useSignal(gridArrayPort, "editCell", editCell);
  Behavon.useExport(gridArrayPort, "editCell");

  return totalRef.get();
};

const DeltaGrid: Model<{ rows: number[][]; live: boolean }, undefined, GridArrayPort> = ({ rows, live }) => {
  const id = Behavon.useExport(gridArrayPort, "summary");
  const [, publish] = Behavon.useSnapshot(id);
  const cells = Behavon.useMutable(rows);
  const total = Behavon.useMutable(rows.length * COLS);
  const finish = Behavon.useCallback(() => {
    publish({ total: total.get(), rowsComputed: 0 });
  }, [publish, total]);
  const editCell = Behavon.useCallback((row: number, col: number, value: number) => {
    const line = cells.get()[row];
    const delta = value - line[col];
    line[col] = value;
    total.set(total.get() + delta);
    if (live && delta) finish();
  }, [cells, finish, live, total]);
  Behavon.useSignal(gridArrayPort, "finish", finish);
  Behavon.useExport(gridArrayPort, "finish");
  Behavon.useSignal(gridArrayPort, "editCell", editCell);
  Behavon.useExport(gridArrayPort, "editCell");
  return undefined;
};

// --- Scenario 6: Cross-Model atomic transaction & rollback ---

class InsufficientBalanceError extends Error {}

interface TxAccountPort {
  balance: SnapshotRootId<number>;
  deposit: Signal<[amount: number]>;
  withdraw: Signal<[amount: number]>;
}

const txAccountPort = Behavon.createPort<TxAccountPort>({
  balance: Behavon.SnapshotType(),
  deposit: Behavon.SignalType(),
  withdraw: Behavon.SignalType(),
});

const txAccountStates = Behavon.createId({ balance: Behavon.StateType<number>() });

const TxAccountModel: Model<number, number, TxAccountPort> = (initial) => {
  const balanceId = Behavon.useExport(txAccountPort, "balance");
  const [balance] = Behavon.useLabelState(txAccountStates.balance, initial);
  const [, publish] = Behavon.useSnapshot(balanceId);
  Behavon.useEffect(() => publish(balance), [balance, publish]);

  const deposit = Behavon.useCallback((amount: number) => {
    const txId = Behavon.createId();
    Behavon.transaction.start(txId, [txAccountStates.balance]);
    Behavon.transaction.run(txId, ({ set }) => {
      set(txAccountStates.balance, (prev) => prev + amount);
    });
    Behavon.transaction.commit(txId);
  }, []);
  Behavon.useSignal(txAccountPort, "deposit", deposit);
  Behavon.useExport(txAccountPort, "deposit");

  const withdraw = Behavon.useCallback((amount: number) => {
    const txId = Behavon.createId();
    Behavon.transaction.start(txId, [txAccountStates.balance]);
    Behavon.transaction.run(txId, ({ get, set }) => {
      const current = get(txAccountStates.balance);
      if (current < amount) throw new InsufficientBalanceError("insufficient");
      set(txAccountStates.balance, current - amount);
    });
    Behavon.transaction.commit(txId);
  }, []);
  Behavon.useSignal(txAccountPort, "withdraw", withdraw);
  Behavon.useExport(txAccountPort, "withdraw");

  return balance;
};

interface TxCoordinatorPort {
  balances: SnapshotRootId<Balances>;
  transfer: Signal<[direction: "ab" | "ba", amount: number]>;
}

const txCoordinatorPort = Behavon.createPort<TxCoordinatorPort>({
  balances: Behavon.SnapshotType(),
  transfer: Behavon.SignalType(),
});

interface TxCoordinatorInput {
  readonly accountA: TypedModelRef<TxAccountPort>;
  readonly accountB: TypedModelRef<TxAccountPort>;
}

const TxCoordinatorModel: Model<TxCoordinatorInput, undefined, TxCoordinatorPort> = (input) => {
  const id = Behavon.useExport(txCoordinatorPort, "balances");
  const [, publish] = Behavon.useSnapshot(id);
  const readA = Behavon.getSnapshot(input.accountA.balance);
  const readB = Behavon.getSnapshot(input.accountB.balance);
  const report = Behavon.useCallback(() => {
    publish([readA()!, readB()!, 0]);
  }, [readA, readB, publish]);
  Behavon.useEffect(() => report(), [report]);
  const accountA = Behavon.usePort(input.accountA);
  const accountB = Behavon.usePort(input.accountB);

  const transfer = Behavon.useCallback((direction: "ab" | "ba", amount: number) => {
    const [from, to] = direction === "ab" ? [accountA, accountB] : [accountB, accountA];
    const txId = Behavon.createId();
    Behavon.transaction.start(txId, []);
    try {
      Behavon.transaction.run(txId, () => {
        to.deposit(amount);
        from.withdraw(amount);
      });
      Behavon.transaction.commit(txId);
      report();
    } catch (error) {
      if (!(error instanceof InsufficientBalanceError)) throw error;
    }
  }, [accountA, accountB, report]);
  Behavon.useSignal(txCoordinatorPort, "transfer", transfer);
  Behavon.useExport(txCoordinatorPort, "transfer");

  return undefined;
};


const SingleBank: Model<boolean, undefined, TxCoordinatorPort> = (audit) => {
  const id = Behavon.useExport(txCoordinatorPort, "balances");
  const [, publish] = Behavon.useSnapshot(id);
  const balances = Behavon.useMutable<Balances>([10000, 10000, 0]);
  const transfer = Behavon.useCallback((direction: "ab" | "ba", n: number) => {
    const [a, b, count] = balances.get();
    const delta = direction === "ab" ? n : -n;
    if (a < delta || b < -delta) return;
    const next: Balances = [a - delta, b + delta, audit ? count + 1 : 0];
    balances.set(next);
    publish(next);
  }, [audit, balances, publish]);
  Behavon.useSignal(txCoordinatorPort, "transfer", transfer);
  Behavon.useExport(txCoordinatorPort, "transfer");
  return undefined;
};

export function independentBank() {
  const accountA = Behavon.createModel(TxAccountModel, 10_000);
  const accountB = Behavon.createModel(TxAccountModel, 10_000);
  const bank = Behavon.createModel(TxCoordinatorModel, { accountA, accountB });
  return { bank, accountA, accountB, dispose() { bank.dispose(); accountA.dispose(); accountB.dispose(); } };
}

const WindowAccumulator: Model<undefined, undefined, PurePort> = () => {
  const id = Behavon.useExport(purePort, "checksum");
  const [, publish] = Behavon.useSnapshot(id);
  const values = Behavon.useMutable<number[]>([]);
  const result = Behavon.useMutable(20);
  const add = Behavon.useCallback((value: number) => {
    const window = values.get();
    if (window.length === 10) window.shift();
    window.push(value);
    result.set(band(window, 1));
  }, [result, values]);
  const finish = Behavon.useCallback(() => publish(result.get()), [publish, result]);
  Behavon.useSignal(purePort, "add", add);
  Behavon.useExport(purePort, "add");
  Behavon.useSignal(purePort, "finish", finish);
  Behavon.useExport(purePort, "finish");
  return undefined;
};

export const createBehavon: Factory = job => {
  const { scenario, variant, size, metrics } = job;
  if (scenario === "pure-updates" || (scenario === "high-freq-boundary" && variant === "B")) {
    const sensor = scenario === "high-freq-boundary";
    const model = sensor ? Behavon.createModel(WindowAccumulator, undefined)
      : variant === "B" ? Behavon.createModel(Accumulator, undefined)
      : variant === "A" ? Behavon.createModel(PureModel, undefined) : Behavon.createModel(Ledger, undefined);
    return {
      deferred: variant !== "B",
      step: i => model.add(sensor ? sensorReading(i) : increment(i)),
      finish: () => model.finish(),
      read: () => Behavon.getSnapshot(model.checksum)() ?? NaN,
      dispose: () => model.dispose(),
    };
  }
  if (scenario === "high-freq-boundary") {
    const model = Behavon.createModel(SensorModel, 1);
    const get = Behavon.getSnapshot(model.displayBand);
    const read = () => get() ?? NaN;
    const off = sensorObservers(job, Behavon.subscribe(model.displayBand), read);
    return {
      deferred: true, step: i => model.push(sensorReading(i)), read,
      dispose() { off(); model.dispose(); },
    };
  }
  if (scenario === "isolated-concerns" || scenario === "subscriber-fanout") return panelDriver(job, behavonPanels);
  if (scenario === "incremental-array") {
    const live = variant === "C";
    const model = variant === "A" ? Behavon.createModel(GridArrayModel, size)
      : Behavon.createModel(DeltaGrid, { rows: Array.from({ length: size }, () => Array(COLS).fill(1)), live });
    const get = Behavon.getSnapshot(model.summary);
    const off = live ? Behavon.subscribe(model.summary)(() => { metrics.checks++; metrics.notifications++; }) : undefined;
    return {
      deferred: variant === "A",
      step(i) {
        const { row, col, value } = edit(i, size);
        model.editCell(row, col, value);
      },
      finish() { if (!live) model.finish(); },
      read() { metrics.rows = get()!.rowsComputed; return get()!.total; },
      dispose() { off?.(); model.dispose(); },
    };
  }

  const split = variant === "A" ? independentBank() : undefined;
  const bank = split?.bank ?? Behavon.createModel(SingleBank, variant === "C");
  const get = Behavon.getSnapshot(bank.balances);
  const account = (ref: TypedModelRef<TxAccountPort>) => {
    const read = Behavon.getSnapshot(ref.balance);
    return { get: () => read()!, subscribe: Behavon.subscribe(ref.balance) };
  };
  return bankDriver({
    accounts: split && [account(split.accountA), account(split.accountB)],
    get: () => get() ?? [10000, 10000, 0],
    subscribe: Behavon.subscribe(bank.balances),
    transfer: delta => bank.transfer(delta > 0 ? "ab" : "ba", Math.abs(delta)),
    dispose() { if (split) split.dispose(); else bank.dispose(); },
  }, job);
};
