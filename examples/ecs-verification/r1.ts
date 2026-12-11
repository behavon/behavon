// R1: the same workload on the current public Behavon API, plain functions and user Hooks.
//
// The Systems run on a working copy inside the Tick handler, because a value passed to setAt is not
// readable until the next evaluation and later Systems depend on earlier ones within one Tick.
// When every System has succeeded, the handler writes the changed indices into the stores. A consumer
// reads only what the Model publishes: one Frame per confirmed evaluation.
//
// Three Models hold the stores in three ways (the workarounds compared for multi-array atomicity):
//   array — one useArrayState per kind of entity, typed columns inside; writes are held until the end of the Tick
//   label — one useLabelState per kind; a transaction replaces the changed columns
//   row   — a division is one row object in a useArrayState; the other kinds as in "array"
import Behavon, {
  type ArrayStateDirty, type Model, type ModelInstance, type Signal, type SnapshotRootId,
} from "behavon";
import { Journal, restoreFull, saveFull } from "./save";
import {
  C_ALIVE, C_DEADSINCE, C_DIVCOUNT, C_PHEAD, C_PROVCOUNT, D_ALIVE, D_APOS, D_COUNTRY, D_ETA, D_GEN, D_GNEXT,
  D_GPREV, D_MPOS, D_NEXT, D_ORG, D_PROV, D_STR, FREE, HELD, LOST, META, MOV_DENSE, ACT_DENSE, M_TICK, PRODUCED,
  P_GHEAD, P_ONEXT, P_OPREV, P_OWNER, ROW_COUNTRY, STOCK, STORE_COUNT, SYS, CountingTracker, Tracker,
  adoptWorld, createWorld, storeLengths, tick as runSystems,
  type Column, type Params, type TickHooks, type World,
} from "./world";

export type Strategy = "array" | "label" | "row";
/** How a changed store is written: one setAt per changed index, one replacement of the whole column, or chosen by change count. */
export type FlushMode = "index" | "root" | "auto";

export interface R1Options {
  readonly strategy?: Strategy;
  readonly flush?: FlushMode;
  /** In "auto", a column is replaced whole when changed * autoDivisor >= length. */
  readonly autoDivisor?: number;
  /** After a failure between store writes, write the confirmed values back over the stores already written. */
  readonly compensate?: boolean;
  /** Collect dirty.indices() of every store after each confirmation, for incremental saves. */
  readonly journal?: boolean;
  /**
   * "array" strategy only. Layout of the equipment a division holds:
   * "flat" is one column [division * slots + slot], "rows" is one typed row per division (dirty per cell),
   * "boxes" is one object per division that holds its typed row (dirty per division).
   */
  readonly held?: HeldLayout;
  /** Receives dirty.indices() of each changed store after a confirmation. */
  readonly onDirty?: (store: number, indices: ArrayLike<number>) => void;
  /** Count every write of the Systems, for change profiles. Not for timing runs. */
  readonly countWrites?: boolean;
}

export type HeldLayout = "flat" | "rows" | "boxes";

/** The equipment of one division as a single value. Behavon compares it by identity, not cell by cell. */
export interface HeldBox {
  readonly cells: Int32Array;
}

export interface R1Hooks extends TickHooks {
  /** Called before each store is written. Tests throw from here to inject a failure in the write stage. */
  beforeWrite?(store: number): void;
}

/**
 * One division as a single value, in the "row" strategy: cells[store] for the twelve division
 * stores (D_ALIVE .. D_APOS), then the equipment of each template slot from ROW_FIELDS on.
 */
export interface DivisionRow {
  readonly cells: Int32Array;
}

export const ROW_FIELDS = 12;

/** What a consumer reads. The columns belong to the Model: read them, never write. */
export interface Frame {
  readonly tick: number;
  /** Every store as one column, in store-id order. */
  readonly stores: readonly Column[];
  readonly stockRow: ReadonlyMap<number, number>;
  /** Division rows, in the "row" strategy only. */
  readonly rows?: readonly DivisionRow[];
  /** Equipment rows, one per division, in the "rows" layout only. */
  readonly heldRows?: readonly Int32Array[];
  /** Equipment boxes, one per division, in the "boxes" layout only. */
  readonly heldBoxes?: readonly HeldBox[];
  /**
   * "label" strategy with a dirty consumer only: the indices of each store that changed in this Tick,
   * recorded by the Tick handler itself. A label state has no dirty.indices().
   */
  readonly changed?: readonly (Int32Array | undefined)[];
}

/** One Tick sent to the Model. The handler sets accepted when it ran the Tick (it does not while paused). */
interface TickRequest {
  readonly hooks: R1Hooks | undefined;
  accepted: boolean;
}

