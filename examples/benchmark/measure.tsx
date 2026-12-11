import Behavon, {
  type Model,
  type Signal,
  type Slot,
  type SnapshotRootId,
  type TypedModelRef,
} from "behavon";
import { createStore } from "zustand/vanilla";
import { configureStore, createSelector, createSlice, type PayloadAction } from "@reduxjs/toolkit";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { useSyncExternalStore } from "react";
import { distribution } from "./statistics";

export const libraries = ["Behavon", "Zustand", "Redux Toolkit"] as const;
export type Library = (typeof libraries)[number];
export type Variant = "A" | "B" | "C";
type Off = () => void;

// --- Symmetric single-value channel for subscription / React / burst cases (9, 11, 14, 18, 19, 20) ---
type Cell<T> = { get(): T; set(value: T): void; subscribe(f: Off): Off; dispose(): void };
type CellPort = { change: Signal<[unknown]>; snapshot: SnapshotRootId<unknown> };
const cellPort = Behavon.createPort<CellPort>({
  change: Behavon.SignalType(),
  snapshot: Behavon.SnapshotType(),
});
const ValueModel: Model<unknown, undefined, CellPort> = () => {
  const id = Behavon.useExport(cellPort, "snapshot");
  const [, publish] = Behavon.useSnapshot(id);
  const change = Behavon.useCallback((next: unknown) => {
    publish(next);
  }, [publish]);
  Behavon.useSignal(cellPort, "change", change);
  Behavon.useExport(cellPort, "change");
  return undefined;
};

function make<T>(lib: Library, initial: T): Cell<T> {
  if (lib === "Behavon") {
    const ref = Behavon.createModel(ValueModel, initial);
    const change = ref.change;
    const read = Behavon.getSnapshot(ref.snapshot);
    let hasUndefined = false;
    return {
      get: () => {
        const value = read();
        return (value !== undefined ? value : hasUndefined ? undefined : initial) as T;
      },
      set: (t) => {
        hasUndefined = t === undefined;
        change(t);
      },
      subscribe: Behavon.subscribe(ref.snapshot),
      dispose: () => ref.dispose(),
    };
  }
  if (lib === "Zustand") {
    const store = createStore<T>(() => initial);
    return {
      get: store.getState,
      set: (t) => store.setState(t, true),
      subscribe: store.subscribe,
      dispose() {},
    };
  }
  const store = configureStore({
    devTools: false,
    reducer: (state: T = initial, action: { type: string; payload?: T }) =>
      action.type === "write" ? (action.payload as T) : state,
    middleware: (defaults) => defaults({ immutableCheck: false, serializableCheck: false }),
  });
  return {
    get: () => store.getState() as T,
    set: (payload) => {
      store.dispatch({ type: "write", payload });
    },
    subscribe: store.subscribe,
    dispose() {},
  };
}

// --- Scenario 8A/8B & 15B: Domain Module Unit (equal state + derived + action + active subscription + teardown) ---
interface DomainUnit {
  apply(delta: number): void;
  read(): number;
  dispose(): void;
}
type DomainPort = { apply: Signal<[delta: number]>; summary: SnapshotRootId<number> };
const domainPort = Behavon.createPort<DomainPort>({
  apply: Behavon.SignalType(),
  summary: Behavon.SnapshotType(),
});
const DomainModel: Model<undefined, number, DomainPort> = () => {
  const summaryId = Behavon.useExport(domainPort, "summary");
  const [, publish] = Behavon.useSnapshot(summaryId);
  const a = Behavon.useMutable(0);
  const b = Behavon.useMutable(0);
  const summary = Behavon.useMutable(0);
  const apply = Behavon.useCallback((delta: number) => {
    const nextA = a.get() + delta;
    const nextB = b.get() + 1;
    const nextSummary = nextA + nextB - 1;
    a.set(nextA);
    b.set(nextB);
    summary.set(nextSummary);
    publish(nextSummary);
  }, [a, b, publish, summary]);
  Behavon.useSignal(domainPort, "apply", apply);
  Behavon.useExport(domainPort, "apply");
  return 0;
};

const domainSlice = createSlice({
  name: "domain",
  initialState: { a: 0, b: 0, summary: 0 },
  reducers: {
    apply(state: { a: number; b: number; summary: number }, { payload }: PayloadAction<number>) {
      state.a += payload;
      state.b += 1;
      state.summary = state.a + state.b - 1;
    },
  },
});

function createDomainUnit(lib: Library, onNotify?: () => void): DomainUnit {
  if (lib === "Behavon") {
    const ref = Behavon.createModel(DomainModel, undefined);
    const applyFn = ref.apply;
    const read = Behavon.getSnapshot(ref.summary);
    let observed = 0;
    const off = Behavon.subscribe(ref.summary)(() => {
      observed = read() ?? 0;
      onNotify?.();
    });
    return {
      apply: (d) => applyFn(d),
      read: () => observed || (read() ?? 0),
      dispose: () => {
        off();
        ref.dispose();
      },
    };
  }
  if (lib === "Zustand") {
    const store = createStore(() => ({ a: 0, b: 0, summary: 0 }));
    let observed = 0;
    const off = store.subscribe((state) => {
      observed = state.summary;
      onNotify?.();
    });
    return {
      apply: (delta) => {
        const cur = store.getState();
        const a = cur.a + delta;
        const b = cur.b + 1;
        store.setState({ a, b, summary: a + b - 1 }, true);
      },
      read: () => observed,
      dispose: () => {
        off();
      },
    };
  }
  const store = configureStore({
    devTools: false,
    reducer: domainSlice.reducer,
    middleware: (defaults) => defaults({ immutableCheck: false, serializableCheck: false }),
  });
  let observed = 0;
  const off = store.subscribe(() => {
    observed = store.getState().summary;
    onNotify?.();
  });
  return {
    apply: (delta) => {
      store.dispatch(domainSlice.actions.apply(delta));
    },
    read: () => observed,
    dispose: () => {
      off();
    },
  };
}

// --- Scenario 10: Idiomatic Derived Values (Sequential 20, Parallel 20, Diamond Glitch-Free) ---
type DerivedPort = { set: Signal<[value: number]>; output: SnapshotRootId<number> };
const derivedPort = Behavon.createPort<DerivedPort>({
  set: Behavon.SignalType(),
  output: Behavon.SnapshotType(),
});

