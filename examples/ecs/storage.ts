import Behavon, { type ArrayStateDirty, type Model, type ReadonlyArrays, type Signal } from "behavon";
import { step, type Entity } from "./scenes";
import type { Layout } from "./locality";

export const storageFormats = ["aos", "number", "float64", "float32", "mixed"] as const;
export type StorageFormat = typeof storageFormats[number];
export type StoragePolicy = "array" | "batch" | "adaptive";
type Route = Exclude<StoragePolicy, "adaptive">;
type TypedColumn = Float64Array | Float32Array | Uint8Array | Uint32Array;
type Column = number[] | TypedColumn;
type ReadColumn = ReadonlyArrays<Column>;

interface Coordinates {
  readonly ids: ReadColumn;
  readonly x: ReadColumn;
  readonly y: ReadColumn;
}

type StorageData = { readonly kind: "aos"; readonly rows: readonly Entity[] }
  | { readonly kind: "soa"; readonly coordinates: Coordinates; readonly active: ReadColumn; readonly angle: ReadColumn };

export interface StorageFrame {
  readonly tick: number;
  readonly activeCount: number;
  readonly data: StorageData;
  readonly route?: Route;
  readonly dirty?: ArrayStateDirty | { readonly active: ArrayStateDirty; readonly angle: ArrayStateDirty };
}

export function readStorageRow(frame: StorageFrame, slot: number): Entity {
  const { data } = frame;
  if (data.kind === "aos") return data.rows[slot];
  const active = data.active[slot] === 1;
  return {
    id: data.coordinates.ids[slot], x: data.coordinates.x[slot], y: data.coordinates.y[slot],
    active, kind: active ? "rotating" : "stationary", angle: data.angle[slot],
  };
}

export function storagePayloadBytes(frame: StorageFrame): number | undefined {
  if (frame.data.kind !== "soa") return undefined;
  const { coordinates, active, angle } = frame.data;
  const columns = [coordinates.ids, coordinates.x, coordinates.y, active, angle];
  return columns.every(ArrayBuffer.isView)
    ? columns.reduce((sum, column) => sum + (ArrayBuffer.isView(column) ? column.byteLength : 0), 0)
    : undefined;
}

function makeColumn(format: Exclude<StorageFormat, "aos">, component: "id" | "coordinate" | "active" | "angle", size: number): Column {
  if (format === "number") return Array<number>(size);
  if (format === "float64") return new Float64Array(size);
  if (format === "float32") return new Float32Array(size);
  if (component === "id") return new Uint32Array(size);
  if (component === "active") return new Uint8Array(size);
  return component === "angle" ? new Float64Array(size) : new Float32Array(size);
}

function frameAtStart(format: StorageFormat, size: number, count: number, layout: Layout): StorageFrame {
  const selected = (slot: number) => layout === "prefix" ? slot < count
    : Math.ceil((slot + 1) * count / size) > Math.ceil(slot * count / size);
  if (format === "aos") {
    const rows = Array.from({ length: size }, (_, id) => {
      const active = selected(id);
      return { id, x: id, y: 0, active, kind: active ? "rotating" : "stationary", angle: 0 };
    });
    return { tick: 0, activeCount: count, data: { kind: "aos", rows } };
  }
  const ids = makeColumn(format, "id", size);
  const x = makeColumn(format, "coordinate", size);
  const y = makeColumn(format, "coordinate", size);
  const active = makeColumn(format, "active", size);
  const angle = makeColumn(format, "angle", size);
  for (let slot = 0; slot < size; slot++) {
    ids[slot] = slot;
    x[slot] = slot;
    y[slot] = 0;
    active[slot] = Number(selected(slot));
    angle[slot] = 0;
  }
  return { tick: 0, activeCount: count, data: { kind: "soa", coordinates: { ids, x, y }, active, angle } };
}

interface TickPort {
  advance: Signal<[tick: number, count: number]>;
}

const port = Behavon.createPort<TickPort>({ advance: Behavon.SignalType() });

interface ModelInput<Data extends StorageData> {
  initial: Data;
  count: number;
  policy: StoragePolicy;
  commit(frame: StorageFrame): void;
  stopped(): void;
}

interface Status {
  tick: number;
  count: number;
  route?: Route;
}

function chooseRoute(policy: StoragePolicy, end: number): Route {
  return policy === "adaptive" ? (end <= 100 ? "array" : "batch") : policy;
}

const RowModel: Model<ModelInput<Extract<StorageData, { kind: "aos" }>>, undefined, TickPort> = ({ initial, count, policy, commit, stopped }) => {
  const [rows, setAt, dirty] = Behavon.useArrayState(initial.rows);
  const [status, setStatus] = Behavon.useState<Status>({ tick: 0, count });
  const advance = Behavon.useCallback((tick: number, target: number) => {
    const start = Math.min(status.count, target);
    const end = Math.max(status.count, target);
    const route = chooseRoute(policy, end);
    const input = start === end ? undefined : { center: (start + end - 1) / 2, radius: (end - start - 1) / 2 };
    if (route === "array") {
      step("state", rows, tick, input, (slot, row) => setAt([slot], row));
    } else {
      let changed: Entity[] | undefined;
      step("state", rows, tick, input, (slot, row) => {
        changed ??= rows.slice();
        changed[slot] = row;
      });
      if (changed) setAt([], changed);
    }
    setStatus({ tick, count: target, route });
  }, [policy, rows, setAt, setStatus, status.count]);
  Behavon.useSignal(port, "advance", advance);
  Behavon.useExport(port, "advance");
  Behavon.useEffect(() => () => stopped(), [stopped]);
  Behavon.useEffect(() => commit({
    tick: status.tick, activeCount: status.count, data: { kind: "aos", rows }, route: status.route, dirty,
  }), [commit, dirty, rows, status]);
  return undefined;
};