// Stores grouped by kind of entity. A group is one array state: [column][index].
const G_DIV = 0;
const G_HELD = 1;
const G_SETS = 2;
const G_PROV = 3;
const G_COUNTRY = 4;
const G_LEDGER = 5;
const G_META = 6;
const groupStores: readonly (readonly number[])[] = [
  [D_ALIVE, D_GEN, D_PROV, D_COUNTRY, D_ORG, D_STR, D_ETA, D_NEXT, D_GPREV, D_GNEXT, D_MPOS, D_APOS],
  [HELD],
  [MOV_DENSE, ACT_DENSE, FREE],
  [P_OWNER, P_GHEAD, P_OPREV, P_ONEXT],
  [C_ALIVE, C_DEADSINCE, C_PROVCOUNT, C_DIVCOUNT, C_PHEAD, ROW_COUNTRY],
  [STOCK, PRODUCED, LOST],
  [META, SYS],
];
const groupOf = new Int32Array(STORE_COUNT);
const colOf = new Int32Array(STORE_COUNT);
groupStores.forEach((stores, group) => stores.forEach((store, col) => {
  groupOf[store] = group;
  colOf[store] = col;
}));

type IntGroup = readonly Int32Array[];
type FloatGroup = readonly Float64Array[];
type Groups = readonly (readonly Column[])[];

interface WorldPort {
  tick: Signal<[request: TickRequest]>;
  pause: Signal<[]>;
  resume: Signal<[]>;
  frame: SnapshotRootId<Frame>;
}

const worldPort = Behavon.createPort<WorldPort>({
  tick: Behavon.SignalType(),
  pause: Behavon.SignalType(),
  resume: Behavon.SignalType(),
  frame: Behavon.SnapshotType(),
});

interface WorldInput {
  readonly params: Params;
  /** Initial stores. The Model copies them. */
  readonly stores: readonly Column[];
  readonly stockRow: ReadonlyMap<number, number>;
  readonly flush: FlushMode;
  readonly autoDivisor: number;
  readonly compensate: boolean;
  readonly held: HeldLayout;
  /** Receives dirty.indices() of each changed store after a confirmation. */
  readonly onDirty: ((store: number, indices: ArrayLike<number>) => void) | undefined;
  readonly onRowMap: (() => void) | undefined;
  readonly countWrites: boolean;
  /** Receives the working copy once, so a profile can read its tracker. */
  readonly onWorld: ((world: World) => void) | undefined;
}

function copyInts(input: WorldInput, group: number): Int32Array[] {
  return groupStores[group].map((store) => (input.stores[store] as Int32Array).slice());
}

function copyFloats(input: WorldInput, group: number): Float64Array[] {
  return groupStores[group].map((store) => (input.stores[store] as Float64Array).slice());
}

/**
 * The working copy the Systems run on. It is scratch space that handlers change in place, not state,
 * so it lives in a mutable handle. One per Model instance, created on first use.
 */
function useWorkingWorld(input: WorldInput): () => World {
  const handle = Behavon.useMutable<World | undefined>(undefined);
  const working = Behavon.useCallback(() => {
    let world = handle.get();
    if (world === undefined) {
      world = adoptWorld(input.params, input.stores.map((column) => column.slice()), new Map(input.stockRow));
      const lengths = storeLengths(input.params);
      world.tr = input.countWrites ? new CountingTracker(lengths) : new Tracker(lengths);
      input.onWorld?.(world);
      handle.set(world);
    }
    return world;
  }, [handle, input]);
  return working;
}

/** Pause and resume. The flag changes at once, so a Tick sent right after pause() is refused. */
function usePause(): () => boolean {
  const paused = Behavon.useMutable(false);
  const pause = Behavon.useCallback(() => paused.set(true), [paused]);
  const resume = Behavon.useCallback(() => paused.set(false), [paused]);
  Behavon.useSignal(worldPort, "pause", pause);
  Behavon.useSignal(worldPort, "resume", resume);
  Behavon.useExport(worldPort, "pause");
  Behavon.useExport(worldPort, "resume");
  const isPaused = Behavon.useCallback(() => paused.get(), [paused]);
  return isPaused;
}

function restoreWorking(world: World, confirmed: readonly Column[], stockRow: ReadonlyMap<number, number>): void {
  for (let store = 0; store < STORE_COUNT; store += 1) {
    (world.s[store] as Int32Array).set(confirmed[store] as Int32Array);
  }
  world.stockRow = new Map(stockRow);
}

/** Runs every due System on the working copy. On failure the working copy returns to the confirmed state. */
function compute(
  world: World,
  confirmed: () => readonly Column[],
  stockRow: ReadonlyMap<number, number>,
  hooks: R1Hooks | undefined,
): void {
  world.tr!.reset();
  try {
    runSystems(world, hooks);
  } catch (error) {
    restoreWorking(world, confirmed(), stockRow);
    throw error;
  }
}