const DerivedChainModel: Model<undefined, number, DerivedPort> = () => {
  const outId = Behavon.useExport(derivedPort, "output");
  const [input, setInput] = Behavon.useState(0);
  const s1 = Behavon.useMemo(() => input + 1, [input]);
  const s2 = Behavon.useMemo(() => s1 + 1, [s1]);
  const s3 = Behavon.useMemo(() => s2 + 1, [s2]);
  const s4 = Behavon.useMemo(() => s3 + 1, [s3]);
  const s5 = Behavon.useMemo(() => s4 + 1, [s4]);
  const s6 = Behavon.useMemo(() => s5 + 1, [s5]);
  const s7 = Behavon.useMemo(() => s6 + 1, [s6]);
  const s8 = Behavon.useMemo(() => s7 + 1, [s7]);
  const s9 = Behavon.useMemo(() => s8 + 1, [s8]);
  const s10 = Behavon.useMemo(() => s9 + 1, [s9]);
  const s11 = Behavon.useMemo(() => s10 + 1, [s10]);
  const s12 = Behavon.useMemo(() => s11 + 1, [s11]);
  const s13 = Behavon.useMemo(() => s12 + 1, [s12]);
  const s14 = Behavon.useMemo(() => s13 + 1, [s13]);
  const s15 = Behavon.useMemo(() => s14 + 1, [s14]);
  const s16 = Behavon.useMemo(() => s15 + 1, [s15]);
  const s17 = Behavon.useMemo(() => s16 + 1, [s16]);
  const s18 = Behavon.useMemo(() => s17 + 1, [s17]);
  const s19 = Behavon.useMemo(() => s18 + 1, [s18]);
  const s20 = Behavon.useMemo(() => s19 + 1, [s19]);
  const total = Behavon.useMemo(
    () =>
      s1 + s2 + s3 + s4 + s5 + s6 + s7 + s8 + s9 + s10 +
      s11 + s12 + s13 + s14 + s15 + s16 + s17 + s18 + s19 + s20,
    [s1, s2, s3, s4, s5, s6, s7, s8, s9, s10, s11, s12, s13, s14, s15, s16, s17, s18, s19, s20],
  );
  const [, publish] = Behavon.useSnapshot(outId);
  Behavon.useEffect(() => {
    if (input > 0) publish(total);
  }, [input, publish, total]);
  const set = Behavon.useCallback((v: number) => setInput(v), [setInput]);
  Behavon.useSignal(derivedPort, "set", set);
  Behavon.useExport(derivedPort, "set");
  return total;
};

const DerivedParallelModel: Model<undefined, number, DerivedPort> = () => {
  const outId = Behavon.useExport(derivedPort, "output");
  const [input, setInput] = Behavon.useState(0);
  const total = Behavon.useMemo(() => {
    let sum = 0;
    for (let k = 0; k < 20; k++) sum += input + 1;
    return sum;
  }, [input]);
  const [, publish] = Behavon.useSnapshot(outId);
  Behavon.useEffect(() => {
    if (input > 0) publish(total);
  }, [input, publish, total]);
  const set = Behavon.useCallback((v: number) => setInput(v), [setInput]);
  Behavon.useSignal(derivedPort, "set", set);
  Behavon.useExport(derivedPort, "set");
  return total;
};

type DiamondPort = {
  set: Signal<[value: number]>;
  output: SnapshotRootId<{ readonly left: number; readonly right: number; readonly sum: number }>;
};
const diamondPort = Behavon.createPort<DiamondPort>({
  set: Behavon.SignalType(),
  output: Behavon.SnapshotType(),
});
const DerivedDiamondModel: Model<undefined, number, DiamondPort> = () => {
  const outId = Behavon.useExport(diamondPort, "output");
  const [input, setInput] = Behavon.useState(0);
  const left = Behavon.useMemo(() => input + 1, [input]);
  const right = Behavon.useMemo(() => input + 1, [input]);
  const sum = Behavon.useMemo(() => left + right, [left, right]);
  const [, publish] = Behavon.useSnapshot(outId);
  Behavon.useEffect(() => {
    if (input > 0) publish({ left, right, sum });
  }, [input, left, publish, right, sum]);
  const set = Behavon.useCallback((v: number) => setInput(v), [setInput]);
  Behavon.useSignal(diamondPort, "set", set);
  Behavon.useExport(diamondPort, "set");
  return sum;
};

// --- Scenario 12: Idiomatic Batching ---
type BatchPortA = { writeAll: Signal<[value: number]>; snapshot: SnapshotRootId<readonly number[]> };
const batchPortA = Behavon.createPort<BatchPortA>({
  writeAll: Behavon.SignalType(),
  snapshot: Behavon.SnapshotType(),
});
const BatchArrayModel: Model<number, number, BatchPortA> = (count) => {
  const snapId = Behavon.useExport(batchPortA, "snapshot");
  const [items, setAt] = Behavon.useArrayState<readonly number[]>(() => Array<number>(count).fill(0));
  const [, publish] = Behavon.useSnapshot(snapId);
  Behavon.useEffect(() => {
    if (items[0] !== 0) publish(items);
  }, [items, publish]);
  const writeAll = Behavon.useCallback((value: number) => {
    for (let k = 0; k < count; k++) setAt([k], value);
  }, [count, setAt]);
  Behavon.useSignal(batchPortA, "writeAll", writeAll);
  Behavon.useExport(batchPortA, "writeAll");
  return items[0] ?? 0;
};

type BatchPortB = { replaceAll: Signal<[items: readonly number[]]>; snapshot: SnapshotRootId<readonly number[]> };
const batchPortB = Behavon.createPort<BatchPortB>({
  replaceAll: Behavon.SignalType(),
  snapshot: Behavon.SnapshotType(),
});
const BatchReplaceModel: Model<undefined, number, BatchPortB> = () => {
  const snapId = Behavon.useExport(batchPortB, "snapshot");
  const [items, setItems] = Behavon.useState<readonly number[]>([]);
  const [, publish] = Behavon.useSnapshot(snapId);
  Behavon.useEffect(() => {
    if (items.length > 0) publish(items);
  }, [items, publish]);
  const replaceAll = Behavon.useCallback((next: readonly number[]) => setItems(next), [setItems]);
  Behavon.useSignal(batchPortB, "replaceAll", replaceAll);
  Behavon.useExport(batchPortB, "replaceAll");
  return items.length;
};

type BatchPortC = { writeOne: Signal<[value: number]>; snapshot: SnapshotRootId<number> };
const batchPortC = Behavon.createPort<BatchPortC>({
  writeOne: Behavon.SignalType(),
  snapshot: Behavon.SnapshotType(),
});
const BatchCoalesceModel: Model<undefined, number, BatchPortC> = () => {
  const snapId = Behavon.useExport(batchPortC, "snapshot");
  const [value, setValue] = Behavon.useState(0);
  const [, publish] = Behavon.useSnapshot(snapId);
  Behavon.useEffect(() => {
    if (value > 0) publish(value);
  }, [publish, value]);
  const writeOne = Behavon.useCallback((next: number) => setValue(next), [setValue]);
  Behavon.useSignal(batchPortC, "writeOne", writeOne);
  Behavon.useExport(batchPortC, "writeOne");
  return value;
};