function stepColumns(active: ReadColumn, angle: ReadColumn, start: number, end: number,
  write: (slot: number, activeValue: number | undefined, angleValue: number | undefined) => void): void {
  for (let slot = 0; slot < active.length; slot++) {
    const toggled = slot >= start && slot < end;
    const nextActive = toggled ? 1 - active[slot] : active[slot];
    if (nextActive || toggled) {
      write(slot, toggled ? nextActive : undefined, nextActive ? angle[slot] + 1 : undefined);
    }
  }
}

const ColumnModel: Model<ModelInput<Extract<StorageData, { kind: "soa" }>>, undefined, TickPort> = ({ initial, count, policy, commit, stopped }) => {
  const [active, setActive, activeDirty] = Behavon.useArrayState(initial.active);
  const [angle, setAngle, angleDirty] = Behavon.useArrayState(initial.angle);
  const [status, setStatus] = Behavon.useState<Status>({ tick: 0, count });
  const advance = Behavon.useCallback((tick: number, target: number) => {
    const start = Math.min(status.count, target);
    const end = Math.max(status.count, target);
    const route = chooseRoute(policy, end);
    if (route === "array") {
      stepColumns(active, angle, start, end, (slot, activeValue, angleValue) => {
        if (activeValue !== undefined) setActive([slot], activeValue);
        if (angleValue !== undefined) setAngle([slot], angleValue);
      });
    } else {
      let changedActive: Column | undefined;
      let changedAngle: Column | undefined;
      stepColumns(active, angle, start, end, (slot, activeValue, angleValue) => {
        if (activeValue !== undefined) {
          changedActive ??= active.slice();
          changedActive[slot] = activeValue;
        }
        if (angleValue !== undefined) {
          changedAngle ??= angle.slice();
          changedAngle[slot] = angleValue;
        }
      });
      if (changedActive) setActive([], changedActive);
      if (changedAngle) setAngle([], changedAngle);
    }
    setStatus({ tick, count: target, route });
  }, [active, angle, policy, setActive, setAngle, setStatus, status.count]);
  Behavon.useSignal(port, "advance", advance);
  Behavon.useExport(port, "advance");
  Behavon.useEffect(() => () => stopped(), [stopped]);
  Behavon.useEffect(() => commit({
    tick: status.tick, activeCount: status.count, route: status.route,
    data: { kind: "soa", coordinates: initial.coordinates, active, angle },
    dirty: { active: activeDirty, angle: angleDirty },
  }), [active, activeDirty, angle, angleDirty, commit, initial.coordinates, status]);
  return undefined;
};

interface Pending {
  tick: number;
  resolve(frame: StorageFrame): void;
  reject(error: unknown): void;
}

export function createStorageWorld(format: StorageFormat, policy: StoragePolicy, size: number, count: number, layout: Layout) {
  let frame = frameAtStart(format, size, count, layout);
  let pending: Pending | undefined;
  let disposed = false;
  const callbacks = {
    commit(next: StorageFrame) {
      if (pending?.tick !== next.tick) return;
      const completed = pending;
      pending = undefined;
      frame = next;
      completed.resolve(next);
    },
    stopped() {
      disposed = true;
      const interrupted = pending;
      pending = undefined;
      interrupted?.reject(new Error("Storage World stopped before Tick committed"));
    },
  };
  const model = frame.data.kind === "aos"
    ? Behavon.createModel(RowModel, { initial: frame.data, policy, count, ...callbacks })
    : Behavon.createModel(ColumnModel, { initial: frame.data, policy, count, ...callbacks });
  return {
    read: () => frame,
    tick(target = frame.activeCount): Promise<StorageFrame> {
      if (disposed) return Promise.reject(new Error("Storage World is disposed"));
      if (pending) return Promise.reject(new Error("Storage Tick is pending"));
      if (!Number.isSafeInteger(target) || target < 0 || target > size
        || (layout === "stride" && target !== count)) {
        return Promise.reject(new RangeError("Invalid target for this storage fixture"));
      }
      const tick = frame.tick + 1;
      return new Promise<StorageFrame>((resolve, reject) => {
        pending = { tick, resolve, reject };
        try {
          model.advance(tick, target);
        } catch (error) {
          pending = undefined;
          disposed = true;
          reject(error);
          model.dispose();
        }
      });
    },
    dispose() {
      if (disposed) return;
      callbacks.stopped();
      model.dispose();
    },
  };
}