type HeldState = (Int32Array | HeldBox)[];

function splitHeld(column: Column, slots: number, layout: HeldLayout): HeldState {
  const flat = column as Int32Array;
  if (layout === "flat") return [flat.slice()];
  return Array.from({ length: flat.length / slots }, (_, d) => {
    const cells = flat.slice(d * slots, (d + 1) * slots);
    return layout === "rows" ? cells : { cells };
  });
}

function joinHeld(held: readonly unknown[], slots: number, layout: HeldLayout): Int32Array {
  const flat = new Int32Array(held.length * slots);
  for (let d = 0; d < held.length; d += 1) {
    flat.set(layout === "rows" ? held[d] as Int32Array : (held[d] as HeldBox).cells, d * slots);
  }
  return flat;
}

/** Every store as one column. With equipment rows or boxes, the flat column is built on first read. */
function arrayFrame(
  groups: readonly (readonly unknown[])[],
  stockRow: ReadonlyMap<number, number>,
  layout: HeldLayout,
  slots: number,
): Frame {
  const columns = groups as Groups;
  const tick = columns[G_META][0][M_TICK];
  if (layout === "flat") return { tick, stores: flatStores(columns), stockRow };
  const held = groups[G_HELD];
  let stores: Column[] | undefined;
  return {
    tick,
    stockRow,
    heldRows: layout === "rows" ? held as readonly Int32Array[] : undefined,
    heldBoxes: layout === "boxes" ? held as readonly HeldBox[] : undefined,
    get stores() {
      if (stores === undefined) {
        stores = new Array<Column>(STORE_COUNT);
        for (let store = 0; store < STORE_COUNT; store += 1) {
          stores[store] = store === HELD ? joinHeld(held, slots, layout) : columns[groupOf[store]][colOf[store]];
        }
      }
      return stores;
    },
  };
}

function replacesColumn(mode: FlushMode, divisor: number, changed: number, length: number): boolean {
  return mode === "root" || (mode === "auto" && changed * divisor >= length);
}

function flatStores(groups: Groups): Column[] {
  const stores = new Array<Column>(STORE_COUNT);
  for (let store = 0; store < STORE_COUNT; store += 1) stores[store] = groups[groupOf[store]][colOf[store]];
  return stores;
}

function reportDirty(
  dirty: readonly ArrayStateDirty[],
  onDirty: (store: number, indices: ArrayLike<number>) => void,
  skipGroup = -1,
): void {
  for (let group = 0; group < dirty.length; group += 1) {
    const d = dirty[group];
    if (group === skipGroup || d.isInitial || d.isEmpty) continue;
    const stores = groupStores[group];
    for (let col = 0; col < stores.length; col += 1) {
      if (d.has(col)) onDirty(stores[col], d.indices(col));
    }
  }
}

// The state the Model hands out is typed read-only. Consumers get the same columns under the Column type.
function asColumns(group: readonly unknown[]): readonly Column[] {
  return group as readonly Column[];
}