// --- Scenario 13: Idiomatic Large State (useArrayState path updates vs RTK Immer vs Zustand immutable path) ---
type RecordEntry = { readonly id: number; readonly value: number };
type LargeGridPort = {
  editPage: Signal<[page: number, edits: number]>;
  rows: SnapshotRootId<readonly (readonly RecordEntry[])[]>;
};
const largeGridPort = Behavon.createPort<LargeGridPort>({
  editPage: Behavon.SignalType(),
  rows: Behavon.SnapshotType(),
});
const LargeGridModel: Model<number, number, LargeGridPort> = (size) => {
  const rowsId = Behavon.useExport(largeGridPort, "rows");
  const [rows, setAt] = Behavon.useArrayState<readonly (readonly RecordEntry[])[]>(() =>
    Array.from({ length: size / 100 }, (_, page) =>
      Array.from({ length: 100 }, (_, offset) => ({ id: 100 * page + offset, value: 0 })),
    ),
  );
  const [, publish] = Behavon.useSnapshot(rowsId);
  Behavon.useEffect(() => publish(rows), [publish, rows]);
  const editPage = Behavon.useCallback((page: number, edits: number) => {
    for (let j = 0; j < edits; j++) {
      setAt([page, j], { id: page * 100 + j, value: 1 });
    }
  }, [setAt]);
  Behavon.useSignal(largeGridPort, "editPage", editPage);
  Behavon.useExport(largeGridPort, "editPage");
  return rows.length;
};

type DeepLeafPort = { setLeaf: Signal<[value: number]>; tree: SnapshotRootId<readonly unknown[]> };
const deepLeafPort = Behavon.createPort<DeepLeafPort>({
  setLeaf: Behavon.SignalType(),
  tree: Behavon.SnapshotType(),
});
function makeNestedTuple(depth: number, leaf: number): unknown[] {
  return depth === 0 ? [leaf] : [makeNestedTuple(depth - 1, leaf)];
}
const DEEP_PATH_20 = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] as const;
const DeepTupleModel: Model<undefined, number, DeepLeafPort> = () => {
  const treeId = Behavon.useExport(deepLeafPort, "tree");
  const [tree, setAt] = Behavon.useArrayState<readonly unknown[]>(() => makeNestedTuple(20, 0));
  const [, publish] = Behavon.useSnapshot(treeId);
  Behavon.useEffect(() => publish(tree), [publish, tree]);
  const setLeaf = Behavon.useCallback((value: number) => {
    (setAt as unknown as (path: readonly number[], next: unknown) => void)(DEEP_PATH_20, value);
  }, [setAt]);
  Behavon.useSignal(deepLeafPort, "setLeaf", setLeaf);
  Behavon.useExport(deepLeafPort, "setLeaf");
  return 0;
};

// --- Scenario 16: Idiomatic Dynamic Dependencies ---
type DynamicSourcePort = { emit: Signal<[value: number]> };
const dynamicSourcePort = Behavon.createPort<DynamicSourcePort>({ emit: Behavon.SignalType() });
const DynamicSourceModel: Model<undefined, undefined, DynamicSourcePort> = () => {
  const emitBody = Behavon.useCallback((_v: number) => undefined, []);
  Behavon.useSignal(dynamicSourcePort, "emit", emitBody);
  Behavon.useExport(dynamicSourcePort, "emit");
  return undefined;
};

type DynamicSinkPort = {
  receive: Slot<[value: number]>;
  retarget: Signal<[indices: readonly number[]]>;
  output: SnapshotRootId<{ readonly value: number; readonly events: number }>;
};
const dynamicSinkPort = Behavon.createPort<DynamicSinkPort>({
  receive: Behavon.SlotType(),
  retarget: Behavon.SignalType(),
  output: Behavon.SnapshotType(),
});
const DynamicWiringModel: Model<readonly TypedModelRef<DynamicSourcePort>[], number, DynamicSinkPort> = (sources) => {
  const outId = Behavon.useExport(dynamicSinkPort, "output");
  const [, publish] = Behavon.useSnapshot(outId);
  const latest = Behavon.useMutable(0);
  const count = Behavon.useMutable(0);
  const activeSet = Behavon.useMutable<ReadonlySet<TypedModelRef<DynamicSourcePort>>>(new Set());

  const receiveBody = Behavon.useCallback((value: number, meta?: { readonly source: unknown }) => {
    if (!activeSet.get().has(meta?.source as TypedModelRef<DynamicSourcePort>)) return;
    latest.set(value);
    const nextEvents = count.get() + 1;
    count.set(nextEvents);
    publish({ value, events: nextEvents });
  }, [activeSet, count, latest, publish]);
  const slot = Behavon.useSlot(dynamicSinkPort, "receive", receiveBody);

  // Static 32-source port declarations (satisfies static hook-order contract)
  const p0 = Behavon.usePort(sources[0]); const p1 = Behavon.usePort(sources[1]);
  const p2 = Behavon.usePort(sources[2]); const p3 = Behavon.usePort(sources[3]);
  const p4 = Behavon.usePort(sources[4]); const p5 = Behavon.usePort(sources[5]);
  const p6 = Behavon.usePort(sources[6]); const p7 = Behavon.usePort(sources[7]);
  const p8 = Behavon.usePort(sources[8]); const p9 = Behavon.usePort(sources[9]);
  const p10 = Behavon.usePort(sources[10]); const p11 = Behavon.usePort(sources[11]);
  const p12 = Behavon.usePort(sources[12]); const p13 = Behavon.usePort(sources[13]);
  const p14 = Behavon.usePort(sources[14]); const p15 = Behavon.usePort(sources[15]);
  const p16 = Behavon.usePort(sources[16]); const p17 = Behavon.usePort(sources[17]);
  const p18 = Behavon.usePort(sources[18]); const p19 = Behavon.usePort(sources[19]);
  const p20 = Behavon.usePort(sources[20]); const p21 = Behavon.usePort(sources[21]);
  const p22 = Behavon.usePort(sources[22]); const p23 = Behavon.usePort(sources[23]);
  const p24 = Behavon.usePort(sources[24]); const p25 = Behavon.usePort(sources[25]);
  const p26 = Behavon.usePort(sources[26]); const p27 = Behavon.usePort(sources[27]);
  const p28 = Behavon.usePort(sources[28]); const p29 = Behavon.usePort(sources[29]);
  const p30 = Behavon.usePort(sources[30]); const p31 = Behavon.usePort(sources[31]);
  Behavon.useConnect(p0.emit, slot); Behavon.useConnect(p1.emit, slot);
  Behavon.useConnect(p2.emit, slot); Behavon.useConnect(p3.emit, slot);
  Behavon.useConnect(p4.emit, slot); Behavon.useConnect(p5.emit, slot);
  Behavon.useConnect(p6.emit, slot); Behavon.useConnect(p7.emit, slot);
  Behavon.useConnect(p8.emit, slot); Behavon.useConnect(p9.emit, slot);
  Behavon.useConnect(p10.emit, slot); Behavon.useConnect(p11.emit, slot);
  Behavon.useConnect(p12.emit, slot); Behavon.useConnect(p13.emit, slot);
  Behavon.useConnect(p14.emit, slot); Behavon.useConnect(p15.emit, slot);
  Behavon.useConnect(p16.emit, slot); Behavon.useConnect(p17.emit, slot);
  Behavon.useConnect(p18.emit, slot); Behavon.useConnect(p19.emit, slot);
  Behavon.useConnect(p20.emit, slot); Behavon.useConnect(p21.emit, slot);
  Behavon.useConnect(p22.emit, slot); Behavon.useConnect(p23.emit, slot);
  Behavon.useConnect(p24.emit, slot); Behavon.useConnect(p25.emit, slot);
  Behavon.useConnect(p26.emit, slot); Behavon.useConnect(p27.emit, slot);
  Behavon.useConnect(p28.emit, slot); Behavon.useConnect(p29.emit, slot);
  Behavon.useConnect(p30.emit, slot); Behavon.useConnect(p31.emit, slot);

  const retarget = Behavon.useCallback((indices: readonly number[]) => {
    const next = new Set<TypedModelRef<DynamicSourcePort>>();
    for (const idx of indices) next.add(sources[idx]);
    activeSet.set(next);
  }, [activeSet, sources]);
  Behavon.useSignal(dynamicSinkPort, "retarget", retarget);
  Behavon.useExport(dynamicSinkPort, "retarget");
  return 0;
};