const ArrayWorldModel: Model<WorldInput, undefined, WorldPort> = (input) => {
  const working = useWorkingWorld(input);
  const isPaused = usePause();
  const [div, setDiv, divDirty] = Behavon.useArrayState<Int32Array[]>(() => copyInts(input, G_DIV));
  const layout = input.held;
  const slots = input.params.battalions + input.params.support;
  // [flat column], or one typed row per division, or one box per division.
  const [held, setHeld, heldDirty] = Behavon.useArrayState<HeldState>(() => splitHeld(input.stores[HELD], slots, layout));
  const [sets, setSets, setsDirty] = Behavon.useArrayState<Int32Array[]>(() => copyInts(input, G_SETS));
  const [prov, setProv, provDirty] = Behavon.useArrayState<Int32Array[]>(() => copyInts(input, G_PROV));
  const [country, setCountry, countryDirty] = Behavon.useArrayState<Int32Array[]>(() => copyInts(input, G_COUNTRY));
  const [ledger, setLedger, ledgerDirty] = Behavon.useArrayState<Float64Array[]>(() => copyFloats(input, G_LEDGER));
  const [meta, setMeta, metaDirty] = Behavon.useArrayState<Int32Array[]>(() => copyInts(input, G_META));
  const [stockRow, setStockRow] = Behavon.useState<ReadonlyMap<number, number>>(() => new Map(input.stockRow));

  const frameId = Behavon.useExport(worldPort, "frame");
  const [, publish] = Behavon.useSnapshot(frameId);
  const { onDirty, onRowMap } = input;
  Behavon.useEffect(() => {
    const groups = [div, held, sets, prov, country, ledger, meta];
    if (onDirty) {
      reportDirty(
        [divDirty, heldDirty, setsDirty, provDirty, countryDirty, ledgerDirty, metaDirty], onDirty,
        layout === "flat" ? -1 : G_HELD,
      );
      if (layout !== "flat" && !heldDirty.isInitial && !heldDirty.isEmpty) {
        // Rows report the changed cells. Boxes report every cell of a changed division.
        const cells: number[] = [];
        for (const d of heldDirty.indices()) {
          if (layout === "rows") for (const j of heldDirty.indices(d)) cells.push(d * slots + j);
          else for (let j = 0; j < slots; j += 1) cells.push(d * slots + j);
        }
        onDirty(HELD, cells);
      }
    }
    publish(arrayFrame(groups, stockRow, layout, slots));
  }, [
    country, countryDirty, div, divDirty, held, heldDirty, layout, ledger, ledgerDirty, meta, metaDirty, onDirty,
    prov, provDirty, publish, sets, setsDirty, slots, stockRow,
  ]);
  Behavon.useEffect(() => {
    if (onRowMap) onRowMap();
  }, [onRowMap, stockRow]);

  const { flush, autoDivisor, compensate } = input;
  const tick = Behavon.useCallback((request: TickRequest) => {
    if (isPaused()) return;
    const { hooks } = request;
    const world = working();
    const groups = [div, held, sets, prov, country, ledger, meta];
    const confirmed = (): readonly Column[] => arrayFrame(groups, stockRow, layout, slots).stores;
    compute(world, confirmed, stockRow, hooks);
    const tracker = world.tr!;
    const written: number[] = [];
    let seenRows: Uint8Array | undefined;
    const writeColumn = (store: number, column: Column): void => {
      const col = colOf[store];
      switch (groupOf[store]) {
        case G_DIV: setDiv([col], column as Int32Array); break;
        case G_HELD: setHeld([col], column as Int32Array); break;
        case G_SETS: setSets([col], column as Int32Array); break;
        case G_PROV: setProv([col], column as Int32Array); break;
        case G_COUNTRY: setCountry([col], column as Int32Array); break;
        case G_LEDGER: setLedger([col], column as Float64Array); break;
        default: setMeta([col], column as Int32Array);
      }
    };
    const writeCell = (store: number, index: number, value: number): void => {
      const col = colOf[store];
      switch (groupOf[store]) {
        case G_DIV: setDiv([col, index], value); break;
        case G_HELD: setHeld([col, index], value); break;
        case G_SETS: setSets([col, index], value); break;
        case G_PROV: setProv([col, index], value); break;
        case G_COUNTRY: setCountry([col, index], value); break;
        case G_LEDGER: setLedger([col, index], value); break;
        default: setMeta([col, index], value);
      }
    };
    try {
      for (let store = 0; store < STORE_COUNT; store += 1) {
        const changed = tracker.counts[store];
        if (changed === 0) continue;
        if (hooks?.beforeWrite) hooks.beforeWrite(store);
        const column = world.s[store];
        written.push(store);
        if (store === HELD && layout === "boxes") {
          // A new box is always a different value, so only divisions whose cells differ are written.
          const flat = column as Int32Array;
          for (let d = 0; d < held.length; d += 1) {
            const before = (held[d] as HeldBox).cells;
            for (let j = 0, cell = d * slots; j < slots; j += 1, cell += 1) {
              if (before[j] !== flat[cell]) {
                setHeld([d], { cells: flat.slice(d * slots, (d + 1) * slots) });
                break;
              }
            }
          }
        } else if (store === HELD && layout === "rows") {
          // One replacement per division whose equipment changed.
          const list = tracker.lists[store];
          const flat = column as Int32Array;
          if (seenRows === undefined) seenRows = new Uint8Array(held.length);
          for (let k = 0; k < changed; k += 1) {
            const d = Math.floor(list[k] / slots);
            if (seenRows[d] === 1) continue;
            seenRows[d] = 1;
            setHeld([d], flat.slice(d * slots, (d + 1) * slots));
          }
        } else if (replacesColumn(flush, autoDivisor, changed, column.length)) {
          writeColumn(store, column.slice());
        } else {
          const list = tracker.lists[store];
          for (let k = 0; k < changed; k += 1) writeCell(store, list[k], column[list[k]]);
        }
      }
      if (tracker.rowMap) setStockRow(new Map(world.stockRow));
    } catch (error) {
      // Putting the confirmed value back cancels every write queued for it in this evaluation.
      if (compensate) {
        for (const store of written) {
          if (store === HELD && layout !== "flat") setHeld([], held);
          else writeColumn(store, (groups as unknown as Groups)[groupOf[store]][colOf[store]]);
        }
      }
      restoreWorking(world, confirmed(), stockRow);
      throw error;
    }
    request.accepted = true;
  }, [
    autoDivisor, compensate, country, div, flush, held, isPaused, layout, ledger, meta, prov, setCountry, setDiv,
    setHeld, setLedger, setMeta, setProv, setSets, setStockRow, sets, slots, stockRow, working,
  ]);
  Behavon.useSignal(worldPort, "tick", tick);
  Behavon.useExport(worldPort, "tick");
  return undefined;
};

const labels = Behavon.createId({
  div: Behavon.StateType<IntGroup>(),
  held: Behavon.StateType<IntGroup>(),
  sets: Behavon.StateType<IntGroup>(),
  prov: Behavon.StateType<IntGroup>(),
  country: Behavon.StateType<IntGroup>(),
  ledger: Behavon.StateType<FloatGroup>(),
  meta: Behavon.StateType<IntGroup>(),
  stockRow: Behavon.StateType<ReadonlyMap<number, number>>(),
  changed: Behavon.StateType<readonly (Int32Array | undefined)[] | undefined>(),
});

const LabelWorldModel: Model<WorldInput, undefined, WorldPort> = (input) => {
  const working = useWorkingWorld(input);
  const isPaused = usePause();
  const [div] = Behavon.useLabelState(labels.div, () => copyInts(input, G_DIV));
  const [held] = Behavon.useLabelState(labels.held, () => copyInts(input, G_HELD));
  const [sets] = Behavon.useLabelState(labels.sets, () => copyInts(input, G_SETS));
  const [prov] = Behavon.useLabelState(labels.prov, () => copyInts(input, G_PROV));
  const [country] = Behavon.useLabelState(labels.country, () => copyInts(input, G_COUNTRY));
  const [ledger] = Behavon.useLabelState(labels.ledger, () => copyFloats(input, G_LEDGER));
  const [meta] = Behavon.useLabelState(labels.meta, () => copyInts(input, G_META));
  const [stockRow] = Behavon.useLabelState(labels.stockRow, () => new Map(input.stockRow));
  const [changed] = Behavon.useLabelState(labels.changed, undefined);

  const frameId = Behavon.useExport(worldPort, "frame");
  const [, publish] = Behavon.useSnapshot(frameId);
  const { onDirty, onRowMap } = input;
  Behavon.useEffect(() => {
    const groups = [div, held, sets, prov, country, ledger, meta].map(asColumns);
    if (onDirty && changed) {
      changed.forEach((list, store) => {
        if (list !== undefined && list.length > 0) onDirty(store, list);
      });
    }
    publish({ tick: meta[0][M_TICK], stores: flatStores(groups), stockRow, changed });
  }, [changed, country, div, held, ledger, meta, onDirty, prov, publish, sets, stockRow]);
  Behavon.useEffect(() => {
    if (onRowMap) onRowMap();
  }, [onRowMap, stockRow]);

  const tick = Behavon.useCallback((request: TickRequest) => {
    if (isPaused()) return;
    const { hooks } = request;
    const world = working();
    const groups = [div, held, sets, prov, country, ledger, meta].map(asColumns);
    compute(world, () => flatStores(groups), stockRow, hooks);
    const tracker = world.tr!;
    const id = Behavon.createId();
    Behavon.transaction.start(id, [
      labels.div, labels.held, labels.sets, labels.prov, labels.country, labels.ledger, labels.meta, labels.stockRow,
      labels.changed,
    ]);
    // The handler's own change record: the tracked indices whose value differs from the confirmed one.
    let lists: (Int32Array | undefined)[] | undefined;
    if (onDirty) {
      lists = new Array<Int32Array | undefined>(STORE_COUNT);
      for (let store = 0; store < STORE_COUNT; store += 1) {
        const count = tracker.counts[store];
        if (count === 0) continue;
        const before = groups[groupOf[store]][colOf[store]];
        const after = world.s[store];
        const tracked = tracker.lists[store];
        const list = new Int32Array(count);
        let n = 0;
        for (let k = 0; k < count; k += 1) if (before[tracked[k]] !== after[tracked[k]]) list[n++] = tracked[k];
        lists[store] = list.subarray(0, n);
      }
    }
    try {
      Behavon.transaction.run(id, ({ set }) => {
        const replaceInt = (group: IntGroup, col: number, column: Column): IntGroup => {
          const next = group.slice();
          next[col] = column as Int32Array;
          return next;
        };
        for (let store = 0; store < STORE_COUNT; store += 1) {
          if (tracker.counts[store] === 0) continue;
          if (hooks?.beforeWrite) hooks.beforeWrite(store);
          const col = colOf[store];
          const column = world.s[store].slice();
          switch (groupOf[store]) {
            case G_DIV: set(labels.div, (group) => replaceInt(group, col, column)); break;
            case G_HELD: set(labels.held, (group) => replaceInt(group, col, column)); break;
            case G_SETS: set(labels.sets, (group) => replaceInt(group, col, column)); break;
            case G_PROV: set(labels.prov, (group) => replaceInt(group, col, column)); break;
            case G_COUNTRY: set(labels.country, (group) => replaceInt(group, col, column)); break;
            case G_LEDGER:
              set(labels.ledger, (group) => {
                const next = group.slice();
                next[col] = column as Float64Array;
                return next;
              });
              break;
            default: set(labels.meta, (group) => replaceInt(group, col, column));
          }
        }
        if (tracker.rowMap) set(labels.stockRow, new Map(world.stockRow));
        if (lists) set(labels.changed, lists);
      });
    } catch (error) {
      // run() already rolled the transaction back.
      restoreWorking(world, flatStores(groups), stockRow);
      throw error;
    }
    Behavon.transaction.commit(id);
    request.accepted = true;
  }, [country, div, held, isPaused, ledger, meta, onDirty, prov, sets, stockRow, working]);
  Behavon.useSignal(worldPort, "tick", tick);
  Behavon.useExport(worldPort, "tick");
  return undefined;
};