// --- Scenario 17: Idiomatic Cross-Model Messaging (usePort + useConnect Signal -> Slot) ---
type RelayNodePort = {
  inbox: Slot<[value: number]>;
  outbox: Signal<[value: number]>;
  value: SnapshotRootId<number>;
};
const relayNodePort = Behavon.createPort<RelayNodePort>({
  inbox: Behavon.SlotType(),
  outbox: Behavon.SignalType(),
  value: Behavon.SnapshotType(),
});
const RelayNodeModel: Model<() => void, undefined, RelayNodePort> = (onDeliver) => {
  const valueId = Behavon.useExport(relayNodePort, "value");
  const [, publish] = Behavon.useSnapshot(valueId);
  const outboxBody = Behavon.useCallback((_v: number) => undefined, []);
  const outbox = Behavon.useSignal(relayNodePort, "outbox", outboxBody);
  Behavon.useExport(relayNodePort, "outbox");
  const inboxBody = Behavon.useCallback((incoming: number) => {
    onDeliver();
    const next = incoming + 1;
    publish(next);
    outbox(next);
  }, [onDeliver, outbox, publish]);
  Behavon.useSlot(relayNodePort, "inbox", inboxBody);
  return undefined;
};

type SenderPort = { send: Signal<[value: number]> };
const senderPort = Behavon.createPort<SenderPort>({ send: Behavon.SignalType() });
const SenderModel: Model<undefined, undefined, SenderPort> = () => {
  const sendBody = Behavon.useCallback((_v: number) => undefined, []);
  Behavon.useSignal(senderPort, "send", sendBody);
  Behavon.useExport(senderPort, "send");
  return undefined;
};

const SenderToNodeLink: Model<{ readonly sender: TypedModelRef<SenderPort>; readonly node: TypedModelRef<RelayNodePort> }, undefined> = ({ sender, node }) => {
  const s = Behavon.usePort(sender);
  const n = Behavon.usePort(node);
  Behavon.useConnect(s.send, n.inbox);
  return undefined;
};

const NodeToNodeLink: Model<{ readonly prev: TypedModelRef<RelayNodePort>; readonly next: TypedModelRef<RelayNodePort> }, undefined> = ({ prev, next }) => {
  const p = Behavon.usePort(prev);
  const n = Behavon.usePort(next);
  Behavon.useConnect(p.outbox, n.inbox);
  return undefined;
};