function makeRow(stores: readonly Column[], slots: number, d: number): DivisionRow {
  const cells = new Int32Array(ROW_FIELDS + slots);
  for (let store = 0; store < ROW_FIELDS; store += 1) cells[store] = stores[store][d];
  cells.set((stores[HELD] as Int32Array).subarray(d * slots, (d + 1) * slots), ROW_FIELDS);
  return { cells };
}

function rowDiffers(stores: readonly Column[], slots: number, d: number, row: DivisionRow): boolean {
  const cells = row.cells;
  for (let store = 0; store < ROW_FIELDS; store += 1) if (stores[store][d] !== cells[store]) return true;
  const held = stores[HELD];
  for (let j = 0, cell = d * slots; j < slots; j += 1, cell += 1) if (held[cell] !== cells[ROW_FIELDS + j]) return true;
  return false;
}

/** Rebuilds the division columns from rows, for checks that read columns. */
function columnsFromRows(rows: readonly DivisionRow[], slots: number): Column[] {
  const n = rows.length;
  const columns: Column[] = [];
  for (let store = 0; store < ROW_FIELDS; store += 1) columns[store] = new Int32Array(n);
  const held = new Int32Array(n * slots);
  for (let d = 0; d < n; d += 1) {
    const cells = rows[d].cells;
    for (let store = 0; store < ROW_FIELDS; store += 1) columns[store][d] = cells[store];
    held.set(cells.subarray(ROW_FIELDS), d * slots);
  }
  columns[HELD] = held;
  return columns;
}

function rowFrame(
  rows: readonly DivisionRow[],
  slots: number,
  groups: Groups,
  stockRow: ReadonlyMap<number, number>,
): Frame {
  let stores: Column[] | undefined;
  return {
    tick: groups[G_META][0][M_TICK],
    rows,
    stockRow,
    // Built on first read: a consumer of rows does not pay for the column form.
    get stores() {
      if (stores === undefined) {
        const fromRows = columnsFromRows(rows, slots);
        stores = new Array<Column>(STORE_COUNT);
        for (let store = 0; store < STORE_COUNT; store += 1) {
          stores[store] = store <= HELD ? fromRows[store] : groups[groupOf[store]][colOf[store]];
        }
      }
      return stores;
    },
  };
}

const RowWorldModel: Model<WorldInput, undefined, WorldPort> = (input) => {
  const working = useWorkingWorld(input);
  const isPaused = usePause();
  const slots = input.params.battalions + input.params.support;
  const [rows, setRow, rowsDirty] = Behavon.useArrayState<DivisionRow[]>(() =>
    Array.from({ length: input.params.divisions }, (_, d) => makeRow(input.stores, slots, d)));
  const [sets, setSets, setsDirty] = Behavon.useArrayState<Int32Array[]>(() => copyInts(input, G_SETS));
  const [prov, setProv, provDirty] = Behavon.useArrayState<Int32Array[]>(() => copyInts(input, G_PROV));
  const [country, setCountry, countryDirty] = Behavon.useArrayState<Int32Array[]>(() => copyInts(input, G_COUNTRY));
  const [ledger, setLedger, ledgerDirty] = Behavon.useArrayState<Float64Array[]>(() => copyFloats(input, G_LEDGER));
  const [meta, setMeta, metaDirty] = Behavon.useArrayState<Int32Array[]>(() => copyInts(input, G_META));
  const [stockRow, setStockRow] = Behavon.useState<ReadonlyMap<number, number>>(() => new Map(input.stockRow));

  const frameId = Behavon.useExport(worldPort, "frame");
  const [, publish] = Behavon.useSnapshot(frameId);
  const { onDirty } = input;
  Behavon.useEffect(() => {
    const groups = [[], [], sets, prov, country, ledger, meta].map(asColumns);
    if (onDirty) {
      // Row indices are reported under the first division store.
      if (!rowsDirty.isInitial && !rowsDirty.isEmpty) onDirty(D_ALIVE, rowsDirty.indices());
      reportDirty([rowsDirty, rowsDirty, setsDirty, provDirty, countryDirty, ledgerDirty, metaDirty], onDirty, G_DIV);
    }
    publish(rowFrame(rows, slots, groups, stockRow));
  }, [
    country, countryDirty, ledger, ledgerDirty, meta, metaDirty, onDirty, prov, provDirty, publish, rows, rowsDirty,
    sets, setsDirty, slots, stockRow,
  ]);

  const { flush, autoDivisor, compensate } = input;
  const tick = Behavon.useCallback((request: TickRequest) => {
    if (isPaused()) return;
    const { hooks } = request;
    const world = working();
    const groups = [[], [], sets, prov, country, ledger, meta].map(asColumns);
    const tracker = world.tr!;
    tracker.reset();
    try {
      runSystems(world, hooks);
    } catch (error) {
      restoreRows(world, rows, groups, stockRow);
      throw error;
    }
    const writeColumn = (store: number, column: Column): void => {
      const col = colOf[store];
      switch (groupOf[store]) {
        case G_SETS: setSets([col], column as Int32Array); break;
        case G_PROV: setProv([col], column as Int32Array); break;
        case G_COUNTRY: setCountry([col], column as Int32Array); break;
        case G_LEDGER: setLedger([col], column as Float64Array); break;
        default: setMeta([col], column as Int32Array);
      }
    };
    const writeCell = (store: number, index: number, value: number): void => {
      const col = colOf[store];
      switch (groupOf[store]) {
        case G_SETS: setSets([col, index], value); break;
        case G_PROV: setProv([col, index], value); break;
        case G_COUNTRY: setCountry([col, index], value); break;
        case G_LEDGER: setLedger([col, index], value); break;
        default: setMeta([col, index], value);
      }
    };
    const written: number[] = [];
    const writtenRows: number[] = [];
    try {
      // Everything that changed in a division goes into one row. A new row is always a different
      // value, so only divisions whose cells differ from the confirmed row are written.
      let divisionsChanged = false;
      for (let store = D_ALIVE; store <= HELD; store += 1) divisionsChanged ||= tracker.counts[store] > 0;
      if (divisionsChanged) {
        if (hooks?.beforeWrite) hooks.beforeWrite(D_ALIVE);
        for (let d = 0; d < rows.length; d += 1) {
          if (rowDiffers(world.s, slots, d, rows[d])) {
            setRow([d], makeRow(world.s, slots, d));
            writtenRows.push(d);
          }
        }
      }
      for (let store = HELD + 1; store < STORE_COUNT; store += 1) {
        const changed = tracker.counts[store];
        if (changed === 0) continue;
        if (hooks?.beforeWrite) hooks.beforeWrite(store);
        const column = world.s[store];
        written.push(store);
        if (replacesColumn(flush, autoDivisor, changed, column.length)) {
          writeColumn(store, column.slice());
        } else {
          const list = tracker.lists[store];
          for (let k = 0; k < changed; k += 1) writeCell(store, list[k], column[list[k]]);
        }
      }
      if (tracker.rowMap) setStockRow(new Map(world.stockRow));
    } catch (error) {
      if (compensate) {
        for (const d of writtenRows) setRow([d], rows[d]);
        for (const store of written) writeColumn(store, groups[groupOf[store]][colOf[store]]);
      }
      restoreRows(world, rows, groups, stockRow);
      throw error;
    }
    request.accepted = true;
  }, [
    autoDivisor, compensate, country, flush, isPaused, ledger, meta, prov, rows, setCountry, setLedger, setMeta,
    setProv, setRow, setSets, setStockRow, sets, slots, stockRow, working,
  ]);
  Behavon.useSignal(worldPort, "tick", tick);
  Behavon.useExport(worldPort, "tick");
  return undefined;
};

function restoreRows(
  world: World,
  rows: readonly DivisionRow[],
  groups: Groups,
  stockRow: ReadonlyMap<number, number>,
): void {
  const fromRows = columnsFromRows(rows, world.slots);
  for (let store = 0; store < STORE_COUNT; store += 1) {
    const source = store <= HELD ? fromRows[store] : groups[groupOf[store]][colOf[store]];
    (world.s[store] as Int32Array).set(source as Int32Array);
  }
  world.stockRow = new Map(stockRow);
}