const now = () => performance.now();
const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const settleMicrotasks = async () => {
  await Promise.resolve();
  await Promise.resolve();
};
const heap = () => (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize;

function Card({ cell }: { cell: Cell<number> }) {
  const value = useSyncExternalStore(cell.subscribe, cell.get);
  return <span style={{ display: "block", height: 18 }}>{value}</span>;
}

function frame(signal: AbortSignal) {
  return new Promise<number>((resolve, reject) => {
    function clear() {
      signal.removeEventListener("abort", cancel);
      document.removeEventListener("visibilitychange", visibility);
    }
    function cancel() {
      clear();
      cancelAnimationFrame(id);
      reject(new Error("Stopped"));
    }
    function visibility() {
      if (document.hidden) {
        clear();
        cancelAnimationFrame(id);
        reject(new Error("Keep this tab visible"));
      }
    }
    const id = requestAnimationFrame((t) => {
      clear();
      if (document.hidden) reject(new Error("Keep this tab visible"));
      else resolve(t);
    });
    signal.addEventListener("abort", cancel, { once: true });
    document.addEventListener("visibilitychange", visibility);
    visibility();
    if (signal.aborted) cancel();
  });
}

export interface Options {
  scale: number;
  seconds: number;
  signal: AbortSignal;
  frames?: number;
}

export async function measure(id: number, v: Variant, library: Library, options: Options) {
  const { scale, seconds, signal } = options;
  signal.throwIfAborted();
  const A = v === "A";
  const B = v === "B";
  const details: Record<string, number> = {};
  const timeline: {
    seconds: number;
    heapBytes?: number;
    batches: number;
    p50Us: number;
    p99Us: number | null;
    spikes: number | null;
  }[] = [];
  const chunkMs: number[] = [];
  const cleanup = new Set<Off>();
  function cell<T>(initial: T) {
    const c = make(library, initial);
    cleanup.add(c.dispose);
    return c;
  }
  function listen<T>(c: Cell<T>, f: Off) {
    const off = c.subscribe(f);
    cleanup.add(off);
    return () => {
      if (cleanup.delete(off)) off();
    };
  }
  const number = () => cell(0);
  let checksum = 0;
  let expected = 0;
  let errors = 0;
  let events = 0;
  let width = 1;
  let setupMs = 0;
  function begin(n = 1) {
    width = n;
    setupMs = now() - start;
  }
  function batch(work: Off) {
    const t = now();
    work();
    chunkMs.push(now() - t);
  }
  async function asyncBatch(work: () => Promise<void>) {
    const t = now();
    await work();
    chunkMs.push(now() - t);
  }
  const n = 100 * scale;
  const before = heap();
  const start = now();
  try {
    if (id === 8) {
      // 8A/8B compare full Domain Module Units (fields + derived + action + active subscription + explicit teardown)
      // 8C compares 1,000 keyed entity lifecycle entries inside one shared container
      const count = 250 * scale;
      const registry = v === "C" ? cell(new Map<number, number>()) : undefined;
      begin(count);
      if (A) {
        const t = now();
        const units = Array.from({ length: count }, () => createDomainUnit(library, () => { events++; }));
        details.createMs = now() - t;
        const u = now();
        for (const unit of units) {
          unit.apply(1);
          checksum += unit.read();
        }
        details.writeReadMs = now() - u;
        const d = now();
        for (const unit of units) unit.dispose();
        details.disposeMs = now() - d;
        chunkMs.push(details.createMs + details.writeReadMs + details.disposeMs);
      } else if (B) {
        batch(() => {
          for (let i = 0; i < count; i++) {
            const unit = createDomainUnit(library, () => { events++; });
            unit.apply(1);
            checksum += unit.read();
            unit.dispose();
          }
        });
      } else if (registry) {
        batch(() => {
          const map = new Map<number, number>();
          for (let i = 0; i < count; i++) map.set(i, 1);
          registry.set(map);
          checksum = registry.get().size;
          registry.set(new Map());
          errors += registry.get().size;
        });
      }
      expected = count;
      if ((A || B) && events !== count) errors++;
    } else if (id === 9) {
      const source = number();
      const size = A ? 1000 * scale : 100;
      const slots: Off[] = [];
      const register = (key: number) =>
        source.subscribe(() => {
          if (A || source.get() === key) events++;
        });
      begin(size);
      if (A) {
        batch(() => {
          for (let i = 0; i < size; i++) slots.push(register(i));
          source.set(1);
          for (const off of slots) off();
          source.set(2);
        });
      } else {
        for (let i = 0; i < size; i++) slots.push(register(i));
        begin(B ? 1 : size);
        for (let i = 1; i <= n; i++) {
          batch(() => {
            const key = B ? size + i - 1 : (i * size) % 10000;
            if (B) {
              const slot = (i - 1) % size;
              slots[slot]();
              slots[slot] = register(key);
            } else {
              for (let j = 0; j < size; j++) {
                slots[j]();
                slots[j] = register(key + j);
              }
            }
            source.set(key);
          });
        }
        for (const off of slots) off();
        source.set(source.get() + 1);
      }
      checksum = events;
      expected = A ? size : n;
    } else if (id === 10) {
      // Idiomatic derived computations:
      // 10A: 20 sequential derivations (s_k = s_{k-1} + 1), sum of 20 stages
      // 10B: 20 parallel derivations (b_k = input + 1), sum of 20 branches
      // 10C: Diamond (left = input + 1, right = input + 1, sum = left + right), tracking transient glitches
      const stageSum = (x: number) => (A ? 20 * x + 210 : B ? 20 * (x + 1) : 2 * (x + 1));
      expected = stageSum(n);
      if (library === "Behavon") {
        if (A || B) {
          const ref = A
            ? Behavon.createModel(DerivedChainModel, undefined)
            : Behavon.createModel(DerivedParallelModel, undefined);
          cleanup.add(() => ref.dispose());
          const read = Behavon.getSnapshot(ref.output);
          cleanup.add(Behavon.subscribe(ref.output)(() => { events++; }));
          begin();
          for (let i = 1; i <= n; i++) {
            await asyncBatch(async () => {
              ref.set(i);
              await settleMicrotasks();
            });
          }
          checksum = read() ?? 0;
        } else {
          const ref = Behavon.createModel(DerivedDiamondModel, undefined);
          cleanup.add(() => ref.dispose());
          const read = Behavon.getSnapshot(ref.output);
          details.transient = 0;
          cleanup.add(
            Behavon.subscribe(ref.output)(() => {
              events++;
              const cur = read();
              if (cur && cur.left !== cur.right) details.transient = (details.transient ?? 0) + 1;
            }),
          );
          begin();
          for (let i = 1; i <= n; i++) {
            await asyncBatch(async () => {
              ref.set(i);
              await settleMicrotasks();
            });
          }
          checksum = read()?.sum ?? 0;
        }
      } else if (library === "Zustand") {
        const store = createStore(() => ({ input: 0 }));
        const derive = (input: number) => {
          if (A) {
            let cur = input;
            let sum = 0;
            for (let k = 0; k < 20; k++) {
              cur += 1;
              sum += cur;
            }
            return { left: cur, right: cur, total: sum };
          }
          if (B) {
            let sum = 0;
            for (let k = 0; k < 20; k++) sum += input + 1;
            return { left: input + 1, right: input + 1, total: sum };
          }
          const left = input + 1;
          const right = input + 1;
          return { left, right, total: left + right };
        };
        let latestTotal = 0;
        if (!A && !B) details.transient = 0;
        cleanup.add(
          store.subscribe((state) => {
            events++;
            const d = derive(state.input);
            if (!A && !B && d.left !== d.right) details.transient = (details.transient ?? 0) + 1;
            latestTotal = d.total;
          }),
        );
        begin();
        for (let i = 1; i <= n; i++) {
          await asyncBatch(async () => {
            store.setState({ input: i }, true);
          });
        }
        checksum = latestTotal;
      } else {
        const slice = createSlice({
          name: "derived",
          initialState: { input: 0 },
          reducers: { set: (_, a: PayloadAction<number>) => ({ input: a.payload }) },
        });
        const store = configureStore({
          devTools: false,
          reducer: slice.reducer,
          middleware: (d) => d({ immutableCheck: false, serializableCheck: false }),
        });
        const selectInput = (s: { input: number }) => s.input;
        let selectTotal: (s: { input: number }) => number;
        let selectLeft: ((s: { input: number }) => number) | undefined;
        let selectRight: ((s: { input: number }) => number) | undefined;
        if (A) {
          const stages: Array<(s: { input: number }) => number> = [];
          let prev = selectInput;
          for (let k = 0; k < 20; k++) {
            const nextSel = createSelector([prev], (v) => v + 1);
            stages.push(nextSel);
            prev = nextSel;
          }
          selectTotal = (s) => {
            let sum = 0;
            for (const sel of stages) sum += sel(s);
            return sum;
          };
        } else if (B) {
          const branches = Array.from({ length: 20 }, () => createSelector([selectInput], (v) => v + 1));
          selectTotal = (s) => {
            let sum = 0;
            for (const sel of branches) sum += sel(s);
            return sum;
          };
        } else {
          selectLeft = createSelector([selectInput], (v) => v + 1);
          selectRight = createSelector([selectInput], (v) => v + 1);
          selectTotal = createSelector([selectLeft, selectRight], (l, r) => l + r);
          details.transient = 0;
        }
        let latestTotal = 0;
        cleanup.add(
          store.subscribe(() => {
            events++;
            const st = store.getState();
            if (selectLeft && selectRight && selectLeft(st) !== selectRight(st)) {
              details.transient = (details.transient ?? 0) + 1;
            }
            latestTotal = selectTotal(st);
          }),
        );
        begin();
        for (let i = 1; i <= n; i++) {
          await asyncBatch(async () => {
            store.dispatch(slice.actions.set(i));
          });
        }
        checksum = latestTotal;
      }
      if (events !== n) errors++;
    } else if (id === 11) {
      const source = number();
      let display = 0;
      listen(source, () => {
        events++;
        const next = A || B ? source.get() : Math.floor(source.get() / 100);
        if (next !== display) {
          display = next;
          checksum++;
        }
      });
      begin(100);
      for (let i = 0; i < n; i++) {
        batch(() => {
          for (let j = 0; j < 100; j++) source.set(A ? 0 : B ? i + 1 : i * 100 + j + 1);
        });
      }
      expected = A ? 0 : n;
      if (source.get() !== (A ? 0 : B ? n : n * 100)) errors++;
    } else if (id === 12) {
      // Idiomatic batching:
      // 12A: Update 1,000 items individually in one batch -> measure coalesced commits/notifications
      // 12B: Replace 1,000 items in a single batch command -> 1 notification per round
      // 12C: 1,000 rapid writes to 1 state in one synchronous burst -> coalesced commit, read final value
      const rounds = scale * 10;
      expected = scale * 10000;
      if (library === "Behavon") {
        begin(1000);
        if (A) {
          const ref = Behavon.createModel(BatchArrayModel, 1000);
          cleanup.add(() => ref.dispose());
          const read = Behavon.getSnapshot(ref.snapshot);
          cleanup.add(Behavon.subscribe(ref.snapshot)(() => { events++; }));
          for (let i = 1; i <= rounds; i++) {
            await asyncBatch(async () => {
              ref.writeAll(i);
              await settleMicrotasks();
            });
          }
          checksum = (read() ?? []).reduce((a, b) => a + b, 0);
        } else if (B) {
          const ref = Behavon.createModel(BatchReplaceModel, undefined);
          cleanup.add(() => ref.dispose());
          const read = Behavon.getSnapshot(ref.snapshot);
          cleanup.add(Behavon.subscribe(ref.snapshot)(() => { events++; }));
          for (let i = 1; i <= rounds; i++) {
            await asyncBatch(async () => {
              ref.replaceAll(Array<number>(1000).fill(i));
              await settleMicrotasks();
            });
          }
          checksum = (read() ?? []).reduce((a, b) => a + b, 0);
        } else {
          const ref = Behavon.createModel(BatchCoalesceModel, undefined);
          cleanup.add(() => ref.dispose());
          const read = Behavon.getSnapshot(ref.snapshot);
          cleanup.add(Behavon.subscribe(ref.snapshot)(() => { events++; }));
          for (let i = 1; i <= rounds; i++) {
            await asyncBatch(async () => {
              for (let j = 1; j <= 1000; j++) ref.writeOne((i - 1) * 1000 + j);
              await settleMicrotasks();
            });
          }
          checksum = read() ?? 0;
        }
        if (events !== rounds) errors++;
      } else if (library === "Zustand") {
        begin(1000);
        if (A) {
          const store = createStore(() => Array<number>(1000).fill(0));
          cleanup.add(store.subscribe(() => { events++; }));
          for (let i = 1; i <= rounds; i++) {
            await asyncBatch(async () => {
              for (let k = 0; k < 1000; k++) {
                const next = store.getState().slice();
                next[k] = i;
                store.setState(next, true);
              }
            });
          }
          checksum = store.getState().reduce((a, b) => a + b, 0);
          if (events !== rounds * 1000) errors++;
        } else if (B) {
          const store = createStore<number[]>(() => []);
          cleanup.add(store.subscribe(() => { events++; }));
          for (let i = 1; i <= rounds; i++) {
            await asyncBatch(async () => {
              store.setState(Array<number>(1000).fill(i), true);
            });
          }
          checksum = store.getState().reduce((a, b) => a + b, 0);
          if (events !== rounds) errors++;
        } else {
          const store = createStore(() => 0);
          for (let i = 1; i <= rounds; i++) {
            await asyncBatch(async () => {
              for (let j = 1; j <= 1000; j++) store.setState((i - 1) * 1000 + j, true);
            });
          }
          checksum = store.getState();
        }
      } else {
        begin(1000);
        if (A) {
          const slice = createSlice({
            name: "batchA",
            initialState: Array<number>(1000).fill(0),
            reducers: {
              setAt(state, { payload }: PayloadAction<{ k: number; v: number }>) {
                state[payload.k] = payload.v;
              },
            },
          });
          const store = configureStore({
            devTools: false,
            reducer: slice.reducer,
            middleware: (d) => d({ immutableCheck: false, serializableCheck: false }),
          });
          cleanup.add(store.subscribe(() => { events++; }));
          for (let i = 1; i <= rounds; i++) {
            await asyncBatch(async () => {
              for (let k = 0; k < 1000; k++) store.dispatch(slice.actions.setAt({ k, v: i }));
            });
          }
          checksum = store.getState().reduce((a, b) => a + b, 0);
          if (events !== rounds * 1000) errors++;
        } else if (B) {
          const slice = createSlice({
            name: "batchB",
            initialState: [] as number[],
            reducers: { replace: (_, a: PayloadAction<number[]>) => a.payload },
          });
          const store = configureStore({
            devTools: false,
            reducer: slice.reducer,
            middleware: (d) => d({ immutableCheck: false, serializableCheck: false }),
          });
          cleanup.add(store.subscribe(() => { events++; }));
          for (let i = 1; i <= rounds; i++) {
            await asyncBatch(async () => {
              store.dispatch(slice.actions.replace(Array<number>(1000).fill(i)));
            });
          }
          checksum = store.getState().reduce((a, b) => a + b, 0);
          if (events !== rounds) errors++;
        } else {
          const slice = createSlice({
            name: "batchC",
            initialState: 0,
            reducers: { write: (_, a: PayloadAction<number>) => a.payload },
          });
          const store = configureStore({
            devTools: false,
            reducer: slice.reducer,
            middleware: (d) => d({ immutableCheck: false, serializableCheck: false }),
          });
          for (let i = 1; i <= rounds; i++) {
            await asyncBatch(async () => {
              for (let j = 1; j <= 1000; j++) store.dispatch(slice.actions.write((i - 1) * 1000 + j));
            });
          }
          checksum = store.getState();
        }
      }
    } else if (id === 13) {
      // Idiomatic Large State:
      // Behavon uses useArrayState + setAt path updates; RTK uses createSlice (Immer); Zustand uses structural sharing
      if (B) {
        if (library === "Behavon") {
          const ref = Behavon.createModel(DeepTupleModel, undefined);
          cleanup.add(() => ref.dispose());
          const read = Behavon.getSnapshot(ref.tree);
          begin();
          for (let i = 1; i <= n; i++) {
            await asyncBatch(async () => {
              ref.setLeaf(i);
              await settleMicrotasks();
            });
          }
          let cur: unknown = read();
          for (let d = 0; d <= 20; d++) cur = (cur as readonly unknown[])[0];
          checksum = cur as number;
          expected = n;
        } else if (library === "Zustand") {
          type Tree = { child?: Tree; value?: number };
          let root: Tree = { value: 0 };
          for (let i = 0; i < 20; i++) root = { child: root };
          const store = createStore(() => root);
          function replace(t: Tree, value: number): Tree {
            return t.child ? { child: replace(t.child, value) } : { value };
          }
          begin();
          for (let i = 1; i <= n; i++) {
            await asyncBatch(async () => {
              store.setState(replace(store.getState(), i), true);
            });
          }
          let leaf = store.getState();
          for (let i = 0; i < 20; i++) leaf = leaf.child!;
          checksum = leaf.value!;
          expected = n;
        } else {
          type Tree = { child?: Tree; value?: number };
          let root: Tree = { value: 0 };
          for (let i = 0; i < 20; i++) root = { child: root };
          const slice = createSlice({
            name: "tree",
            initialState: root,
            reducers: {
              setLeaf(state, { payload }: PayloadAction<number>) {
                let cur: Tree = state;
                for (let d = 0; d < 20; d++) cur = cur.child!;
                cur.value = payload;
              },
            },
          });
          const store = configureStore({
            devTools: false,
            reducer: slice.reducer,
            middleware: (d) => d({ immutableCheck: false, serializableCheck: false }),
          });
          begin();
          for (let i = 1; i <= n; i++) {
            await asyncBatch(async () => {
              store.dispatch(slice.actions.setLeaf(i));
            });
          }
          let leaf = store.getState();
          for (let i = 0; i < 20; i++) leaf = leaf.child!;
          checksum = leaf.value!;
          expected = n;
        }
      } else {
        const size = 10000 * scale;
        const edits = A ? 1 : 100;
        expected = 20 * edits;
        if (library === "Behavon") {
          const ref = Behavon.createModel(LargeGridModel, size);
          cleanup.add(() => ref.dispose());
          const read = Behavon.getSnapshot(ref.rows);
          begin(edits);
          for (let i = 0; i < 20; i++) {
            await asyncBatch(async () => {
              ref.editPage(i, edits);
              await settleMicrotasks();
            });
          }
          const rows = read()!;
          for (let i = 0; i < 20; i++) {
            for (let j = 0; j < edits; j++) {
              const entry = rows[i][j];
              if (entry.id !== i * 100 + j) errors++;
              checksum += entry.value;
            }
          }
        } else if (library === "Zustand") {
          const store = createStore(() =>
            Array.from({ length: size / 100 }, (_, page) =>
              Array.from({ length: 100 }, (_, offset) => ({ id: 100 * page + offset, value: 0 })),
            ),
          );
          begin(edits);
          for (let i = 0; i < 20; i++) {
            await asyncBatch(async () => {
              const next = store.getState().slice();
              next[i] = next[i].slice();
              for (let j = 0; j < edits; j++) {
                next[i][j] = { id: i * 100 + j, value: 1 };
              }
              store.setState(next, true);
            });
          }
          const rows = store.getState();
          for (let i = 0; i < 20; i++) {
            for (let j = 0; j < edits; j++) {
              const entry = rows[i][j];
              if (entry.id !== i * 100 + j) errors++;
              checksum += entry.value;
            }
          }
        } else {
          const slice = createSlice({
            name: "grid13",
            initialState: Array.from({ length: size / 100 }, (_, page) =>
              Array.from({ length: 100 }, (_, offset) => ({ id: 100 * page + offset, value: 0 })),
            ),
            reducers: {
              editPage(state, { payload }: PayloadAction<{ page: number; edits: number }>) {
                const row = state[payload.page];
                for (let j = 0; j < payload.edits; j++) {
                  row[j] = { id: payload.page * 100 + j, value: 1 };
                }
              },
            },
          });
          const store = configureStore({
            devTools: false,
            reducer: slice.reducer,
            middleware: (d) => d({ immutableCheck: false, serializableCheck: false }),
          });
          begin(edits);
          for (let i = 0; i < 20; i++) {
            await asyncBatch(async () => {
              store.dispatch(slice.actions.editPage({ page: i, edits }));
            });
          }
          const rows = store.getState();
          for (let i = 0; i < 20; i++) {
            for (let j = 0; j < edits; j++) {
              const entry = rows[i][j];
              if (entry.id !== i * 100 + j) errors++;
              checksum += entry.value;
            }
          }
        }
      }
    } else if (id === 14) {
      const latest = number();
      const output = number();
      begin(n);
      const t = now();
      const pending: (() => void)[] = [];
      const requests = Array.from({ length: n }, (_, i) => {
        const token = new AbortController();
        latest.set(i + 1);
        const promise = new Promise<void>((resolve) => pending.push(resolve)).then(() => {
          if (token.signal.aborted) return;
          if (!B && latest.get() !== i + 1) {
            events++;
            return;
          }
          output.set(B ? output.get() + 1 : i + 1);
        });
        return { token, promise };
      });
      for (let i = 0; i < n; i++) {
        if (A ? i < n - 1 : B && i % 2 === 0) {
          requests[i].token.abort();
          details.cancelled = (details.cancelled ?? 0) + 1;
        }
      }
      if (v === "C") pending.reverse();
      for (const resolve of pending) resolve();
      await Promise.all(requests.map((r) => r.promise));
      chunkMs.push(now() - t);
      checksum = output.get();
      expected = B ? n / 2 : n;
      if (v === "C" && events !== n - 1) errors++;
    } else if (id === 15) {
      const stable = number();
      begin(100);
      const t = now();
      let last = t;
      let offset = 0;
      do {
        signal.throwIfAborted();
        const tick = now();
        if (B) {
          // 15B: Equal domain unit lifecycle (create -> apply -> read -> explicit subscription/model teardown)
          for (let i = 0; i < 100; i++) {
            const unit = createDomainUnit(library);
            unit.apply(++expected);
            if (unit.read() !== expected) errors++;
            checksum = unit.read();
            unit.dispose();
          }
        } else {
          for (let i = 0; i < 100; i++) {
            const off = v === "C" ? stable.subscribe(() => { events++; }) : undefined;
            if (off) await Promise.resolve();
            stable.set(++expected);
            if (stable.get() !== expected) errors++;
            checksum = stable.get();
            off?.();
          }
        }
        chunkMs.push(now() - tick);
        const time = now();
        if (time - last >= 5000 || time - t >= seconds * 1000) {
          const stats = distribution(chunkMs.slice(offset), width)!;
          timeline.push({
            seconds: (time - t) / 1000,
            heapBytes: heap(),
            batches: stats.n,
            p50Us: stats.p50Us,
            p99Us: stats.p99Us,
            spikes: stats.relative,
          });
          offset = chunkMs.length;
          last = time;
        }
        if (time - t >= seconds * 1000) break;
        await new Promise((resolve) => setTimeout(resolve, 20));
      } while (true);
      if (v === "C" && events !== expected) errors++;
    } else if (id === 16) {
      // Idiomatic dynamic dependency switching across 32 sources (inactive writes must not leak)
      const count = A ? 1 : B ? 4 : 8;
      expected = n;
      if (library === "Behavon") {
        const sources = Array.from({ length: 32 }, () => {
          const s = Behavon.createModel(DynamicSourceModel, undefined);
          cleanup.add(() => s.dispose());
          return s;
        });
        const sink = Behavon.createModel(DynamicWiringModel, sources);
        cleanup.add(() => sink.dispose());
        const read = Behavon.getSnapshot(sink.output);
        begin(count);
        for (let i = 1; i <= n; i++) {
          batch(() => {
            const first = A ? i % 2 : B ? i % 32 : (i * 7) % 32;
            const activeIndices = Array.from({ length: count }, (_, j) => (first + j) % 32);
            sink.retarget(activeIndices);
            sources[(first + count) % 32].emit(-i);
            for (const idx of activeIndices) sources[idx].emit(i);
          });
        }
        const out = read();
        checksum = out?.value ?? 0;
        events = out?.events ?? 0;
      } else {
        const sources = Array.from({ length: 32 }, number);
        const output = number();
        let offs: Off[] = [];
        begin(count);
        for (let i = 1; i <= n; i++) {
          batch(() => {
            for (const off of offs) off();
            const first = A ? i % 2 : B ? i % 32 : (i * 7) % 32;
            const active = Array.from({ length: count }, (_, j) => sources[(first + j) % 32]);
            offs = active.map((c) =>
              c.subscribe(() => {
                events++;
                output.set(c.get());
              }),
            );
            sources[(first + count) % 32].set(-i);
            for (const c of active) c.set(i);
          });
        }
        for (const off of offs) off();
        checksum = output.get();
      }
      if (events !== n * count) errors++;
    } else if (id === 17) {
      // Idiomatic Cross-Model Messaging:
      // Behavon uses native Signal -> Slot connections via usePort + useConnect (1:1, 1:N broadcast, 100-hop relay)
      const length = A ? 1 : B ? 100 * scale : 100;
      const chain = v === "C";
      expected = length * n + (chain ? (length * (length + 1)) / 2 : length);
      if (library === "Behavon") {
        const sender = Behavon.createModel(SenderModel, undefined);
        cleanup.add(() => sender.dispose());
        const nodes = Array.from({ length }, () => {
          const node = Behavon.createModel(RelayNodeModel, () => { events++; });
          cleanup.add(() => node.dispose());
          return node;
        });
        const links: Array<{ dispose(): void }> = [];
        if (chain) {
          links.push(Behavon.createModel(SenderToNodeLink, { sender, node: nodes[0] }));
          for (let k = 1; k < nodes.length; k++) {
            links.push(Behavon.createModel(NodeToNodeLink, { prev: nodes[k - 1], next: nodes[k] }));
          }
        } else {
          for (const node of nodes) {
            links.push(Behavon.createModel(SenderToNodeLink, { sender, node }));
          }
        }
        for (const link of links) cleanup.add(() => link.dispose());
        const readers = nodes.map((node) => Behavon.getSnapshot(node.value));
        begin();
        for (let i = 1; i <= n; i++) {
          batch(() => sender.send(i));
        }
        checksum = readers.reduce((sum, read) => sum + (read() ?? 0), 0);
      } else {
        const source = number();
        const nodes = Array.from({ length }, number);
        let parent = source;
        for (const node of nodes) {
          const input = chain ? parent : source;
          listen(input, () => {
            events++;
            node.set(input.get() + 1);
          });
          parent = node;
        }
        begin();
        for (let i = 1; i <= n; i++) batch(() => source.set(i));
        checksum = nodes.reduce((sum, c) => sum + c.get(), 0);
      }
      if (events !== n * length) errors++;
    } else if (id === 18 || id === 20) {
      const count = 20 * scale;
      const cards = Array.from({ length: count }, number);
      const host = document.createElement("div");
      host.style.cssText =
        "position:fixed;right:8px;bottom:8px;width:160px;height:120px;overflow:auto;background:white;color:black;z-index:100";
      document.body.append(host);
      const root = createRoot(host);
      cleanup.add(() => {
        root.unmount();
        host.remove();
      });
      function show(first: number, size: number) {
        flushSync(() =>
          root.render(cards.slice(first, first + size).map((c, i) => <Card key={first + i} cell={c} />)),
        );
      }
      if (id === 18) {
        begin();
        for (let i = 0; i < 10; i++) {
          batch(() => {
            if (A) show(0, count);
            else if (B) show((i % 2) * (count / 2), count / 2);
            else show(i, 10);
            checksum += host.childElementCount;
            if (A) flushSync(() => root.render(null));
          });
        }
        expected = 10 * (A ? count : B ? count / 2 : 10);
        if (!A) flushSync(() => root.render(null));
        if (host.childElementCount) errors++;
      } else {
        show(0, count);
        const frames = options.frames ?? 60 * scale;
        let previous = await frame(signal);
        let streak = 0;
        let longest = 0;
        let lag = 0;
        let target = 0;
        begin();
        for (let i = 1; i <= frames; i++) {
          target = B ? i % (count - 7) : 0;
          const input = now();
          flushSync(() => {
            if (A || B) cards[target].set(i);
            else for (const c of cards) c.set(i);
          });
          if (B) host.scrollTop = target * 18;
          if (v === "C") host.style.transform = "translateX(" + (-i % 40) + "px)";
          const next = await frame(signal);
          lag += now() - input;
          const elapsed = next - previous;
          chunkMs.push(elapsed);
          streak = elapsed > 1000 / 60 ? streak + 1 : 0;
          longest = Math.max(longest, streak);
          previous = next;
          if (host.children[target]?.textContent !== String(i)) errors++;
        }
        details.longestOverBudget = longest;
        details.inputToNextRafMs = lag / frames;
        const duration = chunkMs.reduce((a, b) => a + b, 0);
        if (duration > 0) details.fps = (frames * 1000) / duration;
        checksum = cards[target].get();
        expected = frames;
      }
    } else if (id === 19) {
      const source = number();
      const burst = A ? 1 : B ? n * 10 : n;
      const rounds = A ? 50 : B ? 1 : 10;
      let peak = 0;
      let maxLag = 0;
      let recovery = 0;
      listen(source, () => {
        if (source.get() !== ++events) errors++;
      });
      begin(burst);
      for (let i = 0; i < rounds; i++) {
        signal.throwIfAborted();
        const t = now();
        const jobs = Array.from({ length: burst }, (_, j) => i * burst + j + 1);
        peak = Math.max(peak, jobs.length);
        await Promise.resolve();
        for (const jobId of jobs) source.set(jobId);
        recovery = now() - t;
        maxLag = Math.max(maxLag, recovery);
        chunkMs.push(recovery);
        if (i + 1 < rounds) await pause();
      }
      details.peakQueued = peak;
      details.maxDrainMs = maxLag;
      details.lastDrainMs = recovery;
      checksum = events;
      expected = rounds * burst;
    } else {
      throw new Error("Unknown workload");
    }
  } finally {
    for (const dispose of Array.from(cleanup).reverse()) dispose();
  }
  const after = heap();
  if (after !== undefined && before !== undefined) details.heapDeltaBytes = after - before;
  const totalMs = chunkMs.reduce((a, b) => a + b, 0);
  return {
    library,
    setupMs,
    totalMs,
    chunkMs,
    width,
    checksum,
    expected,
    events,
    errors,
    details,
    timeline,
    valid: checksum === expected && errors === 0,
  };
}
export type Sample = Awaited<ReturnType<typeof measure>>;