export interface R1 {
  readonly params: Params;
  /** Sends one Tick and resolves when its state is confirmed and readable. Resolves to undefined while paused. Rejects if dispose() runs first. */
  tick(hooks?: R1Hooks): Promise<Frame | undefined>;
  /** Milliseconds from the last tick() call to the notification that its Frame is readable. */
  readonly lastLatency: number;
  read(): Frame;
  pause(): void;
  resume(): void;
  save(): Uint8Array;
  /** Writes only what changed since the previous save or delta. Needs the journal option. */
  saveDelta(): Uint8Array;
  /** Number of Frames published so far. */
  readonly published: number;
  /**
   * With countWrites: for the last Tick, the number of writes and of distinct indices written, per store.
   * Read it before the next Tick.
   */
  writeCounts(): { readonly writes: readonly number[]; readonly distinct: readonly number[] };
  dispose(): void;
}

interface Pending {
  readonly tick: number;
  resolve(frame: Frame): void;
  reject(error: Error): void;
}

function start(params: Params, stores: readonly Column[], stockRow: ReadonlyMap<number, number>, options: R1Options): R1 {
  const strategy = options.strategy ?? "array";
  const journal = options.journal ? new Journal(storeLengths(params)) : undefined;
  let workingWorld: World | undefined;
  const input: WorldInput = {
    params,
    stores,
    stockRow,
    flush: options.flush ?? "auto",
    autoDivisor: options.autoDivisor ?? 8,
    compensate: options.compensate ?? false,
    held: strategy === "array" ? options.held ?? "flat" : "flat",
    onDirty: journal || options.onDirty
      ? (store, indices) => {
        journal?.record(store, indices);
        options.onDirty?.(store, indices);
      }
      : undefined,
    onRowMap: journal ? () => { journal.rowMap = true; } : undefined,
    countWrites: options.countWrites ?? false,
    onWorld: (world) => { workingWorld = world; },
  };
  let model: ModelInstance<WorldInput, undefined, WorldPort>;
  if (strategy === "array") model = Behavon.createModel(ArrayWorldModel, input);
  else if (strategy === "label") model = Behavon.createModel(LabelWorldModel, input);
  else model = Behavon.createModel(RowWorldModel, input);
  const getFrame = Behavon.getSnapshot(model.frame);
  let pending: Pending | undefined;
  let sentAt = 0;
  let lastLatency = 0;
  let published = 0;
  let disposed = false;
  const read = (): Frame => {
    const frame = getFrame();
    if (frame === undefined) throw new Error("The world has not published a frame");
    return frame;
  };
  const unsubscribe = Behavon.subscribe(model.frame)(() => {
    published += 1;
    if (pending === undefined) return;
    const frame = read();
    if (frame.tick !== pending.tick) return;
    lastLatency = performance.now() - sentAt;
    const done = pending;
    pending = undefined;
    done.resolve(frame);
  });
  if (journal) journal.rowMap = false;

  return {
    params,
    tick(hooks) {
      if (disposed) return Promise.reject(new Error("The world is disposed"));
      if (pending) return Promise.reject(new Error(`Tick ${pending.tick} is still in progress`));
      const expected = read().tick + 1;
      return new Promise<Frame | undefined>((resolve, reject) => {
        pending = { tick: expected, resolve, reject };
        sentAt = performance.now();
        try {
          const request: TickRequest = { hooks, accepted: false };
          model.tick(request);
          if (!request.accepted) {
            pending = undefined;
            resolve(undefined);
          }
        } catch (error) {
          pending = undefined;
          reject(error);
        }
      });
    },
    get lastLatency() {
      return lastLatency;
    },
    read,
    pause: () => model.pause(),
    resume: () => model.resume(),
    save() {
      const frame = read();
      return saveFull(params, frame.stores, frame.stockRow);
    },
    saveDelta() {
      if (journal === undefined || strategy === "row") {
        throw new Error("saveDelta needs the journal option and the array or label strategy");
      }
      const frame = read();
      return journal.saveDelta(frame.stores, frame.stockRow);
    },
    get published() {
      return published;
    },
    writeCounts() {
      const tracker = workingWorld?.tr;
      if (!(tracker instanceof CountingTracker)) throw new Error("writeCounts needs the countWrites option");
      return { writes: [...tracker.writes], distinct: [...tracker.counts] };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      unsubscribe();
      model.dispose();
      const interrupted = pending;
      pending = undefined;
      interrupted?.reject(new Error(`The world was disposed during tick ${interrupted.tick}`));
    },
  };
}

export function createR1(params: Params, options: R1Options = {}): R1 {
  const world = createWorld(params);
  return start(params, world.s, world.stockRow, options);
}

export function restoreR1(bytes: Uint8Array, options: R1Options = {}): R1 {
  const restored = restoreFull(bytes);
  return start(restored.params, restored.stores, restored.stockRow, options);
}
